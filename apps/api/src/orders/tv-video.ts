import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, rm } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { sql } from 'kysely';
import { DatabaseService } from '../db/database.service';

/**
 * Vídeo da Oxe TV: um por loja, até 200 MB. O painel envia em pedaços (internet lenta não derruba o
 * envio), a API junta num arquivo temporário, confere e manda para o servidor de arquivos.
 * A TV toca direto do servidor de arquivos.
 */

const MB = 1024 * 1024;
export const MAX_VIDEO = 200 * MB;
export const VIDEO_CHUNK = 4 * MB;
/** envios ao mesmo tempo, para não encher o disco */
const MAX_UPLOADS = 6;
const STALE_MS = 30 * 60_000;
const SWEEP_MS = 10 * 60_000;
const LOCK_SWEEP = 87_0065;
const FOLDER = 'oxe-tv';

const base = () => (process.env.VIDEO_STORAGE_URL || 'https://uploader.lineasoft.com.br').replace(/\/$/, '');
const key = () => process.env.VIDEO_STORAGE_KEY?.trim() ?? '';
export const videoEnabled = () => !!key();
export const videoUrl = (file: string) => `${base()}/uploads/${file}`;

interface Upload {
  path: string;
  storeId: string;
  size: number;
  received: number;
  title: string;
  at: number;
  busy: boolean;
}

@Injectable()
export class TvVideoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('OxeTvVideo');
  private readonly uploads = new Map<string, Upload>();
  private timer?: NodeJS.Timeout;

  constructor(private readonly database: DatabaseService) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.sweep(), SWEEP_MS);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
    for (const id of this.uploads.keys()) void this.drop(id);
  }

  start(storeId: string, size: number, name: string) {
    if (!videoEnabled()) throw new ServiceUnavailableException('O envio de vídeo ainda não foi configurado na plataforma');
    if (size > MAX_VIDEO) throw new BadRequestException('O vídeo pode ter até 200 MB');
    // recomeçou: o envio anterior desta loja é descartado
    for (const [id, u] of this.uploads) if (u.storeId === storeId && !u.busy) void this.drop(id);
    if (this.uploads.size >= MAX_UPLOADS) throw new ServiceUnavailableException('Muitos envios ao mesmo tempo. Tente de novo em alguns minutos');
    const id = randomUUID();
    this.uploads.set(id, { path: join(tmpdir(), `oxe-tv-${id}.mp4`), storeId, size, received: 0, title: name.replace(/\.[^.]+$/, '').trim().slice(0, 80), at: Date.now(), busy: false });
    return { id, chunk: VIDEO_CHUNK };
  }

  private own(storeId: string, id: string) {
    const u = this.uploads.get(id);
    if (!u || u.storeId !== storeId) throw new NotFoundException('O envio foi interrompido. Envie o vídeo de novo');
    if (u.busy) throw new BadRequestException('Aguarde o pedaço anterior terminar');
    return u;
  }

  /** Um pedaço do arquivo. Pedaço repetido (a resposta se perdeu) não grava duas vezes. */
  async chunk(storeId: string, id: string, offset: number, body: Readable) {
    const u = this.own(storeId, id);
    if (offset !== u.received) {
      body.resume();
      return { received: u.received };
    }
    u.busy = true;
    let n = 0;
    const limit = Math.min(VIDEO_CHUNK, u.size - offset);
    const count = new Transform({
      transform(part: Buffer, _enc, cb) {
        n += part.length;
        cb(n > limit ? new Error('grande demais') : null, part);
      },
    });
    try {
      // grava sempre na posição certa: um pedaço que caiu no meio é regravado por cima
      await pipeline(body, count, createWriteStream(u.path, { flags: offset ? 'r+' : 'w', start: offset }));
      u.received += n;
      u.at = Date.now();
    } catch {
      throw new BadRequestException('Este pedaço do vídeo não chegou inteiro');
    } finally {
      u.busy = false;
    }
    return { received: u.received };
  }

  /** Confere o vídeo e manda para o servidor de arquivos. Quem chama grava o caminho na programação. */
  async finish(storeId: string, id: string) {
    const u = this.own(storeId, id);
    if (u.received !== u.size) throw new BadRequestException('O vídeo não chegou inteiro. Envie de novo');
    u.busy = true;
    try {
      await assertTvVideo(u.path, u.size);
      const file = await this.send(u);
      return { file, bytes: u.size, title: u.title };
    } finally {
      void this.drop(id);
    }
  }

  private async drop(id: string) {
    const u = this.uploads.get(id);
    this.uploads.delete(id);
    if (u) await rm(u.path, { force: true }).catch(() => {});
  }

  private send(u: Upload): Promise<string> {
    const boundary = `oxe${randomUUID()}`;
    const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="video.mp4"\r\nContent-Type: video/mp4\r\n\r\n`);
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
    const url = new URL(`${base()}/api/upload.php`);
    return new Promise<string>((resolve, reject) => {
      const fail = (why: string) => {
        this.logger.error(`Envio do vídeo falhou: ${why}`);
        // acima do post_max_size o PHP diz "nenhum arquivo"; acima do upload_max_filesize, "erro ao salvar"
        if (/nenhum arquivo|erro ao salvar/i.test(why)) return reject(new BadRequestException(`O servidor de vídeos não aceitou um arquivo de ${Math.round(u.size / MB)} MB. Envie um vídeo menor`));
        reject(new ServiceUnavailableException('O servidor de vídeos não respondeu. O vídeo atual continua na TV; tente de novo'));
      };
      const req = (url.protocol === 'http:' ? httpRequest : httpsRequest)(
        url,
        {
          method: 'POST',
          headers: { Authorization: key(), tenant: FOLDER, 'Content-Type': `multipart/form-data; boundary=${boundary}`, 'Content-Length': head.length + u.size + tail.length },
        },
        (res) => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (d: string) => (text = (text + d).slice(-4000)));
          res.on('end', () => {
            const file = savedFile(text);
            if (res.statusCode === 200 && file) resolve(file);
            else fail(`HTTP ${res.statusCode} ${text.slice(0, 200)}`);
          });
        },
      );
      req.setTimeout(120_000, () => req.destroy(new Error('tempo esgotado')));
      req.on('error', (e) => fail(e.message));
      req.write(head);
      const stream = createReadStream(u.path);
      stream.on('error', (e) => req.destroy(e));
      stream.on('end', () => req.end(tail));
      stream.pipe(req, { end: false });
    });
  }

  /** Arquivo que não chegou a entrar na programação. */
  async discard(file: string) {
    await this.erase(file).catch((e: Error) => this.logger.warn(`Vídeo ${file} ficou no servidor: ${e.message}`));
  }

  private async erase(file: string) {
    const res = await fetch(`${base()}/api/delete.php?file=${encodeURIComponent(file)}`, { method: 'DELETE', headers: { Authorization: key() }, signal: AbortSignal.timeout(20_000) });
    // 404: já não existe, que é o que se quer
    if (!res.ok && res.status !== 404) throw new Error(`HTTP ${res.status}`);
  }

  /** Apaga do servidor os vídeos trocados, retirados ou de lojas excluídas, e envios abandonados. */
  async sweep() {
    for (const [id, u] of this.uploads) if (!u.busy && Date.now() - u.at > STALE_MS) void this.drop(id);
    if (!videoEnabled()) return;
    try {
      await this.database.db.transaction().execute(async (trx) => {
        const { rows } = await sql<{ ok: boolean }>`SELECT pg_try_advisory_xact_lock(${LOCK_SWEEP}) AS ok`.execute(trx);
        if (!rows[0]?.ok) return;
        for (const t of await trx.selectFrom('tvVideoTrash').select(['id', 'file']).orderBy('id').limit(20).execute()) {
          await this.erase(t.file);
          await trx.deleteFrom('tvVideoTrash').where('id', '=', t.id).execute();
        }
      });
    } catch (e) {
      this.logger.warn(`Limpeza de vídeos antigos fica para a próxima: ${(e as Error).message}`);
    }
  }
}

/** "uploads/oxe-tv/123_abc.mp4" → caminho que volta no apagar; só aceita o formato esperado. */
function savedFile(text: string) {
  try {
    // avisos do PHP podem sair antes do JSON na mesma resposta
    const r = JSON.parse(text.slice(text.lastIndexOf('{'))) as { success?: boolean; url?: string };
    const file = r.success ? r.url?.split('/uploads/')[1] : undefined;
    return file && /^[\w-]+\/[\w.-]+\.mp4$/.test(file) ? file : null;
  } catch {
    return null;
  }
}

/**
 * As TVs tocam MP4 com vídeo H.264. Lê só o índice do arquivo (a caixa "moov") e recusa, com a
 * explicação, o que ficaria preto na TV (vídeo do iPhone em HEVC, por exemplo).
 */
export async function assertTvVideo(path: string, size: number) {
  const f = await open(path, 'r');
  try {
    const head = Buffer.alloc(16);
    let first = true;
    let h264 = false;
    for (let at = 0; at + 8 <= size; first = false) {
      await f.read(head, 0, 16, at);
      const type = head.toString('latin1', 4, 8);
      if (first && type !== 'ftyp') break;
      let length = head.readUInt32BE(0);
      if (length === 1) length = Number(head.readBigUInt64BE(8));
      if (length === 0) length = size - at;
      // caixa maior que o arquivo: vídeo cortado no meio
      if (length < 8 || at + length > size) break;
      if (type === 'moov') {
        if (length > 32 * MB) break;
        const moov = Buffer.alloc(length);
        await f.read(moov, 0, length, at);
        h264 = moov.includes('avc1') || moov.includes('avc3');
        if (!h264) throw new BadRequestException('Este vídeo está num formato que muitas TVs não tocam (HEVC ou outro). Exporte de novo em MP4 com H.264');
      }
      at += length;
      if (at === size && h264) return;
    }
  } finally {
    await f.close();
  }
  throw new BadRequestException('Envie um vídeo MP4. Este arquivo não é MP4 ou está com defeito');
}

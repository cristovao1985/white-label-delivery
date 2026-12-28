import { Controller, Get, Injectable, Module, NotFoundException, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { sql } from 'kysely';
import { DatabaseService } from '../db/database.service';
import { photoVersion } from './photo-path';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const DATA = /^data:(image\/(?:png|jpe?g|webp|gif));base64,(.+)$/i;

@Injectable()
export class PhotosService {
  constructor(private readonly database: DatabaseService) {}

  async photo(kind: string, key: string, version: string) {
    const valid = kind === 'produto' || kind === 'categoria' ? UUID.test(key) : (kind === 'logo' || kind === 'capa') && /^[a-z0-9-]{1,80}$/.test(key);
    if (!valid) throw new NotFoundException('Foto não encontrada');
    const { rows } = await sql<{ image: string | null }>`SELECT image FROM public_photo(${kind}, ${key})`.execute(this.database.db);
    const image = rows[0]?.image;
    const m = image && DATA.exec(image);
    if (!m) throw new NotFoundException('Foto não encontrada');
    return { type: m[1].toLowerCase(), body: Buffer.from(m[2], 'base64'), current: photoVersion(image) === version };
  }
}

/** Fotos do cardápio (públicas). O site reduz e guarda: apps/web/src/app/fotos. */
@Controller('public/photos')
export class PhotosController {
  constructor(private readonly photos: PhotosService) {}

  @Get(':kind/:key/:version')
  async get(@Param('kind') kind: string, @Param('key') key: string, @Param('version') version: string, @Res() res: Response) {
    const p = await this.photos.photo(kind, key, version);
    res.set({
      'Content-Type': p.type,
      'X-Content-Type-Options': 'nosniff',
      // página aberta antes da troca pede a versão antiga: vai a atual, sem guardar
      'Cache-Control': p.current ? 'public, max-age=31536000, immutable' : 'no-store',
    });
    res.end(p.body);
  }
}

@Module({ controllers: [PhotosController], providers: [PhotosService] })
export class PhotosModule {}

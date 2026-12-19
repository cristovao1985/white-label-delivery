import { BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsObject, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { sql, type ExpressionBuilder } from 'kysely';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { DatabaseService, type Trx } from '../db/database.service';
import { CatalogModule } from '../catalog/catalog.module';
import { CatalogService } from '../catalog/catalog.service';
import { phoneKey } from '../common/phone';
import type { DB } from '../db/types';
import { aiReady, audioReady } from './ai.client';
import { cleanAnswers, robotProfile } from './robot-profile';
import { LEASE_MINUTES, SuggestService, type AskMode } from './suggest.service';

const Uuid = new ParseUUIDPipe();
/** quem assumiu e parou de responder: a conversa volta ao robô */
const PAUSE_HOURS = 2;
/** pedido de atendente que ninguém viu não fica aceso para sempre */
const WAIT_HOURS = 12;

class RobotDto {
  @IsOptional() @IsBoolean() enabled?: boolean;
  /** test: só as conversas marcadas · all: todos os clientes */
  @IsOptional() @IsIn(['test', 'all']) audience?: 'test' | 'all';
}

class TeachDto {
  @IsString() @MaxLength(40) robotName: string;
  /** { pergunta: { v: opção, d: detalhe } } */
  @IsOptional() @IsObject() answers?: Record<string, unknown>;
  @IsString() @MaxLength(6000) knowledge: string;
  @IsString() @MaxLength(1500) style: string;
}

class ChatDto {
  /** ask: cliente pediu atendente · assume: a equipe atende · off: nunca usar o robô · release: devolve ao robô · test/untest: conversa de teste */
  @IsIn(['ask', 'assume', 'off', 'release', 'test', 'untest']) action: 'ask' | 'assume' | 'off' | 'release' | 'test' | 'untest';
  @IsOptional() @IsString() @MaxLength(80) name?: string | null;
  @IsOptional() @IsString() @MaxLength(30) phone?: string | null;
}

class LineDto {
  @IsBoolean() own: boolean;
  @IsString() @MaxLength(1500) text: string;
  @IsOptional() @IsIn(['audio', 'video', 'image', 'document']) kind?: string | null;
  @IsOptional() @IsISO8601() at?: string | null;
}

class SuggestDto {
  @IsOptional() @IsString() @MaxLength(30) phone?: string | null;
  /** minutos desde que a equipe foi chamada, se ninguém assumiu */
  @IsOptional() @IsInt() @Min(0) @Max(600) waited?: number;
  /** só para separar as conversas aqui; não vai para a I.A. */
  @IsOptional() @IsString() @MaxLength(80) name?: string | null;
  @IsOptional() @IsIn(['suggest', 'auto', 'trial']) mode?: AskMode;
  /** qual computador está respondendo (modo auto) */
  @IsOptional() @IsString() @MinLength(8) @MaxLength(60) client?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => LineDto) messages: LineDto[];
}


class DraftDto {
  @IsOptional() @IsString() @MaxLength(30) phone?: string | null;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(60) @ValidateNested({ each: true }) @Type(() => LineDto) messages: LineDto[];
}

class AudioDto {
  /** base64; uns 6 MB de áudio */
  @IsString() @MinLength(20) @MaxLength(8_000_000) data: string;
  @IsString() @MaxLength(80) type: string;
}

interface TestChat {
  phone: string | null;
  name: string | null;
}
const MAX_TESTS = 20;

@Injectable()
export class WhatsappService {
  constructor(
    private readonly database: DatabaseService,
    private readonly catalog: CatalogService,
  ) {}

  status(user: AuthUser, storeId: string) {
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      return this.read(trx, storeId);
    });
  }

  setRobot(user: AuthUser, storeId: string, { enabled, audience }: RobotDto) {
    const set = { ...(enabled === undefined ? {} : { robotEnabled: enabled }), ...(audience ? { robotAudience: audience } : {}) };
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      await trx
        .insertInto('whatsappSettings')
        .values({ storeId, tenantId: user.tenantId, ...set })
        .onConflict((c) => c.column('storeId').doUpdateSet({ ...set, updatedAt: sql`now()` }))
        .execute();
      // ao desligar, só o "nunca usar" continua guardado para a próxima vez
      if (enabled === false) await trx.deleteFrom('whatsappChats').where('storeId', '=', storeId).where('state', '!=', 'off').execute();
      return this.read(trx, storeId);
    });
  }

  setChat(user: AuthUser, storeId: string, dto: ChatDto) {
    const phone = phoneKey(dto.phone);
    const name = dto.name?.trim() || null;
    if (!phone && !name) throw new BadRequestException('Informe o nome ou o número da conversa');
    // com os dois números conhecidos, só o número vale (duas Marias não se misturam)
    const same = (eb: ExpressionBuilder<DB, 'whatsappChats'>) => {
      const byName = name ? eb(sql`lower(name)`, '=', name.toLowerCase()) : sql<boolean>`false`;
      return phone ? eb.or([eb('phone', '=', phone), eb.and([eb('phone', 'is', null), byName])]) : byName;
    };
    return this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      await sql`SELECT pg_advisory_xact_lock(hashtextextended(${`whatsapp:${storeId}`}, 0))`.execute(trx);
      if (dto.action === 'test' || dto.action === 'untest') {
        const { testChats: now } = await this.read(trx, storeId);
        const others = now.filter((c) => (phone && c.phone ? c.phone !== phone : c.name?.toLowerCase() !== name?.toLowerCase()));
        if (dto.action === 'test' && others.length >= MAX_TESTS) throw new BadRequestException(`São até ${MAX_TESTS} conversas de teste`);
        const testChats = JSON.stringify(dto.action === 'test' ? [...others, { phone, name }] : others);
        await trx
          .insertInto('whatsappSettings')
          .values({ storeId, tenantId: user.tenantId, testChats })
          .onConflict((c) => c.column('storeId').doUpdateSet({ testChats, updatedAt: sql`now()` }))
          .execute();
        return this.read(trx, storeId);
      }
      await trx.deleteFrom('whatsappChats').where('storeId', '=', storeId).where('until', '<=', sql<Date>`now()`).execute();
      const found = await trx.selectFrom('whatsappChats').select(['phone', 'state']).where('storeId', '=', storeId).where(same).execute();
      const now = await this.read(trx, storeId);
      // quem já está com a equipe não volta a "pediu atendente"; "nunca usar" só sai quando alguém devolver
      if (dto.action === 'ask' && (!now.robotEnabled || found.length)) return now;
      if (dto.action === 'assume' && found.some((f) => f.state === 'off')) return now;
      await trx.deleteFrom('whatsappChats').where('storeId', '=', storeId).where(same).execute();
      if (dto.action !== 'release') {
        const hours = dto.action === 'ask' ? WAIT_HOURS : PAUSE_HOURS;
        await trx
          .insertInto('whatsappChats')
          .values({
            tenantId: user.tenantId,
            storeId,
            name,
            // conversa aberta sem mostrar o número não apaga o número já sabido
            phone: phone ?? (found.length === 1 ? found[0].phone : null),
            state: dto.action === 'ask' ? 'waiting' : dto.action === 'off' ? 'off' : 'paused',
            until: dto.action === 'off' ? null : sql<Date>`now() + make_interval(hours => ${hours}::int)`,
          })
          .execute();
      }
      return this.read(trx, storeId);
    });
  }

  /** O que a loja respondeu, mais o que o robô já tira sozinho do cadastro. */
  async teaching(user: AuthUser, storeId: string) {
    const { store, s } = await this.database.withTenant(user, async (trx) => ({
      store: await trx
        .selectFrom('stores as s')
        .innerJoin('tenants as t', 't.id', 's.tenantId')
        .select(['s.slug', 't.slug as tenantSlug'])
        .where('s.id', '=', storeId)
        .executeTakeFirst(),
      s: await trx.selectFrom('whatsappSettings').select(['robotName', 'answers', 'knowledge', 'style']).where('storeId', '=', storeId).executeTakeFirst(),
    }));
    if (!store) throw new NotFoundException('Loja não encontrada');
    const menu = await this.catalog.getStoreMenu(store.tenantSlug, store.slug);
    return { robotName: s?.robotName ?? '', knowledge: s?.knowledge ?? '', style: s?.style ?? '', ...robotProfile(menu, s?.answers) };
  }

  async teach(user: AuthUser, storeId: string, dto: TeachDto) {
    const set = { robotName: dto.robotName.trim() || null, knowledge: dto.knowledge.trim(), style: dto.style.trim(), ...(dto.answers ? { answers: JSON.stringify(cleanAnswers(dto.answers)) } : {}) };
    await this.database.withTenant(user, async (trx) => {
      await this.assertStore(trx, storeId);
      await trx
        .insertInto('whatsappSettings')
        .values({ storeId, tenantId: user.tenantId, ...set })
        .onConflict((c) => c.column('storeId').doUpdateSet({ ...set, updatedAt: sql`now()` }))
        .execute();
    });
    return this.teaching(user, storeId);
  }

  private async read(trx: Trx, storeId: string) {
    const [settings, chats] = await Promise.all([
      trx.selectFrom('whatsappSettings').select(['robotEnabled', 'robotAudience', 'testChats', 'robotClient', sql<boolean>`answers <> '{}' OR knowledge <> '' OR style <> ''`.as('taught'), sql<boolean>`robot_seen_at > now() - make_interval(mins => ${LEASE_MINUTES}::int)`.as('robotActive')]).where('storeId', '=', storeId).executeTakeFirst(),
      trx
        .selectFrom('whatsappChats')
        .select(['phone', 'name', 'state', 'until', 'createdAt as since'])
        .where('storeId', '=', storeId)
        .where((eb) => eb.or([eb('until', 'is', null), eb('until', '>', sql<Date>`now()`)]))
        .orderBy('createdAt')
        .execute(),
    ]);
    return { robotEnabled: settings?.robotEnabled ?? false, taught: settings?.taught ?? false, audience: (settings?.robotAudience ?? 'test') as 'test' | 'all', testChats: (settings?.testChats ?? []) as unknown as TestChat[], robotClient: settings?.robotActive ? settings.robotClient : null, aiReady: aiReady(), audioReady: audioReady(), chats };
  }

  private async assertStore(trx: Trx, storeId: string) {
    const store = await trx.selectFrom('stores').select('id').where('id', '=', storeId).executeTakeFirst();
    if (!store) throw new NotFoundException('Loja não encontrada');
  }
}

/** Janela do WhatsApp (extensão): quem está com o robô e quem está com a equipe. */
@Controller('stores/:storeId/whatsapp')
@UseGuards(JwtAuthGuard)
@Roles('owner', 'manager', 'attendant')
export class WhatsappController {
  constructor(
    private readonly whatsapp: WhatsappService,
    private readonly ai: SuggestService,
  ) {}

  @Get()
  status(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.whatsapp.status(user, storeId);
  }

  @Put('robot')
  @Roles('owner', 'manager')
  setRobot(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: RobotDto) {
    return this.whatsapp.setRobot(user, storeId, dto);
  }

  @Get('teaching')
  @Roles('owner', 'manager')
  teaching(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.whatsapp.teaching(user, storeId);
  }

  @Put('teaching')
  @Roles('owner', 'manager')
  teach(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: TeachDto) {
    return this.whatsapp.teach(user, storeId, dto);
  }

  @Post('chats')
  setChat(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: ChatDto) {
    return this.whatsapp.setChat(user, storeId, dto);
  }

  /** I.A. escreve a próxima resposta da conversa */
  @Post('suggest')
  suggest(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: SuggestDto) {
    return this.ai.suggest(user, storeId, dto);
  }

  /** pedido combinado na conversa, para preencher a tela de pedido novo */
  @Post('draft')
  draft(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: DraftDto) {
    return this.ai.draft(user, storeId, dto);
  }

  /** mensagem de voz do cliente em texto */
  @Post('audio')
  audio(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: AudioDto) {
    return this.ai.audio(user, storeId, dto);
  }
}

@Module({ imports: [CatalogModule], controllers: [WhatsappController], providers: [WhatsappService, SuggestService] })
export class WhatsappModule {}

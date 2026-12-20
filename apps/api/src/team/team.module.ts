import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength, MinLength } from 'class-validator';
import * as bcrypt from 'bcryptjs';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { normalizePhone } from '../common/phone';
import { DatabaseService, Trx } from '../db/database.service';

const TEAM_ROLES = ['manager', 'attendant', 'counter', 'kitchen'] as const;
type TeamRole = (typeof TEAM_ROLES)[number];
const trimOrUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || undefined : value);

export class CreateMemberDto {
  @Transform(trimOrUndefined) @IsString() @Length(2, 120) name: string;
  @IsOptional() @Transform(trimOrUndefined) @IsEmail({}, { message: 'Informe um e-mail válido' }) @MaxLength(200) email?: string;
  @IsOptional() @Transform(trimOrUndefined) @IsString() @MaxLength(30) phone?: string;
  @IsIn(TEAM_ROLES) role: TeamRole;
  @IsString() @MinLength(8, { message: 'A senha precisa de pelo menos 8 caracteres' }) @MaxLength(100) password: string;
  /** true: todas as lojas (inclusive as que forem criadas depois) */
  @IsBoolean() allStores: boolean;
  @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true }) storeIds: string[];
}

export class UpdateMemberDto {
  @IsOptional() @Transform(trimOrUndefined) @IsString() @Length(2, 120) name?: string;
  /** null apaga */
  @IsOptional() @Transform(trimOrUndefined) @IsEmail({}, { message: 'Informe um e-mail válido' }) @MaxLength(200) email?: string | null;
  @IsOptional() @Transform(trimOrUndefined) @IsString() @MaxLength(30) phone?: string | null;
  @IsOptional() @IsIn(TEAM_ROLES) role?: TeamRole;
  @IsOptional() @IsBoolean() allStores?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true }) storeIds?: string[];
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ResetMemberPasswordDto {
  @IsString() @MinLength(8, { message: 'A senha precisa de pelo menos 8 caracteres' }) @MaxLength(100) password: string;
}

/**
 * Equipe do negócio: o dono cria os usuários (gerente, atendente, balcão, cozinha) e escolhe
 * quais lojas cada um acessa. A restrição vale no banco (política store_scope), em todas as telas.
 */
@Injectable()
export class TeamService {
  constructor(private readonly database: DatabaseService) {}

  list(user: AuthUser) {
    return this.database.withTenant(user, async (trx) => {
      const [users, links] = await Promise.all([
        trx
          .selectFrom('users')
          .select(['id', 'name', 'email', 'phone', 'role', 'isActive', 'allStores', 'mustChangePassword', 'createdAt'])
          .orderBy('isActive', 'desc')
          .orderBy('role')
          .orderBy('name')
          .execute(),
        trx.selectFrom('userStores').select(['userId', 'storeId']).execute(),
      ]);
      return users.map((u) => ({ ...u, storeIds: links.filter((l) => l.userId === u.id).map((l) => l.storeId), isMe: u.id === user.userId }));
    });
  }

  create(user: AuthUser, dto: CreateMemberDto) {
    const phone = this.phone(dto.phone);
    const email = dto.email?.toLowerCase() ?? null;
    if (!email && !phone) throw new BadRequestException('Informe o e-mail ou o WhatsApp: é o login da pessoa');
    return this.database.withTenant(user, async (trx) => {
      await this.assertFree(trx, email, phone);
      const storeIds = await this.checkStores(trx, dto.allStores, dto.storeIds);
      const u = await trx
        .insertInto('users')
        .values({
          tenantId: user.tenantId,
          name: dto.name,
          email,
          phone,
          role: dto.role,
          allStores: dto.allStores,
          passwordHash: await bcrypt.hash(dto.password, 10),
          mustChangePassword: true,
        })
        .returning(['id', 'name', 'email', 'phone', 'role'])
        .executeTakeFirstOrThrow();
      await this.setStores(trx, user.tenantId, u.id, storeIds);
      return u;
    });
  }

  update(user: AuthUser, id: string, dto: UpdateMemberDto) {
    return this.database.withTenant(user, async (trx) => {
      const cur = await trx.selectFrom('users').select(['id', 'role', 'email', 'phone', 'allStores']).where('id', '=', id).executeTakeFirst();
      if (!cur) throw new NotFoundException('Usuário não encontrado');
      if (cur.role === 'owner') throw new ForbiddenException('O dono tem acesso a tudo: para mudar a senha dele, use "Trocar senha" no menu');
      const email = dto.email === undefined ? cur.email : dto.email?.toLowerCase() ?? null;
      const phone = dto.phone === undefined ? cur.phone : this.phone(dto.phone);
      if (!email && !phone) throw new BadRequestException('Informe o e-mail ou o WhatsApp: é o login da pessoa');
      await this.assertFree(trx, email !== cur.email ? email : null, phone !== cur.phone ? phone : null, id);
      const allStores = dto.allStores ?? cur.allStores;
      await trx
        .updateTable('users')
        .set({
          ...(dto.name ? { name: dto.name } : {}),
          email,
          phone,
          ...(dto.role ? { role: dto.role } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          allStores,
        })
        .where('id', '=', id)
        .execute();
      if (dto.storeIds !== undefined || dto.allStores !== undefined) {
        const current = dto.storeIds ?? (await trx.selectFrom('userStores').select('storeId').where('userId', '=', id).execute()).map((s) => s.storeId);
        await this.setStores(trx, user.tenantId, id, await this.checkStores(trx, allStores, current));
      }
      return { ok: true };
    });
  }

  resetPassword(user: AuthUser, id: string, dto: ResetMemberPasswordDto) {
    return this.database.withTenant(user, async (trx) => {
      const r = await trx
        .updateTable('users')
        .set({ passwordHash: await bcrypt.hash(dto.password, 10), mustChangePassword: true })
        .where('id', '=', id)
        .where('role', '!=', 'owner')
        .executeTakeFirst();
      if (!r.numUpdatedRows) throw new NotFoundException('Usuário não encontrado');
      return { ok: true };
    });
  }

  /** Apaga o usuário. Se ele já registrou algo (pedido lançado, pagamento), só desativa. */
  remove(user: AuthUser, id: string) {
    return this.database.withTenant(user, async (trx) => {
      const cur = await trx.selectFrom('users').select('role').where('id', '=', id).executeTakeFirst();
      if (!cur) throw new NotFoundException('Usuário não encontrado');
      if (cur.role === 'owner') throw new ForbiddenException('O dono não pode ser removido');
      try {
        await trx.deleteFrom('users').where('id', '=', id).execute();
        return { deleted: true };
      } catch {
        throw new ConflictException('Este usuário já tem registros no sistema: desative em vez de apagar');
      }
    });
  }

  private phone(v: string | null | undefined) {
    if (!v) return null;
    const p = normalizePhone(v);
    if (!p) throw new BadRequestException('WhatsApp inválido: informe com DDD');
    return p;
  }

  /** E-mail e WhatsApp são o login: não podem repetir no mesmo negócio. */
  private async assertFree(trx: Trx, email: string | null, phone: string | null, exceptId?: string) {
    if (email) {
      const r = await trx.selectFrom('users').select('id').where('email', '=', email).$if(!!exceptId, (q) => q.where('id', '!=', exceptId!)).executeTakeFirst();
      if (r) throw new ConflictException('Já existe um usuário com este e-mail');
    }
    if (phone) {
      const r = await trx.selectFrom('users').select('id').where('phone', '=', phone).$if(!!exceptId, (q) => q.where('id', '!=', exceptId!)).executeTakeFirst();
      if (r) throw new ConflictException('Já existe um usuário com este WhatsApp');
    }
  }

  private async checkStores(trx: Trx, allStores: boolean, storeIds: string[]) {
    if (allStores) return [];
    const unique = [...new Set(storeIds)];
    if (!unique.length) throw new BadRequestException('Escolha pelo menos uma loja (ou marque "Todas as lojas")');
    const found = await trx.selectFrom('stores').select('id').where('id', 'in', unique).execute();
    if (found.length !== unique.length) throw new BadRequestException('Loja inválida');
    return unique;
  }

  private async setStores(trx: Trx, tenantId: string, userId: string, storeIds: string[]) {
    await trx.deleteFrom('userStores').where('userId', '=', userId).execute();
    if (storeIds.length) await trx.insertInto('userStores').values(storeIds.map((storeId) => ({ tenantId, userId, storeId }))).execute();
  }
}

const Uuid = new ParseUUIDPipe();

/** Só o dono gerencia a equipe. */
@Controller('team')
@UseGuards(JwtAuthGuard)
@Roles('owner')
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.team.list(user);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateMemberDto) {
    return this.team.create(user, dto);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: UpdateMemberDto) {
    return this.team.update(user, id, dto);
  }

  @Post(':id/password')
  @HttpCode(200)
  resetPassword(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: ResetMemberPasswordDto) {
    return this.team.resetPassword(user, id, dto);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string) {
    return this.team.remove(user, id);
  }
}

@Module({ controllers: [TeamController], providers: [TeamService] })
export class TeamModule {}

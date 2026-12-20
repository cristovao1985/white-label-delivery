import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';

export type UserRole = 'owner' | 'manager' | 'attendant' | 'counter' | 'kitchen';

export interface AuthUser {
  userId: string;
  tenantId: string;
  role: UserRole;
  /** acesso de suporte: id do administrador da plataforma que está usando o painel */
  supportAdminId?: string;
  /** senha de primeiro acesso: só pode trocar a senha até fazer isso */
  mustChangePassword?: boolean;
  /** "Manter conectado neste aparelho": a sessão dura mais */
  remember?: boolean;
  /** lojas que pode acessar (undefined = todas). Vem do banco a cada requisição. */
  storeIds?: string[];
}

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);

export const ROLES_KEY = 'roles';
/**
 * Restringe a rota a determinados papéis.
 * Sem @Roles: dono, gerente e atendente acessam; a cozinha e o balcão só entram nas rotas com @ForKitchen
 * (ver e imprimir pedidos) ou que citam o perfil em @Roles.
 */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

export const KITCHEN_OK = 'kitchenOk';
/** Rota liberada também para a cozinha e o balcão (ver os pedidos e imprimir). */
export const ForKitchen = () => SetMetadata(KITCHEN_OK, true);

export const ALLOW_PENDING_PASSWORD = 'allowPendingPassword';
/** Rota liberada mesmo com a senha de primeiro acesso ainda não trocada (ex.: trocar a senha). */
export const AllowPendingPassword = () => SetMetadata(ALLOW_PENDING_PASSWORD, true);

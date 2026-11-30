import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';

export type UserRole = 'owner' | 'manager' | 'attendant' | 'kitchen';

export interface AuthUser {
  userId: string;
  tenantId: string;
  role: UserRole;
  /** acesso de suporte: id do administrador da plataforma que está usando o painel */
  supportAdminId?: string;
}

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);

export const ROLES_KEY = 'roles';
/** Restringe a rota a determinados papéis. Sem @Roles, qualquer usuário logado acessa. */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

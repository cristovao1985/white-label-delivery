import { Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { IsIn, IsISO8601, IsOptional, IsUUID } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { limiter } from '../common/rate-limit';
import { PlatformAuthGuard } from '../platform/platform-auth.guard';
import { ReportsModule } from '../reports/reports.module';
import { VisitsService } from './visits.service';

class VisitsQueryDto {
  @IsOptional() @IsISO8601({ strict: true }) from?: string; // YYYY-MM-DD
  @IsOptional() @IsISO8601({ strict: true }) to?: string;
}

class PlatformVisitsDto {
  @IsOptional() @IsIn(['7', '30', '90']) days?: string;
  @IsOptional() @IsUUID() storeId?: string;
}

interface VisitRequest {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
}

/** Robôs de busca e de prévia de link: não são clientes. */
const ROBOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|curl|wget/i;
/** Folgado: muita gente da mesma operadora sai pelo mesmo endereço. Só segura quem tenta inflar o número. */
const visitLimit = limiter(300, 10 * 60 * 1000);

/** Vale a pena contar? Atrás do proxy, o endereço do visitante é o último do x-forwarded-for. */
function counts(req: VisitRequest, page: string) {
  const agent = String(req.headers['user-agent'] ?? '');
  if (!agent || ROBOT.test(agent)) return false;
  const ip = String(req.headers['x-forwarded-for'] ?? req.ip ?? '').split(',').at(-1)!.trim();
  visitLimit(`${ip}|${page}`);
  return true;
}

@Controller('public')
export class PublicVisitsController {
  constructor(private readonly visits: VisitsService) {}

  @Post('catalog/:tenant/stores/:store/visits')
  @HttpCode(204)
  async store(@Param('tenant') tenant: string, @Param('store') store: string, @Req() req: VisitRequest) {
    if (counts(req, `${tenant}/${store}`)) await this.visits.countStore(tenant, store);
  }

  @Post('marketplace/visits')
  @HttpCode(204)
  async marketplace(@Req() req: VisitRequest) {
    if (counts(req, 'vitrine')) await this.visits.countMarketplace();
  }
}

@Controller('stores/:storeId/reports/visits')
@UseGuards(JwtAuthGuard)
@Roles('owner', 'manager')
export class StoreVisitsController {
  constructor(private readonly visits: VisitsService) {}

  @Get()
  report(@CurrentUser() user: AuthUser, @Param('storeId', new ParseUUIDPipe()) storeId: string, @Query() q: VisitsQueryDto) {
    return this.visits.storeReport(user, storeId, q.from?.slice(0, 10), q.to?.slice(0, 10));
  }
}

@Controller('platform/visits')
@UseGuards(PlatformAuthGuard)
export class PlatformVisitsController {
  constructor(private readonly visits: VisitsService) {}

  @Get()
  report(@Query() q: PlatformVisitsDto) {
    return this.visits.platformReport(Number(q.days ?? 30), q.storeId);
  }
}

@Module({ imports: [ReportsModule], controllers: [PublicVisitsController, StoreVisitsController, PlatformVisitsController], providers: [VisitsService] })
export class VisitsModule {}

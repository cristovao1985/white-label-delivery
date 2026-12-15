import {
  ArgumentsHost,
  BadRequestException,
  Body,
  CanActivate,
  Catch,
  Controller,
  Delete,
  ExceptionFilter,
  ExecutionContext,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Injectable,
  Logger,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseFilters,
  UseGuards,
  createParamDecorator,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CatalogModule } from '../catalog/catalog.module';
import { AuthUser, CurrentUser, Roles } from '../common/auth-user';
import { limiter } from '../common/rate-limit';
import { OrdersModule } from '../orders/orders.module';
import { Base87ConnectDto, Base87OrderDto, Base87SimulateDto, CancelAnswerDto, CancelRequestDto, PhoneQueryDto } from './base87.dto';
import { Base87Service, type Base87Store } from './base87.service';

const Uuid = new ParseUUIDPipe();

/** Endereço público das rotas que a Base87 chama: PUBLIC_API_URL ou, sem ela, o endereço por onde o painel chegou. */
function publicUrl(req: Request) {
  const base = (process.env.PUBLIC_API_URL || `https://${req.get('host') ?? ''}/api`).replace(/\/$/, '');
  const host = URL.canParse(base) ? new URL(base).hostname : '';
  if (!base.startsWith('https://') || !host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':'))
    throw new BadRequestException('A Base87 só conecta num endereço público com https. Conecte pelo painel publicado.');
  return `${base}/base87`;
}

/** Painel: liga a loja à Base87 e responde os cancelamentos pedidos pelo cliente. */
@Controller()
@UseGuards(JwtAuthGuard)
export class Base87PanelController {
  constructor(private readonly base87: Base87Service) {}

  @Get('stores/:storeId/integrations/base87')
  @Roles('owner', 'manager')
  get(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.base87.getConfig(user, storeId);
  }

  @Post('stores/:storeId/integrations/base87')
  @Roles('owner', 'manager')
  @HttpCode(200)
  connect(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string, @Body() dto: Base87ConnectDto, @Req() req: Request) {
    return this.base87.connect(user, storeId, publicUrl(req), dto.token);
  }

  @Post('stores/:storeId/integrations/base87/check')
  @Roles('owner', 'manager')
  @HttpCode(200)
  check(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.base87.check(user, storeId);
  }

  @Delete('stores/:storeId/integrations/base87')
  @Roles('owner', 'manager')
  disconnect(@CurrentUser() user: AuthUser, @Param('storeId', Uuid) storeId: string) {
    return this.base87.disconnect(user, storeId);
  }

  @Post('orders/:id/base87-cancel')
  @Roles('owner', 'manager', 'attendant')
  @HttpCode(200)
  answer(@CurrentUser() user: AuthUser, @Param('id', Uuid) id: string, @Body() dto: CancelAnswerDto) {
    return this.base87.answerCancel(user, id, dto.accept);
  }
}

// ------------------------------------------------------------------ Base87 -> Oxe

const perStore = limiter(60, 60_000);

@Injectable()
export class Base87KeyGuard implements CanActivate {
  constructor(private readonly base87: Base87Service) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const store = await this.base87.authenticate(req.headers.authorization);
    try {
      perStore(store.storeId);
    } catch {
      throw new HttpException({ code: 'MUITAS_CHAMADAS', message: 'Muitas chamadas em um minuto. Espere um pouco e tente de novo.' }, 429);
    }
    req.base87 = store;
    return true;
  }
}
const FromKey = createParamDecorator((_: unknown, ctx: ExecutionContext): Base87Store => ctx.switchToHttp().getRequest().base87);

const CODE_BY_STATUS: Record<number, string> = { 400: 'DADOS_INVALIDOS', 404: 'NAO_ENCONTRADO', 409: 'CONFLITO' };

/** Toda recusa sai como { code, message }, com um texto que o atendente pode usar na conversa. */
@Catch()
export class Base87Errors implements ExceptionFilter {
  private readonly logger = new Logger('Base87');

  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (!(e instanceof HttpException)) {
      this.logger.error(e);
      res.status(500).json({ code: 'ERRO_INTERNO', message: 'O sistema da loja está com problema agora. Tente de novo em alguns minutos.' });
      return;
    }
    const status = e.getStatus();
    const raw = e.getResponse();
    const body = (typeof raw === 'string' ? { message: raw } : raw) as { code?: string; message?: string | string[]; totalCents?: number; itemIndex?: number };
    let message = Array.isArray(body.message) ? body.message.join('; ') : (body.message ?? e.message);
    if (body.code === 'TOTAL_MUDOU' && body.totalCents !== undefined)
      message = `O total do pedido mudou para R$ ${(body.totalCents / 100).toFixed(2).replace('.', ',')}.`;
    res.status(status).json({
      code: body.code ?? CODE_BY_STATUS[status] ?? 'PEDIDO_RECUSADO',
      message,
      ...(body.totalCents !== undefined ? { totalCents: body.totalCents } : {}),
      ...(body.itemIndex !== undefined ? { itemIndex: body.itemIndex } : {}),
    });
  }
}

/** O que a Base87 chama, com a chave criada para uma loja só. */
@Controller('base87')
@UseGuards(Base87KeyGuard)
@UseFilters(Base87Errors)
export class Base87ApiController {
  constructor(private readonly base87: Base87Service) {}

  @Get('loja')
  store(@FromKey() s: Base87Store) {
    return this.base87.store(s);
  }

  @Get('cardapio')
  menu(@FromKey() s: Base87Store) {
    return this.base87.menu(s);
  }

  @Post('pedidos/simular')
  @HttpCode(200)
  simulate(@FromKey() s: Base87Store, @Body() dto: Base87SimulateDto) {
    return this.base87.simulate(s, dto);
  }

  @Post('pedidos')
  place(@FromKey() s: Base87Store, @Headers('idempotency-key') key: string | undefined, @Body() dto: Base87OrderDto) {
    if (!key || !/^[\w.:-]{8,100}$/.test(key))
      throw new BadRequestException('Envie o cabeçalho Idempotency-Key com 8 a 100 caracteres (letras, números, _ - . :), um diferente para cada pedido');
    return this.base87.place(s, key, dto);
  }

  @Get('pedidos')
  byPhone(@FromKey() s: Base87Store, @Query() q: PhoneQueryDto) {
    return this.base87.byPhone(s, q.telefone);
  }

  @Get('pedidos/:id')
  order(@FromKey() s: Base87Store, @Param('id', Uuid) id: string) {
    return this.base87.order(s, id);
  }

  @Post('pedidos/:id/cancelamento')
  @HttpCode(200)
  cancel(@FromKey() s: Base87Store, @Param('id', Uuid) id: string, @Body() dto?: CancelRequestDto) {
    return this.base87.requestCancel(s, id, dto?.motivo);
  }
}

@Module({
  imports: [CatalogModule, OrdersModule],
  controllers: [Base87PanelController, Base87ApiController],
  providers: [Base87Service, Base87KeyGuard],
})
export class Base87Module {}

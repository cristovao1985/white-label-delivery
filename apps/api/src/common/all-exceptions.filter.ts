import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';

// Converte erros do Postgres em respostas HTTP legíveis
const PG_ERRORS: Record<string, [number, string]> = {
  '23505': [409, 'Registro duplicado'],
  '23503': [400, 'Registro relacionado não existe ou ainda está em uso'],
  '23514': [400, 'Valor inválido'],
  '22P02': [400, 'Formato inválido'],
  '42501': [403, 'Acesso negado'],
};

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      // exceção criada só com um texto: as telas leem a mensagem em message
      res.status(exception.getStatus()).json(typeof body === 'string' ? { statusCode: exception.getStatus(), message: body } : body);
      return;
    }
    const pgError = exception as { code?: string; constraint?: string };
    if (pgError?.code && PG_ERRORS[pgError.code]) {
      const [statusCode, message] = PG_ERRORS[pgError.code];
      res.status(statusCode).json({ statusCode, message, constraint: pgError.constraint });
      return;
    }
    this.logger.error(exception);
    res.status(500).json({ statusCode: 500, message: 'Erro interno' });
  }
}

import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/all-exceptions.filter';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  // fotos em base64: a tabela de sabores inteira com fotos cabe aqui
  app.useBodyParser('json', { limit: '25mb' });
  // avisos da 99Food: a assinatura é conferida sobre o corpo cru (req.rawBody)
  app.useBodyParser('text', { type: 'text/*', limit: '2mb' });
  app.setGlobalPrefix('api');
  // Painel: só as origens configuradas. Catálogo público: qualquer origem
  // (cada cliente tem seu subdomínio ou domínio próprio). Sem cookies, então é seguro.
  const panelOrigins = process.env.WEB_ORIGIN?.split(',') ?? true;
  app.enableCors((req: { url?: string }, cb: (err: Error | null, options: { origin: boolean | string[] }) => void) =>
    cb(null, { origin: req.url?.startsWith('/api/public/') ? true : panelOrigins }),
  );
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new AllExceptionsFilter());
  const port = Number(process.env.PORT ?? 3001);
  await app.listen(port);
  console.log(`API rodando em http://localhost:${port}/api`);
}
bootstrap();

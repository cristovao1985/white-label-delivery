import { Global, Injectable, Logger, Module, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** para quem vai a resposta (ex.: quem pediu o cadastro) */
  replyTo?: string;
}

/**
 * Envio de e-mail por SMTP (qualquer provedor: Gmail, Brevo, Amazon SES, Resend…).
 * Sem SMTP_HOST configurado (desenvolvimento), o e-mail não sai: o conteúdo vai para o log da API.
 */
@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger('Mail');
  private readonly transporter: Transporter | null;
  private readonly from: string;

  constructor(config: ConfigService) {
    const host = config.get<string>('SMTP_HOST');
    this.from = config.get<string>('MAIL_FROM') ?? 'Delivery <nao-responda@localhost>';
    this.transporter = host
      ? createTransport({
          host,
          port: Number(config.get('SMTP_PORT') ?? 587),
          secure: config.get('SMTP_SECURE') === 'true', // true para a porta 465
          auth: config.get('SMTP_USER') ? { user: config.get<string>('SMTP_USER'), pass: config.get<string>('SMTP_PASS') } : undefined,
        })
      : null;
  }

  get configured() {
    return !!this.transporter;
  }

  /** Ao subir a API: diz no log se o e-mail vai sair de verdade (o .env só é lido na inicialização). */
  async onModuleInit() {
    if (!this.transporter) {
      this.logger.warn('SMTP não configurado: e-mails vão só para o log (defina SMTP_HOST no .env e reinicie a API)');
      return;
    }
    this.transporter
      .verify()
      .then(() => this.logger.log(`SMTP pronto (${this.from})`))
      .catch((e: Error) => this.logger.error(`SMTP não conectou: ${e.message}`));
  }

  async send(msg: MailMessage) {
    if (!this.transporter) {
      this.logger.warn(`SMTP não configurado. E-mail para ${msg.to} — ${msg.subject}\n${msg.text}`);
      return;
    }
    const info = await this.transporter.sendMail({ from: this.from, ...msg });
    // resposta do servidor SMTP: ajuda a saber se o e-mail foi aceito ou recusado
    const rejected = (info.rejected ?? []).length;
    const line = `E-mail "${msg.subject}" para ${msg.to}: ${rejected ? 'RECUSADO' : 'aceito'} pelo servidor (${info.response ?? 'sem resposta'})`;
    if (rejected) this.logger.error(line);
    else this.logger.log(line);
  }
}

@Global()
@Module({ providers: [MailService], exports: [MailService] })
export class MailModule {}

import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/**
 * Envio de e-mail por SMTP (qualquer provedor: Gmail, Brevo, Amazon SES, Resend…).
 * Sem SMTP_HOST configurado (desenvolvimento), o e-mail não sai: o conteúdo vai para o log da API.
 */
@Injectable()
export class MailService {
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

  async send(msg: MailMessage) {
    if (!this.transporter) {
      this.logger.warn(`SMTP não configurado. E-mail para ${msg.to} — ${msg.subject}\n${msg.text}`);
      return;
    }
    await this.transporter.sendMail({ from: this.from, ...msg });
  }
}

@Global()
@Module({ providers: [MailService], exports: [MailService] })
export class MailModule {}

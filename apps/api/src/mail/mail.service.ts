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
  private readonly server: string | null;

  constructor(config: ConfigService) {
    const host = config.get<string>('SMTP_HOST');
    this.from = config.get<string>('MAIL_FROM') ?? 'Delivery <nao-responda@localhost>';
    const port = Number(config.get('SMTP_PORT') ?? 587);
    this.server = host ? `${host}:${port}` : null;
    this.transporter = host
      ? createTransport({
          host,
          port,
          // nome com que a API se apresenta: sem ele vai "[127.0.0.1]", que filtros de spam podem barrar depois de aceitar
          name: config.get<string>('SMTP_NAME')?.trim() || host,
          // a porta 465 é sempre com SSL: sem isso a conexão fica parada até cair
          secure: port === 465 || config.get('SMTP_SECURE') === 'true',
          // servidor bloqueado ou fora do ar: desiste logo, em vez de prender a tela por minutos
          connectionTimeout: 15_000,
          greetingTimeout: 15_000,
          socketTimeout: 30_000,
          auth: config.get('SMTP_USER') ? { user: config.get<string>('SMTP_USER'), pass: config.get<string>('SMTP_PASS') } : undefined,
        })
      : null;
  }

  get configured() {
    return !!this.transporter;
  }

  /**
   * E-mail de teste pedido pelo super admin: devolve o que o servidor respondeu, em vez de deixar só no log.
   * A senha do SMTP nunca vai na resposta.
   */
  async test(to: string): Promise<{ ok: boolean; to: string; from: string; server: string | null; answer: string }> {
    const base = { to, from: this.from, server: this.server };
    if (!this.transporter) return { ...base, ok: false, answer: 'SMTP_HOST não está preenchido na API: nenhum e-mail sai.' };
    try {
      const info = await this.transporter.sendMail({ from: this.from, to, subject: 'Teste de e-mail da Oxe Delivery', text: `Se você recebeu esta mensagem, a API consegue enviar e-mails.\nEnviado em ${new Date().toISOString()}.` });
      return { ...base, ok: !(info.rejected ?? []).length, answer: String(info.response ?? 'sem resposta').slice(0, 300) };
    } catch (e) {
      this.logger.error(`E-mail de teste para ${to} falhou: ${(e as Error).message}`);
      return { ...base, ok: false, answer: (e as Error).message.slice(0, 300) };
    }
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

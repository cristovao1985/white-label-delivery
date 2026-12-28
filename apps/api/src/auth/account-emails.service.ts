import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseService } from '../db/database.service';
import { MailService } from '../mail/mail.service';
import { renderEmail, type EmailBrand } from '../mail/templates';

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** Link de "esqueci minha senha". */
export const RESET_MINUTES = 60;
/** Link de "criar minha senha" no e-mail de boas-vindas. */
export const WELCOME_MINUTES = 72 * 60;

interface TenantInfo {
  id: string;
  slug: string;
}
interface UserInfo {
  id: string;
  name: string;
  email: string;
}

/** E-mails da conta (redefinição de senha, boas-vindas) e os links de uso único para criar senha. */
@Injectable()
export class AccountEmailsService {
  private readonly logger = new Logger('AccountEmails');

  constructor(
    private readonly database: DatabaseService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  get mailConfigured() {
    return this.mail.configured;
  }

  private get appUrl() {
    return (this.config.get<string>('APP_URL') ?? this.config.get<string>('WEB_ORIGIN')?.split(',')[0] ?? 'http://localhost:3000').replace(/\/$/, '');
  }

  private get platform(): EmailBrand {
    return {
      name: this.config.get<string>('PLATFORM_NAME')?.trim() || 'Oxe Delivery',
      // aceita com ou sem # (o # pode virar comentário no painel de variáveis e chegar vazio)
      color: /^#?[0-9a-f]{6}$/i.test(this.config.get<string>('PLATFORM_COLOR')?.trim() ?? '')
        ? `#${this.config.get<string>('PLATFORM_COLOR')!.trim().replace(/^#/, '')}`
        : '#FFCC00',
      logoText: this.config.get<string>('PLATFORM_LOGO_TEXT')?.trim() || 'Oxe!',
    };
  }

  private async tenantBrand(tenantId: string, fallback: string): Promise<EmailBrand> {
    const b = await this.database.withTenant({ tenantId }, (trx) =>
      trx.selectFrom('tenantBranding').select(['displayName', 'logoUrl', 'primaryColor']).where('tenantId', '=', tenantId).executeTakeFirst(),
    );
    return { name: b?.displayName ?? fallback, color: b?.primaryColor ?? this.platform.color, logoUrl: b?.logoUrl };
  }

  /** Cria um link de uso único para definir a senha (invalida os anteriores do mesmo usuário). */
  async createPasswordLink(tenantId: string, userId: string, minutes: number) {
    const token = randomBytes(32).toString('base64url');
    await this.database.db.deleteFrom('passwordResetTokens').where('userId', '=', userId).where('usedAt', 'is', null).execute();
    await this.database.db
      .insertInto('passwordResetTokens')
      .values({ tenantId, userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + minutes * 60_000) })
      .execute();
    return `${this.appUrl}/redefinir-senha?token=${token}`;
  }

  /** "Esqueci minha senha": link de 1 hora, com a marca do cliente. */
  async sendPasswordReset(tenant: TenantInfo, user: UserInfo) {
    const link = await this.createPasswordLink(tenant.id, user.id, RESET_MINUTES);
    const brand = await this.tenantBrand(tenant.id, tenant.slug);
    const first = user.name.split(' ')[0];
    const { html, text } = renderEmail({
      brand,
      preheader: `Crie uma nova senha para o painel de ${brand.name}. O link vale por 1 hora.`,
      title: 'Redefinir sua senha',
      paragraphs: [`Olá, ${first}!`, `Recebemos um pedido para redefinir a senha do painel de ${brand.name}. Clique no botão para criar uma nova senha.`],
      button: { label: 'Criar nova senha', url: link },
      details: [
        { label: 'Negócio', value: brand.name },
        { label: 'E-mail de acesso', value: user.email },
      ],
      note: 'O link vale por 1 hora e só pode ser usado uma vez. Se não foi você que pediu, ignore este e-mail: sua senha continua a mesma.',
      footer: `Enviado por ${this.platform.name} para ${user.email}.`,
    });
    await this.safeSend({ to: user.email, subject: `Redefinir sua senha · ${brand.name}`, html, text });
  }

  /** Conta criada pela plataforma: boas-vindas com link de 3 dias para criar a senha. */
  async sendWelcome(tenant: TenantInfo & { name: string }, user: UserInfo) {
    const link = await this.createPasswordLink(tenant.id, user.id, WELCOME_MINUTES);
    const p = this.platform;
    const first = user.name.split(' ')[0];
    const { html, text } = renderEmail({
      brand: p,
      preheader: `A conta de ${tenant.name} está pronta. Crie sua senha e comece a configurar.`,
      title: `Sua conta está pronta, ${first}!`,
      paragraphs: [
        `Criamos o acesso de ${tenant.name} na ${p.name}. Agora é só criar sua senha para entrar no painel.`,
        'No primeiro acesso, cadastre sua loja (endereço, horários e bairros de entrega), monte o cardápio e personalize a identidade visual com seu logo e suas cores.',
      ],
      button: { label: 'Criar minha senha', url: link },
      details: [
        { label: 'E-mail de acesso', value: user.email },
        { label: 'Painel', value: `${this.appUrl}/entrar` },
      ],
      note: 'O link para criar a senha vale por 3 dias. Depois disso, use "Esqueci minha senha" na tela de login. Qualquer dúvida, responda à nossa equipe pelo WhatsApp.',
      footer: `Enviado por ${p.name} para ${user.email}.`,
    });
    return this.safeSend({ to: user.email, subject: `Bem-vindo à ${p.name} · ${tenant.name}`, html, text });
  }

  /**
   * Novo pedido de cadastro: avisa a plataforma. Vai para SIGNUP_NOTIFY_EMAIL (um ou mais, com vírgula) ou,
   * sem ele, para os administradores ativos. Responder o e-mail fala direto com o interessado.
   */
  async sendSignupNotice(r: { businessName: string; contactName: string; email: string; phone: string; city: string; state: string; segment: string; storesCount: number; message: string | null; menuUrl: string | null }) {
    const fixed = (this.config.get<string>('SIGNUP_NOTIFY_EMAIL') ?? '').split(/[,;\s]+/).filter((e) => e.includes('@'));
    const to = fixed.length ? fixed : (await this.database.db.selectFrom('platformAdmins').select('email').where('isActive', '=', true).execute()).map((a) => a.email).filter((e) => !e.endsWith('.test'));
    if (!to.length) {
      this.logger.warn('Nova solicitação sem ninguém para avisar: defina SIGNUP_NOTIFY_EMAIL');
      return false;
    }
    const p = this.platform;
    const { html, text } = renderEmail({
      brand: p,
      preheader: `${r.contactName}, de ${r.city}/${r.state}, quer usar a ${p.name}.`,
      title: `Nova solicitação: ${r.businessName}`,
      paragraphs: [`${r.contactName} pediu para usar a ${p.name}. Quanto antes você chamar, melhor.`],
      details: [
        { label: 'Negócio', value: r.businessName },
        { label: 'Segmento', value: `${r.segment}, ${r.storesCount} loja(s)` },
        { label: 'Cidade', value: `${r.city}/${r.state}` },
        { label: 'Contato', value: r.contactName },
        { label: 'WhatsApp', value: r.phone },
        { label: 'E-mail', value: r.email },
        ...(r.menuUrl ? [{ label: 'Cardápio atual', value: r.menuUrl }] : []),
        ...(r.message ? [{ label: 'Mensagem', value: r.message }] : []),
      ],
      button: { label: 'Abrir na plataforma', url: `${this.appUrl}/plataforma` },
      note: 'Responder este e-mail fala direto com quem pediu o cadastro.',
      footer: `Enviado por ${p.name} para a equipe da plataforma.`,
    });
    return this.safeSend({ to: to.join(', '), replyTo: r.email, subject: `Nova solicitação: ${r.businessName} (${r.city}/${r.state})`, html, text });
  }

  /**
   * Confirmação para quem pediu o cadastro. O endereço ainda não foi verificado (pode ser de outra pessoa):
   * só dados curtos do pedido, sem a mensagem nem links digitados.
   */
  async sendSignupReceived(r: { businessName: string; contactName: string; email: string; phone: string; city: string; state: string }) {
    const p = this.platform;
    const { html, text } = renderEmail({
      brand: p,
      preheader: `Nossa equipe vai falar com você para criar a conta de ${r.businessName}.`,
      title: 'Recebemos sua solicitação!',
      paragraphs: [
        `Olá, ${r.contactName.split(' ')[0]}!`,
        `Obrigado pelo interesse na ${p.name}. Nossa equipe vai entrar em contato com você para criar a conta de ${r.businessName} e ajudar a montar o cardápio.`,
        'Quando a conta estiver pronta, você recebe outro e-mail com o link para criar sua senha.',
      ],
      details: [
        { label: 'Negócio', value: r.businessName },
        { label: 'Cidade', value: `${r.city}/${r.state}` },
        { label: 'WhatsApp', value: r.phone },
      ],
      note: 'Se o WhatsApp acima estiver errado, envie a solicitação de novo pelo site, com este mesmo e-mail: os dados são atualizados. Se não foi você que pediu, ignore esta mensagem.',
      footer: `Enviado por ${p.name} para ${r.email}. Este endereço não recebe respostas.`,
    });
    return this.safeSend({ to: r.email, subject: `Recebemos sua solicitação · ${p.name}`, html, text });
  }

  /** Falha de envio não derruba a operação: fica no log e devolve false. */
  private async safeSend(msg: { to: string; subject: string; html: string; text: string; replyTo?: string }) {
    try {
      await this.mail.send(msg);
      return this.mail.configured;
    } catch (e) {
      this.logger.error(`Falha ao enviar "${msg.subject}" para ${msg.to}: ${(e as Error).message}`);
      return false;
    }
  }
}

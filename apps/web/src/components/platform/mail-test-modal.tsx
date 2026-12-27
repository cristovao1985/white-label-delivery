'use client';

import { useState } from 'react';
import { Alert, Button, Modal } from '@/components/ui';
import { platformApi } from '@/lib/platform';

interface Result {
  ok: boolean;
  to: string;
  from: string;
  server: string | null;
  answer: string;
}

/** O que fazer, conforme o erro que o servidor de e-mail devolveu. */
function advice(answer: string) {
  if (/SMTP_HOST/.test(answer)) return 'Preencha SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS e MAIL_FROM nas variáveis da API e publique a API de novo.';
  if (/auth|535|534|credential|login/i.test(answer)) return 'O servidor recusou o usuário ou a senha. Confira SMTP_USER e SMTP_PASS (senha com # precisa ficar entre aspas).';
  if (/timeout|timed out|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|greeting/i.test(answer)) return 'A API não conseguiu falar com o servidor de e-mail. A hospedagem pode bloquear essa porta: troque SMTP_PORT entre 587 e 465, ou use um serviço de envio (Brevo, Resend, Amazon SES).';
  if (/ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(answer)) return 'O endereço em SMTP_HOST não existe ou está escrito errado.';
  if (/certificate|altnames|self.signed|SSL|TLS/i.test(answer)) return 'O certificado do servidor não combina com o endereço de SMTP_HOST. Use o endereço que a hospedagem do e-mail indica.';
  if (/55\d|sender|relay|policy|spam/i.test(answer)) return 'O servidor recusou a mensagem. O endereço de MAIL_FROM precisa ser o mesmo da conta de SMTP_USER.';
  return 'Mande esta resposta para quem cuida do e-mail.';
}

/** Testa o envio de e-mails (senha, boas-vindas, avisos) e mostra a resposta do servidor. */
export function MailTestModal({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');

  async function run() {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      setResult(await platformApi<Result>('/platform/mail-test', { method: 'POST' }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Testar envio de e-mail"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Fechar
          </Button>
          <Button disabled={busy} onClick={run}>
            {busy ? 'Enviando…' : result ? 'Testar de novo' : 'Enviar teste para mim'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        <p className="text-zinc-700">Redefinir senha, boas-vindas e aviso de cadastro saem todos por este mesmo envio. O teste vai para o seu e-mail de acesso.</p>
        {result && (
          <>
            <Alert kind={result.ok ? 'success' : 'error'}>
              {result.ok ? `O servidor aceitou o e-mail para ${result.to}. Se não aparecer em alguns minutos, olhe o spam e a aba Promoções.` : `O e-mail não saiu. ${advice(result.answer)}`}
            </Alert>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-zinc-700">
              <dt className="text-zinc-600">Servidor</dt>
              <dd className="break-all">{result.server ?? 'não configurado'}</dd>
              <dt className="text-zinc-600">Remetente</dt>
              <dd className="break-all">{result.from}</dd>
              <dt className="text-zinc-600">Resposta</dt>
              <dd className="break-words">{result.answer}</dd>
            </dl>
          </>
        )}
        <Alert>{error}</Alert>
      </div>
    </Modal>
  );
}

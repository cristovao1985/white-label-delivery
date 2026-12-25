'use client';

import QRCode from 'qrcode';
import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Badge, Button, Field, Input, Modal, PasswordInput } from '@/components/ui';
import { platformApi, platformAuth } from '@/lib/platform';

interface State {
  enabled: boolean;
  since: string | null;
  recoveryLeft: number;
}
type Step = 'home' | 'password' | 'qr' | 'codes' | 'renew' | 'disable';

const TITLE: Record<Step, string> = {
  home: 'Segurança do acesso',
  password: 'Vincular aplicativo autenticador',
  qr: 'Leia o QR code',
  codes: 'Guarde os códigos de recuperação',
  renew: 'Gerar novos códigos de recuperação',
  disable: 'Desvincular aplicativo',
};
const ACTION = { password: 'Continuar', qr: 'Ativar', renew: 'Gerar códigos', disable: 'Desvincular' };

/** Verificação em duas etapas do super admin: vincular o celular, trocar os códigos de recuperação e desvincular. */
export function TwoFactorModal({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<State | null>(null);
  const [step, setStep] = useState<Step>('home');
  const [value, setValue] = useState('');
  const [qr, setQr] = useState<{ image: string; key: string } | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => platformApi<State>('/platform/auth/two-factor').then(setState, (e: Error) => setError(e.message));
  useEffect(() => {
    void load();
  }, []);

  function go(next: Step) {
    setStep(next);
    setValue('');
    setError('');
    setNote('');
    if (next !== 'qr') setQr(null);
    if (next !== 'codes') setCodes([]);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!value || busy) return;
    setBusy(true);
    setError('');
    const post = <T,>(path: string, json: object) => platformApi<T>(`/platform/auth/two-factor/${path}`, { method: 'POST', json });
    try {
      if (step === 'password') {
        const r = await post<{ url: string; key: string }>('start', { password: value });
        const image = await QRCode.toDataURL(r.url, { errorCorrectionLevel: 'M', margin: 1, width: 400 });
        go('qr');
        setQr({ image, key: r.key });
      } else if (step === 'disable') {
        await post('disable', { code: value });
        await load();
        go('home');
        setNote('Aplicativo desvinculado. O login voltou a pedir só a senha.');
      } else {
        const r = await post<{ codes: string[]; accessToken?: string }>(step === 'qr' ? 'enable' : 'recovery-codes', { code: value });
        // as sessões que entraram só com a senha caíram; esta continua com a nova
        if (r.accessToken) platformAuth.set(r.accessToken);
        go('codes');
        setCodes(r.codes);
        await load();
      }
    } catch (err) {
      setError((err as Error).message);
      setValue('');
    } finally {
      setBusy(false);
    }
  }

  return (
    // os códigos só aparecem uma vez: Esc e clique fora não fecham
    <Modal title={TITLE[step]} onClose={onClose} closable={step !== 'codes'}>
      {step === 'home' ? (
        <div className="flex flex-col gap-4 text-sm">
          {error && <Alert>{error}</Alert>}
          {note && <Alert kind="success">{note}</Alert>}
          {!state ? (
            !error && <p className="text-zinc-500">Carregando…</p>
          ) : (
            <>
              <p className="flex items-center gap-2 font-medium">
                Código no celular {state.enabled ? <Badge tone="emerald">Ativo</Badge> : <Badge>Desligado</Badge>}
              </p>
              {state.enabled ? (
                <>
                  <p>Depois da senha, o login pede o código de 6 dígitos do aplicativo.</p>
                  <p className={state.recoveryLeft <= 2 ? 'text-amber-700' : 'text-zinc-500'}>
                    {state.recoveryLeft === 1 ? 'Resta 1 código' : `Restam ${state.recoveryLeft} códigos`} de recuperação, para quando estiver sem o celular.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="ghost" onClick={() => go('renew')}>
                      Gerar novos códigos
                    </Button>
                    <Button variant="ghost" onClick={() => go('disable')}>
                      Desvincular ou trocar de celular
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <p>Peça um código do celular além da senha. Quem tiver só a senha não entra. Funciona com Google Authenticator, Microsoft Authenticator e parecidos.</p>
                  <Button onClick={() => go('password')}>Vincular aplicativo</Button>
                </>
              )}
            </>
          )}
        </div>
      ) : step === 'codes' ? (
        <div className="flex flex-col gap-4 text-sm">
          <p>
            Se perder o celular, um destes códigos entra no lugar do código do aplicativo. Cada um vale uma vez, e <strong>eles não aparecem de novo</strong>.
          </p>
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-center font-mono text-base select-all">
            {codes.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
          {note && <p role="status">{note}</p>}
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() =>
                navigator.clipboard.writeText(codes.join('\n')).then(
                  () => setNote('Códigos copiados.'),
                  () => setNote('Não foi possível copiar. Anote os códigos.'),
                )
              }
            >
              Copiar
            </Button>
            <Button onClick={() => go('home')}>Já guardei</Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4 text-sm">
          {step === 'qr' && qr && (
            <>
              <p>
                No aplicativo autenticador, toque em <strong>+</strong> e em <strong>Ler QR code</strong>. Depois digite o código que aparecer.
              </p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr.image} alt="QR code para o aplicativo autenticador" className="mx-auto size-48 rounded-lg border border-zinc-200 bg-white p-2" />
              <p className="text-center text-xs text-zinc-500">
                Não consegue ler? Digite esta chave no aplicativo:
                <span className="mt-1 block font-mono text-zinc-900 select-all">{qr.key.match(/.{1,4}/g)?.join(' ')}</span>
              </p>
            </>
          )}
          {step === 'disable' && <Alert kind="info">O login volta a pedir só a senha até você vincular de novo.</Alert>}
          {step === 'renew' && <p>Os códigos antigos deixam de funcionar.</p>}
          <Field label={step === 'password' ? 'Confirme a sua senha' : step === 'qr' ? 'Código de 6 dígitos' : 'Código do aplicativo ou de recuperação'}>
            {step === 'password' ? (
              <PasswordInput autoFocus required value={value} onChange={(e) => setValue(e.target.value)} autoComplete="current-password" />
            ) : (
              <Input key={step} autoFocus required value={value} onChange={(e) => setValue(e.target.value)} autoComplete="one-time-code" inputMode={step === 'qr' ? 'numeric' : undefined} maxLength={20} />
            )}
          </Field>
          {error && <Alert>{error}</Alert>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => go('home')}>
              Cancelar
            </Button>
            <Button disabled={!value || busy}>{busy ? 'Conferindo…' : ACTION[step]}</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

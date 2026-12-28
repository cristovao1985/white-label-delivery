'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Field, Modal, PasswordInput } from '@/components/ui';
import { api, auth } from '@/lib/api';
import { LOGIN_PATH } from '@/lib/pwa';

const noop = () => {};

/**
 * Trocar a própria senha no painel.
 * forced: primeiro acesso com a senha definida pela plataforma (não dá para fechar sem trocar).
 */
export function ChangePasswordModal({ onClose = noop, forced = false }: { onClose?: () => void; forced?: boolean }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const router = useRouter();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (form.newPassword !== form.confirm) return setError('As senhas novas não são iguais');
    setSaving(true);
    try {
      const res = await api<{ accessToken?: string }>('/auth/change-password', { method: 'POST', json: { currentPassword: form.currentPassword, newPassword: form.newPassword } });
      // token novo, já sem a trava de primeiro acesso (no modo forçado, o painel libera sozinho)
      if (res.accessToken) auth.set(res.accessToken);
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={forced ? 'Crie sua senha' : 'Alterar senha'}
      onClose={forced ? noop : onClose}
      closable={!forced}
      footer={
        done ? (
          <Button onClick={onClose}>Fechar</Button>
        ) : (
          <>
            {forced ? (
              <Button
                variant="ghost"
                onClick={() => {
                  auth.clear();
                  // site do garçom: a entrada é a própria página
                  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                  if (window.location.pathname.startsWith('/garcom')) window.location.href = '/garcom';
                  else router.replace(LOGIN_PATH);
                }}
              >
                Sair
              </Button>
            ) : (
              <Button variant="ghost" onClick={onClose}>
                Cancelar
              </Button>
            )}
            <Button type="submit" form="change-password" disabled={saving}>
              {saving ? 'Salvando…' : 'Salvar nova senha'}
            </Button>
          </>
        )
      }
    >
      {done ? (
        <Alert kind="success">Senha alterada. Use a nova senha no próximo login.</Alert>
      ) : (
        <form id="change-password" onSubmit={submit} className="flex flex-col gap-4">
          {forced && (
            <Alert kind="info">Bem-vindo! Você entrou com a senha de primeiro acesso. Para continuar, crie uma senha só sua.</Alert>
          )}
          <Field label={forced ? 'Senha de primeiro acesso' : 'Senha atual'}>
            <PasswordInput required value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} autoComplete="current-password" autoFocus />
          </Field>
          <Field label="Nova senha" hint="Pelo menos 8 caracteres">
            <PasswordInput required minLength={8} value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} autoComplete="new-password" />
          </Field>
          <Field label="Repita a nova senha">
            <PasswordInput required minLength={8} value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} autoComplete="new-password" />
          </Field>
          {error && <Alert>{error}</Alert>}
        </form>
      )}
    </Modal>
  );
}

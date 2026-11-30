'use client';

import { useState, type FormEvent } from 'react';
import { Alert, Button, Field, Input, Modal } from '@/components/ui';
import { api } from '@/lib/api';

/** Trocar a própria senha no painel (ex.: depois de entrar com a senha provisória). */
export function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (form.newPassword !== form.confirm) return setError('As senhas novas não são iguais');
    setSaving(true);
    try {
      await api('/auth/change-password', { method: 'POST', json: { currentPassword: form.currentPassword, newPassword: form.newPassword } });
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title="Alterar senha"
      onClose={onClose}
      footer={
        done ? (
          <Button onClick={onClose}>Fechar</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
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
          <Field label="Senha atual">
            <Input required type="password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} autoComplete="current-password" autoFocus />
          </Field>
          <Field label="Nova senha" hint="Pelo menos 8 caracteres">
            <Input required type="password" minLength={8} value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} autoComplete="new-password" />
          </Field>
          <Field label="Repita a nova senha">
            <Input required type="password" minLength={8} value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} autoComplete="new-password" />
          </Field>
          {error && <Alert>{error}</Alert>}
        </form>
      )}
    </Modal>
  );
}

'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Gift } from 'lucide-react';
import { Alert, Button, Card, Checkbox, Field, Input } from '@/components/ui';
import { api, centsToInput, formatBRL, parseBRL } from '@/lib/api';
import { useStoreScope } from '@/lib/permissions';

interface LoyaltyData {
  program: { isActive: boolean; ordersRequired: number; rewardCents: number; minOrderCents: number; startsAt: string } | null;
  rewardsUsed: number;
  discountCents: number;
}

/** Cartão fidelidade da marca: liga/desliga e regras (vale em todas as lojas). */
export function LoyaltySettings() {
  const [data, setData] = useState<LoyaltyData | null>(null);
  const [form, setForm] = useState({ isActive: true, ordersRequired: '10', reward: '', minOrder: '' });
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [saving, setSaving] = useState(false);
  // vale para todas as lojas: quem cuida só de algumas só vê
  const readOnly = !!useStoreScope();

  function fill(d: LoyaltyData) {
    setData(d);
    if (d.program)
      setForm({
        isActive: d.program.isActive,
        ordersRequired: String(d.program.ordersRequired),
        reward: centsToInput(d.program.rewardCents),
        minOrder: d.program.minOrderCents ? centsToInput(d.program.minOrderCents) : '',
      });
  }

  useEffect(() => {
    let alive = true;
    api<LoyaltyData>('/loyalty')
      .then((d) => alive && fill(d))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSaved('');
    const rewardCents = parseBRL(form.reward);
    if (!rewardCents || rewardCents < 100) return setError('Informe o valor do prêmio (a partir de R$ 1,00)');
    setSaving(true);
    try {
      const d = await api<LoyaltyData>('/loyalty', {
        method: 'PUT',
        json: { isActive: form.isActive, ordersRequired: Number(form.ordersRequired), rewardCents, minOrderCents: parseBRL(form.minOrder) || 0 },
      });
      fill(d);
      setEditing(false);
      setSaved(form.isActive ? 'Cartão fidelidade ativo: o cliente já vê no cardápio.' : 'Cartão fidelidade desligado.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  if (!data) return error ? <Alert>{error}</Alert> : null;
  const p = data.program;
  const showForm = editing || (!p && !readOnly);

  return (
    <Card>
      <div className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap items-start gap-3">
          <Gift aria-hidden strokeWidth={1.75} className="mt-0.5 h-5 w-5 shrink-0 text-zinc-700" />
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-zinc-900">Cartão de selos</h2>
            {p?.isActive ? (
              <p className="text-zinc-600">
                A cada <strong>{p.ordersRequired} pedidos</strong>
                {p.minOrderCents ? ` acima de ${formatBRL(p.minOrderCents)}` : ''}, o cliente ganha <strong>{formatBRL(p.rewardCents)}</strong> de desconto.{' '}
                {data.rewardsUsed > 0 && (
                  <span className="text-zinc-500">
                    {data.rewardsUsed} prêmio(s) usados · {formatBRL(data.discountCents)} em descontos.
                  </span>
                )}
              </p>
            ) : (
              <p className="text-zinc-600">
                {p ? 'Desligado. ' : ''}O cliente junta um selo por pedido e, ao completar, ganha desconto. Vale em todas as lojas. É um ou outro: ligar os
                selos desliga o programa de pontos.
              </p>
            )}
          </div>
          {p && !editing && !readOnly && (
            <Button variant="ghost" onClick={() => setEditing(true)}>
              {p.isActive ? 'Alterar' : 'Ligar'}
            </Button>
          )}
          {readOnly && p && <span className="text-xs text-zinc-500">Só quem acessa todas as lojas altera</span>}
        </div>

        {showForm && (
          <form onSubmit={save} className="flex flex-col gap-3 border-t border-zinc-100 pt-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Pedidos para ganhar" hint="Pedidos concluídos, contados pelo telefone">
                <Input type="number" min={2} max={50} required value={form.ordersRequired} onChange={(e) => setForm((f) => ({ ...f, ordersRequired: e.target.value }))} />
              </Field>
              <Field label="Prêmio (R$ de desconto)" hint="Usado em um próximo pedido">
                <Input inputMode="decimal" required placeholder="20,00" value={form.reward} onChange={(e) => setForm((f) => ({ ...f, reward: e.target.value }))} />
              </Field>
              <Field label="Pedido mínimo para contar (R$)" hint="Opcional: evita contar pedido pequeno">
                <Input inputMode="decimal" placeholder="0,00" value={form.minOrder} onChange={(e) => setForm((f) => ({ ...f, minOrder: e.target.value }))} />
              </Field>
            </div>
            {p && <Checkbox label="Cartão fidelidade ativo" checked={form.isActive} onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))} />}
            <p className="text-xs text-zinc-500">
              Contam os pedidos feitos a partir de {p ? new Date(p.startsAt).toLocaleDateString('pt-BR') : 'hoje'}. O prêmio não se soma a cupom.
            </p>
            <div className="flex gap-2">
              <Button disabled={saving}>{saving ? 'Salvando…' : p ? 'Salvar' : 'Ativar cartão fidelidade'}</Button>
              {editing && (
                <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                  Cancelar
                </Button>
              )}
            </div>
          </form>
        )}
        <Alert>{error}</Alert>
        <Alert kind="success">{saved}</Alert>
      </div>
    </Card>
  );
}

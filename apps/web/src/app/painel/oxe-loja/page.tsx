'use client';

import { ChefHat, CircleCheck, ClipboardList, Lock, MonitorSmartphone, Tv, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ChannelIcon } from '@/components/orders/channel-icon';
import { Alert } from '@/components/ui';
import { api, auth, type StoreSummary } from '@/lib/api';
import { OXE_STORE, PLUGIN_PATH } from '@/lib/oxe-store';
import { can, useStoreScope, type Permission } from '@/lib/permissions';

interface Item {
  id: string;
  icon: ReactNode;
  title: string;
  text: string;
  /** liberado nesta loja? (sem isto: liberado para todas) */
  on?: (s: StoreSummary) => boolean | undefined;
  href: (s: StoreSummary | undefined) => string;
  action: string;
  perm: Permission;
}
const box = (Icon: LucideIcon) => (
  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-800 text-white">
    <Icon aria-hidden strokeWidth={1.75} className="h-6 w-6" />
  </span>
);
const integrations = (s: StoreSummary | undefined) => (s ? `/painel/lojas/${s.id}?aba=integracoes` : '/painel');

const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: 'Recursos da loja',
    items: [
      { id: 'whatsapp', icon: <ChannelIcon channel="whatsapp" size="lg" />, title: 'Plugin do WhatsApp', text: 'Conversas do WhatsApp Web e pedidos na mesma janela, com um robô que responde e monta o pedido.', href: () => PLUGIN_PATH, action: 'Baixar e instalar', perm: 'orders.view' },
      { id: 'totem', icon: box(MonitorSmartphone), title: 'Totem de autoatendimento', text: 'O cliente faz o pedido sozinho em um tablet ou tela no balcão.', on: (s) => s.modules?.totem, href: () => '/painel/telas', action: 'Conectar telas', perm: 'menu' },
      { id: 'tv', icon: box(Tv), title: 'Oxe TV', text: 'A TV do salão passa produtos do cardápio, as suas artes e os pedidos prontos.', on: (s) => s.modules?.tv, href: () => '/painel/tv', action: 'Montar programação', perm: 'menu' },
      { id: 'kds', icon: box(ChefHat), title: 'Monitor da cozinha', text: 'Os pedidos aparecem em uma TV ou tablet na cozinha, sem papel.', on: (s) => s.modules?.kds, href: () => '/painel/cozinha', action: 'Abrir', perm: 'orders.view' },
      { id: 'paperTab', icon: box(ClipboardList), title: 'Comanda para marcar à mão', text: 'Imprima comandas para marcar à caneta e lance o pedido lendo com a câmera.', on: (s) => s.modules?.paperTab, href: () => '/painel/comanda-papel?tipo=mao', action: 'Abrir', perm: 'orders.manage' },
    ],
  },
  {
    title: 'Plataformas de delivery',
    items: [
      { id: 'ifood', icon: <ChannelIcon channel="ifood" size="lg" />, title: 'iFood', text: 'Os pedidos do iFood entram direto no seu quadro.', on: (s) => s.platforms?.ifood, href: integrations, action: 'Configurar', perm: 'stores' },
      { id: 'ninetyNine', icon: <ChannelIcon channel="ninety_nine_food" size="lg" />, title: '99Food', text: 'Os pedidos da 99Food entram direto no seu quadro.', on: (s) => s.platforms?.ninetyNine, href: integrations, action: 'Configurar', perm: 'stores' },
      { id: 'quero', icon: <ChannelIcon channel="quero" size="lg" />, title: 'Quero Delivery', text: 'Os pedidos da Quero entram direto no seu quadro.', on: (s) => s.platforms?.quero, href: integrations, action: 'Configurar', perm: 'stores' },
    ],
  },
];

/** Vitrine do que a loja já tem liberado e do que pode contratar. Quem libera é o administrador da plataforma. */
export default function OxeStorePage() {
  const [stores, setStores] = useState<StoreSummary[] | null>(null);
  const [error, setError] = useState('');
  const role = useSyncExternalStore(auth.subscribe, () => auth.role, () => null);
  const restricted = !!useStoreScope();
  useEffect(() => {
    let alive = true;
    api<StoreSummary[]>('/stores')
      .then((l) => alive && setStores(l.filter((s) => s.isActive)))
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div className="flex max-w-5xl flex-col gap-8">
      <header>
        <h1 className="text-2xl font-semibold">{OXE_STORE}</h1>
        <p className="mt-1 text-zinc-600">O que já está liberado para a sua loja e o que dá para contratar com o nosso suporte.</p>
      </header>
      <Alert>{error}</Alert>
      {GROUPS.map((g) => (
        <section key={g.title} className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">{g.title}</h2>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {g.items.map((i) => {
              const having = (stores ?? []).filter((s) => i.on?.(s));
              const free = !i.on || having.length > 0;
              return (
                <li key={i.id} className="flex flex-col gap-3 rounded-2xl bg-white p-5 ring-1 ring-zinc-200">
                  <div className="flex items-center gap-3">
                    {i.icon}
                    <h3 className="min-w-0 flex-1 font-semibold">{i.title}</h3>
                  </div>
                  <p className="flex-1 text-sm text-zinc-600">{i.text}</p>
                  {i.on && !stores ? (
                    <span className="h-10" />
                  ) : !free ? (
                    <p className="flex min-h-10 items-center gap-2 text-sm text-zinc-500">
                      <Lock aria-hidden strokeWidth={1.75} className="h-4 w-4 shrink-0" />
                      Fale com o nosso suporte para contratar
                    </p>
                  ) : (
                    <div className="flex min-h-10 flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-sm font-medium text-emerald-700">
                        <CircleCheck aria-hidden strokeWidth={2} className="h-4 w-4 shrink-0" />
                        {/* com mais de uma loja, diz quais já têm */}
                        {i.on && stores && having.length < stores.length ? `Liberado em ${having.map((s) => s.name).join(', ')}` : 'Liberado'}
                      </span>
                      {can(role, i.perm, restricted) && (
                        <Link href={i.href(having[0])} className="inline-flex h-10 items-center rounded-xl bg-brand px-4 text-sm font-semibold text-brand-contrast hover:brightness-95">
                          {i.action}
                        </Link>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

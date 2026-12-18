'use client';

import Link from 'next/link';
import { Download } from 'lucide-react';
import { PLUGIN_URL } from '@/lib/whats-embed';

const STEPS: { title: string; text: string }[] = [
  { title: 'Instale o plugin', text: 'Em um computador com Chrome ou Edge. No celular não funciona.' },
  { title: 'Conecte o WhatsApp da loja', text: 'Abra o WhatsApp Web e leia o QR Code com o celular da loja. Se ele já estava aberto, recarregue a página.' },
  { title: 'Abra a Oxe', text: 'Toque no botão Oxe, na borda direita do WhatsApp Web, e entre com o mesmo login deste painel.' },
  { title: 'Teste o robô com calma', text: 'Na coluna dos pedidos, toque em Configurar e deixe o robô em Só conversas de teste até ele responder do jeito da loja.' },
];

export default function WhatsPluginPage() {
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold">WhatsApp</h1>
        <p className="mt-1 text-zinc-600">Conversas do WhatsApp Web e pedidos da loja na mesma janela, com um robô que pode atender por você.</p>
      </header>

      {PLUGIN_URL ? (
        <div className="flex flex-wrap items-center gap-3">
          <a href={PLUGIN_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-3 font-semibold text-brand-contrast hover:brightness-95">
            <Download aria-hidden strokeWidth={1.75} className="h-5 w-5" />
            Instalar no navegador
          </a>
          <a href="https://web.whatsapp.com" target="_blank" rel="noreferrer" className="rounded-xl bg-white px-5 py-3 font-medium text-zinc-800 ring-1 ring-zinc-300 hover:bg-zinc-50">
            Abrir o WhatsApp Web
          </a>
        </div>
      ) : (
        <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">O plugin ainda não está disponível para instalar por aqui. Fale com a equipe da Oxe.</p>
      )}

      <ol className="flex flex-col divide-y divide-zinc-100 rounded-2xl bg-white ring-1 ring-zinc-200">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-3 p-4">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-sm font-semibold text-white">{i + 1}</span>
            <span>
              <strong className="block font-semibold">{s.title}</strong>
              <span className="text-sm text-zinc-600">{s.text}</span>
            </span>
          </li>
        ))}
      </ol>

      <div className="text-sm text-zinc-600">
        <p className="font-semibold text-zinc-800">Bom saber</p>
        <ul className="mt-1 list-disc pl-5">
          <li>O computador, o WhatsApp Web e a janela da Oxe precisam ficar abertos.</li>
          <li>Use o número da loja, não o seu pessoal.</li>
          <li>O plugin não é oficial do WhatsApp. Responder clientes de forma automática pode levar ao bloqueio do número.</li>
        </ul>
        <p className="mt-3">
          <Link href="/painel/ajuda" className="font-medium text-zinc-800 underline">Ver na Ajuda</Link>
          {' · '}
          <Link href="/privacidade-whatsapp" target="_blank" className="font-medium text-zinc-800 underline">Privacidade do plugin</Link>
        </p>
      </div>
    </div>
  );
}

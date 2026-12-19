'use client';

import Link from 'next/link';
import { Download } from 'lucide-react';
import { PLUGIN_URL } from '@/lib/whats-embed';
import { OXE_STORE, OXE_STORE_PATH } from '@/lib/oxe-store';
import { PLUGIN_VERSION, PLUGIN_ZIP } from '@/lib/whats-plugin';

const INSTALL = PLUGIN_URL
  ? [{ title: 'Instale o plugin', text: 'Em um computador com Chrome ou Edge. No celular não funciona.' }]
  : [
      { title: 'Baixe e extraia', text: 'Em um computador com Chrome ou Edge. Clique no arquivo baixado com o botão direito, escolha Extrair tudo e guarde a pasta em Documentos. Não apague essa pasta: o plugin funciona a partir dela.' },
      { title: 'Abra as extensões do navegador', text: 'Digite chrome://extensions na barra de endereço (no Edge, edge://extensions) e ligue o Modo do desenvolvedor.' },
      { title: 'Carregue a pasta', text: 'Toque em Carregar sem compactação (no Edge o nome muda um pouco) e escolha a pasta que você extraiu, a que tem o arquivo manifest.json.' },
    ];
const STEPS: { title: string; text: string }[] = [
  ...INSTALL,
  { title: 'Conecte o WhatsApp da loja', text: 'Abra o WhatsApp Web e leia o QR Code com o celular da loja. Se ele já estava aberto, recarregue a página.' },
  { title: 'Abra a Oxe', text: 'Toque no botão Oxe, na borda direita do WhatsApp Web, e entre com o mesmo login deste painel.' },
  { title: 'Teste o robô com calma', text: 'Na coluna dos pedidos, toque em Configurar e deixe o robô em Só conversas de teste até ele responder do jeito da loja.' },
];

/** Instalação do plugin do WhatsApp, liberado para todas as lojas. */
export default function WhatsPluginPage() {
  const button = 'inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-3 font-semibold text-brand-contrast hover:brightness-95';

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <header>
        <Link href={OXE_STORE_PATH} className="text-sm text-zinc-600 underline">
          {OXE_STORE}
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Plugin do WhatsApp</h1>
        <p className="mt-1 text-zinc-600">Conversas do WhatsApp Web e pedidos da loja na mesma janela, com um robô que pode atender por você.</p>
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <a {...(PLUGIN_URL ? { href: PLUGIN_URL, target: '_blank', rel: 'noreferrer' } : { href: `${PLUGIN_ZIP}?v=${PLUGIN_VERSION}`, download: 'oxe-whatsapp.zip' })} className={button}>
          <Download aria-hidden strokeWidth={1.75} className="h-5 w-5" />
          {PLUGIN_URL ? 'Instalar no navegador' : 'Baixar o plugin'}
        </a>
        <a href="https://web.whatsapp.com" target="_blank" rel="noreferrer" className="rounded-xl bg-white px-5 py-3 font-medium text-zinc-800 ring-1 ring-zinc-300 hover:bg-zinc-50">
          Abrir o WhatsApp Web
        </a>
        {!PLUGIN_URL && <span className="text-sm text-zinc-500">Versão {PLUGIN_VERSION}</span>}
      </div>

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

      {!PLUGIN_URL && (
        <div className="rounded-2xl bg-white p-4 text-sm text-zinc-600 ring-1 ring-zinc-200">
          <p className="font-semibold text-zinc-800">Já tem o plugin e quer atualizar?</p>
          <p className="mt-1">
            Ele não se atualiza sozinho. Compare a versão em chrome://extensions com a {PLUGIN_VERSION}. Se a sua for menor, baixe de novo, extraia na mesma pasta substituindo os arquivos, toque em Recarregar no plugin e
            recarregue o WhatsApp Web.
          </p>
        </div>
      )}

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

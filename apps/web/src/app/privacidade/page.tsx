import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SalesWhatsApp } from '@/components/site/sales';
import { SiteShell } from '@/components/site/site-shell';
import { COMPANY } from '@/lib/company';
import { PLATFORM_NAME } from '@/lib/platform';
import { pageMeta } from '@/lib/seo';

export const metadata: Metadata = pageMeta('/privacidade', `Privacidade · ${PLATFORM_NAME}`, `Quais dados o site e o aplicativo ${PLATFORM_NAME} usam para fazer o seu pedido, com quem são compartilhados e como pedir a exclusão.`);

function Part({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section id={id} className="flex scroll-mt-20 flex-col gap-3">
      <h2 className="text-xl font-semibold text-zinc-900">{title}</h2>
      {children}
    </section>
  );
}
const list = 'flex list-disc flex-col gap-2 pl-5';

/**
 * Política do site e do app do cliente (exigida pela Play Store). Descreve o que o código faz:
 * mudou o que é pedido, enviado ou guardado, mude aqui e no formulário "Segurança dos dados" da Play Store.
 */
export default function PrivacyPage() {
  return (
    <SiteShell>
      <main className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-12 leading-relaxed text-zinc-700">
        <header>
          <h1 className="text-3xl font-bold tracking-tight text-zinc-900">Privacidade</h1>
          <p className="mt-2 text-sm text-zinc-500">Atualizada em 29 de dezembro de 2026</p>
        </header>

        <p>
          Esta página vale para o site e o aplicativo {PLATFORM_NAME}, onde você encontra lojas e faz pedidos. O pedido é feito para a loja que você escolheu: ela prepara, entrega e
          recebe o pagamento. Nós fornecemos o sistema.
        </p>

        <Part title="O que usamos">
          <ul className={list}>
            <li>
              <strong>Dados do pedido:</strong> nome, telefone, endereço de entrega, itens, observações e forma de pagamento. Sem eles, a loja não consegue atender.
            </li>
            <li>
              <strong>Localização:</strong> só se você tocar para usar e permitir. Serve para preencher o endereço e para avisar quando a entrega parece ser em outro lugar.
            </li>
            <li>
              <strong>Avisos no celular:</strong> só se você permitir quando o celular perguntar. Você pode desligar no acompanhamento do pedido. Guardamos o código que o seu navegador cria para receber os avisos daquele pedido.
            </li>
            <li>
              <strong>Avaliação e pontos:</strong> a nota e o comentário que você escrever, e os pontos ou selos nas lojas que têm fidelidade, ligados ao seu telefone.
            </li>
            <li>
              <strong>Contagem de visitas:</strong> quantas pessoas abriram a página no dia, sem saber quem são.
            </li>
          </ul>
          <p>Você não precisa criar conta nem senha para pedir. Não pedimos número de cartão.</p>
        </Part>

        <Part title="O que fica no seu aparelho">
          <p>
            Seu nome, telefone, endereço, cidade escolhida, sacola e a lista de pedidos ficam guardados no seu navegador ou aplicativo, para você não digitar tudo de novo. Para apagar,
            limpe os dados do site nas configurações do navegador.
          </p>
        </Part>

        <Part title="Com quem compartilhamos">
          <ul className={list}>
            <li>
              <strong>A loja do pedido</strong> e quem faz a entrega para ela recebem os dados daquele pedido.
            </li>
            <li>
              <strong>Serviços de endereço:</strong> o CEP e a rua são consultados no ViaCEP. Endereços e a localização que você permitir são consultados no OpenStreetMap e no Google Maps.
            </li>
            <li>
              <strong>Serviço de avisos do seu navegador</strong> (Google, Apple ou Mozilla), que leva o aviso até o celular.
            </li>
            <li>
              <strong>Empresas que hospedam o sistema</strong>, só para ele funcionar.
            </li>
          </ul>
          <p>Não vendemos seus dados e não mostramos anúncios de terceiros. Podemos entregar dados quando a lei obrigar.</p>
        </Part>

        <Part title="Por quanto tempo">
          <p>
            Os pedidos ficam guardados enquanto a loja usa o sistema, porque fazem parte do controle de vendas dela, ou pelo prazo que a lei exigir. No seu aparelho, a lista de pedidos
            guarda no máximo 90 dias.
          </p>
        </Part>

        <Part title="Seus direitos e como apagar seus dados" id="excluir">
          <p>
            Pela Lei Geral de Proteção de Dados (LGPD), você pode pedir para ver, corrigir ou apagar seus dados. Fale com a loja onde pediu ou com a gente, informando o telefone usado nos
            pedidos. Podemos confirmar que o telefone é seu. O que a lei mandar guardar fica só pelo prazo dela.
          </p>
          <SalesWhatsApp className="self-start">Pedir pelo WhatsApp</SalesWhatsApp>
          {COMPANY.email && <p>Ou escreva para {COMPANY.email}.</p>}
        </Part>

        <Part title="Lojas e entregadores">
          <p>
            Quem trabalha com o sistema tem uma conta com nome, e-mail ou telefone e senha guardada de forma protegida. O entregador compartilha a localização só no momento em que marca a
            chegada na loja. Para encerrar a conta, peça à loja ou fale com a gente.
          </p>
          <p>
            O plugin de WhatsApp usado pelas lojas tem uma{' '}
            <Link href="/privacidade-whatsapp" className="font-medium text-zinc-900 underline">
              página própria
            </Link>
            .
          </p>
        </Part>

        {COMPANY.legalName && (
          <p className="text-sm text-zinc-500">
            Responsável: {[COMPANY.legalName, COMPANY.cnpj && `CNPJ ${COMPANY.cnpj}`, COMPANY.city].filter(Boolean).join(' · ')}
          </p>
        )}
      </main>
    </SiteShell>
  );
}

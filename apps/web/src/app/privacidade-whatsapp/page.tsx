import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SiteShell } from '@/components/site/site-shell';

export const metadata: Metadata = {
  title: 'Privacidade do plugin Oxe Delivery para WhatsApp',
  description: 'O que o plugin lê no WhatsApp Web, o que vai para a Oxe Delivery e o que nunca é guardado.',
};

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold text-zinc-900">{title}</h2>
      {children}
    </section>
  );
}
const list = 'flex list-disc flex-col gap-2 pl-5';

/**
 * Política exigida pela Chrome Web Store. Descreve o que o código faz (apps/whatsapp-extension e
 * apps/api/src/whatsapp): mudou o que é lido, enviado ou guardado, mude aqui também.
 */
export default function WhatsPrivacyPage() {
  return (
    <SiteShell>
      <main className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-12 leading-relaxed text-zinc-700">
        <header>
          <h1 className="text-3xl font-bold tracking-tight text-zinc-900">Privacidade do plugin Oxe Delivery para WhatsApp</h1>
          <p className="mt-2 text-sm text-zinc-500">Atualizada em 19 de dezembro de 2026</p>
        </header>

        <p>
          O plugin é usado por lojas clientes da Oxe Delivery para responder clientes no WhatsApp Web e lançar os pedidos na mesma janela. Ele não é um produto do
          WhatsApp nem da Meta.
        </p>

        <Part title="O que o plugin lê">
          <p>Só na página do WhatsApp Web (web.whatsapp.com), no computador da loja e enquanto a janela da Oxe está aberta:</p>
          <ul className={list}>
            <li>a lista de conversas que aparece na tela: nome ou número, foto, horário e a última mensagem;</li>
            <li>as mensagens visíveis da conversa aberta, com o nome e o número do contato;</li>
            <li>as mensagens de voz do cliente na conversa aberta, quando são transcritas.</li>
          </ul>
          <p>Ele não lê senhas, cookies, outros sites nem o histórico do navegador.</p>
        </Part>

        <Part title="O que vai para a Oxe Delivery">
          <ul className={list}>
            <li>
              <strong>Nome e número da conversa aberta</strong>, para encontrar os pedidos daquele cliente e preencher um pedido novo.
            </li>
            <li>
              <strong>Nome e número das conversas com uma escolha de atendimento</strong>: cliente que pediu uma pessoa, conversa com a equipe, conversa em teste ou sem robô.
            </li>
            <li>
              <strong>Mensagens recentes da conversa</strong>, só quando a loja pede uma sugestão de resposta, abre um pedido novo pela conversa ou liga o robô. Elas servem para
              escrever aquela resposta ou preencher aquele pedido e não são gravadas pela Oxe.
            </li>
            <li>
              <strong>Mensagens de voz do cliente</strong>, só quando a loja toca em Transcrever ou faz uma das ações acima. O áudio vira texto e não é gravado pela Oxe.
            </li>
            <li>
              <strong>Fotos, PDFs e áudios que a loja só ouve</strong>, aparecem na janela do plugin e ficam no computador da loja. Não são enviados à Oxe.
            </li>
            <li>
              <strong>Dados do pedido</strong> combinado na conversa (nome, telefone, endereço, itens e pagamento), quando o pedido é lançado.
            </li>
          </ul>
          <p>A lista de conversas e o conteúdo das demais mensagens ficam na memória da janela e somem quando ela fecha.</p>
        </Part>

        <Part title="Inteligência artificial">
          <p>
            Para sugerir uma resposta, preencher um pedido, transcrever um áudio ou responder pelo robô, a Oxe envia as mensagens recentes da conversa, o áudio e os dados da loja a um provedor de inteligência artificial fora do Brasil (OpenAI ou
            Anthropic). O nome e o número do contato não são enviados por nós, mas o que o cliente escreveu ou falou na conversa, como nome e endereço de entrega, faz parte do texto. O
            provedor trata esses dados para gerar a resposta, conforme as regras dele.
          </p>
          <p>Com o robô desligado e sem tocar em Sugerir resposta, Transcrever ou Novo pedido, nada vai para a inteligência artificial.</p>
        </Part>

        <Part title="O que fica guardado">
          <ul className={list}>
            <li>
              No computador da loja: as preferências do plugin e, até fechar o navegador, quais conversas e mensagens o robô já respondeu, para não responder em dobro.
            </li>
            <li>Na Oxe: os pedidos, as configurações do robô e as conversas com uma escolha de atendimento (nome, número e situação), sem o texto das mensagens.</li>
          </ul>
        </Part>

        <Part title="O que não fazemos">
          <ul className={list}>
            <li>Não vendemos dados.</li>
            <li>Não usamos os dados para publicidade, análise de crédito ou qualquer fim que não seja o atendimento e os pedidos da loja.</li>
            <li>Não deixamos pessoas lerem as conversas, salvo com autorização da loja, por segurança ou por obrigação legal.</li>
          </ul>
          <p>
            O uso das informações obtidas pelo plugin segue a Política de Dados do Usuário da Chrome Web Store, incluindo os requisitos de Uso Limitado.
          </p>
        </Part>

        <Part title="Permissões do navegador">
          <ul className={list}>
            <li>
              <strong>web.whatsapp.com:</strong> ler a conversa na tela, mostrar as fotos e os PDFs, pegar o áudio a ouvir ou transcrever e enviar a resposta.
            </li>
            <li>
              <strong>Armazenamento:</strong> lembrar as preferências e o que o robô já respondeu.
            </li>
            <li>
              <strong>Energia:</strong> evitar que o computador durma enquanto o robô atende.
            </li>
          </ul>
        </Part>

        <Part title="Seus direitos e como remover">
          <p>
            Para parar o plugin, remova-o em Extensões, no navegador. A loja decide como usa os dados dos próprios clientes: quem conversou com uma loja pode pedir a ela acesso,
            correção ou exclusão dos dados, como prevê a Lei Geral de Proteção de Dados (LGPD), e nós ajudamos a loja a atender.
          </p>
          <p>
            Dúvidas ou pedidos para a Oxe Delivery:{' '}
            <Link href="/para-empresas#solicitar" className="font-medium text-zinc-900 underline">
              fale com a gente
            </Link>
            .
          </p>
        </Part>
      </main>
    </SiteShell>
  );
}

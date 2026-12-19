# Chrome Web Store: o que preencher

Pacote: `apps/whatsapp-extension/dist/oxe-whatsapp-1.1.0.zip` (monte com `node apps/whatsapp-extension/empacotar.cjs`).

**Antes de enviar:** publique a API e o site. O plugin abre `https://oxedelivery.com/painel/whatsapp` e a política fica em `https://oxedelivery.com/privacidade-whatsapp`.

## Página na loja

- **Nome e resumo:** vêm do pacote.
- **Categoria:** Fluxo de trabalho e planejamento · **Idioma:** Português (Brasil)
- **Ícone:** `icon-128.png` · **Imagens:** `loja/imagem-1.png`, `imagem-2.png`, `imagem-3.png` · **Bloco promocional pequeno:** `loja/bloco-440x280.png`
- **Descrição:**

> Para lojas que já usam a Oxe Delivery.
>
> Atenda seus clientes do WhatsApp Web e lance os pedidos sem trocar de tela: as conversas de um lado, os pedidos da loja do outro.
>
> • Novo pedido preenchido com o que o cliente pediu na conversa, para você conferir
> • Fotos, PDFs e áudios do cliente na mesma janela, com o áudio transcrito em texto
> • O cliente recebe o resumo e cada etapa do pedido na própria conversa
> • Sugestão de resposta por inteligência artificial, para você conferir e enviar
> • Robô de atendimento opcional, que responde com o cardápio, os horários e as taxas da loja e chama a equipe quando precisa
>
> É preciso ter conta de loja na Oxe Delivery e deixar o WhatsApp Web aberto no computador.
>
> Produto independente, sem vínculo com o WhatsApp ou a Meta.

## Práticas de privacidade

- **Finalidade única:** atender clientes no WhatsApp Web e lançar os pedidos deles na Oxe Delivery, na mesma janela.
- **storage:** lembrar as preferências e quais mensagens o robô já respondeu, para não responder em dobro.
- **power:** evitar que o computador durma enquanto a loja deixa o robô atendendo.
- **Acesso a web.whatsapp.com:** ler na tela a lista de conversas e a conversa aberta, mostrar as fotos e os PDFs, pegar a mensagem de voz que vai ser ouvida ou transcrita e enviar a resposta da loja.
- **Código remoto:** não usa. A coluna de pedidos é uma página da Oxe em um iframe, sem acesso às funções da extensão.
- **Dados coletados, marcar:** informações de identificação pessoal (nome e telefone), comunicações pessoais (mensagens, fotos, documentos e áudios) e conteúdo do site.
- **Declarações:** marcar as três (não vende, não usa para outro fim, não usa para crédito).
- **Política de privacidade:** `https://oxedelivery.com/privacidade-whatsapp`

## Distribuição

Gratuito · **Não listado** (só instala quem tem o link) · Região: Brasil

## Instruções de teste para o revisor

Crie uma loja só para isso, sem dados reais, e informe o acesso no formulário (não escreva aqui).

> 1. Abra web.whatsapp.com e conecte um número. 2. Clique em "Oxe", na borda direita. 3. Entre com o acesso de teste. 4. Escolha uma conversa e clique em "Novo pedido".

## Depois de aprovado

Ponha o link em `NEXT_PUBLIC_WHATSAPP_PLUGIN_URL` (site) e faça novo deploy: o botão da **Oxe Loja** passa de **Baixar** para **Instalar**.

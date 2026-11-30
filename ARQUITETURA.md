# Plataforma de Delivery White Label — Arquitetura Inicial

## 1. Hierarquia de clientes

```
Plataforma (você)
└── Tenant  (seu cliente: o empreendedor que compra a solução)
    ├── Branding: nome, logo, cores, domínio próprio, favicon
    ├── Usuários do painel (dono, gerente, atendente, cozinha)
    └── Lojas (N)
        ├── Endereço + geolocalização, horários, bairros/taxas, tempos de entrega
        ├── Cardápio (categorias, produtos, complementos)
        ├── Entregadores
        ├── Pedidos (canal próprio + iFood, 99Food, Rappi, aiqfome...)
        └── Integrações com marketplaces
```

- **Tenant** = a marca white label. É quem paga a assinatura.
- **Loja** = unidade física. Um tenant pode ter várias (ex.: "Pizzaria X – Centro" e "Pizzaria X – Zona Sul").
- O cliente final acessa `pizzariax.com.br` (domínio próprio) ou `pizzariax.suaplataforma.com.br`; o tenant é resolvido pelo host da requisição.

## 2. Estratégia multi-tenant

**Banco único, schema único, coluna `tenant_id` em todas as tabelas + Row Level Security (RLS) do Postgres.**

Por quê:
- Mais simples de operar e migrar que um schema/banco por tenant.
- RLS garante isolamento mesmo se um `WHERE tenant_id = ...` for esquecido no código.
- A aplicação faz `SET app.tenant_id = '<uuid>'` no início de cada transação.

Se no futuro um cliente grande exigir isolamento físico, dá para movê-lo para um banco dedicado sem mudar o modelo.

## 3. Stack sugerida

| Camada | Escolha | Motivo |
|---|---|---|
| Banco | PostgreSQL 16 + PostGIS | Geolocalização, raio de entrega, polígonos de bairro |
| Backend | Node.js + NestJS (TypeScript) | Módulos bem separados, bom para integrações e webhooks |
| Acesso ao banco | Kysely + SQL puro nas migrations | O SQL é a fonte da verdade (RLS, triggers, PostGIS); tipos gerados do banco |
| Painel do lojista | Next.js (React) | Kanban, cadastros, tema dinâmico por tenant |
| Catálogo online | Next.js (SSR) | SEO, carregamento rápido, tema por tenant |
| Tempo real | WebSocket (Socket.IO) ou SSE | Kanban atualiza sozinho quando chega pedido |
| Filas | Redis + BullMQ | Polling de marketplaces, retentativas, webhooks |
| Arquivos | S3 compatível (R2, MinIO) | Logos e fotos de produtos |

## 4. Módulos

### 4.1 Configuração da loja
- Nome, slug, telefone, endereço completo (CEP, rua, número, complemento, bairro, cidade, UF) e ponto geográfico (`geography(Point)`).
- Horários por dia da semana com **vários turnos por dia** (ex.: 11h–15h e 18h–23h) + exceções (feriados, fechamentos).
- Bairros atendidos com taxa de entrega e, opcionalmente, pedido mínimo e polígono. Fallback futuro: taxa por raio em km.
- Tempo mínimo e máximo de entrega e de retirada.
- Flags: aceita entrega, retirada, consumo no local; pausa temporária da loja.

### 4.2 Cardápio (estilo iFood)
- **Categorias** → **Produtos** → **Grupos de complementos** → **Opções**.
- Grupo de complemento tem `min_select` / `max_select`:
  - obrigatório escolher 1 (ex.: "Tamanho") → `min=1, max=1`
  - opcional até 3 (ex.: "Adicionais") → `min=0, max=3`
- Opção pode permitir quantidade (ex.: 2x bacon) com `max_quantity`.
- Grupos são reutilizáveis entre produtos (tabela de ligação).
- Flag `show_in_catalog` no produto: aparece ou não no catálogo online (ex.: itens só para balcão ou só para marketplaces).
- Preço promocional e pausa de produto/opção quando acabar o estoque.

### 4.3 Catálogo online
- Público, por loja: `/{slug-da-loja}`.
- Modos: **Entrega** (exige endereço → bairro → taxa) ou **Consumo no local** (mesa/comanda) e **Retirada**.
- Valida horário de funcionamento, pausa da loja e regras de complementos **no backend** (nunca confiar no preço que vem do front).
- Snapshot de nome e preço no item do pedido, para o histórico não mudar se o cardápio mudar.

### 4.4 Entregadores
- Cadastro por tenant, vinculável a uma ou mais lojas.
- Nome, telefone, veículo, placa, ativo/inativo, forma de remuneração (fixo por entrega, % da taxa).

### 4.5 Gerenciamento de entregas
- Uma entrega pode agrupar vários pedidos (rota).
- Status: `aguardando` → `atribuída` → `em rota` → `entregue` / `falhou`.
- Base para acerto financeiro com entregadores (quantas entregas, quanto a pagar).

### 4.6 Kanban de pedidos
Colunas: **Pedido** → **Fazendo** → **Entrega** → (**Concluído**) | **Cancelado**.

- Recomendo uma coluna/estado `concluido` oculto ou recolhido: sem ele, "Entrega" acumula pedidos infinitamente.
- Para consumo no local e retirada, a coluna "Entrega" significa "Pronto".
- Cada mudança gera um registro em `order_status_history` (quem, quando, motivo do cancelamento).

### 4.7 Hub de pedidos de outras plataformas (diferencial)
O kanban mostra pedidos de **todos os canais** num só lugar, com o selo do canal no card.

Arquitetura por **adaptadores**:

```
             ┌───────────────┐
iFood  ────► │ Adapter iFood │ ─┐
99Food ────► │ Adapter 99    │ ─┼──► Pedido normalizado ──► orders (channel, external_id) ──► Kanban
Rappi  ────► │ Adapter Rappi │ ─┘
             └───────────────┘
  ◄── mudança de status no kanban é enviada de volta ao marketplace (confirmar, despachar, cancelar)
```

- Cada adapter implementa: `receberPedido`, `confirmar`, `iniciarPreparo`, `despachar`, `cancelar`, `sincronizarCardapio` (futuro).
- Recebimento via **webhook** quando a plataforma oferece, ou **polling** (iFood usa polling de eventos + acknowledgment).
- `UNIQUE (store_id, channel, external_id)` evita pedido duplicado.
- Tabela `integration_events` guarda o payload bruto para auditoria e reprocessamento.

**Atenção comercial/legal:** para integrar com iFood é preciso se cadastrar como desenvolvedor/parceiro no iFood Developer e homologar o app; cada lojista autoriza sua loja. Rappi, 99Food e aiqfome têm programas parecidos. Vale começar com **iFood** (maior volume) e só depois os demais. Alternativa mais rápida para um MVP: integrar com um agregador já homologado.

## 5. Roadmap sugerido

| Fase | Entrega |
|---|---|
| 1 – MVP | Tenants + branding, lojas, horários, bairros, cardápio, catálogo online, kanban (canal próprio), entregadores |
| 2 | Gerenciamento de entregas/rotas, relatórios básicos, domínio próprio |
| 3 | Integração iFood no kanban |
| 4 | Demais marketplaces, pagamento online (Pix/cartão) |
| 5 | App do cliente, notificações push/WhatsApp |

## 6. Pontos para decidir
1. Pagamento online já no MVP (Pix via gateway) ou só "pagar na entrega"?
2. Cobrança dos seus clientes: mensalidade por tenant, por loja ou % por pedido? (Impacta tabela de planos.)
3. Domínio próprio já no MVP ou só subdomínio?
4. Stack: confirmar NestJS + Next.js ou preferir outra.

O schema está em [`db/migrations/0001_initial.sql`](db/migrations/0001_initial.sql).

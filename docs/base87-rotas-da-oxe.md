# Rotas da Oxe! para a Base87 (parte 2 do guia, versão final)

Substitui a parte 2 do guia "Conexão externa". A parte 1 (o que a Oxe! chama na Base87) foi seguida sem mudanças.

Endereço: o `api.url` enviado em `/api/externo/conectar` (termina em `/api/base87`).
Todas as chamadas levam `Authorization: Bearer CHAVE_CRIADA_PELA_OXE`. A chave já diz qual é a loja.
Valores em centavos. Datas em ISO 8601 (UTC). Limite: 60 chamadas por minuto, por loja.

## O que ficou diferente da proposta

1. **Simular aceita o pedido pela metade.** Bastam `type` e `items` (na entrega, também `address.neighborhoodId`). Nome, rua e pagamento podem faltar.
2. **Criar exige `expectedTotalCents`**, o total que a simulação devolveu e o cliente aceitou.
3. **`Idempotency-Key` é obrigatório** ao criar: 8 a 100 caracteres (letras, números, `_ - . :`). Use um por pedido e repita o mesmo só ao tentar de novo.
4. **`options` pode faltar** no item sem adicional.
5. **Campo desconhecido é recusado** com 400.
6. **A busca por telefone** devolve `{ "orders": [...] }` com pedidos de qualquer canal (o cliente pode ter pedido pelo catálogo), até 5, dos últimos 7 dias.
7. **O cancelamento tem resposta da loja**, em `cancelRequest`: `null`, `pending`, `accepted` ou `refused`.
8. **Há mais códigos de erro** que os sugeridos (lista no fim).

## `GET /loja`

```json
{
  "id": "...", "name": "Pizzaria Centro", "phone": "87999990000",
  "menuUrl": "https://pedidos.pizzariacentro.com.br/centro",
  "address": { "street": "...", "number": "...", "neighborhood": "...", "city": "...", "state": "PE" },
  "timezone": "America/Recife",
  "isOpenNow": true,
  "openingHours": [{ "weekday": 0, "opensAt": "18:00", "closesAt": "23:00" }],
  "types": ["delivery", "pickup"],
  "deliveryMinutes": { "min": 40, "max": 60 },
  "pickupMinutes": { "min": 20, "max": 30 },
  "minOrderCents": 2000,
  "neighborhoods": [{ "id": "...", "name": "Centro", "city": "Salgueiro", "feeCents": 500, "minOrderCents": null, "extraTimeMin": 10 }],
  "paymentMethods": [{ "id": "pix", "label": "Pix" }],
  "coupons": [{ "code": "BEMVINDO", "description": "...", "summary": "...", "endsAt": null }]
}
```

`menuUrl` é o endereço público do cardápio desta loja, pronto para mandar ao cliente. Usa o domínio próprio do cliente quando houver. Pode vir `null` se o servidor não tiver um endereço https configurado; nesse caso, não mande link.

`weekday`: 0 é domingo. `types` também pode trazer `dine_in` (no local). Use `isOpenNow` para saber se está aberta: ele já considera feriados e pausa.
Formas de pagamento: `pix`, `cash`, `credit_card`, `debit_card`. O pagamento é combinado na entrega ou na retirada; a Oxe! não cobra pela conversa.

## `GET /cardapio`

```json
{
  "pizzaPricing": "highest",
  "categories": [
    {
      "id": "...", "name": "Bebidas", "description": null, "kind": "standard",
      "products": [{
        "id": "...", "name": "Coca 2L", "description": null, "serves": null, "isAvailable": true,
        "priceCents": 1200, "regularPriceCents": null, "soldByWeight": false, "optionGroupIds": []
      }]
    },
    {
      "id": "...", "name": "Pizzas", "description": null, "kind": "pizza", "itemLabel": null, "choiceLabel": "Sabor",
      "sizes": [{ "id": "TAMANHO", "name": "Grande", "slices": 8, "maxFlavors": 2 }],
      "optionGroupIds": ["GRUPO_DA_BORDA"],
      "flavors": [{ "id": "...", "name": "Calabresa", "description": null, "isAvailable": true, "priceCentsBySize": { "TAMANHO": 4000 } }]
    }
  ],
  "optionGroups": [{
    "id": "GRUPO_DA_BORDA", "name": "Borda", "minSelect": 0, "maxSelect": 1,
    "options": [{ "id": "...", "name": "Catupiry", "description": null, "priceCents": 700, "maxQuantity": 1, "isAvailable": true }]
  }]
}
```

- `isAvailable: false` está em falta. Não ofereça.
- `kind: "pizza"` vale para tudo que é montado por tamanho (pizza, açaí). `choiceLabel` diz como chamar a escolha: Sabor, Produto ou Opção.
- `pizzaPricing`: com mais de um sabor, `highest` cobra o mais caro e `average` cobra a média. Quem calcula é a simulação.
- Grupo com `minSelect` maior que zero é obrigatório.
- Opção com `priceCentsBySize` custa diferente em cada tamanho.
- `regularPriceCents` preenchido: o produto está em promoção, e este é o preço normal.
- `soldByWeight: true`: preço e `quantity` são por 100 g (500 g = `quantity: 5`).
- O cardápio completo pode ser grande. Guarde por alguns minutos e passe para a IA só o trecho da conversa.

## `POST /pedidos/simular`

Mesmo corpo da criação, podendo faltar o que a conversa ainda não tem. Não grava nada.

```json
{ "type": "delivery", "address": { "neighborhoodId": "..." }, "items": [{ "productId": "...", "quantity": 2 }] }
```

```json
{
  "subtotalCents": 7600, "deliveryFeeCents": 500, "discountCents": 0, "totalCents": 8100, "estimatedMinutes": 70,
  "items": [{ "name": "Pizza Grande", "quantity": 1, "soldByWeight": false, "totalCents": 5200,
    "options": [{ "groupName": "Sabor", "name": "½ Calabresa", "quantity": 1, "unitPriceCents": 0 }] }]
}
```

Use `items` para repetir o pedido ao cliente com os nomes certos. Simule de novo depois de qualquer mudança e, antes do "sim" final, com o pedido completo.

## `POST /pedidos`

Cabeçalho `Idempotency-Key` e o corpo completo:

```json
{
  "type": "delivery",
  "customer": { "name": "Maria", "phone": "5587999999999" },
  "address": { "street": "Rua A", "number": "10", "neighborhoodId": "...", "complement": "Casa", "reference": "Perto da praça" },
  "paymentMethod": "cash",
  "changeForCents": 10000,
  "notes": "Tocar a campainha",
  "couponCode": "BEMVINDO",
  "items": [
    { "pizza": { "categoryId": "...", "sizeId": "...", "flavorIds": ["...", "..."] }, "quantity": 1, "options": [{ "optionId": "...", "quantity": 1 }] },
    { "productId": "...", "quantity": 2, "notes": "sem gelo" }
  ],
  "expectedTotalCents": 8100
}
```

Resposta 201: `{ "id": "...", "number": 123, "totalCents": 8100 }`. A mesma `Idempotency-Key` devolve o mesmo pedido.
Envie em `customer.phone` o número real da conversa, nunca um número digitado pelo cliente no texto.

## `GET /pedidos/:id` e `GET /pedidos?telefone=5587999999999`

```json
{
  "id": "...", "number": 123, "status": "preparing", "statusText": "Em preparo", "type": "delivery",
  "placedAt": "...", "scheduledFor": null, "estimatedDeliveryAt": "...",
  "totalCents": 8100, "isPaid": false, "paymentMethod": "cash",
  "cancelReason": null, "cancelRequest": null,
  "items": [{ "name": "Pizza Grande", "quantity": 1, "soldByWeight": false, "totalCents": 5200 }]
}
```

`status`: `placed`, `preparing`, `dispatch`, `completed`, `cancelled`. `statusText` é o texto pronto para o cliente.
A busca por telefone devolve `{ "orders": [ ... ] }`, do mais novo para o mais antigo. Aceita o número com ou sem 55 e com ou sem o nono dígito.

## `POST /pedidos/:id/cancelamento`

Corpo opcional: `{ "motivo": "Errei o endereço" }` (até 200 letras). Devolve o pedido, com `cancelRequest: "pending"`.
O pedido **continua valendo** até a loja responder. Consulte o pedido para saber a resposta. A loja só responde uma vez.
Antes de chamar, confira se o pedido é do telefone da conversa (busca por telefone).

## Erros

Sempre `{ "code": "...", "message": "..." }`, com texto que pode ir para a conversa (menos `DADOS_INVALIDOS`, que é para o programador).

| HTTP | `code` | Quando |
|---|---|---|
| 400 | `DADOS_INVALIDOS` | Campo errado, faltando ou desconhecido |
| 401 | `CHAVE_INVALIDA` | Chave errada, trocada ou loja desconectada |
| 403 | `NAO_LIBERADA` | Loja bloqueada ou desativada na Oxe! |
| 404 | `PEDIDO_NAO_ENCONTRADO` | O pedido não é desta loja |
| 409 | `TOTAL_MUDOU` | O total não bate; o novo vem em `totalCents` |
| 409 | `JA_EM_PREPARO` | Tarde demais para pedir o cancelamento |
| 409 | `JA_FINALIZADO` | Pedido já concluído |
| 409 | `CANCELAR_NO_APP` | Pedido do iFood, 99Food ou Quero: cancela por lá |
| 422 | `LOJA_FECHADA` | Loja fechada ou pausada |
| 422 | `PRODUTO_EM_FALTA` | Produto, sabor ou opção em falta; `itemIndex` diz qual item |
| 422 | `ITEM_INVALIDO` | Falta escolha obrigatória, sabores demais, item fora do cardápio; traz `itemIndex` |
| 422 | `BAIRRO_NAO_ATENDIDO` | A loja não entrega no bairro |
| 422 | `PEDIDO_MINIMO` | Abaixo do mínimo |
| 422 | `MODALIDADE_NAO_ACEITA` | A loja não faz entrega, retirada ou consumo no local |
| 422 | `HORARIO_INDISPONIVEL` | Horário de agendamento não vale |
| 422 | `PEDIDO_RECUSADO` | Outros motivos, como cupom inválido; use a `message` |
| 429 | `MUITAS_CHAMADAS` | Passou de 60 por minuto |
| 500 | `ERRO_INTERNO` | Falha na Oxe!; ao criar, repita com a mesma `Idempotency-Key` |

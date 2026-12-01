#!/usr/bin/env node
/**
 * Loja de demonstração para vídeos e apresentações: "Forno & Brasa Pizzaria" (fictícia).
 * Cria tudo pela API, então funciona no ambiente local e em produção:
 *   cliente + dono, loja com endereço/horários/bairros, marca (logo e capa), cardápio com fotos
 *   (pizzas em tamanhos e sabores, bordas, bebidas e sobremesas), entregadores, cupons e
 *   pedidos em todas as etapas do quadro (inclusive uma rota em andamento).
 *
 * Uso (na raiz do projeto):
 *   API_URL=https://api.suaplataforma.com.br/api PLATFORM_EMAIL=… PLATFORM_PASSWORD=… node apps/api/scripts/demo-store.mjs
 *
 * Variáveis:
 *   API_URL              padrão http://localhost:3001/api
 *   PLATFORM_EMAIL/PASSWORD  administrador da plataforma (ou PLATFORM_TOKEN)
 *   DEMO_SLUG            endereço do cliente (padrão "forno-e-brasa")
 *   DEMO_EMAIL           e-mail do dono (padrão demo@<slug>.com.br)
 *   DEMO_PASSWORD        senha final do dono (padrão: gerada e mostrada no fim)
 *   DEMO_PHONE           telefone/WhatsApp da loja (padrão (87) 90000-0000, fictício)
 *   DEMO_MARKETPLACE=1   mostra a loja no marketplace (padrão: não aparece para clientes reais)
 *   DEMO_ORDERS=0        não cria pedidos de exemplo
 *
 * Fotos: Unsplash (licença livre para uso comercial, sem necessidade de crédito), por link.
 */
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';

const API = (process.env.API_URL ?? 'http://localhost:3001/api').replace(/\/$/, '');
const SLUG = process.env.DEMO_SLUG ?? 'forno-e-brasa';
const EMAIL = process.env.DEMO_EMAIL ?? `demo@${SLUG}.com.br`;
const PHONE = process.env.DEMO_PHONE ?? '(87) 90000-0000';
const IN_MARKETPLACE = process.env.DEMO_MARKETPLACE === '1';
const WITH_ORDERS = process.env.DEMO_ORDERS !== '0';
const STORE_SLUG = 'centro';

const pass = () => 'Demo-' + randomBytes(9).toString('base64url');
const photo = (id, w = 800, h = 800) => `https://images.unsplash.com/photo-${id}?w=${w}&h=${h}&fit=crop&q=75&fm=jpg`;

// ------------------------------------------------------------------ chamadas

async function call(method, path, token, body) {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg = Array.isArray(data?.message) ? data.message.join('; ') : data?.message;
    throw new Error(`${method} ${path} → ${res.status}: ${msg ?? text}`);
  }
  return data;
}

const step = (msg) => console.log(`• ${msg}`);

// ------------------------------------------------------------------ dados

const NEIGHBORHOODS = [
  { name: 'Centro', feeCents: 500, extraTimeMin: 0 },
  { name: 'São Cristóvão', feeCents: 600, extraTimeMin: 5 },
  { name: 'Boa Vista', feeCents: 700, extraTimeMin: 10 },
  { name: 'Alto Cardeal', feeCents: 800, extraTimeMin: 10 },
  { name: 'São Miguel', feeCents: 800, extraTimeMin: 15 },
  { name: 'Cohab', feeCents: 900, extraTimeMin: 15 },
];

// preços por tamanho: [Broto, Média, Grande]
const FLAVORS = [
  { name: 'Calabresa', description: 'Molho de tomate, mussarela, calabresa fatiada e cebola roxa', img: '1628840042765-356cda07504e', prices: [3290, 4590, 5890] },
  { name: 'Mussarela', description: 'Molho de tomate, mussarela, tomate e orégano', img: '1513104890138-7c749659a591', prices: [2990, 4290, 5490] },
  { name: 'Margherita', description: 'Molho de tomate, mussarela de búfala, manjericão fresco e azeite', img: '1574071318508-1cdbab80d002', prices: [3590, 4990, 6290] },
  { name: 'Pepperoni', description: 'Molho de tomate, mussarela e pepperoni em fatias', img: '1534308983496-4fabb1a015ee', prices: [3790, 5290, 6690] },
  { name: 'Frango com Catupiry', description: 'Frango desfiado temperado, Catupiry e cebola caramelizada', img: '1565299624946-b28f40a0ae38', prices: [3490, 4890, 6190] },
  { name: 'Portuguesa', description: 'Presunto, ovos, cebola, ervilha, azeitonas e pimentão', img: '1604382354936-07c5d9983bd3', prices: [3490, 4890, 6190] },
  { name: 'Quatro Queijos', description: 'Mussarela, provolone, parmesão e gorgonzola', img: '1594007654729-407eedc4be65', prices: [3790, 5290, 6690] },
  { name: 'Búfala com Espinafre', description: 'Espinafre refogado no alho, mussarela de búfala e parmesão', img: '1593560708920-61dd98c46a4e', prices: [3990, 5590, 6990] },
  { name: 'Vegetariana', description: 'Cogumelos, pimentões, cebola roxa, tomate e azeitonas', img: '1588315029754-2dd089d39a1a', prices: [3490, 4890, 6190] },
  { name: 'Carne de Sol com Queijo Coalho', description: 'Carne de sol desfiada, queijo coalho, cebola e nata', img: null, prices: [3990, 5590, 6990] },
];

const BORDERS = [
  { name: 'Catupiry', prices: [600, 800, 1000] },
  { name: 'Cheddar', prices: [600, 800, 1000] },
  { name: 'Chocolate', prices: [700, 900, 1200] },
];

// ------------------------------------------------------------------ roteiro

async function main() {
  console.log(`Loja de demonstração em ${API}\n`);

  // administrador da plataforma
  let admin = process.env.PLATFORM_TOKEN;
  if (!admin) {
    if (!process.env.PLATFORM_EMAIL || !process.env.PLATFORM_PASSWORD) throw new Error('Informe PLATFORM_EMAIL e PLATFORM_PASSWORD (ou PLATFORM_TOKEN)');
    admin = (await call('POST', '/platform/auth/login', null, { email: process.env.PLATFORM_EMAIL, password: process.env.PLATFORM_PASSWORD })).accessToken;
  }

  // 1. cliente, dono e loja (aberta todos os dias, para aparecer aberta na gravação)
  const firstPassword = pass();
  const created = await call('POST', '/platform/tenants', admin, {
    businessName: 'Forno & Brasa Pizzaria',
    slug: SLUG,
    segment: 'Pizzaria',
    phone: PHONE,
    ownerName: 'Marina Albuquerque',
    ownerEmail: EMAIL,
    password: firstPassword,
    sendWelcomeEmail: false,
    notes: 'Loja de demonstração (dados fictícios) para vídeos e apresentações.',
    store: {
      name: 'Centro',
      slug: STORE_SLUG,
      phone: PHONE,
      zipCode: '56506-000',
      street: 'Avenida Coronel Antônio Japiassu',
      number: '450',
      neighborhood: 'Centro',
      city: 'Arcoverde',
      state: 'PE',
      latitude: -8.41889,
      longitude: -37.05389,
      acceptsDelivery: true,
      acceptsPickup: true,
      acceptsDineIn: true,
      deliveryTimeMin: 35,
      deliveryTimeMax: 50,
      pickupTimeMin: 20,
      pickupTimeMax: 30,
      minOrderCents: 2500,
      pizzaPricing: 'highest',
      showInMarketplace: IN_MARKETPLACE,
    },
    // todos os dias das 9h à 1h: aberta em quase qualquer horário de gravação, sem parecer "24 horas"
    hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opensAt: '09:00', closesAt: '01:00' })),
  });
  const storeId = created.store.id;
  step(`cliente "${SLUG}" e loja "${created.store.name}" criados`);

  // 2. primeiro acesso: troca a senha (o sistema exige) e entra como dono
  const finalPassword = process.env.DEMO_PASSWORD ?? pass();
  const first = await call('POST', '/auth/login', null, { tenantSlug: SLUG, email: EMAIL, password: firstPassword });
  const changed = await call('POST', '/auth/change-password', first.accessToken, { currentPassword: firstPassword, newPassword: finalPassword });
  const T = changed.accessToken;
  step('senha de primeiro acesso trocada');

  // 3. marca: logo, capa e cores
  const logo = 'data:image/png;base64,' + readFileSync(new URL('./demo-assets/logo.png', import.meta.url)).toString('base64');
  await call('PUT', '/branding', T, {
    displayName: 'Forno & Brasa Pizzaria',
    logoUrl: logo,
    coverUrl: photo('1513104890138-7c749659a591', 1600, 600),
    primaryColor: '#B3261E',
    secondaryColor: '#2B1A14',
  });
  step('logo, capa e cores');

  // 4. bairros e taxas
  const hoods = {};
  for (const n of NEIGHBORHOODS) {
    const h = await call('POST', `/stores/${storeId}/neighborhoods`, T, { ...n, city: 'Arcoverde' });
    hoods[n.name] = h.id;
  }
  step(`${NEIGHBORHOODS.length} bairros com taxa de entrega`);

  // 5. cardápio
  const pizzas = await call('POST', `/stores/${storeId}/categories`, T, {
    name: 'Pizzas',
    description: 'Massa de longa fermentação, assada no forno a lenha. Até 2 sabores na média e na grande.',
    kind: 'pizza',
    itemLabel: 'Pizza',
    choiceLabel: 'Sabor',
  });
  await call('PUT', `/categories/${pizzas.id}/sizes`, T, {
    sizes: [
      { name: 'Broto', slices: 4, maxFlavors: 1 },
      { name: 'Média', slices: 6, maxFlavors: 2 },
      { name: 'Grande', slices: 8, maxFlavors: 2 },
    ],
  });
  let menu = await call('GET', `/stores/${storeId}/menu`, T);
  const sizes = menu.categories.find((c) => c.id === pizzas.id).sizes;
  await call('PUT', `/categories/${pizzas.id}/flavors`, T, {
    flavors: FLAVORS.map((f) => ({
      name: f.name,
      description: f.description,
      imageUrl: f.img ? photo(f.img) : null,
      prices: Object.fromEntries(sizes.map((s, i) => [s.id, f.prices[i]])),
    })),
  });

  const borda = await call('POST', `/stores/${storeId}/option-groups`, T, {
    name: 'Borda recheada',
    minSelect: 0,
    maxSelect: 1,
    options: BORDERS.map((b) => ({ name: b.name, priceCents: b.prices[1] })),
  });
  await call('PUT', `/categories/${pizzas.id}/option-groups`, T, { groupIds: [borda.id] });
  const bordaSaved = (await call('GET', `/stores/${storeId}/menu`, T)).optionGroups.find((g) => g.id === borda.id);
  await call('PUT', `/categories/${pizzas.id}/option-prices`, T, {
    prices: bordaSaved.options.flatMap((o) => {
      const b = BORDERS.find((x) => x.name === o.name);
      return sizes.map((s, i) => ({ optionId: o.id, sizeId: s.id, priceCents: b.prices[i] }));
    }),
  });
  step(`pizzas: 3 tamanhos, ${FLAVORS.length} sabores e bordas`);

  const bebidas = await call('POST', `/stores/${storeId}/categories`, T, { name: 'Bebidas' });
  const geladas = await call('POST', `/stores/${storeId}/option-groups`, T, {
    name: 'Gelo e limão',
    minSelect: 0,
    maxSelect: 2,
    options: [
      { name: 'Com gelo', priceCents: 0 },
      { name: 'Com limão', priceCents: 0 },
    ],
  });
  const drinks = [
    { name: 'Refrigerante 2 L', description: 'Cola, guaraná ou laranja', priceCents: 1400, imageUrl: photo('1581636625402-29b2a704ef13'), serves: 4 },
    { name: 'Refrigerante lata 350 ml', description: 'Cola, guaraná ou laranja', priceCents: 600, imageUrl: photo('1581636625402-29b2a704ef13') },
    { name: 'Suco natural 500 ml', description: 'Laranja, maracujá ou acerola', priceCents: 900, optionGroupIds: [geladas.id] },
    { name: 'Água mineral 500 ml', description: 'Com ou sem gás', priceCents: 400 },
  ];
  for (const d of drinks) await call('POST', `/stores/${storeId}/products`, T, { categoryId: bebidas.id, ...d });

  const doces = await call('POST', `/stores/${storeId}/categories`, T, { name: 'Sobremesas' });
  const desserts = [
    { name: 'Brownie com calda', description: 'Brownie de chocolate meio amargo com calda quente', priceCents: 1490, promoPriceCents: 1190, imageUrl: photo('1606313564200-e75d5e30476c') },
    { name: 'Tiramisù', description: 'Clássico italiano com café, mascarpone e cacau', priceCents: 1890, imageUrl: photo('1571877227200-a0d98ea607e9') },
    { name: 'Rosquinha recheada', description: 'Recheio de chocolate e confeitos coloridos', priceCents: 890, imageUrl: photo('1551024601-bec78aea704b') },
  ];
  for (const d of desserts) await call('POST', `/stores/${storeId}/products`, T, { categoryId: doces.id, ...d });
  step('bebidas e sobremesas');

  // 6. entregadores e cupons
  const carlos = await call('POST', '/couriers', T, { name: 'Carlos Henrique', phone: '(87) 90000-0101', vehicle: 'motorcycle', vehiclePlate: 'PEX1A23', payType: 'full_fee', payValue: 0 });
  await call('POST', '/couriers', T, { name: 'Rafael Souza', phone: '(87) 90000-0102', vehicle: 'motorcycle', payType: 'fixed_per_delivery', payValue: 700 });
  await call('POST', '/coupons', T, { code: 'PRIMEIRA10', description: '10% no primeiro pedido', type: 'percent', value: 10, maxDiscountCents: 1500, firstOrderOnly: true, isPublic: true });
  await call('POST', '/coupons', T, { code: 'FRETEGRATIS', description: 'Frete grátis acima de R$ 70', type: 'free_delivery', value: 0, minOrderCents: 7000, isPublic: true });
  step('2 entregadores e 2 cupons');

  // 7. pedidos de exemplo em todas as etapas do quadro
  if (WITH_ORDERS) {
    menu = await call('GET', `/stores/${storeId}/menu`, T);
    const cat = menu.categories.find((c) => c.id === pizzas.id);
    const f = (name) => cat.products.find((p) => p.name === name).id;
    const size = (name) => cat.sizes.find((s) => s.name === name).id;
    const prod = (name) => menu.categories.flatMap((c) => c.products).find((p) => p.name === name).id;
    const bordaOpt = (name) => menu.optionGroups.find((g) => g.name === 'Borda recheada').options.find((o) => o.name === name).id;
    const pizza = (sz, flavors, border) => ({ pizza: { categoryId: pizzas.id, sizeId: size(sz), flavorIds: flavors.map(f) }, quantity: 1, options: border ? [{ optionId: bordaOpt(border), quantity: 1 }] : [] });
    const item = (name, quantity = 1) => ({ productId: prod(name), quantity, options: [] });
    const order = (body) => call('POST', `/public/catalog/${SLUG}/stores/${STORE_SLUG}/orders`, null, body);
    const addr = (street, number, hood, extra = {}) => ({ street, number, neighborhoodId: hoods[hood], ...extra });
    const status = (id, s) => call('PUT', `/orders/${id}/status`, T, { status: s });

    const o1 = await order({ type: 'delivery', customer: { name: 'Juliana Ferraz', phone: '(87) 90000-1001' }, address: addr('Rua São José', '128', 'São Cristóvão', { reference: 'Portão verde' }), paymentMethod: 'cash', changeForCents: 10000, items: [pizza('Grande', ['Calabresa', 'Frango com Catupiry'], 'Catupiry'), item('Refrigerante 2 L')] });
    const o2 = await order({ type: 'delivery', customer: { name: 'Pedro Lins', phone: '(87) 90000-1002' }, address: addr('Rua Joaquim Nabuco', '56', 'Centro'), paymentMethod: 'pix', couponCode: 'PRIMEIRA10', items: [pizza('Média', ['Margherita']), item('Brownie com calda')] });
    const o3 = await order({ type: 'delivery', customer: { name: 'Ana Beatriz Rocha', phone: '(87) 90000-1003' }, address: addr('Rua Olavo Bilac', '890', 'Boa Vista', { complement: 'Apto 202' }), paymentMethod: 'credit_card', items: [pizza('Grande', ['Quatro Queijos', 'Pepperoni']), pizza('Broto', ['Portuguesa']), item('Suco natural 500 ml', 2)] });
    const o4 = await order({ type: 'pickup', customer: { name: 'Lucas Andrade', phone: '(87) 90000-1004' }, paymentMethod: 'debit_card', items: [pizza('Grande', ['Mussarela', 'Vegetariana'], 'Cheddar')] });
    const o5 = await order({ type: 'delivery', customer: { name: 'Fernanda Cavalcanti', phone: '(87) 90000-1005' }, address: addr('Rua Manoel Borba', '33', 'Alto Cardeal'), paymentMethod: 'cash', changeForCents: 10000, items: [pizza('Grande', ['Carne de Sol com Queijo Coalho']), item('Refrigerante 2 L')] });
    const o6 = await order({ type: 'delivery', customer: { name: 'Roberto Siqueira', phone: '(87) 90000-1006' }, address: addr('Rua do Rosário', '210', 'São Miguel'), paymentMethod: 'pix', items: [pizza('Média', ['Búfala com Espinafre', 'Margherita']), item('Tiramisù')] });
    const o7 = await order({ type: 'delivery', customer: { name: 'Camila Torres', phone: '(87) 90000-1007' }, address: addr('Rua Duque de Caxias', '74', 'Centro'), paymentMethod: 'pix', items: [pizza('Média', ['Pepperoni'])] });
    // pedido do iFood lançado pelo atendente
    await call('POST', `/stores/${storeId}/orders`, T, {
      channel: 'ifood',
      externalDisplayId: '7342',
      type: 'delivery',
      customer: { name: 'Marcos (iFood)' },
      address: { street: 'Rua Barão do Rio Branco', number: '15', neighborhoodName: 'Cohab' },
      paymentMethod: 'marketplace',
      items: [pizza('Grande', ['Portuguesa', 'Calabresa'])],
    });

    // etapas: o1 fica em "Pedido"; o2 e o3 em preparo; o4 pronto para retirar; o5 e o6 numa rota; o7 entregue
    for (const o of [o2, o3, o4, o5, o6, o7]) await status(o.id, 'preparing');
    await status(o4.id, 'dispatch');
    await call('POST', `/stores/${storeId}/deliveries`, T, { courierId: carlos.id, orderIds: [o5.id, o6.id] });
    await call('POST', `/stores/${storeId}/deliveries`, T, { courierId: carlos.id, orderIds: [o7.id], complete: true });
    step('8 pedidos de exemplo (Pedido, Fazendo, Pronto, uma rota em andamento e um entregue)');
    void o1;
  }

  console.log(`
Pronto! Acesso do dono (anote):
  Endereço do negócio: ${SLUG}
  E-mail:              ${EMAIL}
  Senha:               ${finalPassword}
Catálogo: /c/${SLUG}/${STORE_SLUG} no site (ou o subdomínio ${SLUG}.<seu domínio>)
${IN_MARKETPLACE ? 'A loja aparece no marketplace de Arcoverde/PE.' : 'A loja NÃO aparece no marketplace (use DEMO_MARKETPLACE=1 para mostrar).'}`);
}

main().catch((e) => {
  console.error(`\nErro: ${e.message}`);
  if (/já está em uso/.test(e.message)) console.error(`O endereço "${SLUG}" já existe. Use DEMO_SLUG=outro-nome ou desative/apague a loja antiga.`);
  process.exit(1);
});

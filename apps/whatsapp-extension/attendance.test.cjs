// node --test apps/whatsapp-extension/*.test.cjs
const test = require('node:test');
const assert = require('node:assert');
const { halfSwitched, phoneKey, numberIn, nameOf, find, asksHuman, served, minutesAgo } = require('./attendance.js');

test('mesmo número com e sem 55 e 9', () => {
  for (const n of ['5587999990001', '558799990001', '87999990001', '(87) 9999-0001']) assert.equal(phoneKey(n), '8799990001');
  assert.equal(phoneKey('12'), null);
  assert.equal(numberIn('+55 87 99999-0001'), '5587999990001');
  assert.equal(numberIn('Maria 2'), null);
});
test('robô em teste só atende as marcadas', () => {
  const care = { audience: 'test', testChats: [{ phone: '8799990001', name: 'Maria' }, { phone: null, name: 'Oxe' }] };
  assert.ok(served(care, { name: 'Outro nome', phone: '5587999990001' }));
  assert.ok(served(care, { name: 'Oxe', phone: null }));
  assert.ok(!served(care, { name: 'Maria', phone: '5511988887777' }));
  assert.ok(!served(care, { name: 'João', phone: null }));
  assert.ok(served({ audience: 'all' }, { name: 'João', phone: null }));
});
test('há quantos minutos', () => {
  const now = new Date(2026, 11, 16, 0, 10);
  assert.equal(minutesAgo('00:05', now), 5);
  assert.equal(minutesAgo('23:55', now), 15);
  assert.equal(minutesAgo('ontem', now), null);
  assert.equal(minutesAgo('', now), null);
});
test('conversa pela metade na troca', () => {
  const chat = (name, ...ids) => ({ name, messages: ids.map((id) => ({ id })) });
  assert.ok(halfSwitched(chat('Maria', 'a', 'b'), chat('João', 'a', 'b')));
  assert.ok(!halfSwitched(chat('Maria', 'a', 'b'), chat('João', 'c')));
  assert.ok(!halfSwitched(chat('Maria', 'a'), chat('Maria', 'a', 'b')));
  assert.ok(!halfSwitched(null, chat('João', 'c')));
});
test('situação da conversa', () => {
  const rows = [
    { phone: '8799990001', name: 'Maria', state: 'paused' },
    { phone: null, name: 'João', state: 'waiting' },
    { phone: '8711110000', name: 'Ana', state: 'paused' },
    { phone: '8722220000', name: 'Ana', state: 'off' },
  ];
  assert.equal(find(rows, { name: 'Outro nome', phone: '5587999990001' }).state, 'paused');
  assert.equal(find(rows, { name: 'Maria', phone: '5587888880000' }).state, 'auto'); // outra Maria
  assert.equal(find(rows, { name: 'Maria', phone: null }).state, 'paused');
  assert.equal(find(rows, { name: 'joão', phone: '5587888880000' }).state, 'waiting');
  assert.equal(find(rows, { name: 'Ana', phone: null }).state, 'off');
  assert.equal(find(rows, { name: 'Zé', phone: null }).state, 'auto');
});
test('conversa pelo número do pedido', () => {
  const list = [{ name: '+55 87 9999-0001' }, { name: 'Maria', phone: '5587999990002' }, { name: 'João' }, { name: 'Ana', phone: '87999990003' }, { name: 'Ana Trabalho', phone: '558799990003' }];
  assert.equal(nameOf('(87) 99999-0001', list), '+55 87 9999-0001');
  assert.equal(nameOf('87999990002', list), 'Maria');
  assert.equal(nameOf('87999990003', list), null); // dois nomes: não arrisca
  assert.equal(nameOf('87999990009', list), null);
  assert.equal(nameOf('', list), null);
});
test('cliente pede uma pessoa', () => {
  for (const s of ['Quero falar com um atendente', 'ATENDENTE', 'atendente, por favor', 'Chama alguém aí', 'não quero falar com robô', 'tem alguém aí?', 'Preciso falar com o responsável', 'atendimento humano'])
    assert.ok(asksHuman(s), s);
  for (const s of ['Quero um X-Burguer', 'A atendente foi ótima, obrigado', 'pizza para 4 pessoas', 'Quero falar do meu pedido', 'é aí na rua do dono do bar?', 'quero uma porção que serve 3 pessoas', 'quero uma pizza pra uma pessoa', ''])
    assert.ok(!asksHuman(s), s);
});

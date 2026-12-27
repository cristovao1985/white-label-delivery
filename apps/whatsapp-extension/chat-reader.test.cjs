// node --test apps/whatsapp-extension/
const test = require('node:test');
const assert = require('node:assert');
const { phoneOf, fromMessageId, readChat, settleOwn } = require('./chat-reader.js');

const page = (name, ids = []) => {
  const el = { getAttribute: () => name, textContent: name };
  return {
    querySelector: (s) => (s === '#main header' && name ? { querySelector: (q) => (q.includes('chat-title') ? el : null) } : null),
    querySelectorAll: () => ids.map((id) => ({ getAttribute: () => id })),
  };
};

test('telefone do cabeçalho', () => {
  assert.equal(phoneOf('+55 87 99999-0000'), '5587999990000');
  assert.equal(phoneOf('Maria 2'), null);
  assert.equal(phoneOf('12'), null);
});
test('identificador da mensagem', () => {
  assert.deepEqual(fromMessageId('false_5587999990000@c.us_3EB0'), { group: false, phone: '5587999990000' });
  assert.deepEqual(fromMessageId('false_123456789012345@lid_3EB0'), { group: false, phone: null });
  assert.equal(fromMessageId('false_1203@g.us_3EB0_5587999990000@c.us').group, true);
});
test('sequência de mensagens nossas: só a primeira vem marcada', () => {
  const own = (list) => settleOwn(list.map(([own, sender]) => ({ own, sender }))).map((m) => m.own);
  // resumo do pedido + aviso de etapa, e o cliente responde
  assert.deepEqual(own([[true, 'Loja'], [null, 'Loja'], [false, 'Ana'], [null, 'Ana'], [null, 'Loja']]), [true, true, false, false, true]);
  // foto e áudio não trazem o nome: valem como a anterior
  assert.deepEqual(own([[true, 'Loja'], [null, null], [false, 'Ana'], [null, null]]), [true, true, false, false]);
  // a primeira da tela veio cortada, sem a marca
  assert.deepEqual(own([[null, 'Loja'], [null, 'Ana'], [true, 'Loja'], [false, 'Ana']]), [true, false, true, false]);
  // sem nenhuma pista: é do cliente
  assert.deepEqual(own([[null, 'Ana']]), [false]);
  assert.equal(settleOwn([{ own: true, sender: 'Loja' }])[0].sender, null);
});
test('conversa aberta', () => {
  assert.equal(readChat(page('')), null);
  assert.deepEqual(readChat(page('Maria', ['false_5587999990000@c.us_A', 'true_5587999990000@c.us_B'])), { name: 'Maria', phone: '5587999990000', group: false });
  // troca de conversa: mensagens de dois contatos, não arrisca
  assert.equal(readChat(page('Maria', ['false_5587999990000@c.us_A', 'true_5587888880000@c.us_B'])).phone, null);
  assert.deepEqual(readChat(page('Família', ['false_1203@g.us_A_5587999990000@c.us'])), { name: 'Família', phone: null, group: true });
});

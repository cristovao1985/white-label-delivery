// Regras do atendimento, sem tela: de quem é a conversa e quando o cliente pede uma pessoa.
(function attach(root, api) {
  root.OxeAttendance = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis, (() => {
  /** Mesmo cliente com ou sem 55 e com ou sem o 9. A API usa a mesma regra (whatsapp.module.ts). */
  function phoneKey(raw) {
    const d = String(raw ?? '').replace(/\D/g, '');
    if (d.length < 10) return null;
    const local = d.length > 11 && d.startsWith('55') ? d.slice(2) : d;
    return local.length === 11 && local[2] === '9' ? local.slice(0, 2) + local.slice(3) : local;
  }

  /** contato não salvo aparece na lista pelo número */
  const numberIn = (name) => (/^\+?[\d\s().\-‑]+$/.test(name ?? '') && phoneKey(name) ? name.replace(/\D/g, '') : null);

  /**
   * Situação da conversa. Com os dois números conhecidos, só o número vale.
   * Só pelo nome e com mais de uma achada, fica a que mantém o robô fora.
   */
  function find(rows, chat) {
    const phone = phoneKey(chat.phone);
    const name = (chat.name ?? '').toLowerCase();
    const same = rows.filter((r) => (phone && r.phone ? r.phone === phone : !!name && r.name?.toLowerCase() === name));
    return ['waiting', 'off', 'paused'].map((s) => same.find((r) => r.state === s)).find(Boolean) ?? { state: 'auto', until: null };
  }

  /** Nome da conversa deste número. contacts: [{ name, phone }] já vistos. Com nomes diferentes para o mesmo número, não arrisca. */
  function nameOf(phone, contacts) {
    const key = phoneKey(phone);
    const names = new Set(contacts.filter((c) => key && c.name && phoneKey(c.phone ?? numberIn(c.name)) === key).map((c) => c.name));
    return names.size === 1 ? [...names][0] : null;
  }

  /** O robô atende esta conversa? Em teste, só as marcadas pela loja. */
  const served = (care, chat) => care.audience === 'all' || find((care.testChats ?? []).map((c) => ({ ...c, state: 'waiting' })), chat).state === 'waiting';

  /** Hora da lista ("14:20") há quantos minutos; null para "ontem" e datas */
  function minutesAgo(time, now = new Date()) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(time ?? '');
    return m ? (now.getHours() * 60 + now.getMinutes() - m[1] * 60 - m[2] + 1440) % 1440 : null;
  }

  /** Na troca, o WhatsApp mostra o nome novo com as mensagens (e o número) da conversa anterior por um instante. */
  function halfSwitched(before, now) {
    if (!before || !now || before.name === now.name) return false;
    const ids = new Set(before.messages.map((m) => m.id));
    return now.messages.some((m) => ids.has(m.id));
  }

  const PERSON = '(?:atendente|humano|pessoa|alguem|gerente|dono|dona|responsavel)';
  const ASKS = [
    new RegExp(`\\b(?:falar|conversar|chama|chamar|chame|transfere|transferir)\\b(?: \\w+){0,3} ${PERSON}\\b`),
    /\b(?:quero|queria|preciso|gostaria|prefiro)\b(?: \w+){0,3} (?:atendente|humano)\b/,
    /\btem (?:alguem|algum atendente)\b/,
    /^(?:um |uma )?(?:atendente|humano)(?: por favor| pfv?| humano| humana)?$/,
    /\batendimento humano\b/,
    /\bnao quero (?:falar|conversar)?(?: \w+){0,2} ?robo\b/,
  ];
  /** "quero falar com um atendente", "chama alguém aí", "atendente"… */
  function asksHuman(text) {
    const t = String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    return t.length <= 300 && ASKS.some((r) => r.test(t));
  }

  return { served, minutesAgo, halfSwitched, phoneKey, numberIn, nameOf, find, asksHuman };
})());

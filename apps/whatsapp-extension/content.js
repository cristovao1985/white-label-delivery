// Responde à janela da Oxe. É ela que pergunta, porque os relógios desta aba quase param quando ela fica escondida.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  if (msg?.type === 'SNAPSHOT') return void reply(OxeChatReader.snapshot(document));
  const job =
    msg?.type === 'OPEN_CHAT' && typeof msg.name === 'string'
      ? OxeChatSender.openChat(msg.name)
      : msg?.type === 'SEND' && typeof msg.text === 'string' && msg.text.trim() && msg.expect
        ? OxeChatSender.send(msg.text.trim(), msg.expect)
        : msg?.type === 'AUDIO' && typeof msg.id === 'string'
          ? OxeChatSender.readAudio(msg.id)
          : msg?.type === 'PHOTOS' && typeof msg.id === 'string'
            ? OxeChatSender.readPhotos(msg.id, msg.download === true)
            : msg?.type === 'FILE' && typeof msg.id === 'string'
              ? OxeChatSender.readFile(msg.id)
              : msg?.type === 'SHOW' && typeof msg.id === 'string'
                ? Promise.resolve(OxeChatSender.show(msg.id))
                : null;
  if (!job) return;
  job.then(reply, () => reply({ ok: false, error: 'O WhatsApp mudou a tela. Confira por lá.' }));
  return true; // a resposta vem depois
});

// botão na borda da tela, para abrir a Oxe sem procurar o ícone da extensão
const button = document.createElement('button');
button.textContent = 'Oxe';
button.title = 'Abrir a janela da Oxe';
Object.assign(button.style, {
  position: 'fixed', right: '0', top: '45%', zIndex: '9999', padding: '14px 7px', border: '0', borderRadius: '10px 0 0 10px',
  background: '#e53935', color: '#fff', font: '600 13px system-ui, sans-serif', writingMode: 'vertical-rl', cursor: 'pointer', boxShadow: '0 2px 8px rgba(0,0,0,.25)',
});
button.addEventListener('click', () => chrome.runtime.sendMessage({ type: 'OPEN_WINDOW' }).catch(() => {}));
document.body.append(button);

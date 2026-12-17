// Abre a janela da Oxe, ou traz para a frente a que já está aberta.
async function openWindow() {
  const url = chrome.runtime.getURL('window.html');
  const [ctx] = await chrome.runtime.getContexts({ contextTypes: ['TAB'], documentUrls: [url] });
  if (ctx) return chrome.windows.update(ctx.windowId, { focused: true });
  return chrome.windows.create({ url, type: 'popup', state: 'maximized' });
}

chrome.action.onClicked.addListener(openWindow);
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender.id === chrome.runtime.id && msg?.type === 'OPEN_WINDOW') openWindow();
});

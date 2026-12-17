// Relógio em um Worker: o navegador não o atrasa quando a janela fica escondida.
setInterval(() => postMessage('tick'), 1000);
onmessage = ({ data: { id, ms } }) => setTimeout(() => postMessage(id), ms);

// impressões sem janela, uma de cada vez (várias juntas embaralham a fila da impressora)
let queue: Promise<void> = Promise.resolve();

/**
 * Monta a página num quadro oculto e imprime.
 * Sem pedir confirmação só no Chrome aberto com --kiosk-printing; nos outros, aparece a janela de impressão.
 */
export function printHtml(make: () => Promise<string>) {
  queue = queue.then(async () => {
    const html = await make();
    await new Promise<void>((done) => {
      const frame = document.createElement('iframe');
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
      frame.onload = () => {
        try {
          frame.contentWindow?.focus();
          frame.contentWindow?.print();
        } finally {
          // print() espera a janela fechar; um respiro antes da próxima
          setTimeout(() => {
            frame.remove();
            done();
          }, 1500);
        }
      };
      frame.srcdoc = html;
      document.body.appendChild(frame);
    });
  }).catch(() => undefined); // uma impressão com problema não segura as próximas
  return queue;
}

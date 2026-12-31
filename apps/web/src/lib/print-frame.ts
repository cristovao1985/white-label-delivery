import { notify } from './notify';
import { NoProgram, printJob, readSetup, sendTo } from './printers';

const cashierPrinter = () => readSetup()?.printers.cashier;

// impressões sem janela, uma de cada vez (várias juntas embaralham a fila da impressora)
let queue: Promise<void> = Promise.resolve();

/**
 * Papel do caixa. Com impressora escolhida em Impressoras, sai direto nela; sem isso, a página vai para um quadro
 * oculto e o navegador abre a janela de impressão.
 */
export function printHtml(make: () => Promise<string>, title = 'Oxe Delivery') {
  queue = queue
    .then(async () => {
      const html = await make();
      if (!(await direct(html, title))) await printFrame(html);
    })
    .catch(() => undefined); // uma impressão com problema não segura as próximas
  return queue;
}

/** Papel automático do caixa: com impressora escolhida, fica guardado até sair, e nunca abre a janela sozinho. */
export async function printAuto(make: () => Promise<string>, title: string) {
  if (!cashierPrinter()) return printHtml(make, title);
  await printJob('cashier', title, await make());
}

/** Imprime no clique: direto na impressora do caixa ou pela janela, que precisa abrir já para o navegador não bloquear. */
export async function printClick(title: string, make: () => string | Promise<string>, size = 'width=380,height=760') {
  if (cashierPrinter()) {
    try {
      const html = await make();
      if (!(await direct(html, title))) await printFrame(html);
    } catch (e) {
      notify.warning('Não foi possível imprimir', (e as Error).message);
    }
    return;
  }
  const w = window.open('', '_blank', size);
  if (!w) return;
  w.document.write('<p style="font:14px sans-serif;padding:16px">Preparando a impressão…</p>');
  let html: string;
  try {
    html = (await make()).replace('</body>', '<script>window.onload = () => { window.print(); setTimeout(() => window.close(), 300) }</script></body>');
  } catch (e) {
    const p = document.createElement('p');
    p.textContent = (e as Error).message;
    p.style.cssText = 'font:14px sans-serif;padding:16px;color:#b91c1c';
    html = p.outerHTML;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}

/** true: resolvido (saiu, ou já avisou). false: imprima pelo navegador. */
async function direct(html: string, title: string) {
  const printer = cashierPrinter();
  if (!printer) return false;
  try {
    await sendTo('cashier', title, html);
    notify.success('Enviado para a impressora', printer);
    return true;
  } catch (e) {
    // programa fechado: nada saiu, e a janela do navegador resolve desta vez
    if (e instanceof NoProgram) {
      notify.warning(e.message, 'Abra o programa para imprimir direto. Desta vez, use a janela do navegador.');
      return false;
    }
    notify.warning('O papel não saiu no caixa', `${(e as Error).message} Confira a impressora e imprima de novo.`);
    return true;
  }
}

async function printFrame(html: string) {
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
}

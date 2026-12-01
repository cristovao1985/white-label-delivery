/**
 * Modelo de e-mail transacional: HTML em tabelas com estilos inline (funciona no Gmail, Outlook e celular)
 * e versão em texto puro. Sem imagens externas obrigatórias: a marca aparece como selo com a inicial
 * quando não há logo em https (imagens em base64 são bloqueadas pela maioria dos leitores de e-mail).
 */

export interface EmailBrand {
  name: string;
  color: string;
  logoUrl?: string | null;
  /** logo em texto (ex.: "Oxe!"): aparece grande no cabeçalho, no lugar do selo + nome */
  logoText?: string;
}

export interface EmailContent {
  brand: EmailBrand;
  /** texto que aparece ao lado do assunto na caixa de entrada */
  preheader: string;
  title: string;
  /** parágrafos (texto puro; o modelo escapa o HTML) */
  paragraphs: string[];
  button?: { label: string; url: string };
  /** quadro de informações: rótulo → valor */
  details?: { label: string; value: string }[];
  /** observação pequena abaixo do botão */
  note?: string;
  /** rodapé: quem enviou */
  footer: string;
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Texto do botão preto ou branco, conforme a cor de fundo (contraste). */
function contrastText(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#111111' : '#ffffff';
}

const safeColor = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#FFCC00');

export function renderEmail(c: EmailContent): { html: string; text: string } {
  const color = safeColor(c.brand.color);
  const onColor = contrastText(color);
  const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const logo =
    c.brand.logoUrl && /^https:\/\//i.test(c.brand.logoUrl)
      ? `<img src="${escapeHtml(c.brand.logoUrl)}" width="44" height="44" alt="" style="display:block;width:44px;height:44px;border-radius:10px;background:#ffffff;object-fit:contain">`
      : `<div style="width:44px;height:44px;line-height:44px;border-radius:10px;background:#ffffff;color:${color};font:700 20px ${font};text-align:center">${escapeHtml(c.brand.name.charAt(0).toUpperCase())}</div>`;

  const paragraphs = c.paragraphs.map((p) => `<p style="margin:0 0 14px;font:16px/1.55 ${font};color:#3f3f46">${escapeHtml(p)}</p>`).join('');

  const details = c.details?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 22px;background:#f4f4f5;border-radius:10px">
        ${c.details
          .map(
            (d) => `<tr>
              <td style="padding:10px 16px;font:13px ${font};color:#71717a;white-space:nowrap;vertical-align:top">${escapeHtml(d.label)}</td>
              <td style="padding:10px 16px 10px 0;font:600 14px ${font};color:#18181b;word-break:break-all">${escapeHtml(d.value)}</td>
            </tr>`,
          )
          .join('')}
      </table>`
    : '';

  const button = c.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 18px">
        <tr><td bgcolor="${color}" style="border-radius:10px">
          <a href="${escapeHtml(c.button.url)}" target="_blank" style="display:inline-block;padding:14px 26px;font:600 16px ${font};color:${onColor};text-decoration:none;border-radius:10px">${escapeHtml(c.button.label)}</a>
        </td></tr>
      </table>
      <p style="margin:0 0 18px;font:12px/1.5 ${font};color:#a1a1aa">Se o botão não funcionar, copie e cole no navegador:<br><a href="${escapeHtml(c.button.url)}" style="color:#71717a;word-break:break-all">${escapeHtml(c.button.url)}</a></p>`
    : '';

  const note = c.note ? `<p style="margin:0;padding-top:16px;border-top:1px solid #e4e4e7;font:13px/1.5 ${font};color:#71717a">${escapeHtml(c.note)}</p>` : '';

  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(c.title)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f5">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(c.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5">
  <tr><td align="center" style="padding:28px 12px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e4e4e7">
      <tr><td bgcolor="${color}" style="padding:20px 28px">
        ${
          c.brand.logoText
            ? `<div style="font:italic 900 30px/1 ${font};color:${onColor};letter-spacing:-0.5px">${escapeHtml(c.brand.logoText)}</div>`
            : `<table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td style="padding-right:12px">${logo}</td>
          <td style="font:700 18px ${font};color:${onColor}">${escapeHtml(c.brand.name)}</td>
        </tr></table>`
        }
      </td></tr>
      <tr><td style="padding:30px 28px 26px">
        <h1 style="margin:0 0 16px;font:700 22px/1.3 ${font};color:#18181b">${escapeHtml(c.title)}</h1>
        ${paragraphs}
        ${details}
        ${button}
        ${note}
      </td></tr>
    </table>
    <p style="margin:18px 0 0;font:12px/1.5 ${font};color:#a1a1aa;text-align:center">${escapeHtml(c.footer)}</p>
  </td></tr>
</table>
</body></html>`;

  const text = [
    c.title,
    '',
    ...c.paragraphs.flatMap((p) => [p, '']),
    ...(c.details?.length ? [...c.details.map((d) => `${d.label}: ${d.value}`), ''] : []),
    ...(c.button ? [`${c.button.label}: ${c.button.url}`, ''] : []),
    ...(c.note ? [c.note, ''] : []),
    '—',
    c.footer,
  ].join('\n');

  return { html, text };
}

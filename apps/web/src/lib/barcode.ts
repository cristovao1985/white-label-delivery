/*
 * Código de barras Code 128 (conjunto C: só números, dois por símbolo), o que todo leitor de balcão lê.
 * Cada símbolo são 6 larguras (barra, espaço, barra…) que somam 11 módulos.
 */
const PATTERNS =
  '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232'.split(
    ' ',
  );
const START_C = 105;
const STOP = '2331112';

/** Larguras das barras e espaços, começando por uma barra. */
export function code128(digits: string) {
  if (!/^(\d\d)+$/.test(digits)) throw new Error('Código de barras: só números, em quantidade par');
  const values = digits.match(/\d\d/g)!.map(Number);
  const check = values.reduce((sum, v, i) => sum + v * (i + 1), START_C) % 103;
  return [START_C, ...values, check].map((v) => PATTERNS[v]).join('') + STOP;
}

/** Desenho do código, com a margem branca que o leitor precisa dos dois lados. */
export function barcodeSvg(digits: string, { widthMm, heightMm }: { widthMm: number; heightMm: number }) {
  const quiet = 10;
  let x = quiet;
  let bars = '';
  [...code128(digits)].forEach((w, i) => {
    if (i % 2 === 0) bars += `<rect x="${x}" y="0" width="${w}" height="10"/>`;
    x += Number(w);
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x + quiet} 10" preserveAspectRatio="none" shape-rendering="crispEdges" style="display:block;margin:0 auto;width:${widthMm}mm;height:${heightMm}mm"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${bars}</g></svg>`;
}

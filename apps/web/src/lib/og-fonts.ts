import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

type Font = { name: string; data: Buffer; weight: 400 | 700 | 900; style: 'normal' };
let fonts: Promise<Font[]> | null = null;

/** Inter (400, 700 e 900) para as imagens geradas no servidor (next/og). */
export function loadOgFonts() {
  fonts ??= Promise.all(
    ([400, 700, 900] as const).map(async (weight) => ({
      name: 'Inter',
      data: await readFile(join(process.cwd(), 'public', 'fonts', `inter-latin-${weight}-normal.woff`)),
      weight,
      style: 'normal' as const,
    })),
  );
  return fonts;
}

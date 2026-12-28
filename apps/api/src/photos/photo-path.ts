import { createHash } from 'node:crypto';

export type PhotoKind = 'produto' | 'categoria' | 'logo' | 'capa';

/** Versão da foto, a partir da imagem inteira ou do 'data:<md5>' que o banco devolve em image_ref(). */
export const photoVersion = (v: string) => (/^data:[0-9a-f]{32}$/.test(v) ? v.slice(5) : createHash('md5').update(v).digest('hex')).slice(0, 12);

/**
 * Endereço da foto no site (apps/web/src/app/fotos), em vez da imagem em base64 dentro da página.
 * Muda quando a foto muda, por isso o navegador pode guardar para sempre. Link https fica como está.
 */
export function photoPath(kind: PhotoKind, key: string, v: string | null) {
  return v?.startsWith('data:') ? `/fotos/${kind}/${key}/${photoVersion(v)}.webp` : v;
}

/** Logo e capa da marca. */
export const brandPhotos = <T extends { logoUrl: string | null; coverUrl: string | null }>(slug: string, b: T): T => ({
  ...b,
  logoUrl: photoPath('logo', slug, b.logoUrl),
  coverUrl: photoPath('capa', slug, b.coverUrl),
});

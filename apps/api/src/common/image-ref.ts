import { applyDecorators } from '@nestjs/common';
import { Matches, MaxLength } from 'class-validator';

/**
 * Foto de produto: link (https://…) ou a própria imagem em base64 (data:image/jpeg;base64,…).
 * SVG fica de fora (pode carregar script). O painel já reduz a foto antes de enviar (~800 px, JPEG).
 */
export const IMAGE_REF = /^(https?:\/\/\S+|data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+={0,2})$/i;

/** ~1 MB de imagem em base64 (4/3 do tamanho original) */
export const IMAGE_REF_MAX = 1_400_000;

export const isImageRef = (v: string) => v.length <= IMAGE_REF_MAX && IMAGE_REF.test(v);

export function IsImageRef() {
  return applyDecorators(
    MaxLength(IMAGE_REF_MAX, { message: 'Foto grande demais (máximo 1 MB)' }),
    Matches(IMAGE_REF, { message: 'Foto inválida: use um link https:// ou uma imagem PNG, JPG, WebP ou GIF' }),
  );
}

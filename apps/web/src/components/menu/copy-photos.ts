import { fileToDataUrl } from '@/components/menu/image-field';
import { api, auth, type Menu } from '@/lib/api';

export interface CopyProgress {
  done: number;
  total: number;
  failed: number;
}

/**
 * Copia para dentro do sistema as fotos dos produtos que ainda são links de outro site
 * (ex.: as que vieram na importação de outra plataforma). Assim, se o outro site sair do ar,
 * as fotos continuam. Cada foto é baixada pela rota /api/foto, reduzida como uma foto enviada
 * (800 px, JPEG) e gravada no produto. A que não der para copiar continua pelo link.
 */
export async function copyExternalPhotos(storeId: string, onProgress: (p: CopyProgress) => void): Promise<CopyProgress> {
  const menu = await api<Menu>(`/stores/${storeId}/menu`);
  const todo = menu.categories.flatMap((c) => c.products).filter((p) => p.imageUrl && /^https?:\/\//i.test(p.imageUrl));
  const p: CopyProgress = { done: 0, total: todo.length, failed: 0 };
  onProgress({ ...p });

  // mesma foto em vários produtos: baixa uma vez
  const cache = new Map<string, Promise<string>>();
  const convert = (url: string) => {
    if (!cache.has(url)) {
      cache.set(
        url,
        (async () => {
          const res = await fetch('/api/foto', {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${auth.token}` },
            body: JSON.stringify({ url }),
          });
          if (!res.ok) throw new Error(await res.text());
          const blob = await res.blob();
          return fileToDataUrl(new File([blob], 'foto', { type: blob.type }), 'photo');
        })(),
      );
    }
    return cache.get(url)!;
  };

  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const prod = todo[next++];
      try {
        const imageUrl = await convert(prod.imageUrl!);
        await api(`/products/${prod.id}`, { method: 'PATCH', json: { imageUrl }, notify: false });
      } catch {
        p.failed++;
      }
      p.done++;
      onProgress({ ...p });
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return p;
}

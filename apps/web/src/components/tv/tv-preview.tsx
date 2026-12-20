'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { TvProgram } from '@/lib/tv';

/** Prévia da Oxe TV no painel: a mesma página da TV (public/oxe-tv.js), num quadro pequeno. */
export function TvPreview({ program, images }: { program: TvProgram; images: Record<string, string> }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const send = useCallback(() => {
    frame.current?.contentWindow?.postMessage({ oxeTv: program, images }, window.location.origin);
  }, [program, images]);
  useEffect(() => {
    send();
    const ready = (e: MessageEvent) => {
      if (e.source === frame.current?.contentWindow && e.data === 'oxe-tv-pronta') send();
    };
    window.addEventListener('message', ready);
    return () => window.removeEventListener('message', ready);
  }, [send]);
  return <iframe ref={frame} src="/tv?previa=1" title="Prévia da TV" tabIndex={-1} className="pointer-events-none block h-full w-full border-0 bg-zinc-950" />;
}

'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ScanLine } from 'lucide-react';
import { Alert, Modal } from '@/components/ui';

interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
type DetectorClass = { new (o: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> };
const detectorClass = () => (window as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector;

let supported = false;
const listeners = new Set<() => void>();
let asked = false;
function watch(cb: () => void) {
  listeners.add(cb);
  if (!asked) {
    asked = true;
    detectorClass()
      ?.getSupportedFormats()
      .then((f) => {
        supported = f.includes('qr_code') && !!navigator.mediaDevices?.getUserMedia;
        listeners.forEach((l) => l());
      })
      .catch(() => {});
  }
  return () => {
    listeners.delete(cb);
  };
}
/** Celular que lê códigos pelo próprio navegador (Android com Chrome). No iPhone, a câmera do aparelho abre a conta. */
export const useCanScan = () => useSyncExternalStore(watch, () => supported, () => false);

/** Câmera aberta até ler a comanda. onRead devolve o que dizer quando o código não serve (e a câmera continua). */
export function ScanTabModal({ onRead, onClose }: { onRead: (text: string) => string | null; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const read = useRef(onRead);
  useEffect(() => {
    read.current = onRead;
  });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let alive = true;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const Detector = detectorClass();
    (async () => {
      if (!Detector) throw new Error('sem leitor');
      const formats = (await Detector.getSupportedFormats()).filter((f) => f === 'qr_code' || f === 'code_128');
      const detector = new Detector({ formats });
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (!alive || !video.current) return stream.getTracks().forEach((t) => t.stop());
      video.current.srcObject = stream;
      await video.current.play();
      const look = async () => {
        if (!alive || !video.current) return;
        const found = await detector.detect(video.current).catch(() => []);
        if (!alive) return;
        if (found.length) {
          const problem = read.current(found[0].rawValue);
          if (problem === null) {
            navigator.vibrate?.(50);
            alive = false;
            return;
          }
          setNotice(problem);
        }
        timer = setTimeout(look, 250);
      };
      void look();
    })().catch((e: Error) => {
      if (!alive) return;
      setError(e.name === 'NotAllowedError' ? 'A câmera está bloqueada. Libere nas permissões do site ou digite o número da mesa.' : 'Não foi possível abrir a câmera. Digite o número da mesa.');
    });
    return () => {
      alive = false;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <Modal title="Ler comanda" onClose={onClose}>
      <div className="flex flex-col gap-3">
        {error ? (
          <Alert>{error}</Alert>
        ) : (
          <>
            <video ref={video} muted playsInline className="aspect-square w-full rounded-2xl bg-zinc-900 object-cover" />
            <p role="status" className={`text-center ${notice ? 'font-medium text-red-800' : 'text-zinc-700'}`}>
              {notice || 'Aponte para o QR Code da comanda.'}
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}

export function ScanButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="Ler comanda com a câmera" className="flex min-h-12 shrink-0 items-center gap-2 rounded-xl border border-zinc-300 bg-white px-3 font-medium">
      <ScanLine aria-hidden className="h-5 w-5" /> Ler
    </button>
  );
}

/**
 * Tela de espera das páginas do cliente (cardápio, unidades, pedido).
 * A logo vai desenhada aqui dentro, igual a /oxe-icon.svg: aparece na hora, sem esperar outro arquivo.
 */
export function OxeLoading({ text }: { text: string }) {
  return (
    <div role="status" className="flex min-h-screen flex-col items-center justify-center gap-4 bg-zinc-50 p-10 text-center">
      <svg viewBox="0 0 64 64" aria-hidden="true" className="h-24 w-24 animate-[kiosk-pulse_1.6s_ease-in-out_infinite]">
        <rect width="64" height="64" rx="14" fill="#FFCC00" />
        <text x="32" y="33" textAnchor="middle" fontFamily="Arial Black, Arial, Helvetica, sans-serif" fontSize="21" fontWeight="900" fontStyle="italic" fill="#111111">
          Oxe!
        </text>
        <text x="32" y="45" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="8" fontWeight="700" fill="#111111">
          Delivery
        </text>
      </svg>
      <p className="text-zinc-500">{text}</p>
    </div>
  );
}

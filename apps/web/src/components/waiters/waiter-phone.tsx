'use client';

import Link from 'next/link';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { Button, Modal } from '@/components/ui';
import { notify } from '@/lib/notify';
import { WAITER_APP_PATH } from '@/lib/waiter-app';

/** Como o garçom usa o próprio celular: endereço, QR e o que cadastrar. */
export function WaiterPhoneModal({ usesWaiters, onClose }: { usesWaiters: boolean; onClose: () => void }) {
  const [qr, setQr] = useState('');
  const url = `${window.location.origin}${WAITER_APP_PATH}`;
  useEffect(() => {
    QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 1, width: 360 }).then(setQr);
  }, [url]);
  return (
    <Modal
      title="Garçom no celular"
      onClose={onClose}
      footer={
        <Button onClick={() => navigator.clipboard.writeText(url).then(() => notify.success('Endereço copiado'))}>Copiar o endereço</Button>
      }
    >
      <div className="flex flex-col gap-5 sm:flex-row">
        {qr && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qr} alt="QR do site do garçom" className="mx-auto h-44 w-44 shrink-0 sm:mx-0" style={{ imageRendering: 'pixelated' }} />
        )}
        <div className="flex flex-col gap-3 text-sm text-zinc-800">
          <p>O garçom vê as mesas e lança o pedido pelo celular dele. O pedido cai no quadro e na cozinha na hora.</p>
          <ol className="flex list-decimal flex-col gap-2 pl-5">
            <li>
              Em{' '}
              <Link href="/painel/equipe" className="font-medium underline underline-offset-2">
                Equipe
              </Link>
              , cadastre a pessoa com a função <strong>Garçom / Balcão</strong>. O dono é quem cadastra.
            </li>
            {usesWaiters && (
              <li>
                Em <strong>Garçons → Cadastro</strong>, use o <strong>mesmo WhatsApp</strong>: as mesas e a taxa de serviço ficam no nome dele.
              </li>
            )}
            <li>No celular do garçom, aponte a câmera para o QR ou digite o endereço abaixo, e entre com o acesso criado.</li>
          </ol>
          <p className="select-all break-all rounded-lg bg-zinc-100 px-3 py-2 font-medium">{url}</p>
        </div>
      </div>
    </Modal>
  );
}

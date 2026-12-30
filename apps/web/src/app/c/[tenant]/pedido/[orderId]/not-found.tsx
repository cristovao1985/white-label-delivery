import { BackToMenuLink, OxeNotice, SiteLink } from '@/components/site/oxe-notice';

export default function OrderNotFound() {
  return (
    <OxeNotice title="Não encontramos este pedido" text="O link pode estar incompleto. Tente abrir de novo pela mensagem que você recebeu.">
      <div className="flex flex-wrap justify-center gap-3">
        <BackToMenuLink />
        <SiteLink href="/pedidos" light>
          Meus pedidos
        </SiteLink>
      </div>
    </OxeNotice>
  );
}

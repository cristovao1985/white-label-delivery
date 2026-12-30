import { OxeNotice, SiteLink, SuggestStoreLink } from '@/components/site/oxe-notice';

/** Loja que não existe: endereço digitado errado, ou loja que ainda não vende pela plataforma. */
export default function StoreNotFound() {
  return (
    <OxeNotice title="Não encontramos esta loja" text="Confira se o endereço está certinho.">
      <section className="w-full max-w-md rounded-3xl bg-white p-6 shadow-lg sm:p-8">
        <h2 className="text-xl font-bold">Que tal indicar uma loja?</h2>
        <p className="mt-2 text-zinc-700">Se ela ainda não está aqui, conte para a gente. Vamos tentar trazer!</p>
        <div className="mt-5 flex flex-col gap-3">
          <SuggestStoreLink />
          <SiteLink href="/" light>
            Ver lojas da cidade
          </SiteLink>
        </div>
      </section>
    </OxeNotice>
  );
}

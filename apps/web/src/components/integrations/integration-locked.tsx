import { Lock } from 'lucide-react';

/** Card de um app de delivery que a plataforma ainda não liberou para a loja (contratado à parte). */
export function IntegrationLocked({ title, description }: { title: string; description: string }) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-white p-5 ring-1 ring-zinc-200">
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-zinc-600">{description}</p>
      </div>
      <p className="flex items-start gap-2 rounded-xl bg-zinc-100 p-3 text-sm text-zinc-700">
        <Lock className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          Esta integração é contratada à parte, por loja. Fale com o nosso suporte para liberar o {title} nesta loja; depois disso, é só preencher os dados aqui.
        </span>
      </p>
    </section>
  );
}

import { redirect } from 'next/navigation';

/** Endereço antigo do login (links de e-mail e do site): o login agora fica dentro do app do painel. */
export default async function OldLoginPage({ searchParams }: PageProps<'/entrar'>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) if (typeof v === 'string') q.set(k, v);
  redirect(`/painel/entrar${q.size ? `?${q}` : ''}`);
}

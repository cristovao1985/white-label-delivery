import { redirect } from 'next/navigation';

/** Não há autocadastro: as contas são criadas pela plataforma a partir do formulário. */
export default function SignupPage() {
  redirect('/para-empresas#solicitar');
}

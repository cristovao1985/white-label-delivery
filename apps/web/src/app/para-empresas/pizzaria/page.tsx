import { LandingPage, landingMeta } from '@/components/site/landing-page';

export const metadata = landingMeta('pizzaria');

export default function Page() {
  return <LandingPage slug="pizzaria" />;
}

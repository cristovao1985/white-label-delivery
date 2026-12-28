import { LandingPage, landingMeta } from '@/components/site/landing-page';

export const metadata = landingMeta('hamburgueria');

export default function Page() {
  return <LandingPage slug="hamburgueria" />;
}

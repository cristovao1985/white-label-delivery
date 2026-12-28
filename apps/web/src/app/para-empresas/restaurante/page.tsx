import { LandingPage, landingMeta } from '@/components/site/landing-page';

export const metadata = landingMeta('restaurante');

export default function Page() {
  return <LandingPage slug="restaurante" />;
}

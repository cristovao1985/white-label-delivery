import { ANDROID_APP_CERTS, ANDROID_APP_ID } from '@/lib/android-app';

/** Diz ao Android que o app do cliente é deste site (abre em tela cheia, sem a barra do navegador). */
export function GET() {
  return Response.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: ANDROID_APP_ID, sha256_cert_fingerprints: ANDROID_APP_CERTS },
    },
  ]);
}

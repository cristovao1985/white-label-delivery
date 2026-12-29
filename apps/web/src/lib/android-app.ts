/** App do cliente na Play Store (apps/cliente-android). */
export const ANDROID_APP_ID = 'com.oxedelivery.app';

/**
 * Digitais (SHA-256) das chaves que assinam o app: sem a certa, o app abre com a barra do navegador.
 * São públicas. Depois do primeiro envio, some aqui a "chave de assinatura do app" que a Play Store mostra
 * em Configuração > Integridade do app: é ela que assina o que o cliente baixa.
 */
export const ANDROID_APP_CERTS: string[] = [
  // chave de envio (arquivo instalado direto no celular)
  '97:F2:C5:E4:15:2E:E8:9E:89:AA:5C:9D:77:0D:B1:85:CA:1C:C3:19:E2:B7:09:C8:8F:41:71:46:9A:B3:70:73',
];

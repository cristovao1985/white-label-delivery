/** App do cliente na Play Store (apps/cliente-android). */
export const ANDROID_APP_ID = 'com.oxedelivery.app';

/**
 * Digitais (SHA-256) das chaves que assinam o app: sem a certa, o app abre com a barra do navegador.
 * São públicas. Se o Google trocar a chave do app, some a nova aqui: no Play Console, em Protected with Play >
 * Play Store protection > Play app signing > Copy all certificate fingerprints.
 */
export const ANDROID_APP_CERTS: string[] = [
  // chave de envio (arquivo instalado direto no celular)
  '97:F2:C5:E4:15:2E:E8:9E:89:AA:5C:9D:77:0D:B1:85:CA:1C:C3:19:E2:B7:09:C8:8F:41:71:46:9A:B3:70:73',
  // chaves de assinatura da Play Store, criadas pelo Google em 30/12/2026 (clássica, pós-quântica e anterior)
  '24:BE:3D:90:83:22:8E:77:83:F1:D3:81:03:11:99:5E:FC:B3:6A:5B:41:5F:A0:86:53:AE:54:CB:B3:02:C5:EE',
  'A0:A2:6E:5E:11:96:94:4E:55:EE:75:55:E4:E2:D2:3E:46:92:AA:06:CF:02:42:0C:50:43:D3:69:1C:07:85:58',
  '38:B1:F4:8B:E4:54:9B:4F:70:F5:E8:D2:B0:95:85:B4:C6:DD:A6:88:CB:2F:FC:85:C7:38:22:1F:2E:8A:4A:B6',
];

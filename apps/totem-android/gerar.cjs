/**
 * Gera o APK do totem sem Gradle: aapt2 → javac → d8 → zipalign → apksigner (Android SDK + JDK 17).
 *   node apps/totem-android/gerar.cjs                     → apps/web/public/totem.apk
 *   node apps/totem-android/gerar.cjs <url> <saida.apk>   → teste (ex.: http://localhost:3000/totem)
 * Mudou o aplicativo? Suba VERSAO: o Android só atualiza para um número maior.
 * A chave fica FORA do git (TOTEM_CHAVE ou Projetos/oxe-totem-chave). Sem ela não dá para atualizar quem já instalou.
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process');
const VERSAO = 2;
const aqui = __dirname, url = process.argv[2] || 'https://oxedelivery.com/totem', saida = path.resolve(process.argv[3] || path.join(aqui, '../web/public/totem.apk'));
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT, bt = path.join(sdk, 'build-tools/36.0.0'), jar = path.join(sdk, 'platforms/android-35/android.jar');
// JAVA_HOME pode apontar para um JDK já removido: aí vale o java do PATH
const java = process.env.JAVA_HOME && fs.existsSync(path.join(process.env.JAVA_HOME, 'bin')) ? path.join(process.env.JAVA_HOME, 'bin') : '', exe = (n) => (java ? path.join(java, n) : n);
const run = (c, a) => execFileSync(c, a, { stdio: ['ignore', 'pipe', 'inherit'] });

const chave = process.env.TOTEM_CHAVE || path.resolve(aqui, '../../../oxe-totem-chave'), ks = path.join(chave, 'oxe-totem.keystore'), senhaArq = path.join(chave, 'senha.txt');
if (!fs.existsSync(ks)) {
  if (process.env.TOTEM_CHAVE || !process.argv.includes('--criar-chave')) throw Error(`Chave não encontrada em ${chave}. Só na primeira vez de todas, use --criar-chave.`);
  fs.mkdirSync(chave, { recursive: true });
  fs.writeFileSync(senhaArq, crypto.randomBytes(24).toString('hex'));
  run(exe('keytool'), ['-genkeypair', '-keystore', ks, '-storetype', 'PKCS12', '-alias', 'totem', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '20000', '-dname', 'CN=Oxe Delivery', '-storepass:file', senhaArq]);
}

const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'totem-'));
const t = (...p) => path.join(tmp, ...p);
try {
  fs.writeFileSync(t('AndroidManifest.xml'), fs.readFileSync(path.join(aqui, 'AndroidManifest.xml'), 'utf8').replace('__URL__', url).replace('__HTTP__', String(url.startsWith('http:'))));
  run(path.join(bt, 'aapt2'), ['compile', '--dir', path.join(aqui, 'res'), '-o', t('res.zip')]);
  run(path.join(bt, 'aapt2'), ['link', '-I', jar, '--manifest', t('AndroidManifest.xml'), '--min-sdk-version', '23', '--target-sdk-version', '34', '--version-code', String(VERSAO), '--version-name', `${VERSAO}.0`, '-o', t('base.apk'), t('res.zip')]);
  const src = path.join(aqui, 'src/com/oxedelivery/totem');
  run(exe('javac'), ['-encoding', 'UTF-8', '-source', '8', '-target', '8', '-Xlint:-options', '-nowarn', '-bootclasspath', [jar, path.join(bt, 'core-lambda-stubs.jar')].join(path.delimiter), '-d', t('classes'), ...fs.readdirSync(src).map((f) => path.join(src, f))]);
  const classes = fs.readdirSync(t('classes/com/oxedelivery/totem')).map((f) => t('classes/com/oxedelivery/totem', f));
  run(exe('java'), ['-cp', path.join(bt, 'lib/d8.jar'), 'com.android.tools.r8.D8', '--release', '--min-api', '23', '--lib', jar, '--output', tmp, ...classes]);
  run(exe('jar'), ['uf', t('base.apk'), '-C', tmp, 'classes.dex']);
  run(path.join(bt, 'zipalign'), ['-f', '4', t('base.apk'), t('ok.apk')]);
  fs.mkdirSync(path.dirname(saida), { recursive: true });
  run(exe('java'), ['-jar', path.join(bt, 'lib/apksigner.jar'), 'sign', '--ks', ks, '--ks-key-alias', 'totem', '--ks-pass', `file:${senhaArq}`, '--v4-signing-enabled', 'false', '--out', saida, t('ok.apk')]);
  run(exe('java'), ['-jar', path.join(bt, 'lib/apksigner.jar'), 'verify', '--min-sdk-version', '23', saida]);
  console.log(`ok: ${saida} (${Math.round(fs.statSync(saida).size / 1024)} KB) → ${url}`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

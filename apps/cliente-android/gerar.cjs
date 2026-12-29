/**
 * Gera o app do cliente (vitrine) para Android.
 *   node apps/cliente-android/gerar.cjs                        → oxe-cliente.apk (instalar) e oxe-cliente.aab (Play Store)
 *   node apps/cliente-android/gerar.cjs http://localhost:3000  → teste no emulador
 * Saída em Projetos/oxe-cliente-app. Precisa de Android SDK 36, JDK 17 e Gradle 8.
 * A chave de envio fica FORA do git (CLIENTE_CHAVE ou Projetos/oxe-cliente-chave): guarde uma cópia.
 * Trocou a chave? Atualize a digital em apps/web/src/lib/android-app.ts, senão o app mostra a barra do navegador.
 */
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process');
const aqui = __dirname, projetos = path.resolve(aqui, '../../..'), url = process.argv.slice(2).find((a) => a.startsWith('http'));
const java = process.env.JAVA_HOME && fs.existsSync(path.join(process.env.JAVA_HOME, 'bin')) ? path.join(process.env.JAVA_HOME, 'bin') : '';
const keytool = java ? path.join(java, 'keytool') : 'keytool';
const chave = process.env.CLIENTE_CHAVE || path.join(projetos, 'oxe-cliente-chave'), ks = path.join(chave, 'oxe-cliente.keystore'), senha = path.join(chave, 'senha.txt');
if (!fs.existsSync(ks)) {
  if (!process.argv.includes('--criar-chave')) throw Error(`Chave não encontrada em ${chave}. Só na primeira vez de todas, use --criar-chave.`);
  fs.mkdirSync(chave, { recursive: true });
  fs.writeFileSync(senha, crypto.randomBytes(24).toString('hex'));
  execFileSync(keytool, ['-genkeypair', '-keystore', ks, '-storetype', 'PKCS12', '-alias', 'oxe-cliente', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '20000', '-dname', 'CN=Oxe Delivery', '-storepass:file', senha], { stdio: ['ignore', 'pipe', 'inherit'] });
}

/** Gradle do PATH ou o que outro projeto já baixou neste computador. */
function gradle() {
  if (process.env.GRADLE_HOME) return path.join(process.env.GRADLE_HOME, 'lib');
  const dists = path.join(os.homedir(), '.gradle/wrapper/dists');
  for (const d of fs.existsSync(dists) ? fs.readdirSync(dists).filter((n) => n.startsWith('gradle-8.')).sort().reverse() : [])
    for (const h of fs.readdirSync(path.join(dists, d))) {
      const lib = path.join(dists, d, h, d.replace(/-(bin|all)$/, ''), 'lib');
      if (fs.existsSync(lib)) return lib;
    }
  throw Error('Gradle 8 não encontrado: defina GRADLE_HOME.');
}
const lib = gradle(), jar = fs.readdirSync(lib).find((f) => /^gradle-gradle-cli-main.*\.jar$/.test(f) || /^gradle-launcher-.*\.jar$/.test(f));
const env = { ...process.env, ANDROID_HOME: process.env.ANDROID_HOME || path.join(process.env.LOCALAPPDATA || '', 'Android/Sdk') };
execFileSync(java ? path.join(java, 'java') : 'java', ['-cp', path.join(lib, jar), 'org.gradle.launcher.GradleMain', '-p', aqui, '--project-cache-dir', path.join(os.tmpdir(), 'oxe-cliente-gradle'), '--no-daemon', '-q', ...(url ? [`-PsiteUrl=${url}`] : []), 'assembleRelease', ...(url ? [] : ['bundleRelease'])], { stdio: ['ignore', 'inherit', 'inherit'], env });

const out = path.join(os.tmpdir(), 'oxe-cliente-build/outputs'), destino = url ? path.join(os.tmpdir(), 'oxe-cliente-teste') : path.join(projetos, 'oxe-cliente-app');
fs.mkdirSync(destino, { recursive: true });
const copias = [['apk/release/app-release.apk', 'oxe-cliente.apk'], ...(url ? [] : [['bundle/release/app-release.aab', 'oxe-cliente.aab']])];
for (const [de, para] of copias) {
  fs.copyFileSync(path.join(out, de), path.join(destino, para));
  console.log(`ok: ${path.join(destino, para)} (${Math.round(fs.statSync(path.join(destino, para)).size / 1024)} KB)`);
}
const digital = /SHA256:\s*([0-9A-F:]+)/.exec(execFileSync(keytool, ['-list', '-v', '-keystore', ks, '-alias', 'oxe-cliente', '-storepass:file', senha], { encoding: 'utf8' }));
console.log(`digital da chave de envio: ${digital?.[1]}`);

// Monta o .zip da Chrome Web Store em dist/, com o endereço de produção e só os arquivos que a extensão usa.
//   node apps/whatsapp-extension/empacotar.cjs [https://endereco-do-painel]
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PRODUCTION = 'https://oxedelivery.com';
const FILES = [
  'manifest.json', 'background.js', 'chat-reader.js', 'chat-sender.js', 'content.js', 'page-audio.js', 'attendance.js', 'orders.js', 'window.js', 'robot.js', 'clock.js',
  'window.html', 'window.css', 'icon-16.png', 'icon-32.png', 'icon-48.png', 'icon-128.png',
];

const url = new URL(process.argv[2] ?? PRODUCTION);
if (url.protocol !== 'https:' && url.hostname !== 'localhost') throw new Error('Use um endereço https.');
const { version } = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8'));
const out = path.join(__dirname, 'dist');
const folder = path.join(out, 'oxe-whatsapp');
fs.rmSync(folder, { recursive: true, force: true });
fs.mkdirSync(folder, { recursive: true });
for (const f of FILES) fs.copyFileSync(path.join(__dirname, f), path.join(folder, f));
fs.writeFileSync(path.join(folder, 'config.js'), `globalThis.OXE_PANEL_URL = '${url.origin}';\n`);

// arquivo citado e esquecido na lista quebraria a extensão publicada
const html = fs.readFileSync(path.join(folder, 'window.html'), 'utf8');
const used = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8')).content_scripts.flatMap((c) => c.js);
for (const f of used) if (!fs.existsSync(path.join(folder, f))) throw new Error(`manifest.json usa ${f}, que não está no pacote.`);
for (const [, f] of html.matchAll(/(?:src|href)="([^"]+)"/g)) if (!fs.existsSync(path.join(folder, f))) throw new Error(`window.html usa ${f}, que não está no pacote.`);

const zip = path.join(out, `oxe-whatsapp-${version}.zip`);
fs.rmSync(zip, { force: true });
const files = fs.readdirSync(folder);
if (process.platform === 'win32') execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, ...files], { cwd: folder });
else execFileSync('zip', ['-q', zip, ...files], { cwd: folder });

// cópia que a loja baixa na Oxe Loja. Vai para o git: o site publica o que estiver aqui.
if (url.origin === PRODUCTION) {
  const web = path.join(__dirname, '..', 'web');
  fs.mkdirSync(path.join(web, 'public', 'plugin'), { recursive: true });
  fs.copyFileSync(zip, path.join(web, 'public', 'plugin', 'oxe-whatsapp.zip'));
  fs.writeFileSync(path.join(web, 'src', 'lib', 'whats-plugin.ts'), `// Gerado por apps/whatsapp-extension/empacotar.cjs: não edite.\nexport const PLUGIN_VERSION = '${version}';\nexport const PLUGIN_ZIP = '/plugin/oxe-whatsapp.zip';\n`);
}
console.log(`${zip}\n${files.length} arquivos, ${Math.round(fs.statSync(zip).size / 1024)} KB, painel em ${url.origin}`);

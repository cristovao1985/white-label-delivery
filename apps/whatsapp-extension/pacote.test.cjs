const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

test('o pacote que a loja baixa é da versão atual (senão rode empacotar.cjs)', () => {
  const { version } = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8'));
  const web = path.join(__dirname, '..', 'web');
  assert.ok(fs.readFileSync(path.join(web, 'src', 'lib', 'whats-plugin.ts'), 'utf8').includes(`'${version}'`));
  assert.ok(fs.statSync(path.join(web, 'public', 'plugin', 'oxe-whatsapp.zip')).size > 1000);
});

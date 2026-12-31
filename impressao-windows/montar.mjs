// Monta o Oxe-Impressao.exe só com o compilador que já vem no Windows: node impressao-windows/montar.mjs [pasta de saída]
import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const net = 'C:/Windows/Microsoft.NET/Framework64/v4.0.30319';
const saida = join(resolve(process.argv[2] ?? join(aqui, '../apps/web/public/baixar')), 'Oxe-Impressao.exe');
mkdirSync(dirname(saida), { recursive: true });
execFileSync(`${net}/csc.exe`, [
  '/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', '/codepage:65001', `/out:${saida}`, `/win32icon:${join(aqui, 'icone.ico')}`,
  ...['System', 'System.Core', 'System.Drawing', 'System.Windows.Forms', 'System.Web.Extensions'].map((d) => `/reference:${net}/${d}.dll`),
  ...['Programa', 'Servidor', 'Impressora'].map((f) => join(aqui, 'src', `${f}.cs`)),
], { stdio: 'inherit' });
console.log(`${saida} ${Math.round(statSync(saida).size / 1024)} KB`);

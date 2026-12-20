import { connection } from 'next/server';
import { PUBLIC_API_URL } from '@/lib/catalog';

/**
 * Página da Oxe TV (/tv e /totem/tv). Fica fora do React de propósito: o navegador das TVs (LG webOS,
 * Samsung Tizen, TV box) costuma ser antigo e não abre o resto do site. Só HTML, um CSS e um
 * JavaScript simples (public/oxe-tv.js). Mudou um deles? Troque a versão "v" aqui.
 */
export async function tvPage() {
  await connection();
  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Oxe TV</title>
<link rel="stylesheet" href="/oxe-tv.css?v=4">
</head>
<body>
<div id="tv"><p class="aviso">Carregando a Oxe TV...</p></div>
<script>window.OXE_API=${JSON.stringify(PUBLIC_API_URL).replace(/</g, '\\u003c')};</script>
<script src="/oxe-tv.js?v=4"></script>
</body>
</html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' } });
}

# Deploy com Docker

Três serviços: **postgres** (PostGIS 16), **api** (NestJS, porta 3001) e **web** (Next.js, porta 3000).
As imagens são construídas a partir da **raiz** do repositório (monorepo pnpm).

## Easypanel

São **dois serviços App** apontando para o mesmo repositório (branch `deploy/docker` ou a principal) e um
serviço **Postgres** com **PostGIS**: troque a imagem para `postgis/postgis:<versão>-3.6` com a mesma versão principal do Postgres (ex.: `postgis/postgis:18-3.6` para o 18). Sem PostGIS, a primeira migration falha com `extension "postgis" is not available`.

Em cada App: **Fonte** = GitHub · **Build** = Dockerfile. O contexto do build é a raiz do repositório (padrão).
Os dois usam o **`Dockerfile` da raiz** (não precisa preencher o caminho). A variável **`APP`** escolhe o que é construído:
sem ela (ou `APP=api`) sai a API; com **`APP=web`** sai o site.

### App `api`
- Arquivo: `Dockerfile` (padrão) · sem `APP` (ou `APP=api`) · Porta do container: `3001` · Domínio: `api.suaplataforma.com.br`
- Ambiente:

```
APP_DB_PASSWORD=<senha nova só com letras e números>
DATABASE_URL=postgres://app_user:<APP_DB_PASSWORD>@<host_do_postgres>:5432/delivery?sslmode=disable
MIGRATIONS_DATABASE_URL=postgres://postgres:<senha_do_postgres>@<host_do_postgres>:5432/delivery?sslmode=disable
JWT_SECRET=<openssl rand -base64 32>
WEB_ORIGIN=https://app.suaplataforma.com.br,https://suaplataforma.com.br
APP_URL=https://app.suaplataforma.com.br
PUBLIC_API_URL=https://api.suaplataforma.com.br/api
PLATFORM_NAME=Oxe Delivery
PLATFORM_COLOR=FFCC00
MAIL_FROM=Oxe Delivery <nao-responda@seudominio.com.br>
SMTP_HOST=...
SMTP_PORT=587
SMTP_USER=...
SMTP_PASS=...
```

- **`DATABASE_URL` precisa usar `app_user`**, nunca `postgres`: superusuário ignora o isolamento entre clientes,
  e a API se recusa a subir assim. Com `APP_DB_PASSWORD` definida, as migrations criam (ou atualizam) o `app_user`.
- **As duas URLs terminam com `/delivery`** (nome do banco). Sem isso, a conexão vai para o banco `postgres` e as
  migrations param com erro.
- **E-mail não chega?** Em `/plataforma`, toque em **E-mail** e envie o teste: a tela mostra a resposta do servidor. Porta 465 já usa SSL
  sozinha; `SMTP_PASS` com `#` precisa de aspas; `MAIL_FROM` precisa ser o endereço de `SMTP_USER`.
  Aceito pelo servidor mas não chega: a API se apresenta com o nome de `SMTP_HOST`; para usar outro, defina `SMTP_NAME`.
- Cores: use **sem o `#`** (ex.: `FFCC00`). Em vários painéis de variáveis, o `#` começa um comentário e o valor chega vazio.
- Senha com símbolos dentro de URL precisa ser codificada (`\` → `%5C`, `)` → `%29`, `*` → `%2A`, `@` → `%40`).
  Mais simples: use senhas só com letras e números.

### App `web`
- Arquivo: `Dockerfile` (padrão) · **`APP=web` nas variáveis** · Porta do container: `3000`
- Domínios: `suaplataforma.com.br`, `www.`, `app.` e o curinga `*.suaplataforma.com.br`
- Ambiente (as três primeiras entram no build: mudou, faça novo deploy):

```
APP=web
NEXT_PUBLIC_API_URL=https://api.suaplataforma.com.br/api
NEXT_PUBLIC_PLATFORM_NAME=Oxe Delivery
NEXT_PUBLIC_PLATFORM_COLOR=FFCC00
# depois de publicar o plugin do WhatsApp na Chrome Web Store (também entra no build)
# NEXT_PUBLIC_WHATSAPP_PLUGIN_URL=https://chromewebstore.google.com/detail/...
API_URL=http://<host_interno_do_app_api>:3001/api
ROOT_DOMAIN=suaplataforma.com.br
PLATFORM_HOSTS=suaplataforma.com.br,www.suaplataforma.com.br,app.suaplataforma.com.br
```

Depois do primeiro deploy, crie o administrador pelo **Console** do App `api`:
`node scripts/create-platform-admin.mjs --email voce@empresa.com --name "Seu Nome"`.

Não copie para a produção as variáveis `DEV_*` do `.env` de desenvolvimento.

## 1. Domínios (DNS)

| Registro | Aponta para | Serve |
|---|---|---|
| `suaplataforma.com.br` e `www` | servidor | marketplace e página para empresas |
| `app.suaplataforma.com.br` | servidor | painel do lojista e área da plataforma |
| `api.suaplataforma.com.br` | servidor | API |
| `*.suaplataforma.com.br` (curinga) | servidor | catálogo de cada cliente (`frangolandia.suaplataforma.com.br`) |

Domínio próprio de cliente (ex.: `pedidos.pizzariax.com.br`): CNAME para o servidor e o domínio cadastrado em `tenants.custom_domain`.

## 2. Configuração

```bash
cp .env.production.example .env.production   # não vai para o git
# preencha senhas (openssl rand -base64 32), domínios e SMTP
```

`PUBLIC_API_URL`, `PLATFORM_NAME` e `PLATFORM_COLOR` entram no JavaScript do navegador **no build** do site:
se mudarem, reconstrua a imagem `web`.

## 3. Subir

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

- Na primeira vez, o Postgres cria o usuário `app_user` (senha `APP_DB_PASSWORD`, sem BYPASSRLS).
- A API aplica as migrations pendentes ao iniciar (`RUN_MIGRATIONS=true`), usando o usuário `postgres`.
- Saúde: `GET /api/health` (API e banco) — o Docker já usa no healthcheck.

## 4. HTTPS (proxy na frente)

Use o proxy da hospedagem ou um Caddy/Traefik/Nginx com certificado. O curinga `*.suaplataforma.com.br`
precisa de certificado curinga (desafio DNS). Exemplo com Caddy:

```
suaplataforma.com.br, www.suaplataforma.com.br, app.suaplataforma.com.br, *.suaplataforma.com.br {
  tls { dns <seu_provedor_dns> {env.DNS_TOKEN} }
  reverse_proxy localhost:3000
}
api.suaplataforma.com.br {
  reverse_proxy localhost:3001
}
```

A API usa **SSE** (quadro de pedidos ao vivo): não deixe o proxy armazenar em buffer respostas
`text/event-stream` (no Nginx: `proxy_buffering off;` em `/api/stores/`).

## 5. Primeiro administrador da plataforma

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production exec api \
  node scripts/create-platform-admin.mjs --email voce@empresa.com --name "Seu Nome"
```

A senha é gerada e mostrada uma única vez. Depois: `https://app.suaplataforma.com.br/plataforma/entrar`.

## 6. Levar os dados do desenvolvimento (opcional)

```bash
# no computador de desenvolvimento
docker exec delivery-white-label-postgres-1 pg_dump -U postgres -Fc delivery > delivery.dump
# no servidor (com a API parada)
docker compose -f docker-compose.prod.yml --env-file .env.production cp delivery.dump postgres:/tmp/
docker compose -f docker-compose.prod.yml --env-file .env.production exec postgres \
  pg_restore -U postgres -d delivery --clean --if-exists --no-owner /tmp/delivery.dump
```

O dump traz o role `app_user` já com permissões; confira que a senha dele é a de `APP_DB_PASSWORD`
(`ALTER ROLE app_user PASSWORD '...'`).

## 7. Backup

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production exec -T postgres \
  pg_dump -U postgres -Fc delivery > backup-$(date +%F).dump
```

Agende diariamente (cron) e guarde fora do servidor.

## Atualizar

```bash
git pull
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

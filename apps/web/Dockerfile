# Site (Next.js: marketplace, landing, painel, plataforma e catálogos). Construir a partir da RAIZ do repositório:
#   docker build -f apps/web/Dockerfile -t delivery-web \
#     --build-arg NEXT_PUBLIC_API_URL=https://api.suaplataforma.com.br/api .
#
# Variáveis NEXT_PUBLIC_* vão para o JavaScript do navegador NO BUILD: mudou, reconstrua a imagem.
# ROOT_DOMAIN, PLATFORM_HOSTS e API_URL são lidas ao rodar (podem mudar sem rebuild).

FROM node:22-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /app

# ---------------------------------------------------------------- dependências
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter web...

# ---------------------------------------------------------------- build
FROM deps AS build
ARG NEXT_PUBLIC_API_URL=http://localhost:3001/api
ARG NEXT_PUBLIC_PLATFORM_NAME="Delivery White Label"
ARG NEXT_PUBLIC_PLATFORM_COLOR=#ea580c
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_PLATFORM_NAME=$NEXT_PUBLIC_PLATFORM_NAME \
    NEXT_PUBLIC_PLATFORM_COLOR=$NEXT_PUBLIC_PLATFORM_COLOR
COPY apps/web apps/web
RUN pnpm --filter web build

# ---------------------------------------------------------------- imagem final (standalone)
FROM node:22-alpine AS runner
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/para-empresas" >/dev/null || exit 1
CMD ["node", "apps/web/server.js"]

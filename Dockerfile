# Um Dockerfile para os dois serviços. A variável APP escolhe o que é construído:
#   APP=api (padrão)  -> API NestJS, porta 3001
#   APP=web           -> site Next.js (marketplace, landing, painel, plataforma, catálogos), porta 3000
#
# Hospedagens como o Easypanel passam as variáveis de ambiente do serviço como build args:
# basta colocar APP=web nas variáveis do serviço do site.
#   docker build -t delivery-api .
#   docker build --build-arg APP=web --build-arg NEXT_PUBLIC_API_URL=https://api.seudominio.com/api -t delivery-web .

ARG APP=api

FROM node:22-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /app

# =============================================================================== API

FROM base AS api-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter api...

FROM api-deps AS api-build
COPY apps/api apps/api
RUN pnpm --filter api build

FROM base AS api-prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --prod --filter api...

FROM node:22-alpine AS api-runner
ENV NODE_ENV=production PORT=3001
WORKDIR /app
COPY --from=api-prod-deps /app/node_modules ./node_modules
COPY --from=api-prod-deps /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=api-build /app/apps/api/dist ./apps/api/dist
COPY apps/api/package.json ./apps/api/
COPY apps/api/scripts ./apps/api/scripts
# as migrations ficam em /app/db/migrations (o script procura em ../../../db/migrations)
COPY db/migrations ./db/migrations
COPY --chmod=755 apps/api/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
WORKDIR /app/apps/api
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" >/dev/null || exit 1
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "dist/main.js"]

# ============================================================================== SITE
# NEXT_PUBLIC_* vão para o JavaScript do navegador NO BUILD: mudou, reconstrua.
# ROOT_DOMAIN, PLATFORM_HOSTS e API_URL são lidas ao rodar.

FROM base AS web-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter web...

FROM web-deps AS web-build
ARG NEXT_PUBLIC_API_URL=http://localhost:3001/api
ARG NEXT_PUBLIC_PLATFORM_NAME="Oxe Delivery"
ARG NEXT_PUBLIC_PLATFORM_COLOR=#FFCC00
ARG NEXT_PUBLIC_WHATSAPP_PLUGIN_URL=
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_PLATFORM_NAME=$NEXT_PUBLIC_PLATFORM_NAME \
    NEXT_PUBLIC_PLATFORM_COLOR=$NEXT_PUBLIC_PLATFORM_COLOR \
    NEXT_PUBLIC_WHATSAPP_PLUGIN_URL=$NEXT_PUBLIC_WHATSAPP_PLUGIN_URL
COPY apps/web apps/web
RUN pnpm --filter web build

FROM node:22-alpine AS web-runner
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=web-build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=web-build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=web-build --chown=node:node /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/para-empresas" >/dev/null || exit 1
CMD ["node", "apps/web/server.js"]

# ============================================================================= FINAL
# só o estágio escolhido por APP é construído (o outro é ignorado pelo BuildKit)
FROM ${APP}-runner

# API (NestJS). Fica na raiz para que hospedagens que procuram "Dockerfile" por padrão (Easypanel etc.)
# construam a API sem configuração extra. O site tem o próprio: apps/web/Dockerfile.
#   docker build -t delivery-api .

FROM node:22-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable
WORKDIR /app

# ---------------------------------------------------------------- dependências (todas, para compilar)
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter api...

# ---------------------------------------------------------------- build
FROM deps AS build
COPY apps/api apps/api
RUN pnpm --filter api build

# ---------------------------------------------------------------- dependências de produção
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --prod --filter api...

# ---------------------------------------------------------------- imagem final
FROM node:22-alpine AS runner
ENV NODE_ENV=production PORT=3001
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/apps/api/dist ./apps/api/dist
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

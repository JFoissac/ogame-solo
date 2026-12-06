# syntax=docker/dockerfile:1

# ---------- 1. Build (front compilé une seule fois) ----------
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.34.5 --activate
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.json ./
COPY apps ./apps
COPY packages ./packages
COPY scripts ./scripts
RUN pnpm install --frozen-lockfile
RUN pnpm typecheck
RUN VITE_GAME_MODE=server pnpm --filter @ogame/web build

# ---------- 2. Dépendances de production uniquement ----------
FROM node:22-bookworm-slim AS prod-deps
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.34.5 --activate
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/server/package.json ./apps/server/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY apps/cli/package.json ./apps/cli/package.json
COPY packages/data/package.json ./packages/data/package.json
COPY packages/sim/package.json ./packages/sim/package.json
RUN pnpm install --frozen-lockfile --prod && mkdir -p apps/web/node_modules apps/cli/node_modules packages/data/node_modules packages/sim/node_modules

# ---------- 3. Runtime minimal ----------
FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=8787 DATA_DIR=/data HOST=0.0.0.0
# node_modules de production (sans Playwright, Vitest, Vite, ESLint, Prettier)
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=prod-deps /app/apps/web/node_modules ./apps/web/node_modules
COPY --from=prod-deps /app/apps/cli/node_modules ./apps/cli/node_modules
COPY --from=prod-deps /app/packages/data/node_modules ./packages/data/node_modules
COPY --from=prod-deps /app/packages/sim/node_modules ./packages/sim/node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=build /app/tsconfig.json ./tsconfig.json
COPY CHANGELOG.md ./CHANGELOG.md
COPY --from=build /app/apps/server/package.json ./apps/server/package.json
COPY --from=build /app/apps/server/src ./apps/server/src
COPY --from=build /app/apps/web/package.json ./apps/web/package.json
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --from=build /app/packages/data/package.json ./packages/data/package.json
COPY --from=build /app/packages/data/src ./packages/data/src
COPY --from=build /app/packages/sim/package.json ./packages/sim/package.json
COPY --from=build /app/packages/sim/src ./packages/sim/src
# Ancien chemin de sauvegarde du timer de prod (backup.sh -> backup.mjs)
COPY --from=build /app/scripts/ops/backup.mjs ./scripts/ops/backup.mjs
RUN chown -R root:root /app && chmod -R a+rX /app && mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8787
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--import", "tsx", "apps/server/src/main.ts"]

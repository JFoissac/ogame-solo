FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.34.5 --activate
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.json ./
COPY packages ./packages
COPY apps ./apps
COPY scripts ./scripts
RUN pnpm install --frozen-lockfile
RUN pnpm build
RUN VITE_GAME_MODE=server pnpm --filter @ogame/web build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=8787 DATA_DIR=/data HOST=0.0.0.0
COPY --from=build /app /app
RUN mkdir -p /data && chown -R node:node /app /data
USER node
VOLUME ["/data"]
EXPOSE 8787
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Node est PID 1 : SIGTERM arrive au serveur, qui sauvegarde puis sort en 0.
# Passer par `pnpm start` laissait pnpm en PID 1 et l'arrêt sortait en code 1.
CMD ["node", "--import", "tsx", "apps/server/src/main.ts"]

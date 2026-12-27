# CricFlux backend (API + WebSocket hub + simulator + AI workers) in one image.
# Built from the repo root so the npm workspace (shared, database, ai packages) is available.
# Used by Railway (railway.json) and docker-compose (api-1 / api-2).
FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates tini && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/database/package.json packages/database/
COPY packages/ai/package.json packages/ai/
# install only what the API needs (the web app is built separately and shipped to Vercel / nginx)
RUN npm ci --workspace @cricflux/api --workspace @cricflux/database --workspace @cricflux/shared --workspace @cricflux/ai --include-workspace-root=false

FROM deps AS build
COPY packages ./packages
COPY apps/api ./apps/api
RUN npx prisma generate --schema packages/database/prisma/schema.prisma

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app /app
COPY infrastructure/docker/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh && chown -R node:node /app
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=4s --start-period=40s --retries=5 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--", "/entrypoint.sh"]

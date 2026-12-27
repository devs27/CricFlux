# Static frontend served by nginx (used by docker-compose; Vercel builds the same app without Docker).
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci --workspace @cricflux/web --workspace @cricflux/shared --include-workspace-root=false
COPY packages/shared ./packages/shared
COPY apps/web ./apps/web
# Empty VITE_API_URL => the browser calls the same origin (the nginx load balancer proxies /api and /ws).
ARG VITE_API_URL=""
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build -w @cricflux/web

FROM nginx:1.27-alpine
COPY infrastructure/nginx/web.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80

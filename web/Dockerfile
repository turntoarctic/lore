# Multi-stage frontend image.
#   target=dev     : Vite dev server (compose.yml development)
#   target=runtime : nginx serving the production build + /api reverse proxy
# Build context = 仓库根(根级锁文件 + workspace manifest 在根,./web 上下文拿不到)。
# Default target (last stage) = runtime.

# ---------- deps: install once, cached by lockfile ----------
FROM node:24-alpine AS deps
RUN corepack enable && corepack prepare pnpm@12.18.0 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY web/package.json web/
RUN pnpm install --frozen-lockfile --filter lore-frontend

# ---------- build: type-check + vite production build ----------
FROM deps AS build
COPY web/tsconfig.json web/vite.config.ts web/index.html web/
COPY web/src web/src
RUN pnpm --filter lore-frontend build

# ---------- dev: hot-reload server ----------
FROM node:24-alpine AS dev
RUN corepack enable && corepack prepare pnpm@12.18.0 --activate
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/web/node_modules ./web/node_modules
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY web/ ./web/
EXPOSE 5173
CMD ["pnpm", "--filter", "lore-frontend", "dev", "--host", "0.0.0.0", "--port", "5173"]

# ---------- runtime: nginx static hosting + /api proxy (SSE-tuned) ----------
FROM nginx:1.27-alpine AS runtime
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/web/dist /usr/share/nginx/html
EXPOSE 80

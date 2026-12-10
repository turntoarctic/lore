# Multi-stage frontend image.
#   target=dev     : Vite dev server (compose.yml development)
#   target=runtime : nginx serving the production build + /api reverse proxy
# Build context = web/(自包含:package.json + pnpm-lock.yaml + pnpm-workspace.yaml 都在这里)。
# Default target (last stage) = runtime.

# ---------- deps: install once, cached by lockfile ----------
FROM node:24-alpine AS deps
RUN corepack enable && corepack prepare pnpm@12.18.0 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# ---------- build: type-check + vite production build ----------
FROM deps AS build
COPY tsconfig.json vite.config.ts index.html postcss.config.cjs tailwind.config.cjs ./
COPY public ./public
COPY scripts ./scripts
COPY src ./src
RUN pnpm build

# ---------- dev: hot-reload server ----------
FROM node:24-alpine AS dev
RUN corepack enable && corepack prepare pnpm@12.18.0 --activate
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
EXPOSE 5173
CMD ["pnpm", "dev", "--host", "0.0.0.0", "--port", "5173"]

# ---------- runtime: nginx static hosting + /api proxy (SSE-tuned) ----------
FROM nginx:1.27-alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80

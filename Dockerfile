# Build context = repo root (compose.yml sets it): pyproject/uv.lock/lore live
# at the root, so the image syncs the single `lore` package from the root lock.
# Runs as non-root user `lore`, with a built-in healthcheck on /api/health.

FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:0.9.26 /uv /uvx /bin/
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PYTHONUNBUFFERED=1

WORKDIR /app

COPY pyproject.toml uv.lock ./
COPY lore ./lore
RUN uv sync --frozen --no-dev

# Non-root runtime user (uid 1000, stable across builds)
RUN useradd -m -u 1000 lore && chown -R lore:lore /app
USER lore

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["uv", "run", "--no-sync", "python", "-c", "import sys, urllib.request; sys.exit(0) if urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=3).status == 200 else sys.exit(1)"]

CMD ["uv", "run", "--no-sync", "uvicorn", "lore.main:app", "--host", "0.0.0.0", "--port", "8000"]

# Nawah in containers. Build from the repo root:
#   docker build --target server -t nawah-server .
#   docker build --target one --build-arg ONE_PUBLIC_NAWAH_URL=https://<server> -t nawah-one .
# docker-compose.yml runs both with Postgres (`docker compose --profile app up --build`).

FROM oven/bun:1.4.5 AS deps
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile --ignore-scripts

# The server runs from source (apps/server/src/main.ts), as on Railway.
FROM deps AS server
ENV PORT=4410
EXPOSE 4410
CMD ["bun", "apps/server/src/main.ts"]

# The One app's web build. The server's public URL is read at build time; empty means "this page's origin".
FROM deps AS one-build
ARG ONE_VERSION=3.11.1
ARG ONE_PUBLIC_NAWAH_URL=""
ARG ONE_PUBLIC_NAWAH_FAKE=""
ENV ONE_PUBLIC_NAWAH_URL=$ONE_PUBLIC_NAWAH_URL ONE_PUBLIC_NAWAH_FAKE=$ONE_PUBLIC_NAWAH_FAKE
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/* \
  && curl -fsSL https://onestack.dev/install.sh | ONE_VERSION=$ONE_VERSION ONE_NO_MODIFY_PATH=1 sh
RUN cd apps/one && /root/.local/bin/one build

FROM oven/bun:1.4.5-slim AS one
WORKDIR /app
COPY --from=one-build /app/apps/one/dist ./dist
ENV HOST=0.0.0.0 PORT=3000
EXPOSE 3000
CMD ["bun", "dist/server/serve.mjs"]

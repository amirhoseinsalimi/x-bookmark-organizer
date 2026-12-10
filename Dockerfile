# syntax=docker/dockerfile:1

FROM node:24-alpine AS deps
WORKDIR /app

RUN npm install -g --allow-scripts=pnpm pnpm@12.8.1 \
  && pnpm --version

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/extension/package.json apps/extension/package.json

RUN pnpm install --frozen-lockfile

FROM deps AS build
WORKDIR /app

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
COPY apps/extension apps/extension

RUN pnpm build:web \
  && pnpm --filter @xbm/web build:server \
  && pnpm build:ext

# Optional export target to extract the deterministic unpacked MV3 extension:
#   docker build --target extension-export --output type=local,dest=./apps/extension/dist .
FROM scratch AS extension-export
COPY --from=build /app/apps/extension/dist /

FROM node:24-alpine AS web
WORKDIR /app

ENV NODE_ENV=production
ENV BIND_HOST=0.0.0.0
ENV PORT=6101

COPY --from=build --chown=node:node /app/apps/web/dist ./dist
COPY --from=build --chown=node:node /app/apps/web/dist-server/server.mjs ./dist-server/server.mjs

USER node
EXPOSE 6101

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:6101/').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist-server/server.mjs"]

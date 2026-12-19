FROM node:20-alpine AS builder
WORKDIR /app
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1

RUN npm config set registry https://registry.npmmirror.com

COPY package.json ./
COPY tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/server/package.json ./packages/server/
COPY packages/desktop/package.json ./packages/desktop/

RUN npm install --include-workspace-root --workspace=@chopchop/shared --workspace=@chopchop/server --workspace=@chopchop/desktop --no-audit --no-fund

COPY packages/shared ./packages/shared
COPY packages/server ./packages/server
COPY packages/desktop/vite.web.config.ts ./packages/desktop/vite.web.config.ts
COPY packages/desktop/csp.ts ./packages/desktop/csp.ts
COPY packages/desktop/src/renderer ./packages/desktop/src/renderer
COPY packages/desktop/src/preload/index.d.ts ./packages/desktop/src/preload/index.d.ts

RUN npm run build -w @chopchop/shared \
 && npm run build -w @chopchop/server \
 && npm run build:web -w @chopchop/desktop

FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV WEB_DIST_DIR=/app/web-dist

RUN npm config set registry https://registry.npmmirror.com

COPY package.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/server/package.json ./packages/server/

RUN npm install --workspace=@chopchop/shared --workspace=@chopchop/server --omit=dev --no-audit --no-fund

COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/server/dist ./packages/server/dist
COPY --from=builder /app/packages/desktop/dist-web ./web-dist

EXPOSE 3410
CMD ["node", "packages/server/dist/index.js"]

FROM node:20-alpine AS builder
WORKDIR /app

RUN npm config set registry https://registry.npmmirror.com

COPY package.json ./
COPY tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/server/package.json ./packages/server/

RUN npm install --include-workspace-root --workspace=@chopchop/shared --workspace=@chopchop/server --no-audit --no-fund

COPY packages/shared ./packages/shared
COPY packages/server ./packages/server

RUN npm run build -w @chopchop/shared && npm run build -w @chopchop/server

FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

RUN npm config set registry https://registry.npmmirror.com

COPY package.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/server/package.json ./packages/server/

RUN npm install --workspace=@chopchop/shared --workspace=@chopchop/server --omit=dev --no-audit --no-fund

COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/server/dist ./packages/server/dist

EXPOSE 3410
CMD ["node", "packages/server/dist/index.js"]

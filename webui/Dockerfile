FROM --platform=$BUILDPLATFORM node:24 AS builder
WORKDIR /webui
COPY package.json package-lock.json ./
COPY common/index.ts common/index.js common/index.d.ts common/package.json common/tsconfig.json ./common/
COPY client/package.json client/package-lock.json client/tsconfig.json ./client/
COPY client/public/ ./client/public/
COPY client/src/ ./client/src/
COPY server/package.json server/package-lock.json server/tsconfig.json server/webpack.config.ts ./server/
COPY server/src/ ./server/src/
RUN npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /webui
COPY server/package.json server/package-lock.json ./server/
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists \
    && npm --prefix server ci --omit=dev && npm cache clean --force
COPY --from=builder /webui/server/dist ./server/dist
ENV HOST=0.0.0.0 \
    PORT=3001 \
    FILES_DIRECTORY=/webui/files
RUN mkdir -p /webui/files && chown node:node /webui/files
USER node
EXPOSE 3001
ENTRYPOINT [ "node", "server/dist/index.js" ]

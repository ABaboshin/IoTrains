FROM node:24 AS builder
WORKDIR /webui
COPY package.json package-lock.json ./
COPY common/index.ts common/index.js common/index.d.ts common/package.json common/tsconfig.json ./common/
COPY client/package.json client/package-lock.json client/tsconfig.json ./client/
COPY client/public/ ./client/public/
COPY client/src/ ./client/src/
COPY server/package.json server/package-lock.json server/tsconfig.json server/webpack.config.ts ./server/
COPY server/src/ ./server/src/
RUN npm run build
ENTRYPOINT [ "node", "server/dist/index.js" ]

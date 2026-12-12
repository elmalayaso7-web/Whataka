FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.js ./
COPY lib ./lib
COPY index.html app.js sw.js manifest.webmanifest manual.html deploy.html contract-artifact.js recuperar.html ./
COPY vendor ./vendor
COPY icons ./icons
COPY docs/ejemplo-pack-stickers.json ./docs/ejemplo-pack-stickers.json

ENV NODE_ENV=production
ENV PORT=10000
ENV DATA_DIR=/data
VOLUME ["/data"]
EXPOSE 10000

CMD ["node", "server.js"]

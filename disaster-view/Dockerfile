FROM node:20-alpine

RUN apk add --no-cache ffmpeg curl

WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install

COPY scripts/ scripts/
COPY server/ server/
COPY data/ data/
COPY web/ web/
RUN npm run build && npm prune --omit=dev

EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --retries=12 --start-period=15s \
  CMD curl -fsS http://localhost:3000/api/health || exit 1

CMD ["node", "server/index.js"]

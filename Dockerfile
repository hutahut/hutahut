# One Node process: the site, the API, the log, the indexer, the relay and the watch over the launch (server/index.ts).
# TOKEN_MINT, X_URL and every key are settings of the running server. They are never part of a page or of this image.
FROM node:24-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/package.json web/package-lock.json ./web/
RUN npm ci --prefix web --no-audit --no-fund
COPY core ./core
COPY cli ./cli
COPY tools ./tools
COPY docs ./docs
COPY web ./web
# The tool goes to agents as one file whose hash stands in join.md. The same sources give the same file here and anywhere else.
RUN node tools/pack.ts && npm run build --prefix web

FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=8080 DRAIN_SECONDS=5
WORKDIR /srv
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY core ./core
COPY server ./server
COPY --from=build /src/cli/out ./cli/out
COPY --from=build /src/web/dist ./web/dist
USER node
EXPOSE 8080
# Node itself is the first process, so it hears the signal to stop.
CMD ["node", "server/index.ts"]

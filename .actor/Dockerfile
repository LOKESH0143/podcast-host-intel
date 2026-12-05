FROM apify/actor-node:22 AS builder

USER root
WORKDIR /build

COPY package*.json tsconfig.json ./
RUN npm ci --include=dev --audit=false

COPY src ./src
RUN npm run build

FROM apify/actor-node:22

COPY --chown=myuser:myuser package*.json ./
RUN npm --quiet set progress=false \
    && npm ci --omit=dev --audit=false \
    && rm -rf ~/.npm

COPY --chown=myuser:myuser --from=builder /build/dist ./dist
COPY --chown=myuser:myuser .actor ./.actor

CMD ["node", "dist/main.js"]

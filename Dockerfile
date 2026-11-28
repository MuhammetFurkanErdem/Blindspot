# Multi-stage Dockerfile — Kör Nokta (Google Cloud Run Serverless)
# Not: Proje Node.js yerleşik `node:sqlite` modülünü (>=22.13) kullanır.
# Alpine yerine Debian tabanlı `node:24-slim` kullanılarak SQLite uyumluluğu
# garanti edilir ve harici C++ derleme araçları olmadan hafif üretim imajı oluşturulur.

# --- 1. Aşama: Frontend (Vite) ve Backend (TypeScript) Derleme ---
FROM node:24-slim AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.server.json vite.config.ts ./
COPY shared ./shared
COPY server ./server
COPY client ./client

RUN npm run build && npm run build:server

# --- 2. Aşama: Hafif Üretim (Production) İmajı ---
FROM node:24-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-server ./dist-server

# Cloud Run geçici /tmp dizinine yazabilen non-root kullanıcı
USER node

EXPOSE 8080

CMD ["node", "--disable-warning=ExperimentalWarning", "dist-server/server/index.js"]

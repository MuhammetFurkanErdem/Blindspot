import express from 'express';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { seed, DEFAULT_DB_PATH } from './seed/index.js';

// Kök dizindeki .env dosyasını varsa otomatik yükle (Node 22+ yerleşik)
const envCandidates = [
  resolve(process.cwd(), '.env'),
  fileURLToPath(new URL('../.env', import.meta.url)),
  fileURLToPath(new URL('../../.env', import.meta.url)),
];
for (const envPath of envCandidates) {
  if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
    break;
  }
}

const IS_PROD = process.env.NODE_ENV === 'production';

/**
 * Veritabanı yolunu belirler:
 * 1) DB_PATH tanımlıysa doğrudan onu kullanır
 * 2) NODE_ENV=production ise Cloud Run / serverless için yazılabilir /tmp/kor-nokta.db yolunu seçer
 * 3) Geliştirme ortamında proje içindeki data/kornokta.db yolunu kullanır
 */
export function resolveDbPath(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): string {
  if (env.DB_PATH?.trim()) return env.DB_PATH.trim();
  if (env.NODE_ENV === 'production') {
    return platform === 'win32' ? join(tmpdir(), 'kor-nokta.db') : '/tmp/kor-nokta.db';
  }
  return DEFAULT_DB_PATH;
}

/** Derlenmiş frontend statik klasörünü (dist veya client/dist) bulur. */
function resolveClientDistDir(): string | null {
  const candidates = [
    resolve(process.cwd(), 'dist'),
    resolve(process.cwd(), 'client/dist'),
    fileURLToPath(new URL('../dist', import.meta.url)),
    fileURLToPath(new URL('../../dist', import.meta.url)),
  ];
  for (const dir of candidates) {
    if (existsSync(join(dir, 'index.html'))) return dir;
  }
  return null;
}

// Cloud Run varsayılanı 8080; yerel dev (Vite proxy -> 3001) akışı bozulmaz.
const PORT = Number(process.env.PORT || (IS_PROD ? 8080 : 3001));
const HOST = process.env.HOST || '0.0.0.0';
const DB_PATH = resolveDbPath();

const db = openDb(DB_PATH);
const seedResult = seed(db);
if (seedResult.seeded) console.log('✔ İlk çalıştırma: içerik ve demo sınıfı (6-A) yüklendi.');
if (seedResult.knowledgeChunks > 0) console.log(`✔ RAG bilgi tabanı indekslendi (${seedResult.knowledgeChunks} parça).`);

const app = createApp({ db });

// Üretimde (veya derlenmiş çıktı mevcutsa) statik frontend + SPA fallback sunumu
const distDir = resolveClientDistDir();
if (distDir) {
  app.use(
    express.static(distDir, {
      index: false,
      maxAge: IS_PROD ? '1h' : 0,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('sw.js') || filePath.endsWith('manifest.webmanifest')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
        if (filePath.endsWith('.webmanifest')) {
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        }
      },
    })
  );
  app.get(/^\/(?!api(?:\/|$)).*/, (_req, res) => {
    res.sendFile(join(distDir, 'index.html'));
  });
} else if (IS_PROD) {
  console.warn('⚠ Üretim modunda derlenmiş frontend (dist/index.html) bulunamadı.');
}

const server = app.listen(PORT, HOST, () => {
  console.log(`Kör Nokta API → http://${HOST}:${PORT}/api (DB: ${DB_PATH})`);
  if (distDir) console.log(`Uygulama → http://${HOST}:${PORT} (statik: ${distDir})`);
});

// Cloud Run SIGTERM sinyali geldiğinde bağlantıları ve SQLite veritabanını temiz kapat
function shutdown(signal: string) {
  console.log(`${signal} alındı, sunucu kapatılıyor...`);
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore
    }
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

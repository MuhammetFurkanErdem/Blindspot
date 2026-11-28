import express from 'express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { seed, DEFAULT_DB_PATH } from './seed/index.js';

// Kök dizindeki .env dosyasını varsa otomatik yükle (Node 22+ yerleşik)
const envPath = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

const PORT = Number(process.env.PORT ?? 3001);
const db = openDb(process.env.DB_PATH ?? DEFAULT_DB_PATH);
if (seed(db).seeded) console.log('✔ İlk çalıştırma: içerik ve demo sınıfı yüklendi.');

const app = createApp({ db });

// Üretim: derlenmiş istemciyi aynı porttan sun.
const dist = fileURLToPath(new URL('../dist', import.meta.url));
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile('index.html', { root: dist }));
}

app.listen(PORT, () => {
  console.log(`Kör Nokta API → http://localhost:${PORT}/api`);
  if (existsSync(dist)) console.log(`Uygulama → http://localhost:${PORT}`);
});

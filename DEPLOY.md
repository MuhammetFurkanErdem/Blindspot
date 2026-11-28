# Kör Nokta — Render Dağıtım Rehberi

Bu rehber, **Kör Nokta** uygulamasını (React/Vite arayüz + Express API + yerleşik SQLite + Hafif RAG) tek bir Docker konteyneri olarak **Render** üzerinde canlıya alma ve yönetme adımlarını özetler.

- **Canlı Adres:** https://kor-nokta.onrender.com
- **Sağlık Kontrolü:** https://kor-nokta.onrender.com/api/health

---

## 1. Yapılandırma Dosyaları

- **`Dockerfile`:** Multi-stage `node:24-slim` imajı ile frontend (`dist/`) ve backend (`dist-server/`) derlenir; üretim aşamasında yalnızca `omit=dev` bağımlılıklarıyla hafif konteyner çalışır.
- **`render.yaml`:** Render Blueprint tanımı (`runtime: docker`, `plan: free`, `region: frankfurt`, `healthCheckPath: /api/health`).
- **`.dockerignore`:** `node_modules`, `.env`, yerel `.db` dosyaları ve test klasörlerini imaj dışında tutar.

---

## 2. Sıfırdan Blueprint ile Kurulum

1. [Render Blueprint](https://dashboard.render.com/blueprint/new?repo=https://github.com/MuhammetFurkanErdem/Blindspot) sayfasını açın ve GitHub hesabınızla giriş yapın.
2. `MuhammetFurkanErdem/Blindspot` deposunu seçin (`render.yaml` otomatik okunur).
3. Ortam değişkenleri bölümünde **`GEMINI_API_KEY`** değerini girin *(opsiyonel: yedek sağlayıcı için `OPENAI_API_KEY` de eklenebilir)*.
4. **Deploy Blueprint** butonuna tıklayın; Render `Dockerfile` üzerinden derleyip yaklaşık 1 dakikada canlıya alır.

---

## 3. Çalışma Zamanı Notları

- **Dinamik Port & Host:** Sunucu Render'ın atadığı `PORT` değişkeni üzerinde `0.0.0.0` adresinden dinler; `/api/*` dışındaki tüm `GET` isteklerini SPA olarak `dist/index.html` dosyasına yönlendirir.
- **Geçici SQLite (`/tmp/kor-nokta.db`):** `NODE_ENV=production` ortamında özel `DB_PATH` tanımlanmazsa yazılabilir `/tmp/kor-nokta.db` kullanılır. Her başlangıçta (cold start) tüm tablolar (`ai_cache` ve `knowledge_chunks` dâhil), **6-A Demo Sınıfı** ve **RAG Bilgi Tabanı (9 parça)** otomatik olarak yüklenir.
- **Otomatik Güncelleme:** `main` dalına her `git push` yapıldığında Render yeni sürümü otomatik olarak derleyip yayınlar.
- **Uyku Modu (Free Plan):** Ücretsiz planda 15 dakika trafik olmadığında servis uyku moduna geçer; ilk istekte uyanması ~20–30 saniye sürebilir.

---

## 4. Canlı Doğrulama Adresleri

1. **Sağlık Kontrolü:** `https://kor-nokta.onrender.com/api/health`
   ```json
   { "ok": true, "status": "ok", "timestamp": "2026-11-28T22:47:49.031Z" }
   ```
2. **Ana Sayfa:** `https://kor-nokta.onrender.com/`
   - Kör Nokta arayüzü yüklenmeli ve hazır **6-A (Demo Sınıfı)** listede görünmelidir.

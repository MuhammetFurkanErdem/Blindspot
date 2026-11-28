# Kör Nokta — Google Cloud Run (Serverless) Dağıtım Rehberi

Bu rehber, **Kör Nokta** uygulamasını (React/Vite arayüz + Express API + yerleşik SQLite + Hafif RAG) tek bir konteyner olarak **Google Cloud Run** üzerinde canlıya almak için gereken adımları içerir.

> **Ön koşul:** Bilgisayarınızda [Google Cloud CLI (`gcloud`)](https://cloud.google.com/sdk/docs/install) kurulu olmalıdır.

---

## 1. Google Cloud Oturumu ve Proje Seçimi

```bash
gcloud auth login
gcloud config set project <PROJE_ID>
```

---

## 2. Gerekli Google Cloud API'lerini Etkinleştirme

Cloud Build üzerinden doğrudan kaynaktan konteyner derlemek ve Cloud Run'da yayınlamak için ilgili servisleri açın:

```bash
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
```

---

## 3. Tek Komutla Cloud Run'a Yükleme (Deploy)

Proje kök dizinindeyken aşağıdaki komutu çalıştırın (`<GEMINI_API_ANAHTARINIZ>` yerine kendi Gemini API anahtarınızı yazın):

```bash
gcloud run deploy kor-nokta \
  --source . \
  --region europe-west1 \
  --allow-unauthenticated \
  --memory 1Gi \
  --set-env-vars "NODE_ENV=production,GEMINI_API_KEY=<GEMINI_API_ANAHTARINIZ>"
```

### Önemli Notlar
- **Dinamik Port & Host:** Sunucu Cloud Run tarafından enjekte edilen `PORT` (varsayılan `8080`) ve `0.0.0.0` üzerinde otomatik dinler.
- **Serverless SQLite (`/tmp/kor-nokta.db`):** `NODE_ENV=production` ortamında `DB_PATH` verilmezse yazılabilir `/tmp/kor-nokta.db` kullanılır. Her cold start sırasında tüm tablolar (`ai_cache` ve `knowledge_chunks` dâhil), **6-A Demo Sınıfı** ve **RAG Bilgi Tabanı** otomatik olarak seed edilir.
- **Opsiyonel Değişkenler:** Yedek olarak OpenAI kullanmak isterseniz `--set-env-vars` içine `OPENAI_API_KEY=...` ekleyebilir veya kalıcı bir birim bağlarsanız `DB_PATH=/mnt/data/kor-nokta.db` tanımlayabilirsiniz.

---

## 4. Canlıya Alındıktan Sonra Doğrulama

Deploy tamamlandığında `gcloud` çıktısında servis URL'si (`https://kor-nokta-xxxx-ew.a.run.app`) verilir. Aşağıdaki 2 adresi kontrol edin:

1. **Sağlık Kontrolü (Health Check):**
   - `https://<SERVIS_URL>/api/health`
   - Beklenen yanıt (`200 OK`):
     ```json
     { "ok": true, "status": "ok", "timestamp": "2026-11-29T00:00:00.000Z" }
     ```
2. **Ana Sayfa (SPA Arayüz):**
   - `https://<SERVIS_URL>/`
   - Kör Nokta arayüzü yüklenmeli ve hazır **6-A (Demo Sınıfı)** quizi listede görünmelidir.

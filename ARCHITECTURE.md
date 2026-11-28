# Kör Nokta — Mimari

## 1. Teknoloji Yığını ve Gerekçe

| Katman | Seçim | Neden |
|---|---|---|
| Dil | **TypeScript (tek dil)** | Analiz motoru ve klavye ayrıştırıcı `shared/` altında hem sunucuda hem istemcide aynı kodla çalışır; tek test koşucusu. |
| Frontend | **React 18 + Vite + Tailwind CSS v4** | Saniyeler içinde HMR, sıfır konfigürasyon, hızlı UI. Router yerine küçük bir hash router (bağımlılık yok). |
| Backend | **Express 4** | Minimum tören, herkesin bildiği API. |
| Veritabanı | **SQLite — Node 24 yerleşik `node:sqlite`** | Native derleme gerektirmez (Windows'ta `better-sqlite3`/Prisma sürprizi yok), tek dosya, test için `:memory:`. |
| Test | **Vitest + Supertest** | Saf fonksiyon unit testleri, API entegrasyon testleri, aynı çalıştırıcı. |
| PDF | **`@media print` A4 CSS** | Kütüphane yok; tarayıcının "PDF olarak kaydet" özelliği. |
| AI (opsiyonel) | **Gemini REST (fetch)** | `GEMINI_API_KEY` yoksa deterministik şablon fallback. SDK bağımlılığı yok. |

Next.js + Prisma alternatifi reddedildi: Prisma'nın Windows'ta binary indirme/generate adımı ve SSR karmaşıklığı 24 saatlik MVP için risk.

## 2. Klasör Yapısı

```
Blindspot/
├─ package.json            # tek paket; dev/build/test scriptleri
├─ vite.config.ts          # client kökü, /api proxy, vitest ayarları
├─ shared/                 # SAF, framework'süz, deterministik kod
│  ├─ types.ts             # ortak tipler
│  ├─ analysis.ts          # sınıflandırma, metrikler, ısı haritası, tekrar seçici
│  └─ entryParser.ts       # "A3" → {option:'A', confidence:3}, doğrulama
├─ server/
│  ├─ db.ts                # bağlantı + şema (CREATE TABLE)
│  ├─ seed/
│  │  ├─ fractions.ts      # doğrulanmış içerik (kazanım, yanılgılar, sorular)
│  │  ├─ demoClass.ts      # 30 sentetik öğrenci (tohumlu PRNG, deterministik)
│  │  └─ index.ts          # seed() + CLI
│  ├─ repo.ts              # SQL sorguları
│  ├─ ai.ts                # opsiyonel AI taslak + fallback
│  ├─ app.ts               # Express app fabrikası (test edilebilir)
│  └─ index.ts             # sunucuyu başlatır
├─ client/
│  ├─ index.html
│  └─ src/  (main.tsx, App.tsx, api.ts, pages/, components/, print.css)
├─ tests/                  # vitest: db, seed, analysis, parser, api, ai
└─ data/korn.db            # çalışma zamanında oluşur (git dışı)
```

## 3. Veritabanı Şeması

```mermaid
erDiagram
  objectives ||--o{ misconceptions : has
  objectives ||--o{ items : has
  items ||--o{ options : has
  misconceptions ||--o{ options : "yanlış şık bağlı"
  misconceptions ||--o{ items : "transfer hedefi"
  objectives ||--o{ tickets : uses
  tickets ||--o{ responses : collects
  tickets ||--o| retests : produces
```

| Tablo | Alanlar |
|---|---|
| `objectives` | `id` PK, `code`, `grade`, `subject`, `title`, `description` |
| `misconceptions` | `id` PK (`M1`…), `objective_id` FK, `title`, `description`, `intervention_title`, `intervention_minutes`, `intervention_steps` (JSON) |
| `items` | `id` PK (`D1`…, `T1`…), `objective_id` FK, `kind` (`diagnostic`/`transfer`), `position`, `context`, `stem`, `figure_svg` NULL, `target_misconception_id` NULL (transfer için) |
| `options` | `id` PK, `item_id` FK, `label` (A–D), `text`, `is_correct` (0/1), `misconception_id` NULL — **CHECK: doğru şık ⇔ yanılgı NULL** |
| `tickets` | `id` PK, `objective_id` FK, `class_label`, `student_count`, `created_at` |
| `responses` | `id` PK, `ticket_id` FK, `student_no` (1–99), `item_id` FK, `option_label`, `confidence` (1–3), UNIQUE(`ticket_id`,`student_no`,`item_id`) |
| `retests` | `id` PK, `ticket_id` UNIQUE FK, `item_ids` (JSON), `target_misconception_ids` (JSON), `created_at`, `scheduled_for` (+2 gün) |

Öğrenciye ait **hiçbir kişisel veri alanı yoktur**; yalnızca `student_no`.

## 4. Deterministik Analiz Kuralları (`shared/analysis.ts`)

- **Güven:** 1 = Emin değilim, 2 = Kısmen eminim, 3 = Eminim. **Emin** = `confidence === 3` (kör nokta tanımı muhafazakâr tutulur). Normalize güven = `confidence / 3`.
- **4 durum:** `CORRECT_SURE`, `CORRECT_UNSURE`, `WRONG_SURE` (Kör Nokta), `WRONG_UNSURE`.
- **Kör nokta oranı** = `WRONG_SURE yanıt sayısı / cevaplanan yanıt sayısı`.
- **Yanılgı yaygınlığı** = yanılgıya bağlı şıkkı en az bir kez seçen öğrenci / yanıt veren öğrenci.
- **Ortalama güven** = o yanılgıya bağlı yanlış yanıtların normalize güven ortalaması.
- **Öncelik skoru** = `yaygınlık × ortalama güven` (0–1, 4 haneye yuvarlanır).
- **Sıralama (eşitlik bozma):** skor ↓, kör nokta yanıt sayısı ↓, yaygınlık ↓, yanılgı id ↑.
- **Baskın yanılgı** = sıralamada ilk ve skoru > 0 olan; yoksa `null`.
- **Acil müdahale grubu** = baskın yanılgıda en az bir `WRONG_SURE` yanıtı olan yoklama numaraları (artan).
- **Öğrenci × Yanılgı hücresi:** yanılgı şıkkı emin seçildiyse `WRONG_SURE`; emin değil seçildiyse `WRONG_UNSURE`; yanılgıyı ölçen tüm sorular doğruysa (hepsi emin → `CORRECT_SURE`, değilse `CORRECT_UNSURE`); başka yanlış varsa `OTHER`; yanıt yoksa `EMPTY`.
- **Tekrar seçici:** skoru > 0 yanılgılar sıralı listede **round-robin** dolaşılır, her turda o yanılgının sıradaki kullanılmamış transfer sorusu alınır; aktif yanılgı biterse diğer yanılgılar id sırasıyla doldurur. Hiç yanılgı yoksa `reason = "pekistirme"`.

## 5. REST API (`/api` öneki)

| Metot | Yol | Açıklama |
|---|---|---|
| GET | `/objectives` | Kazanım listesi (+ yanılgı/soru sayıları) |
| GET | `/objectives/:id` | Kazanım detayı (yanılgılar + sorular + şıklar) |
| GET | `/objectives/:id/demo-class` | 30 sentetik öğrencinin yanıtları |
| GET | `/tickets` | Bilet listesi |
| POST | `/tickets` | `{objectiveId, classLabel, studentCount}` → bilet |
| GET | `/tickets/:id` | Bilet + tanılama soruları + kayıtlı yanıtlar |
| POST | `/tickets/:id/responses` | `{responses:[{studentNo,itemId,option,confidence}], replace?}` — upsert; `option:null` hücreyi siler |
| GET | `/tickets/:id/analytics` | Tam analiz raporu |
| GET | `/tickets/:id/retest` | 3 transfer sorusu + 2 gün sonrası tarih (kaydedilir, idempotent) |
| POST | `/ai/suggest` | `{ticketId, misconceptionId, kind:'activity'|'question'}` → taslak (`source: ai|fallback`) |

Hatalar: `400` doğrulama (Türkçe mesaj + alan listesi), `404` bulunamadı.

## 6. Test Stratejisi

| Katman | Dosya | Kapsam |
|---|---|---|
| Şema | `tests/db.test.ts` | 7 tablo, CHECK/UNIQUE kısıtları, FK |
| Seed | `tests/seed.test.ts` | ≥3 yanılgı, 6 tanılama, transfer bağlamları, her yanlış şık → yanılgı, tek doğru şık, 30 öğrenci × 6 yanıt, gerçekçi dağılım |
| Motor | `tests/analysis.test.ts` | 4 durum, 0 yanlış, %100 emin yanlış, eşit öncelik, boş veri, eksik yanıt, ısı haritası, tekrar seçici |
| Parser | `tests/entryParser.test.ts` | `A3`, `b 1`, boş, geçersiz harf/güven, satır yapıştırma |
| API | `tests/api.test.ts` | Tüm uç noktalar, doğrulama hataları, demo akışı |
| AI | `tests/ai.test.ts` | Anahtarsız fallback, hata durumunda fallback |
| Build | `npm run build` | `tsc --noEmit` + `vite build` |

Tüm testler: `npm test`.

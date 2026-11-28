<div align="center">

# 🎯 Kör Nokta (Blindspot)

**Kâğıt öncelikli, sıfır KVKK riskli, %100 deterministik kavram yanılgısı tanılama ve öğretmen karar aracı.**

[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522.13-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![SQLite](https://img.shields.io/badge/SQLite-node%3Asqlite-003B57?logo=sqlite&logoColor=white)](https://nodejs.org/api/sqlite.html)
[![Tests](https://img.shields.io/badge/Tests-82%2F82%20Passing-brightgreen)](#testler)

*Öğrenci cihazı yok. Öğrenci hesabı yok. Kişisel veri yok.*  
*Sadece kâğıt, kalem ve öğretmenin ertesi dersin ilk 5 dakikası için alacağı tek bir öncelikli karar.*

</div>

---

## 💡 Problem ve Çözüm

Sınıfta en tehlikeli hata, öğrencinin **bilmediğini bilmesi** değil; **yanlış bildiğinden emin olmasıdır** (*Kör Nokta*). Klasik testler yalnızca doğru/yanlış sayısına bakar; bu yüzden rastgele tahminle yanlış yapan öğrenci ile kökleşmiş kavram yanılgısına sahip öğrenciyi ayırt edemez.

**Kör Nokta**, öğretmenin mevcut sınıf düzenini bozmadan bu sorunu 4 adımda çözer:

```mermaid
flowchart LR
    A["1. A4 Kâğıt + Optik Form\n(6 soru + 3 kademeli güven)"] --> B["2. OMR Tarama veya Klavye\n(Kamera / Fotoğraf / A3, B1)"]
    B --> C["3. Öğretmen Karar Paneli\n(Öncelikli Karar + Isı Haritası)"]
    C --> D["4. Transfer Tekrar Kâğıdı\n(+2 gün sonrası, 3 yeni bağlam)"]
```

---

## ✨ Temel İlkeler

| İlke | Uygulama |
|---|---|
| 📄 **Kâğıt Öncelikli Mimari** | Öğrenci ekranı, cihazı veya hesabı yoktur. Sistem yalnızca öğretmenin tarayıcısında çalışır. |
| 🔒 **Sıfır KVKK Riski** | Öğrenci adı, soyadı veya e-postası asla tutulmaz; veritabanı şeması dâhil her yerde yalnızca `student_no` (yoklama numarası) kullanılır. |
| 🧮 **%100 Deterministik Çekirdek** | Puanlama, yanılgı eşleştirme, kör nokta oranı, öncelik skoru ve tekrar seçimi tamamen saf TypeScript fonksiyonlarıyla yapılır. |
| 🖨️ **Hafif A4 PDF Stratejisi** | Ağır PDF kütüphaneleri yerine doğrudan tarayıcıdan yüksek kontrastlı çıktı veren `@media print` A4 CSS şablonu. |
| 📷 **Tarayıcı İçi OMR** | A4 kâğıdın altındaki 4 köşe hizalamalı optik form; fotoğraf yükleme veya kameradan %100 deterministik homografi ile okunur (görüntü sunucuya gitmez). |
| ✨ **Opsiyonel AI Yardımcı** | Yalnızca öğretmenin onayına sunulan alternatif etkinlik/ek soru taslağı üretir. `GEMINI_API_KEY` yoksa çökmeden doğrulanmış Türkçe şablon (*fallback*) döner. |

---

## 🧮 Deterministik Analiz Motoru

Her öğrenci yanıtı doğruluk ve 3 kademeli güven (`1: Emin değilim`, `2: Kısmen eminim`, `3: Eminim`) ekseninde 4 durumdan birine ayrılır:

| Durum | Renk Kodu | Anlamı |
|---|---|---|
| `WRONG_SURE` | 🔴 Kırmızı | **Yanlış + Emin (Kör Nokta)** — Acil müdahale gerektirir |
| `WRONG_UNSURE` | 🟡 Sarı | **Yanlış + Emin Değil** — Kavram henüz oturmamış |
| `CORRECT_UNSURE` | 🟢 Açık Yeşil | **Doğru + Emin Değil** — Kırılgan bilgi / tahmin riski |
| `CORRECT_SURE` | 🌲 Koyu Yeşil | **Doğru + Emin** — Sağlam kazanım |

### Metrikler
- **Kör Nokta Oranı:** `WRONG_SURE yanıt sayısı / toplam cevaplanan yanıt`
- **Yanılgı Yaygınlığı:** İlgili yanılgı şıkkını en az bir kez seçen öğrenci / yanıt veren öğrenci
- **Ortalama Güven:** Yanılgıya bağlı yanlış yanıtların normalize güven (`güven / 3`) ortalaması
- **Öncelik Skoru:** `Yaygınlık × Ortalama Güven` (eşitlikte: kör nokta sayısı ↓, yaygınlık ↓, id ↑)
- **Acil Müdahale Grubu:** Baskın yanılgıda en az bir `WRONG_SURE` yanıtı olan yoklama numaraları
- **Transfer Tekrar Seçici:** Öncelikli yanılgılardan round-robin ile farklı bağlamlarda (pizza, ölçü kabı, yol, bahçe, çikolata vb.) 3 yeni transfer sorusu seçer.

---

## 🚀 Tek Komutla Kurulum ve Çalıştırma

**Gereksinim:** Node.js **≥ 22.13** (yerleşik `node:sqlite` kullanılır; harici veritabanı veya native derleme gerekmez).

```bash
git clone https://github.com/MuhammetFurkanErdem/Blindspot.git
cd Blindspot
npm install && npm run dev
```

- **Öğretmen Arayüzü:** http://localhost:5173
- **REST API:** http://localhost:3001/api

İlk çalıştırmada SQLite veritabanı (`data/kornokta.db`) otomatik oluşturulur ve doğrulanan içerik ile hazır **6-A (Demo Sınıfı)** (30 öğrenci × 6 soru = 180 yanıt) yüklenir.

### Tek Portta Üretim Çalıştırması
```bash
npm start
```
Derlenmiş arayüz ve API birlikte `http://localhost:3001` üzerinden sunulur.

---

## 🎬 60 Saniyelik Jüri Demo Akışı

1. **Bilet Oluştur & A4 Yazdır:** Ana sayfadan *6. Sınıf Matematik — Kesirlerde Karşılaştırma ve İşlemler* kazanımını seçip yeni bilet oluşturun (`6-B`, 30 öğrenci). A4 çıkış biletini ve öğretmen cevap anahtarı görünümünü inceleyin.
2. **Klavyeyle Hızlı Veri Girişi:** Fare kullanmadan `A3`, `B1`, `C2` yazarak otomatik hücre ilerlemesini deneyin veya tek tıkla **⚡ Demo Sınıfını Yükle** butonuna basın.
3. **Öğretmen Karar Paneli:**
   - En üstte **Öncelikli Karar Kartı**: Baskın yanılgı (`M1: Payda büyüdükçe kesir büyür`), öncelik skoru, acil müdahale yoklama numaraları ve 5 dakikalık somut sınıf içi etkinlik (*Aynı Kâğıt, Farklı Katlama*).
   - **Sınıf Isı Haritası**: Yanılgıya göre (`M1–M4`) veya soruya göre (`S1–S6`) renk kodlu matris ve filtreli öğrenci grupları.
   - **Opsiyonel AI Taslak**: `✨ Alternatif 5 dk Etkinlik Taslağı` veya `✨ Ek Soru Taslağı` ile öğretmen onayına sunulan taslak üretimi.
4. **2 Gün Sonrası Transfer Tekrar Kâğıdı:** Tek tıkla öncelikli yanılgıları yeni bağlamlarda ölçen 3 soruluk A4 tekrar kâğıdını yazdırın.

---

## 📚 Doğrulanmış Örnek İçerik (6. Sınıf Matematik — M.6.1.6)

- **4 Kavram Yanılgısı + 5 Dakikalık Müdahale Kartları:**
  - `M1`: Payda büyüdükçe kesir büyür → *Aynı Kâğıt, Farklı Katlama (5 dk)*
  - `M2`: Pay ve paydaları doğrudan toplama/çıkarma → *Yarım + Üçte Bir = ? Mantık Kontrolü (5 dk)*
  - `M3`: Bütünü eş parçalara ayırmama → *Adil Paylaşım Dedektifi (5 dk)*
  - `M4`: Kesri iki ayrı doğal sayı gibi görme → *Sayı Doğrusunda Yer Bul (5 dk)*
- **6 Ana Tanılama Sorusu (`D1–D6`)** — her yanlış şık tam olarak bir yanılgıya bağlı, şekilli sorular için yazıcı dostu SVG.
- **8 Transfer / Tekrar Sorusu (`T1–T8`)** — pizza, kurdele, ölçü kabı, yol, bahçe, çikolata, su deposu, sınıf gezisi bağlamlarında.

---

## 🛠️ Teknoloji Yığını ve Klasör Yapısı

- **Frontend:** React 18, TypeScript, Vite 6, Tailwind CSS v4
- **Backend:** Express 4, Node.js yerleşik `node:sqlite`
- **Test:** Vitest 3 + Supertest

```text
Blindspot/
├─ shared/                 # Framework'süz, saf deterministik çekirdek
│  ├─ types.ts             # Ortak tipler
│  ├─ analysis.ts          # 4 durumlu sınıflandırma, metrikler, ısı haritası, tekrar seçici
│  └─ entryParser.ts       # Klavye kısayolu ayrıştırıcı (A3, B1) ve ızgara gezinme
├─ server/
│  ├─ db.ts                # SQLite bağlantısı ve 7 tablolu şema (CHECK/UNIQUE/FK)
│  ├─ repo.ts              # Veri erişim katmanı
│  ├─ validation.ts        # İstek doğrulama
│  ├─ ai.ts                # Opsiyonel Gemini REST taslak üretici + fallback
│  ├─ app.ts               # Express REST API fabrikası
│  └─ seed/                # Doğrulanmış kesir içeriği ve deterministik 30 öğrencilik demo sınıfı
├─ client/src/
│  ├─ pages/               # HomePage, PrintTicketPage, EntryPage, DashboardPage, RetestPrintPage
│  └─ components/          # PrintableSheet (A4 @media print)
├─ tests/                  # 6 test dosyası, 76 test
├─ ARCHITECTURE.md         # Detaylı mimari, ER diyagramı ve API sözleşmesi
└─ PROJECT_SPEC.md         # Proje gereksinimleri
```

---

## 🔌 REST API Uç Noktaları

| Metot | Uç Nokta | Açıklama |
|---|---|---|
| `GET` | `/api/objectives` | Kazanım listesi (yanılgı ve soru sayılarıyla) |
| `GET` | `/api/objectives/:id/demo-class` | 30 sentetik öğrencilik demo yanıtları |
| `GET` | `/api/tickets` | Mevcut bilet listesi |
| `POST` | `/api/tickets` | Yeni tanılama bileti oluştur |
| `GET` | `/api/tickets/:id` | Bilet, tanılama soruları ve kayıtlı yanıtlar |
| `POST` | `/api/tickets/:id/responses` | Toplu yanıt kaydetme/güncelleme/silme (upsert) |
| `GET` | `/api/tickets/:id/analytics` | Deterministik analiz raporu, ısı haritası ve karar kartı |
| `GET` | `/api/tickets/:id/retest` | 2 gün sonrası için 3 soruluk transfer tekrar kâğıdı |
| `POST` | `/api/ai/suggest` | Opsiyonel AI taslak üretici (anahtarsız fallback destekli) |

---

## 🧪 Testler

```bash
npm test          # Tüm unit ve API entegrasyon testleri (76 test)
npm run build     # TypeScript tip kontrolü + Vite üretim derlemesi
npm run seed -- --reset  # Veritabanını sıfırla ve demo sınıfını yeniden yükle
```

| Test Dosyası | Kapsam | Adet |
|---|---|---:|
| `tests/db.test.ts` | 7 tablo, CHECK/UNIQUE/FK kısıtları, KVKK sütun denetimi | 7 |
| `tests/seed.test.ts` | Kazanım, yanılgılar, soru-şık bütünlüğü, 30 sentetik öğrenci dağılımı | 11 |
| `tests/analysis.test.ts` | 4 durum, 0 yanlış, %100 emin yanlış, eşit öncelik, ısı haritası, tekrar seçici | 25 |
| `tests/entryParser.test.ts` | `A3`/`b1` ayrıştırma, çoklu yapıştırma, klavye gezinmesi, ızgara doğrulama | 12 |
| `tests/api.test.ts` | Tüm REST uç noktaları, doğrulama hataları, demo akışı | 15 |
| `tests/ai.test.ts` | Anahtarsız fallback, HTTP/ağ hatası fallback, geçerli/geçersiz AI JSON | 6 |
| `tests/omr.test.ts` | 4 köşe hizalama, perspektif/döndürme, loş ışık, boş/çift işaret OMR okuma | 6 |

---

## ⚙️ Opsiyonel AI Yapılandırması

Analiz motorunun çalışması için **hiçbir API anahtarına gerek yoktur**. İsteğe bağlı olarak öğretmen taslaklarını Gemini ile üretmek için:

```bash
GEMINI_API_KEY=your_api_key npm run dev
```

Detaylı mimari kararlar için [ARCHITECTURE.md](ARCHITECTURE.md) dosyasına göz atabilirsiniz.

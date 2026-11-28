# Kör Nokta — Proje Spesifikasyonu

> Not: Orijinal `PROJECT_SPEC.md` çalışma dizininde bulunamadığı için bu dosya, proje sahibinin görev tanımındaki gereksinimlerden yeniden oluşturulmuştur.

## Amaç
Öğretmenin, kâğıt üzerinde uygulanan kısa bir tanılama bileti (exit ticket) ile sınıfındaki **yüksek güvenli yanlışları (kör noktaları)** tespit etmesini ve ertesi ders için **tek bir öncelikli karar** almasını sağlayan, yalnızca öğretmen tarayıcısında çalışan bir araç.

## Temel İlkeler
- **24 saatlik hackathon MVP'si.** Aşırı mühendislik yok, auth/login yok, gereksiz 3. parti servis yok.
- **Kâğıt öncelikli.** Öğrenci cihazı/hesabı/ekranı yok. Öğrenciler kâğıda hem şıkkı hem güven düzeyini işaretler; öğretmen sonuçları sisteme girer.
- **Sıfır KVKK riski.** Öğrenci adı, soyadı, e-postası tutulmaz; yalnızca `student_no` (yoklama numarası).
- **Deterministik çekirdek.** Puanlama, yanılgı eşleştirme, kör nokta oranı, öncelik skoru (`yaygınlık × ortalama güven`) ve tekrar seçimi %100 deterministik koddur. Yapay zekâ yalnızca opsiyonel taslak üreticidir.
- **PDF stratejisi.** Ağır PDF kütüphaneleri yerine `@media print` A4 CSS şablonu.

## Kapsam (Segmentler)
1. **İskelet + Veritabanı + Doğrulanmış Seed.** Tablolar: `objectives`, `misconceptions`, `items`, `options`, `tickets`, `responses`, `retests`. İçerik: 6. sınıf Matematik — Kesirlerde Karşılaştırma ve İşlemler; ≥3 kavram yanılgısı + her biri için 5 dk müdahale kartı; her yanlış şıkkı bir yanılgıya bağlı 6 tanılama sorusu; farklı bağlamlarda transfer/tekrar soruları; 30 sentetik öğrenci yanıtı (no 1–30).
2. **Deterministik Analiz Motoru + REST API.** 4 durum: Doğru+Emin, Doğru+Emin Değil, Yanlış+Emin (Kör Nokta), Yanlış+Emin Değil. Metrikler: kör nokta oranı, baskın yanılgı, öncelik skoru, acil müdahale grubu. Öğrenci × Yanılgı ısı haritası. 3 soruluk transfer kâğıdı seçici. Uç noktalar: `GET /objectives`, `POST /tickets`, `POST /tickets/:id/responses`, `GET /tickets/:id/analytics`, `GET /tickets/:id/retest`.
3. **Bilet oluşturma + Yazdırılabilir A4 kâğıt.** Şık + 3 kademeli güven (Emin değilim / Kısmen eminim / Eminim).
4. **Klavye kısayollu hızlı veri girişi.** `A3`, `B1` vb. kodlar, Tab/Enter ile otomatik ilerleme, anlık doğrulama, "Demo Sınıfını Yükle".
5. **Öğretmen Karar Paneli.** Öncelikli Karar Kartı, renk kodlu ısı haritası, filtreli öğrenci grupları, 2 gün sonrası için 3 soruluk transfer tekrar kâğıdı.
6. **Opsiyonel AI yardımcı + son doğrulama.** API anahtarı yoksa çökmeyen fallback; README'de tek komutla çalıştırma.

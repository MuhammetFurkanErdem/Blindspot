# Kullanım Senaryosu (Use Case) — Kör Nokta

## Kullanım Senaryosu Özeti (Use Case Overview)

| Alan | Detay |
|---|---|
| **Senaryo Adı** | Kaynaktan Tanılama Quizi Oluşturma, Analiz ve Tekrar Planlama |
| **Primary Actor** | Öğretmen |
| **İkincil Sistemler** | LLM API (Taslak Üretici), OMR / Optik Tarama Modülü |
| **Amaç** | Öğretmenin yüklediği ders kaynağından kavram yanılgısı etiketli bir tanılama quizi oluşturması, öğrenci sonuçlarını (cevap + güven) sisteme aktararak sınıfın kör noktalarını tespit etmesi ve 2 gün sonrası için transfer tekrar kâğıdı üretmesi. |
| **Ön Koşullar (Preconditions)** | Öğretmen web uygulamasına erişmiştir; elinde kazanım metni veya ders kaynağı (`PDF`, `DOCX/Word`, `fotoğraf`, `TXT`) bulunmaktadır. |
| **Son Koşullar (Postconditions)** | Yeni kazanım ve quiz veritabanına kaydedilmiştir; sınıfın 4 durumlu kalibrasyon analizi, ısı haritası, 5 dakikalık müdahale kartı ve 3 soruluk transfer tekrar kâğıdı (PDF) oluşturulmuştur. |

---

## Akış Diyagramı

```mermaid
flowchart LR
    A["1. Kaynak & Kazanım\n(PDF, Fotoğraf, DOCX, TXT)"] --> B["2. AI Taslak Üretimi\n(M1–M4 + 6 Ana + 3 Transfer)"]
    B --> C["3. Öğretmen Onayı\n(Human-in-the-Loop)"]
    C --> D["4. Tek Sayfa A4 + OMR\n(Yazdır & Sınıfta Uygula)"]
    D --> E["5. Veri Girişi\n(OMR Tarama / Klavye A3, B1)"]
    E --> F["6. Deterministik Karar Paneli\n(Isı Haritası + 5 dk Kart)"]
    F --> G["7. Transfer Tekrar Kâğıdı\n(+2 Gün, 3 Yeni Bağlam)"]
```

---

## Ana Başarı Senaryosu (Main Success Scenario)

1. **Kaynak ve Kazanım Yükleme:** Öğretmen ana sayfadan **Yeni Kazanım & Soru Seti Oluştur** ekranını açar; ders, sınıf düzeyi ve isteğe bağlı kazanım kodunu girerek ders kaynağını (`PDF`, `fotoğraf`, `DOCX/Word` veya metin) sisteme yükler.
2. **Kaynak Analizi ve Taslak Üretimi:** Sistem yüklenen kaynağı (ham PDF/fotoğraf multimodal olarak veya DOCX/TXT metin ayrıştırmasıyla) LLM katmanına iletir ve yapılandırılmış JSON formatında şunları üretir:
   - Kazanıma özgü **3–4 kavram yanılgısı** (`M1–M4`) ve her biri için **5 dakikalık müdahale kartı**,
   - Her yanlış şıkkı (çeldiricisi) ilgili kavram yanılgısına etiketlenmiş **6 ana tanılama sorusu**,
   - Farklı bağlamlarda hazırlanmış **3 transfer (tekrar) sorusu**.
3. **Öğretmen İncelemesi ve Onayı (Human-in-the-Loop):** Sistem üretilen taslağı doğrudan kaydetmeden **Taslağı İncele ve Onayla** ekranında öğretmene sunar. Öğretmen soruları, şıkları ve yanılgı etiketlerini kontrol eder (gerekirse düzenler) ve **Onayla ve Quiz Oluştur** butonuna basar.
4. **Sınav Kâğıdı (A4 + OMR) Oluşturma:** Sistem onaylanan kazanım ve soruları veritabanına kaydeder; tek A4 sayfasına sığacak şekilde 6 soruluk sınav metni ile sayfanın altında `Yoklama No`, `Şık (A–D)` ve `Güven Düzeyi (1–3)` baloncuklarını içeren **Optik Cevap Formunu (OMR)** oluşturur.
5. **Yazdırma ve Sınıf İçi Uygulama (Sistem Dışı):** Öğretmen **Yazdır / PDF Kaydet** ile kâğıdı yazdırır ve sınıfta uygular. Öğrenciler cihaz veya hesap kullanmadan, yalnızca yoklama numaralarını yazarak cevaplarını ve güven düzeylerini (`1: Emin değilim`, `2: Kısmen eminim`, `3: Eminim`) kâğıda işaretler.
6. **Sınav Sonuçlarının Sisteme Girilmesi:** Öğretmen **2. Veri Girişi** ekranını açar ve toplanan kâğıtları sisteme aktarır:
   - **Optik Form (OMR) ile:** Kâğıtları taratarak yanıtları ve güven düzeylerini otomatik okutur, veya
   - **Elle Hızlı Giriş ile:** Fare kullanmadan klavye kısayollarıyla (`A3`, `B1`, `C2` + `Enter`) yalnızca yoklama numarası üzerinden verileri girer ve **Kaydet ve Karar Paneline Geç** butonuna basar.
7. **Deterministik Analiz ve Karar Panelinin Görüntülenmesi:** Sistem girilen verileri deterministik analiz motorundan geçirir ve **3. Karar Paneli** ekranında şu çıktıları görüntüler:
   - **Özet Metrikler:** Katılım, Doğru Oranı, Kör Nokta Oranı (`Yanlış + Eminim`) ve Acil Müdahale Grubu sayısı.
   - **Öncelikli Karar Kartı:** En yüksek öncelik skoruna ($\text{Yaygınlık} \times \text{Ortalama Güven}$) sahip baskın yanılgı, ertesi dersin ilk 5 dakikası için dakika dakika uygulanabilir Müdahale Kartı ve öncelikli kontrol edilecek yoklama numaraları.
   - **Sınıf Isı Haritası:** Öğrencileri 4 duruma (`KN`: Yanlış+Emin, `YE`: Yanlış+Emin Değil, `DE`: Doğru+Emin Değil, `D+`: Doğru+Emin) ayıran ve filtrelenebilen matris.
8. **Tekrar Kâğıdının (Transfer Sınavı) Oluşturulması:** Öğretmen **4. Tekrar Kâğıdı** adımına geçer. Sistem, analiz sonucunda öncelik skoru en yüksek çıkan kavram yanılgılarına yönelik 3 soruluk transfer tekrar kâğıdını (2 gün sonrası için planlanmış, farklı bağlamlarda ve A4/OMR formatında) otomatik olarak hazırlar.
9. **Tekrar Kâğıdının Çıktı Alınması:** Öğretmen tekrar kâğıdını (isteğe bağlı öğretmen cevap anahtarıyla birlikte) **Yazdır / PDF Kaydet** üzerinden indirir ve döngü tamamlanır.

---

## Alternatif Akışlar ve İstisnalar (Extensions)

- **1a. Hazır Kazanım Kullanımı:** Öğretmen yeni kaynak yüklemek yerine sistemde önceden doğrulanmış bir kazanımı (ör. *6. Sınıf Matematik — Kesirler*) seçerek doğrudan Adım 4'ten devam edebilir.
- **2a. Kaynak Okuma veya AI Zaman Aşımı Hatası:** Yüklenen fotoğraf/belge okunamazsa veya LLM servisi yanıt vermezse sistem sessizce farklı bir konu yüklemez; hatayı net biçimde bildirerek **Tekrar Dene** veya **Hazır Örnek Taslakla Devam Et** seçeneklerini sunar.
- **6a. Eksik veya Boş Cevap:** Öğrenci bir soruyu boş bıraktıysa sistem ilgili hücreyi boş olarak kaydeder ve analizde yanlış/kör nokta hesaplamalarını bozmadan değerlendirir.
- **7a. Ek Etkinlik veya Soru İhtiyacı:** Öğretmen Karar Paneli'ndeki 5 dakikalık müdahale kartına ek olarak **Alternatif 5 dk Etkinlik Taslağı** veya **Ek Soru Taslağı** talep ederse sistem opsiyonel AI katmanından yeni bir taslak üretip öğretmenin onayına sunar.

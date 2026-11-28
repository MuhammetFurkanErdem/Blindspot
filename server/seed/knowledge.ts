// Hazır RAG Bilgi Tabanı Seed'i:
// 1) Türkiye Yüzyılı Maarif Modeli Soru Yazım Rehberi
// 2) Temel Kavram Yanılgısı Örnekleri (Matematik, Fen Bilimleri, Bilişim/YZ)
import type { DB } from '../db.js';
import {
  indexDocument,
  indexDocumentSync,
  type EmbedOptions,
  type KnowledgeCategory,
} from '../rag.js';

export interface SeedKnowledgeDoc {
  sourceName: string;
  category: KnowledgeCategory;
  text: string;
}

export const SEED_KNOWLEDGE_DOCS: SeedKnowledgeDoc[] = [
  {
    sourceName: 'Türkiye Yüzyılı Maarif Modeli Soru Yazım Rehberi',
    category: 'maarif_guide',
    text: `Türkiye Yüzyılı Maarif Modeli Bağlam Temelli Soru Kurgusu İlkeleri:
Ezbere dayalı "tanım nedir?" veya yalıtılmış düz işlem soruları yerine öğrencinin günlük yaşamda karşılaşabileceği somut senaryolar, deney düzenekleri, kısa veri tabloları veya karar durumları kurgulanmalıdır. Soru kökü açık, tek anlamlı ve sınıf düzeyine uygun Türkçe ile yazılmalı; gereksiz uzunluktan kaçınılıp kavramsal muhakeme öne çıkarılmalıdır.

Maarif Alan Becerisi (skill_tag) Eşleştirme İlkeleri:
Her kavram yanılgısı, öğrencide geliştirmesi hedeflenen ilgili bir alan becerisi ile eşleştirilmelidir. Matematik dersinde "Matematiksel Muhakeme", "Matematiksel Temsil", "Modelleme" ve "İşlemsel Akıcılık"; Fen Bilimleri dersinde "Bilimsel Çıkarım", "Veri Yorumlama", "Deney Tasarlama" ve "Çözümleme"; Bilişim Teknolojileri ve Yapay Zekâ dersinde "Algoritmik Düşünme", "Veri Okuryazarlığı", "Problem Çözme" ve "Eleştirel Değerlendirme" etiketleri kullanılır.

Kavramsal Çeldirici ve Transfer Sorusu Yazım İlkeleri:
Çoktan seçmeli tanılama sorularında 3 yanlış şık (çeldirici) rastgele uydurulmuş sayılar veya ilgisiz ifadeler olmamalıdır. Her çeldirici, öğrencinin zihnindeki belirli ve doğrulanmış bir kavram yanılgısını (M1, M2, M3) doğrudan temsil etmelidir. 2 gün sonra uygulanacak transfer tekrar soruları ise aynı kavramı farklı bir günlük hayat bağlamında ölçerek öğrencinin kalıcı kavrayışa ulaşıp ulaşmadığını sınar.`,
  },
  {
    sourceName: 'MEB Temel Kavram Yanılgısı Bankası (Matematik, Fen, Bilişim/YZ)',
    category: 'misconception_bank',
    text: `Matematik — Kesirler, Oran-Orantı ve Cebir Kavram Yanılgıları:
1) Payda büyüdükçe kesrin değerinin büyüdüğünü sanma (Alan Becerisi: Matematiksel Muhakeme): Öğrenci doğal sayılardaki sıralamayı kesirlere genelleyip 1/8 > 1/4 sanır; bütünün daha çok eş parçaya bölündükçe her parçanın küçüldüğünü gözden kaçırır.
2) Kesirlerde toplama yaparken payları ve paydaları ayrı ayrı toplama (Alan Becerisi: İşlemsel Akıcılık): 1/2 + 1/3 = 2/5 hatası. Eşit birim kesir gereksinimi kavranmamıştır.
3) Oran-orantıda çarpımsal ilişki yerine toplamsal fark kullanma (Alan Becerisi: Matematiksel Muhakeme): 2/3 oranını büyütürken iki terime aynı sayıyı ekleyip (4/5) oranın korunduğunu sanma.
4) Ters orantıyı doğru orantı gibi çözme ve parça-parça ile parça-bütün oranını karıştırma (Alan Becerisi: Modelleme, Matematiksel Temsil): İşçi sayısı artınca sürenin de artacağını sanma veya kız/erkek oranını kız/sınıf oranı sanma.

Fen Bilimleri — Katı/Sıvı Basıncı, Kuvvet, Isı-Sıcaklık ve Elektrik Yanılgıları:
1) Yüzey alanı arttıkça katı basıncının arttığını sanma (Alan Becerisi: Bilimsel Çıkarım): Temas yüzeyi büyüyünce ağırlığın geniş alana yayıldığını gözden kaçırıp "geniş yüzey = yüksek basınç" düşünme.
2) Sıvı basıncının kabın şekline veya toplam sıvı miktarına bağlı olduğunu sanma (Alan Becerisi: Veri Yorumlama): Aynı derinlik ve yoğunlukta geniş kaptaki sıvının tabanda daha büyük basınç yapacağını düşünme.
3) Kuvvet (ağırlık) ile basıncı aynı kavram sanma (Alan Becerisi: Çözümleme): Ağırlık değişmediği için tek ayakta durunca da basıncın değişmeyeceğini düşünme.
4) Isı ile sıcaklığı eş anlamlı kullanma ve basit elektrik devresinde akımın lambada tükendiğini sanma (Alan Becerisi: Bilimsel Çıkarım).

Bilişim Teknolojileri ve Yapay Zekâ Kavram Yanılgıları:
1) Yapay zekânın veriden örüntü öğrenmek yerine insan gibi "anladığını ve bilinçli düşündüğünü" sanma (Alan Becerisi: Eleştirel Değerlendirme): Büyük dil modellerinin olasılıksal tahmin yerine gerçek bilgi doğruluğunu garanti ettiğini düşünme.
2) Eğitim verisindeki yanlılığın (bias) veya eksik örneklerin model kararlarını etkilemeyeceğini sanma (Alan Becerisi: Veri Okuryazarlığı): "Bilgisayar objektiftir" varsayımıyla dengesiz veri setlerinin hatalı tahmin üreteceğini gözden kaçırma.
3) Algoritma ve akış şemalarında koşul/döngü sırasının sonucu değiştirmeyeceğini sanma (Alan Becerisi: Algoritmik Düşünme): Adım sırası veya durma koşulu değiştiğinde farklı çıktı veya sonsuz döngü oluşacağını öngörememe.`,
  },
];

function hasSeededKnowledge(db: DB): boolean {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM knowledge_chunks WHERE category IN ('maarif_guide', 'misconception_bank')")
    .get() as { n: number };
  return Number(row.n) > 0;
}

/**
 * Uygulama açılışında ve senkron seed sırasında tablo boşsa temel bilgi tabanını
 * anında (sıfır ağ gecikmesiyle) parçalar ve indeksler. Idempotenttir.
 */
export function seedKnowledgeBaseSync(db: DB): { seeded: boolean; chunks: number } {
  if (hasSeededKnowledge(db)) return { seeded: false, chunks: 0 };
  let total = 0;
  for (const doc of SEED_KNOWLEDGE_DOCS) {
    total += indexDocumentSync(db, {
      sourceName: doc.sourceName,
      category: doc.category,
      text: doc.text,
      replaceExisting: false,
    });
  }
  return { seeded: true, chunks: total };
}

/**
 * Asenkron bilgi tabanı seed'i: API anahtarı varsa gerçek embedding, yoksa yerel vektörle indeksler.
 * Tablo doluysa (force=false) tekrar yazmaz.
 */
export async function seedKnowledgeBase(
  db: DB,
  opts: EmbedOptions & { force?: boolean } = {}
): Promise<{ seeded: boolean; chunks: number }> {
  if (!opts.force && hasSeededKnowledge(db)) return { seeded: false, chunks: 0 };
  let total = 0;
  for (const doc of SEED_KNOWLEDGE_DOCS) {
    total += await indexDocument(
      db,
      {
        sourceName: doc.sourceName,
        category: doc.category,
        text: doc.text,
        replaceExisting: Boolean(opts.force),
      },
      opts
    );
  }
  return { seeded: true, chunks: total };
}

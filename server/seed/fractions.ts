// Doğrulanmış içerik: 6. Sınıf Matematik — Kesirlerde Karşılaştırma ve İşlemler
// Her yanlış şık tam olarak bir kavram yanılgısına bağlıdır; doğru şıkkın yanılgısı yoktur.
import type { Item, Misconception, Objective, OptionLabel } from '../../shared/types.js';

export const OBJECTIVE: Objective = {
  id: 'MAT6-KESIR',
  code: 'M.6.1.6',
  grade: 6,
  subject: 'Matematik',
  title: 'Kesirlerde Karşılaştırma ve İşlemler',
  description:
    'Kesirleri karşılaştırır, sıralar; paydaları eşit veya birinin katı olan kesirlerle toplama ve çıkarma işlemlerini yapar.',
};

const steps = (...s: string[]) => s;

export const MISCONCEPTIONS: Misconception[] = [
  {
    id: 'M1',
    objectiveId: OBJECTIVE.id,
    title: 'Payda büyüdükçe kesir büyür',
    skillTag: 'Matematiksel Muhakeme',
    description:
      'Öğrenci paydayı bir doğal sayı gibi düşünür: 8 > 4 olduğu için 1/8 > 1/4 sanır. Paydanın, bütünün kaç eş parçaya bölündüğünü gösterdiğini kavramamıştır.',
    interventionTitle: 'Aynı Kâğıt, Farklı Katlama',
    interventionMinutes: 5,
    interventionSteps: steps(
      '(1 dk) Her sıraya aynı boyutta iki A4 şeridi dağıtın. Birini 4, diğerini 8 eş parçaya katlatın.',
      '(1 dk) "Hangisinin TEK parçası daha büyük?" sorusunu sorun; parçaları üst üste koydurun.',
      '(2 dk) Tahtaya yazın: "Bütün aynıyken parça sayısı arttıkça her parça küçülür." 1/3–1/6, 1/5–1/10 çiftleriyle sözlü hızlı tur yapın.',
      '(1 dk) Çıkış sorusu: "1/7 mi büyük, 1/9 mu? Neden?" — 3 öğrenciye gerekçesini söyletin.'
    ),
  },
  {
    id: 'M2',
    objectiveId: OBJECTIVE.id,
    title: 'Pay ve paydaları doğrudan toplama/çıkarma',
    skillTag: 'İşlemsel Akıcılık',
    description:
      'Öğrenci 1/2 + 1/3 işleminde payları ve paydaları ayrı ayrı toplayarak 2/5 bulur. Toplamanın yalnızca aynı büyüklükteki parçalar (eş payda) üzerinden yapılabileceğini görmez.',
    interventionTitle: 'Yarım + Üçte Bir = ? (Mantık Kontrolü)',
    interventionMinutes: 5,
    interventionSteps: steps(
      '(1 dk) Tahtaya "1/2 + 1/3 = 2/5" yazın ve sorun: "2/5, yarımdan büyük mü küçük mü?" Sonucun, eklenen 1/2\'den bile küçük olduğunu fark ettirin.',
      '(2 dk) Kesir şeritleriyle 1/2 ve 1/3\'ü altıda birlere bölün: 3/6 + 2/6 = 5/6. "Aynı büyüklükte parçaları sayıyoruz" cümlesini vurgulayın.',
      '(1 dk) Kural kartı: "Önce parçaları eşitle (payda), sonra parçaları say (pay). Payda, parça ADIdır; toplanmaz."',
      '(1 dk) Eşli kontrol: 1/4 + 2/8 ve 2/3 − 1/6 işlemlerini yapıp sonucun mantıklı olup olmadığını tahminle kontrol ettirin.'
    ),
  },
  {
    id: 'M3',
    objectiveId: OBJECTIVE.id,
    title: 'Bütünü eş parçalara ayırmama',
    skillTag: 'Modelleme',
    description:
      'Öğrenci, parçaların eş olup olmadığına bakmadan "4 parçadan 1\'i boyalı, o hâlde 1/4" der. Kesrin, bütünün EŞ parçalarına dayandığını göz ardı eder.',
    interventionTitle: 'Adil Paylaşım Dedektifi',
    interventionMinutes: 5,
    interventionSteps: steps(
      '(1 dk) Tahtaya biri eş, biri eş olmayan 4 parçaya bölünmüş iki dikdörtgen çizin. "Hangisinde her parça 1/4\'tür?" diye sorun.',
      '(2 dk) Eş olmayan şekli kesikli çizgilerle eş parçalara tamamlayın (ör. 8 eş parça) ve boyalı kısmı yeniden sayın.',
      '(1 dk) Kural: "Kesir yazmadan önce sor: Parçalar eş mi? Değilse önce eşle."',
      '(1 dk) Hızlı tur: Öğretmen 3 hazır şekil gösterir, öğrenciler parmakla "eş / eş değil" ve kesri işaretler.'
    ),
  },
  {
    id: 'M4',
    objectiveId: OBJECTIVE.id,
    title: 'Kesri iki ayrı doğal sayı gibi görme',
    skillTag: 'Matematiksel Temsil',
    description:
      'Öğrenci pay ve paydayı birbirinden bağımsız sayılar olarak ele alır: "2/3 ile 3/4 eşittir, ikisinde de 1 eksik" veya "payları aynı olduğu için eşittir" der. Kesri tek bir büyüklük olarak görmez.',
    interventionTitle: 'Sayı Doğrusunda Yer Bul',
    interventionMinutes: 5,
    interventionSteps: steps(
      '(1 dk) Tahtaya 0–1 arası bir sayı doğrusu çizin. 2/3 ve 3/4\'ü yaklaşık yerleştirmelerini isteyin.',
      '(2 dk) Kesir şeritleriyle "1\'e ne kadar uzak?" sorusunu tartışın: 2/3\'te 1/3, 3/4\'te 1/4 eksik — eksik parça küçüldükçe kesir büyür.',
      '(1 dk) Vurgu: "Kesir TEK bir sayıdır; sayı doğrusunda tek bir noktası vardır."',
      '(1 dk) Eşli görev: 4/5 ve 5/6\'yı sayı doğrusunda karşılaştırıp gerekçeyi bir cümleyle yazdırın.'
    ),
  },
];

// ——— Basit, yazıcı dostu SVG şekiller ———
const STROKE = 'stroke="#111" stroke-width="2"';
const SHADE = 'fill="#9ca3af"';
const BLANK = 'fill="#fff"';

/** Dikdörtgen: sol yarı boyalı, sağ yarı 3 eş olmayan... (1/2 + 1/6 + 1/6 + 1/6) */
const FIG_D4 = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 244 84" width="244" height="84" role="img" aria-label="4 parçaya bölünmüş dikdörtgen; büyük parça boyalı">
<rect x="2" y="2" width="120" height="80" ${SHADE} ${STROKE}/>
<rect x="122" y="2" width="40" height="80" ${BLANK} ${STROKE}/>
<rect x="162" y="2" width="40" height="80" ${BLANK} ${STROKE}/>
<rect x="202" y="2" width="40" height="80" ${BLANK} ${STROKE}/></svg>`;

/** Kare bahçe: sol yarı, sağ üst çeyrek, sağ alt çeyrek (boyalı). */
const FIG_T5 = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 124 124" width="124" height="124" role="img" aria-label="3 parçaya bölünmüş kare bahçe; sağ alt parça boyalı">
<rect x="2" y="2" width="60" height="120" ${BLANK} ${STROKE}/>
<rect x="62" y="2" width="60" height="60" ${BLANK} ${STROKE}/>
<rect x="62" y="62" width="60" height="60" ${SHADE} ${STROKE}/></svg>`;

/** Çikolata: 1/2, 1/4, 1/8, 1/8 — en sağdaki 1/8 boyalı. */
const FIG_T6 = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 244 64" width="244" height="64" role="img" aria-label="4 parçaya bölünmüş çikolata; en küçük parçalardan biri boyalı">
<rect x="2" y="2" width="120" height="60" ${BLANK} ${STROKE}/>
<rect x="122" y="2" width="60" height="60" ${BLANK} ${STROKE}/>
<rect x="182" y="2" width="30" height="60" ${BLANK} ${STROKE}/>
<rect x="212" y="2" width="30" height="60" ${SHADE} ${STROKE}/></svg>`;

type OptSpec = [OptionLabel, string, string | null]; // [etiket, metin, yanılgı | null=doğru]

function item(
  id: string,
  kind: Item['kind'],
  position: number,
  context: string,
  stem: string,
  opts: OptSpec[],
  extra: { figureSvg?: string; target?: string } = {}
): Item {
  return {
    id,
    objectiveId: OBJECTIVE.id,
    kind,
    position,
    context,
    stem,
    figureSvg: extra.figureSvg ?? null,
    targetMisconceptionId: extra.target ?? null,
    options: opts.map(([label, text, mis]) => ({
      label,
      text,
      isCorrect: mis === null,
      misconceptionId: mis,
    })),
  };
}

// ——— 6 ana tanılama sorusu ———
export const DIAGNOSTIC_ITEMS: Item[] = [
  item('D1', 'diagnostic', 1, 'Pasta',
    'Ali bir pastanın 1/4\'ünü, Ayşe aynı büyüklükteki başka bir pastanın 1/8\'ini yedi. Hangisi doğrudur?',
    [
      ['A', 'Ayşe daha çok yedi, çünkü 8 sayısı 4\'ten büyüktür.', 'M1'],
      ['B', 'Ali daha çok yedi.', null],
      ['C', 'İkisi eşit miktarda yedi, çünkü iki kesrin de payı 1\'dir.', 'M4'],
      ['D', 'Paydalar farklı olduğu için karşılaştırılamaz.', 'M4'],
    ]),
  item('D2', 'diagnostic', 2, 'Sıralama',
    '1/3, 1/6 ve 1/2 kesirleri küçükten büyüğe doğru hangi seçenekte doğru sıralanmıştır?',
    [
      ['A', '1/2 < 1/3 < 1/6', 'M1'],
      ['B', '1/3 < 1/6 < 1/2', 'M1'],
      ['C', 'Üçü de eşittir, çünkü payları aynıdır.', 'M4'],
      ['D', '1/6 < 1/3 < 1/2', null],
    ]),
  item('D3', 'diagnostic', 3, 'İşlem',
    '1/2 + 1/3 işleminin sonucu kaçtır?',
    [
      ['A', '2/5', 'M2'],
      ['B', '2/6', 'M2'],
      ['C', '5/6', null],
      ['D', '1/5', 'M2'],
    ]),
  item('D4', 'diagnostic', 4, 'Şekil',
    'Aşağıdaki dikdörtgen 4 parçaya bölünmüş ve bir parçası boyanmıştır. Boyalı kısım dikdörtgenin ne kadarıdır?',
    [
      ['A', '1/4, çünkü 4 parçadan 1\'i boyalıdır.', 'M3'],
      ['B', '1/2', null],
      ['C', '1/3, çünkü 1 boyalı, 3 boyasız parça vardır.', 'M3'],
      ['D', 'Parçalar eş olmadığı için kesirle ifade edilemez.', 'M3'],
    ],
    { figureSvg: FIG_D4 }),
  item('D5', 'diagnostic', 5, 'Karşılaştırma',
    '2/3 ile 3/4 kesirleri için hangisi doğrudur?',
    [
      ['A', 'Eşittirler, çünkü ikisinde de payda paydan 1 fazladır.', 'M4'],
      ['B', '3/4 daha büyüktür.', null],
      ['C', '2/3 daha büyüktür, çünkü paydası daha küçüktür.', 'M4'],
      ['D', 'Toplamları 5/7 olduğu için ikisi de 5/7\'den küçüktür.', 'M2'],
    ]),
  item('D6', 'diagnostic', 6, 'Ölçü kabı',
    'Bir kek tarifinde 1/4 su bardağı süt ve 2/4 su bardağı su kullanılıyor. Toplam kaç su bardağı sıvı kullanılır?',
    [
      ['A', '3/8', 'M2'],
      ['B', '3/4', null],
      ['C', '2/16', 'M2'],
      ['D', '3/16', 'M2'],
    ]),
];

// ——— Transfer / tekrar soruları (her yanılgı için farklı bağlamda 2 soru) ———
export const TRANSFER_ITEMS: Item[] = [
  item('T1', 'transfer', 1, 'Pizza',
    'Aynı büyüklükteki iki pizzadan biri 6, diğeri 10 eş dilime bölündü. Hangi pizzanın BİR dilimi daha büyüktür?',
    [
      ['A', '10 dilimli pizzanın', 'M1'],
      ['B', '6 dilimli pizzanın', null],
      ['C', 'Dilimler eşittir.', 'M4'],
      ['D', 'Dilim sayıları farklı olduğu için bilinemez.', 'M4'],
    ],
    { target: 'M1' }),
  item('T2', 'transfer', 2, 'Kurdele',
    'Elif 1 metrelik bir kurdelenin 1/5\'ini, Can aynı uzunluktaki başka bir kurdelenin 1/9\'unu kesti. Kim daha uzun kurdele kesti?',
    [
      ['A', 'Can, çünkü 9 sayısı 5\'ten büyüktür.', 'M1'],
      ['B', 'İkisi eşit uzunlukta kesti.', 'M4'],
      ['C', 'Elif', null],
      ['D', 'Payları 1 olduğu için karşılaştırılamaz.', 'M4'],
    ],
    { target: 'M1' }),
  item('T3', 'transfer', 3, 'Ölçü kabı',
    'Boş bir sürahiye önce 1/3 litre, sonra 1/6 litre su konuldu. Sürahide kaç litre su vardır?',
    [
      ['A', '2/9', 'M2'],
      ['B', '1/2', null],
      ['C', '2/18', 'M2'],
      ['D', '1/9', 'M2'],
    ],
    { target: 'M2' }),
  item('T4', 'transfer', 4, 'Yol',
    'Bir koşucu ilk gün parkurun 3/8\'ini, ikinci gün 1/4\'ünü koştu. İki günde toplam parkurun ne kadarını koştu?',
    [
      ['A', '4/12', 'M2'],
      ['B', '4/8', 'M2'],
      ['C', '5/8', null],
      ['D', '3/32', 'M2'],
    ],
    { target: 'M2' }),
  item('T5', 'transfer', 5, 'Bahçe',
    'Kare şeklindeki bir bahçe şekildeki gibi 3 parçaya ayrılmış, boyalı kısma domates ekilmiştir. Domates ekili kısım bahçenin ne kadarıdır?',
    [
      ['A', '1/3, çünkü 3 parçadan 1\'idir.', 'M3'],
      ['B', '1/4', null],
      ['C', 'Parçalar eş olmadığı için söylenemez.', 'M3'],
      ['D', '1/2, çünkü 1 boyalı, 2 boyasız parça vardır.', 'M3'],
    ],
    { figureSvg: FIG_T5, target: 'M3' }),
  item('T6', 'transfer', 6, 'Çikolata',
    'Bir çikolata şekildeki gibi 4 parçaya bölündü. Mert boyalı parçayı aldı. Mert çikolatanın ne kadarını aldı?',
    [
      ['A', '1/4, çünkü 4 parçadan 1\'ini aldı.', 'M3'],
      ['B', '1/3', 'M3'],
      ['C', '1/8', null],
      ['D', 'Parçalar farklı büyüklükte olduğu için söylenemez.', 'M3'],
    ],
    { figureSvg: FIG_T6, target: 'M3' }),
  item('T7', 'transfer', 7, 'Su deposu',
    'Aynı büyüklükteki iki depodan birinin 4/5\'i, diğerinin 5/6\'sı su ile doludur. Hangisinde daha çok su vardır?',
    [
      ['A', 'Eşittir, çünkü ikisinde de 1 parça boş.', 'M4'],
      ['B', '4/5\'i dolu olanda, çünkü paydası daha küçük.', 'M4'],
      ['C', '5/6\'sı dolu olanda', null],
      ['D', 'Toplam 9/11 olduğu için karşılaştırılamaz.', 'M2'],
    ],
    { target: 'M4' }),
  item('T8', 'transfer', 8, 'Sınıf gezisi',
    'Mevcutları eşit iki sınıftan birinde öğrencilerin 3/6\'sı, diğerinde 1/2\'si geziye katıldı. Hangisi doğrudur?',
    [
      ['A', '3/6 daha büyüktür, çünkü sayıları daha büyüktür.', 'M4'],
      ['B', 'İki sınıftan geziye katılan öğrenci sayısı eşittir.', null],
      ['C', '1/2 daha büyüktür, çünkü paydası daha küçüktür.', 'M4'],
      ['D', 'Toplam 4/8 öğrenci katılmıştır.', 'M2'],
    ],
    { target: 'M4' }),
];

export const ALL_ITEMS: Item[] = [...DIAGNOSTIC_ITEMS, ...TRANSFER_ITEMS];

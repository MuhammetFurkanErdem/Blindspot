// Deterministik analiz motoru — SAF fonksiyonlar. Yan etki, rastgelelik, zaman veya AI yoktur.
import type {
  Confidence,
  Item,
  MatrixCellState,
  Misconception,
  OptionLabel,
  ResponseRecord,
  ResponseState,
} from './types.js';

/** "Emin" sayılan en düşük güven düzeyi (3 = "Eminim"). Kör nokta tanımı muhafazakâr tutulur. */
export const SURE_THRESHOLD: Confidence = 3;
export const RESPONSE_STATES: ResponseState[] = ['CORRECT_SURE', 'CORRECT_UNSURE', 'WRONG_SURE', 'WRONG_UNSURE'];

export const isSure = (c: Confidence) => c >= SURE_THRESHOLD;
/** Güveni 0–1 aralığına normalize eder: 1→0.3333, 2→0.6667, 3→1 */
export const normConfidence = (c: Confidence) => c / 3;
export const round4 = (x: number) => Math.round(x * 10000) / 10000;

export function classify(isCorrect: boolean, confidence: Confidence): ResponseState {
  if (isCorrect) return isSure(confidence) ? 'CORRECT_SURE' : 'CORRECT_UNSURE';
  return isSure(confidence) ? 'WRONG_SURE' : 'WRONG_UNSURE';
}

export interface ScoredResponse extends ResponseRecord {
  isCorrect: boolean;
  state: ResponseState;
  misconceptionId: string | null;
}

/** Yanıtları puanlar. Bilinmeyen soru/şık içeren kayıtlar yok sayılır. Çıktı (öğrenci, soru) sıralıdır. */
export function scoreResponses(items: Item[], responses: ResponseRecord[]): ScoredResponse[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const out: ScoredResponse[] = [];
  for (const r of responses) {
    const opt = byId.get(r.itemId)?.options.find((o) => o.label === r.option);
    if (!opt) continue;
    out.push({ ...r, isCorrect: opt.isCorrect, state: classify(opt.isCorrect, r.confidence), misconceptionId: opt.misconceptionId });
  }
  const pos = new Map(items.map((i, idx) => [i.id, idx]));
  return out.sort((a, b) => a.studentNo - b.studentNo || pos.get(a.itemId)! - pos.get(b.itemId)!);
}

const emptyStateCounts = (): Record<ResponseState, number> => ({
  CORRECT_SURE: 0,
  CORRECT_UNSURE: 0,
  WRONG_SURE: 0,
  WRONG_UNSURE: 0,
});

export interface MisconceptionStat {
  id: string;
  title: string;
  skillTag: string | null;
  rank: number;
  /** Bu yanılgıya bağlı şıkkı en az bir kez seçen öğrenciler */
  affectedStudents: number[];
  affectedCount: number;
  /** affectedCount / yanıt veren öğrenci sayısı */
  prevalence: number;
  /** Bu yanılgıya bağlı yanlış yanıtların normalize güven ortalaması */
  avgConfidence: number;
  /** yaygınlık × ortalama güven */
  priorityScore: number;
  wrongResponseCount: number;
  blindSpotCount: number;
  blindSpotStudents: number[];
  interventionTitle: string;
  interventionMinutes: number;
  interventionSteps: string[];
}

/** Eşitlik bozma: skor ↓, kör nokta yanıtı ↓, yaygınlık ↓, id ↑ */
export function compareMisconceptions(a: MisconceptionStat, b: MisconceptionStat): number {
  return (
    b.priorityScore - a.priorityScore ||
    b.blindSpotCount - a.blindSpotCount ||
    b.prevalence - a.prevalence ||
    a.id.localeCompare(b.id)
  );
}

const uniqSorted = (xs: number[]) => [...new Set(xs)].sort((a, b) => a - b);

export function misconceptionStats(
  misconceptions: Misconception[],
  scored: ScoredResponse[]
): MisconceptionStat[] {
  const studentTotal = new Set(scored.map((r) => r.studentNo)).size;
  const stats = misconceptions.map((m): MisconceptionStat => {
    const wrong = scored.filter((r) => r.misconceptionId === m.id);
    const blind = wrong.filter((r) => r.state === 'WRONG_SURE');
    const affected = uniqSorted(wrong.map((r) => r.studentNo));
    const rawPrevalence = studentTotal ? affected.length / studentTotal : 0;
    const rawAvgConfidence = wrong.length
      ? wrong.reduce((s, r) => s + normConfidence(r.confidence), 0) / wrong.length
      : 0;
    const prevalence = round4(rawPrevalence);
    const avgConfidence = round4(rawAvgConfidence);
    return {
      id: m.id,
      title: m.title,
      skillTag: m.skillTag ?? null,
      rank: 0,
      affectedStudents: affected,
      affectedCount: affected.length,
      prevalence,
      avgConfidence,
      priorityScore: round4(rawPrevalence * rawAvgConfidence),
      wrongResponseCount: wrong.length,
      blindSpotCount: blind.length,
      blindSpotStudents: uniqSorted(blind.map((r) => r.studentNo)),
      interventionTitle: m.interventionTitle,
      interventionMinutes: m.interventionMinutes,
      interventionSteps: m.interventionSteps,
    };
  });
  return stats.sort(compareMisconceptions).map((s, i) => ({ ...s, rank: i + 1 }));
}

export interface ItemStat {
  itemId: string;
  position: number;
  context: string;
  correctLabel: OptionLabel;
  answered: number;
  correctRate: number;
  blindSpotCount: number;
  optionCounts: Record<OptionLabel, number>;
  stateCounts: Record<ResponseState, number>;
}

export function itemStats(items: Item[], scored: ScoredResponse[]): ItemStat[] {
  return items.map((it) => {
    const rs = scored.filter((r) => r.itemId === it.id);
    const stateCounts = emptyStateCounts();
    const optionCounts: Record<OptionLabel, number> = { A: 0, B: 0, C: 0, D: 0 };
    for (const r of rs) {
      stateCounts[r.state]++;
      optionCounts[r.option]++;
    }
    const correct = stateCounts.CORRECT_SURE + stateCounts.CORRECT_UNSURE;
    return {
      itemId: it.id,
      position: it.position,
      context: it.context,
      correctLabel: it.options.find((o) => o.isCorrect)!.label,
      answered: rs.length,
      correctRate: rs.length ? round4(correct / rs.length) : 0,
      blindSpotCount: stateCounts.WRONG_SURE,
      optionCounts,
      stateCounts,
    };
  });
}

/** Öğrenci × Yanılgı hücresi (bkz. ARCHITECTURE.md §4). */
export function misconceptionCell(
  studentResponses: ScoredResponse[],
  misconceptionId: string,
  relevantItemIds: Set<string>
): MatrixCellState {
  const rel = studentResponses.filter((r) => relevantItemIds.has(r.itemId));
  if (rel.length === 0) return 'EMPTY';
  const hits = rel.filter((r) => r.misconceptionId === misconceptionId);
  if (hits.some((r) => r.state === 'WRONG_SURE')) return 'WRONG_SURE';
  if (hits.length > 0) return 'WRONG_UNSURE';
  if (rel.every((r) => r.isCorrect)) return rel.every((r) => r.state === 'CORRECT_SURE') ? 'CORRECT_SURE' : 'CORRECT_UNSURE';
  return 'OTHER';
}

export interface Heatmap {
  students: number[];
  misconceptionIds: string[];
  /** cells[satır=öğrenci][sütun=yanılgı] */
  cells: MatrixCellState[][];
}

export function buildHeatmap(
  items: Item[],
  misconceptions: Misconception[],
  scored: ScoredResponse[],
  students: number[]
): Heatmap {
  const ids = misconceptions.map((m) => m.id);
  const relevant = new Map(
    ids.map((id) => [id, new Set(items.filter((i) => i.options.some((o) => o.misconceptionId === id)).map((i) => i.id))])
  );
  const cells = students.map((s) => {
    const rs = scored.filter((r) => r.studentNo === s);
    return ids.map((id) => misconceptionCell(rs, id, relevant.get(id)!));
  });
  return { students, misconceptionIds: ids, cells };
}

export interface ItemMatrixCell {
  option: OptionLabel;
  confidence: Confidence;
  state: ResponseState;
  misconceptionId: string | null;
}

export interface ItemMatrix {
  students: number[];
  itemIds: string[];
  cells: (ItemMatrixCell | null)[][];
}

export function buildItemMatrix(items: Item[], scored: ScoredResponse[], students: number[]): ItemMatrix {
  const key = (s: number, i: string) => `${s}|${i}`;
  const map = new Map(scored.map((r) => [key(r.studentNo, r.itemId), r]));
  return {
    students,
    itemIds: items.map((i) => i.id),
    cells: students.map((s) =>
      items.map((i) => {
        const r = map.get(key(s, i.id));
        return r ? { option: r.option, confidence: r.confidence, state: r.state, misconceptionId: r.misconceptionId } : null;
      })
    ),
  };
}

export interface StudentSummary {
  studentNo: number;
  answered: number;
  correct: number;
  blindSpots: number;
  stateCounts: Record<ResponseState, number>;
}

export interface RetestSelection {
  itemIds: string[];
  targetMisconceptionIds: string[];
  /** 'oncelik': öncelikli yanılgılara göre; 'pekistirme': hiç yanılgı yok, genel pekiştirme */
  reason: 'oncelik' | 'pekistirme';
}

/**
 * Transfer tekrar kâğıdı seçici.
 * Skoru > 0 yanılgılar öncelik sırasıyla round-robin dolaşılır; her turda ilgili yanılgının sıradaki
 * kullanılmamış transfer sorusu alınır. Aktif yanılgılar tükenirse kalan yanılgılar (id sırası),
 * en son hedefsiz transfer soruları (konum sırası) ile doldurulur.
 */
export function selectRetest(ranked: MisconceptionStat[], transferItems: Item[], count = 3): RetestSelection {
  const sortedItems = [...transferItems].sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  const pools = new Map<string, Item[]>();
  for (const it of sortedItems) {
    if (!it.targetMisconceptionId) continue;
    if (!pools.has(it.targetMisconceptionId)) pools.set(it.targetMisconceptionId, []);
    pools.get(it.targetMisconceptionId)!.push(it);
  }
  const active = ranked.filter((m) => m.priorityScore > 0).map((m) => m.id);
  const inactive = ranked
    .filter((m) => m.priorityScore <= 0)
    .map((m) => m.id)
    .sort((a, b) => a.localeCompare(b));

  const chosen: Item[] = [];
  const roundRobin = (order: string[]) => {
    let progressed = true;
    while (chosen.length < count && progressed) {
      progressed = false;
      for (const id of order) {
        if (chosen.length >= count) break;
        const next = pools.get(id)?.shift();
        if (next) {
          chosen.push(next);
          progressed = true;
        }
      }
    }
  };
  roundRobin(active);
  roundRobin(inactive);
  for (const it of sortedItems) {
    if (chosen.length >= count) break;
    if (!chosen.includes(it) && (!it.targetMisconceptionId || ![...active, ...inactive].includes(it.targetMisconceptionId))) {
      chosen.push(it);
    }
  }
  const targets = [...new Set(chosen.map((i) => i.targetMisconceptionId).filter((x): x is string => !!x))];
  return { itemIds: chosen.map((i) => i.id), targetMisconceptionIds: targets, reason: active.length ? 'oncelik' : 'pekistirme' };
}

export interface AnalyticsReport {
  summary: {
    studentCount: number;
    answeredCount: number;
    correctRate: number;
    /** WRONG_SURE / cevaplanan yanıt */
    blindSpotRate: number;
    stateCounts: Record<ResponseState, number>;
  };
  items: ItemStat[];
  misconceptions: MisconceptionStat[];
  dominantMisconception: MisconceptionStat | null;
  /** Baskın yanılgıda en az bir "emin yanlış" yanıtı olan yoklama numaraları */
  urgentGroup: number[];
  /** Her durumda en az bir yanıtı olan öğrenciler */
  studentGroups: Record<ResponseState, number[]>;
  students: StudentSummary[];
  heatmap: Heatmap;
  itemMatrix: ItemMatrix;
}

export interface AnalysisInput {
  items: Item[]; // tanılama soruları
  misconceptions: Misconception[];
  responses: ResponseRecord[];
}

export function analyze({ items, misconceptions, responses }: AnalysisInput): AnalyticsReport {
  const scored = scoreResponses(items, responses);
  const students = uniqSorted(scored.map((r) => r.studentNo));
  const stateCounts = emptyStateCounts();
  for (const r of scored) stateCounts[r.state]++;
  const answered = scored.length;
  const ranked = misconceptionStats(misconceptions, scored);
  const dominant = ranked.length && ranked[0].priorityScore > 0 ? ranked[0] : null;

  const studentGroups = Object.fromEntries(
    RESPONSE_STATES.map((st) => [st, uniqSorted(scored.filter((r) => r.state === st).map((r) => r.studentNo))])
  ) as Record<ResponseState, number[]>;

  const studentSummaries = students.map((s): StudentSummary => {
    const rs = scored.filter((r) => r.studentNo === s);
    const sc = emptyStateCounts();
    for (const r of rs) sc[r.state]++;
    return {
      studentNo: s,
      answered: rs.length,
      correct: sc.CORRECT_SURE + sc.CORRECT_UNSURE,
      blindSpots: sc.WRONG_SURE,
      stateCounts: sc,
    };
  });

  return {
    summary: {
      studentCount: students.length,
      answeredCount: answered,
      correctRate: answered ? round4((stateCounts.CORRECT_SURE + stateCounts.CORRECT_UNSURE) / answered) : 0,
      blindSpotRate: answered ? round4(stateCounts.WRONG_SURE / answered) : 0,
      stateCounts,
    },
    items: itemStats(items, scored),
    misconceptions: ranked,
    dominantMisconception: dominant,
    urgentGroup: dominant ? dominant.blindSpotStudents : [],
    studentGroups,
    students: studentSummaries,
    heatmap: buildHeatmap(items, misconceptions, scored, students),
    itemMatrix: buildItemMatrix(items, scored, students),
  };
}

export interface PedagogicalSummaryItem {
  key: 'overview' | 'misconception' | 'strategy';
  title: string;
  body: string;
}

export interface PedagogicalSummary {
  status: 'blind_spot' | 'knowledge_gap' | 'fragile_mastery' | 'mastered' | 'empty';
  items: [PedagogicalSummaryItem, PedagogicalSummaryItem, PedagogicalSummaryItem];
}

function formatStudentRefs(nums: number[], maxShown = 6): string {
  if (nums.length === 0) return '';
  if (nums.length === 1) return `#${nums[0]}`;
  if (nums.length <= maxShown) {
    const head = nums.slice(0, -1).map((n) => `#${n}`).join(', ');
    return `${head} ve #${nums[nums.length - 1]}`;
  }
  const head = nums.slice(0, maxShown).map((n) => `#${n}`).join(', ');
  return `${head} ve diğer ${nums.length - maxShown} öğrenci`;
}

/**
 * Sayısal analiz raporunu öğretmenin tek bakışta okuyabileceği 3 maddelik
 * deterministik (LLM gerektirmeyen) pedagojik Türkçe özete dönüştürür.
 */
export function buildPedagogicalSummary(analytics: AnalyticsReport): PedagogicalSummary {
  const { studentCount, answeredCount, correctRate, blindSpotRate, stateCounts } = analytics.summary;
  const pctInt = (x: number) => Math.round(x * 100);

  if (answeredCount === 0 || studentCount === 0) {
    return {
      status: 'empty',
      items: [
        {
          key: 'overview',
          title: 'Sınıfın Genel Tablosu',
          body: 'Henüz değerlendirilecek öğrenci yanıtı girilmedi.',
        },
        {
          key: 'misconception',
          title: 'Baskın Yanılgı Yorumu',
          body: 'Yanıtlar eklendiğinde sınıfın baskın kavram yanılgısı burada otomatik yorumlanacaktır.',
        },
        {
          key: 'strategy',
          title: 'Ertesi Ders İçin Odak Stratejisi',
          body: 'Veri girişi ekranından kâğıtları okutup veya girip analizi oluşturabilirsiniz.',
        },
      ],
    };
  }

  const fragileCount = stateCounts.CORRECT_UNSURE;
  const blindCount = stateCounts.WRONG_SURE;
  const unsureWrongCount = stateCounts.WRONG_UNSURE;
  const wrongCount = blindCount + unsureWrongCount;
  const dom = analytics.dominantMisconception;
  const secondary = analytics.misconceptions.find((m) => m.id !== dom?.id && m.priorityScore > 0) ?? null;
  const fragileStudents = analytics.studentGroups.CORRECT_UNSURE;

  // Uç durum 1: Tüm sınıf %100 doğru ve emin
  if (wrongCount === 0 && fragileCount === 0) {
    return {
      status: 'mastered',
      items: [
        {
          key: 'overview',
          title: 'Sınıfın Genel Tablosu',
          body: `Sınıf genelinde tüm sorular (%100, ${answeredCount}/${answeredCount} yanıt) doğru ve yüksek güvenle yanıtlandı. Hiçbir öğrencide kırılgan doğru veya kör nokta tespit edilmedi.`,
        },
        {
          key: 'misconception',
          title: 'Baskın Yanılgı Yorumu',
          body: 'Bu kazanımda aktif bir kavram yanılgısı ortaya çıkmadı. Öğrenciler hem doğru sonuca ulaşıyor hem de kendi muhakemelerinden emin görünüyor.',
        },
        {
          key: 'strategy',
          title: 'Ertesi Ders İçin Odak Stratejisi',
          body: 'Ek bir düzeltme müdahalesine gerek yok; bir sonraki kazanıma güvenle geçebilir veya 2 gün sonra kalıcılık kontrolü için transfer tekrar kâğıdını uygulayabilirsiniz.',
        },
      ],
    };
  }

  // Uç durum 2: Hiç yanlış yok, yalnızca düşük güvenli (kırılgan) doğrular var
  if (wrongCount === 0 && fragileCount > 0) {
    const fragileRef = formatStudentRefs(fragileStudents);
    return {
      status: 'fragile_mastery',
      items: [
        {
          key: 'overview',
          title: 'Sınıfın Genel Tablosu',
          body: `Sınıf genelinde soruların %100'ü doğru yanıtlandı ve hiç kör nokta oluşmadı; ancak ${fragileCount} doğru yanıtta öğrenciler cevabından tam emin değil (kırılgan bilgi).`,
        },
        {
          key: 'misconception',
          title: 'Baskın Yanılgı Yorumu',
          body: 'Aktif bir kavram yanılgısı görünmüyor. Düşük güvenli doğrular, öğrencilerin doğru cevaba ulaşsa da kavramsal gerekçeye henüz tam güvenmediğini gösteriyor.',
        },
        {
          key: 'strategy',
          title: 'Ertesi Ders İçin Odak Stratejisi',
          body: fragileRef
            ? `Müdahale gerekmiyor; yarınki derste özellikle ${fragileRef} numaralı öğrencilerden doğru buldukları cevabın gerekçesini sesli açıklamalarını isteyerek bilgiyi pekiştirebilir, ardından transfer sorularına geçebilirsiniz.`
            : 'Müdahale gerekmiyor; öğrencilerden doğru cevapların gerekçesini sesli açıklamalarını isteyerek bilgiyi pekiştirebilir ve transfer sorularına geçebilirsiniz.',
        },
      ],
    };
  }

  // Uç durum 3: Hiç kör nokta (Yanlış + Emin) yok, yalnızca düşük güvenli yanlışlar (bilgi eksikliği)
  if (blindCount === 0 && wrongCount > 0) {
    const fragileNote = fragileCount > 0 ? ` (${fragileCount} yanıtta kırılgan doğru mevcut)` : '';
    const overviewBody = `Sınıf genelinde soruların %${pctInt(correctRate)}'i doğru yanıtlandı${fragileNote}. Olumlu olan nokta, yanlış yanıtların hiçbirinde kör nokta (emin yanlış) oluşmamış olması; öğrenciler hatalı yaptıkları ${unsureWrongCount} yanıtta zaten emin olmadıklarının farkında.`;

    const misBody = dom
      ? `En sık karşılaşılan hata '${dom.title}' (%${pctInt(dom.prevalence)}, ${dom.affectedCount}/${studentCount} öğrenci) olsa da ortalama güven düşük (%${pctInt(dom.avgConfidence)}). Bu tablo yerleşik bir kavram yanılgısından ziyade bilgi eksikliği veya hatırlama güçlüğüne işaret ediyor.`
      : 'Yanlış yanıtlar yerleşik bir kavram yanılgısından ziyade bilgi eksikliğine veya işlem dikkatsizliğine işaret ediyor.';

    const focusRef = dom && dom.affectedStudents.length > 0 ? formatStudentRefs(dom.affectedStudents) : '';
    const fragileRef = formatStudentRefs(fragileStudents);
    const strategyParts = [
      focusRef
        ? `Yarınki derste kısa bir kavram hatırlatması ve adım adım örnek çözümüyle başlayıp özellikle ${focusRef} numaralı öğrencilerin takıldığı adımı birlikte netleştirin.`
        : 'Yarınki derste kısa bir kavram hatırlatması ve adım adım örnek çözümü bu grubu hızla toparlayacaktır.',
      fragileRef
        ? `Kırılgan doğru grubundaki (${fragileRef}) öğrencileri de çözüme katmak özgüvenlerini artıracaktır.`
        : '',
      'İsterseniz alttaki butondan 5 dakikalık etkinlik önerisi oluşturabilirsiniz.',
    ].filter(Boolean);

    return {
      status: 'knowledge_gap',
      items: [
        { key: 'overview', title: 'Sınıfın Genel Tablosu', body: overviewBody },
        { key: 'misconception', title: 'Baskın Yanılgı Yorumu', body: misBody },
        { key: 'strategy', title: 'Ertesi Ders İçin Odak Stratejisi', body: strategyParts.join(' ') },
      ],
    };
  }

  // Standart / yüksek riskli durum: Kör nokta (Yanlış + Emin) mevcut
  const wrongBlindPct = Math.round((blindCount / wrongCount) * 100);
  const fragileClause =
    fragileCount > 0
      ? `; ancak doğru yanıtların ${fragileCount} tanesi düşük güvenli (kırılgan bilgi)`
      : '';
  const riskLabel = blindSpotRate >= 0.2 || wrongBlindPct >= 70 ? 'yüksek kör nokta riski' : 'kör nokta riski';
  const overviewBody = `Sınıf genelinde soruların %${pctInt(correctRate)}'i doğru yanıtlandı${fragileClause}. Asıl dikkat edilmesi gereken nokta, yanlış yanıtların %${wrongBlindPct}'inde (${blindCount}/${wrongCount} yanlış) öğrencilerin cevabından kesin emin olması (${riskLabel}).`;

  let misBody =
    'Yüksek güvenli yanlışlar, öğrencilerin kavrama dair hatalı bir zihinsel model kurduğunu gösteriyor; klasik konu tekrarı yerine doğrudan bu düşünceyi sınayan bir karşı-örnek gerekir.';
  if (dom) {
    const scope =
      dom.affectedCount === studentCount
        ? `Öğrencilerin tamamı (%100, ${dom.affectedCount}/${studentCount} öğrenci)`
        : `Öğrencilerin %${pctInt(dom.prevalence)}'i (${dom.affectedCount}/${studentCount} öğrenci)`;
    const confPct = pctInt(dom.avgConfidence);
    const diagnosis =
      confPct >= 65
        ? 'Bu durum, konunun unutulmasından ziyade yerleşik bir kavram yanılgısına işaret ediyor; klasik konu tekrarı yerine doğrudan bu düşünceyi çürüten bir karşı-örnek gerekir.'
        : 'Yüksek güvenli hatalar nedeniyle düz konu tekrarı yerine somut bir karşı-örnek üzerinden kavramsal yüzleştirme yapılması gerekir.';
    misBody = `${scope} '${dom.title}' yanılgısına düştü ve bu hatalarında ortalama %${confPct} güven belirtti. ${diagnosis}`;
  }

  const urgentRefs = formatStudentRefs(
    analytics.urgentGroup.length > 0 ? analytics.urgentGroup : dom?.affectedStudents ?? []
  );
  const secondaryClause = secondary
    ? ` Ardından ikinci sıradaki '${secondary.title}' yanılgısı için kısa bir kontrol sorusu ayırabilirsiniz.`
    : fragileStudents.length > 0
      ? ` Kırılgan doğru grubundaki (${formatStudentRefs(fragileStudents)}) öğrencileri de gerekçe paylaşımına katmak öğrenmeyi kalıcı kılar.`
      : '';

  const strategyBody = urgentRefs
    ? `Yarınki dersin ilk 5 dakikasında özellikle ${urgentRefs} numaralı öğrencilerin gerekçelerini sesli alarak başlayın; ardından alttaki 5 dakikalık etkinlik önerisini uygulayın.${secondaryClause}`
    : `Yarınki dersin ilk 5 dakikasında sınıfın gerekçelerini sesli alarak başlayın; ardından alttaki 5 dakikalık etkinlik önerisini uygulayın.${secondaryClause}`;

  return {
    status: 'blind_spot',
    items: [
      { key: 'overview', title: 'Sınıfın Genel Tablosu', body: overviewBody },
      { key: 'misconception', title: 'Baskın Yanılgı Yorumu', body: misBody },
      { key: 'strategy', title: 'Ertesi Ders İçin Odak Stratejisi', body: strategyBody },
    ],
  };
}

export type MaarifGroupKey = 'support' | 'reinforcement' | 'enrichment';

export interface MaarifDifferentiationGroup {
  key: MaarifGroupKey;
  title: string;
  actionNote: string;
  students: number[];
  count: number;
}

export interface MaarifDifferentiationReport {
  totalStudents: number;
  support: MaarifDifferentiationGroup;
  reinforcement: MaarifDifferentiationGroup;
  enrichment: MaarifDifferentiationGroup;
  groups: [MaarifDifferentiationGroup, MaarifDifferentiationGroup, MaarifDifferentiationGroup];
}

export interface MaarifObservationContext {
  classLabel: string;
  objectiveCode: string;
  objectiveTitle?: string;
  subject?: string;
  grade?: number;
}

/**
 * Türkiye Yüzyılı Maarif Modeli farklılaştırma gruplaması (deterministik, LLM gerektirmez).
 * Her öğrenci yalnızca yoklama numarası üzerinden tam olarak 1 gruba atanır:
 * 1) Destekleme: En az 1 KN (WRONG_SURE) yanıtı olan veya yanlış > doğru olanlar
 * 2) Pekiştirme: KN olmayan (ve yanlış <= doğru), en az 1 DE (CORRECT_UNSURE) veya YE (WRONG_UNSURE) yanıtı olanlar
 * 3) Zenginleştirme: Hiç yanlışı ve kırılgan doğrusu olmayan, tüm yanıtları D+ (CORRECT_SURE) olanlar
 */
export function buildMaarifDifferentiation(analytics: AnalyticsReport): MaarifDifferentiationReport {
  const supportStudents: number[] = [];
  const reinforcementStudents: number[] = [];
  const enrichmentStudents: number[] = [];

  for (const s of analytics.students) {
    if (s.answered <= 0) continue;
    const wrong = s.stateCounts.WRONG_SURE + s.stateCounts.WRONG_UNSURE;
    const correct = s.stateCounts.CORRECT_SURE + s.stateCounts.CORRECT_UNSURE;

    if (s.stateCounts.WRONG_SURE >= 1 || wrong > correct) {
      supportStudents.push(s.studentNo);
    } else if (wrong === 0 && s.stateCounts.CORRECT_UNSURE === 0 && s.stateCounts.CORRECT_SURE > 0) {
      enrichmentStudents.push(s.studentNo);
    } else {
      reinforcementStudents.push(s.studentNo);
    }
  }

  supportStudents.sort((a, b) => a - b);
  reinforcementStudents.sort((a, b) => a - b);
  enrichmentStudents.sort((a, b) => a - b);

  const support: MaarifDifferentiationGroup = {
    key: 'support',
    title: 'Destekleme',
    actionNote: '5 dk karşı-örnek müdahalesi ile kavram yanılgısını giderin.',
    students: supportStudents,
    count: supportStudents.length,
  };

  const reinforcement: MaarifDifferentiationGroup = {
    key: 'reinforcement',
    title: 'Pekiştirme',
    actionNote: 'Kısa sözlü gerekçelendirme ile özgüvenlerini pekiştirin.',
    students: reinforcementStudents,
    count: reinforcementStudents.length,
  };

  const enrichment: MaarifDifferentiationGroup = {
    key: 'enrichment',
    title: 'Zenginleştirme',
    actionNote: 'Destekleme sırasında 1 adet bağlam temelli derinleştirme/transfer sorusu verin.',
    students: enrichmentStudents,
    count: enrichmentStudents.length,
  };

  return {
    totalStudents: support.count + reinforcement.count + enrichment.count,
    support,
    reinforcement,
    enrichment,
    groups: [support, reinforcement, enrichment],
  };
}

/**
 * Zümre ve gelişim gözlem defterine doğrudan yapıştırılabilecek,
 * KVKK güvenli (kişisel veri içermeyen) tek paragraflık Maarif Süreç Gözlem Notu üretir.
 */
export function buildMaarifObservationNote(
  analytics: AnalyticsReport,
  context: MaarifObservationContext
): string {
  const { studentCount, answeredCount, correctRate, blindSpotRate, stateCounts } = analytics.summary;
  const pctInt = (x: number) => Math.round(x * 100);
  const classLabel = context.classLabel.trim() || 'Sınıf';
  const objectiveRef = context.objectiveTitle?.trim()
    ? `${context.objectiveCode} (${context.objectiveTitle.trim()})`
    : context.objectiveCode;

  if (answeredCount === 0 || studentCount === 0) {
    return `${classLabel} şubesinde ${objectiveRef} öğrenme çıktısı için henüz değerlendirme verisi girilmemiştir.`;
  }

  const diff = buildMaarifDifferentiation(analytics);
  const dom = analytics.dominantMisconception;
  const blindCount = stateCounts.WRONG_SURE;
  const wrongCount = stateCounts.WRONG_SURE + stateCounts.WRONG_UNSURE;
  const fragileCount = stateCounts.CORRECT_UNSURE;
  const distribution = `${diff.support.count} öğrenci destekleme, ${diff.reinforcement.count} öğrenci pekiştirme ve ${diff.enrichment.count} öğrenci zenginleştirme`;

  // Uç durum: Hiç yanılgı / kör nokta yoksa
  if (!dom && blindCount === 0 && wrongCount === 0) {
    if (fragileCount === 0) {
      return `${classLabel} şubesinde ${objectiveRef} öğrenme çıktısına yönelik ${studentCount} öğrencinin katılımıyla yapılan süreç değerlendirmesinde %${pctInt(correctRate)} doğru yanıt ve %0 kör nokta oranı elde edilmiştir. Herhangi bir kavram yanılgısı veya yüksek güvenli hata tespit edilmemiş olup sınıf öğrenme çıktısına ulaşmıştır. Farklılaştırma dağılımı ${distribution} şeklindedir; zenginleştirme etkinlikleri uygulanarak bir sonraki öğrenme çıktısına geçilmesi planlanmıştır.`;
    }
    return `${classLabel} şubesinde ${objectiveRef} öğrenme çıktısına yönelik ${studentCount} öğrencinin katılımıyla yapılan süreç değerlendirmesinde %${pctInt(correctRate)} doğru yanıt ve %0 kör nokta oranı elde edilmiştir. Aktif bir kavram yanılgısı tespit edilmemiş olup sınıf öğrenme çıktısına ulaşmıştır; ancak düşük güvenli doğrular için kısa sözlü gerekçelendirme yapılması uygundur. Farklılaştırma dağılımı ${distribution} şeklindedir; zenginleştirme uygulamalarıyla bir sonraki öğrenme çıktısına geçilmesi ve 2 gün sonra transfer tekrar kontrolü yapılması planlanmıştır.`;
  }

  const sentences: string[] = [
    `${classLabel} şubesinde ${objectiveRef} öğrenme çıktısına yönelik ${studentCount} öğrencinin katılımıyla yapılan süreç değerlendirmesinde genel doğru oranı %${pctInt(correctRate)}, kör nokta (emin yanlış) oranı %${pctInt(blindSpotRate)} olarak ölçülmüştür.`,
  ];

  if (dom) {
    const skillClause = dom.skillTag ? ` (${dom.skillTag} alan becerisiyle ilişkili)` : '';
    if (blindCount > 0) {
      sentences.push(
        `Değerlendirmede öne çıkan baskın kavram yanılgısı "${dom.title}"${skillClause} olup öğrencilerin %${pctInt(dom.prevalence)}'ini (${dom.affectedCount}/${studentCount}) etkilemektedir.`
      );
    } else {
      sentences.push(
        `Kör nokta oluşmamış olup en sık karşılaşılan hata "${dom.title}"${skillClause} başlığında (%${pctInt(dom.prevalence)}, ${dom.affectedCount}/${studentCount} öğrenci) düşük güvenle ortaya çıkmıştır; bu durum yerleşik yanılgıdan ziyade bilgi eksikliğine işaret etmektedir.`
      );
    }
  }

  const actionTail =
    blindCount > 0
      ? 'destekleme grubuna ertesi dersin ilk 5 dakikasında karşı-örnek müdahalesi uygulanması ve 2 gün sonra transfer tekrar kâğıdı ile kalıcılık kontrolü yapılması planlanmıştır.'
      : 'kısa kavram hatırlatması ve sözlü gerekçelendirmenin ardından 2 gün sonra transfer tekrar kâğıdı ile kalıcılık kontrolü yapılması planlanmıştır.';

  sentences.push(
    `Maarif farklılaştırma planı doğrultusunda ${distribution} grubuna ayrılmış olup ${actionTail}`
  );

  return sentences.join(' ');
}

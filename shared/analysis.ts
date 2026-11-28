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

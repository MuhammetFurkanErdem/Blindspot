// 30 sentetik öğrenci (yoklama no 1–30). Tohumlu PRNG ile %100 tekrarlanabilir.
// Gerçekçi bir sınıf: çoğunluk konuya hâkim, belirgin bir "emin yanlış" (M1) kümesi,
// daha küçük M2/M3/M4 grupları ve birkaç tahminci.
import type { Confidence, Item, OptionLabel, ResponseRecord } from '../../shared/types.js';
import { DIAGNOSTIC_ITEMS } from './fractions.js';

export const DEMO_SEED = 20261128;
export const DEMO_STUDENT_COUNT = 30;

/** mulberry32 — küçük, hızlı, deterministik PRNG. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Archetype = 'USTA' | 'M1' | 'M2' | 'M3' | 'M4' | 'TAHMIN';

interface Profile {
  /** Hedef yanılgı şıkkı varsa onu seçme olasılığı */
  pickMis: number;
  /** Yanılgı şıkkını seçtiğinde "Eminim" deme olasılığı */
  sureWhenMis: number;
  /** Diğer sorularda doğru yapma olasılığı */
  correct: number;
  /** Doğru yaptığında "Eminim" deme olasılığı */
  sureWhenCorrect: number;
}

const PROFILES: Record<Archetype, Profile> = {
  USTA: { pickMis: 0, sureWhenMis: 0, correct: 0.94, sureWhenCorrect: 0.8 },
  M1: { pickMis: 0.9, sureWhenMis: 0.85, correct: 0.8, sureWhenCorrect: 0.6 },
  M2: { pickMis: 0.85, sureWhenMis: 0.6, correct: 0.8, sureWhenCorrect: 0.55 },
  M3: { pickMis: 0.9, sureWhenMis: 0.3, correct: 0.8, sureWhenCorrect: 0.5 },
  M4: { pickMis: 0.8, sureWhenMis: 0.5, correct: 0.75, sureWhenCorrect: 0.5 },
  TAHMIN: { pickMis: 0, sureWhenMis: 0, correct: 0.3, sureWhenCorrect: 0.1 },
};

/** Yoklama no → profil (1-indeksli). Sayılar karışık dağıtılmıştır. */
export const DEMO_ARCHETYPES: Archetype[] = [
  'USTA', 'M1', 'USTA', 'M2', 'M1', 'TAHMIN', 'USTA', 'M1', 'M3', 'USTA',
  'M1', 'M2', 'USTA', 'M4', 'M1', 'USTA', 'TAHMIN', 'M1', 'M2', 'USTA',
  'M3', 'M1', 'USTA', 'M2', 'M1', 'M4', 'TAHMIN', 'M1', 'M3', 'M2',
];

function confidence(rng: () => number, pSure: number): Confidence {
  const r = rng();
  if (r < pSure) return 3;
  return r < pSure + (1 - pSure) * 0.55 ? 2 : 1;
}

function answer(rng: () => number, item: Item, arch: Archetype): { option: OptionLabel; confidence: Confidence } {
  const p = PROFILES[arch];
  const correct = item.options.find((o) => o.isCorrect)!;
  const wrong = item.options.filter((o) => !o.isCorrect);
  const misOpts = arch.startsWith('M')
    ? wrong.filter((o) => o.misconceptionId === arch || o.misconceptionId?.endsWith(`-${arch}`))
    : [];

  if (misOpts.length > 0 && rng() < p.pickMis) {
    const o = misOpts[Math.floor(rng() * misOpts.length)];
    return { option: o.label, confidence: confidence(rng, p.sureWhenMis) };
  }
  if (rng() < p.correct) {
    return { option: correct.label, confidence: confidence(rng, p.sureWhenCorrect) };
  }
  const o = wrong[Math.floor(rng() * wrong.length)];
  // Hedefsiz yanlışlar çoğunlukla düşük güvenle verilir.
  return { option: o.label, confidence: confidence(rng, arch === 'TAHMIN' ? 0.05 : 0.2) };
}

/** 30 öğrenci × 6 tanılama sorusu = 180 yanıt (deterministik). */
export function buildDemoResponses(items: Item[] = DIAGNOSTIC_ITEMS, seed = DEMO_SEED): ResponseRecord[] {
  const rng = mulberry32(seed);
  const out: ResponseRecord[] = [];
  DEMO_ARCHETYPES.forEach((arch, idx) => {
    const studentNo = idx + 1;
    for (const item of items) {
      const a = answer(rng, item, arch);
      out.push({ studentNo, itemId: item.id, option: a.option, confidence: a.confidence });
    }
  });
  return out;
}

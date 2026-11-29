import { describe, it, expect } from 'vitest';
import {
  analyze,
  buildMaarifDifferentiation,
  buildMaarifObservationNote,
  buildPedagogicalSummary,
  classify,
  misconceptionCell,
  scoreResponses,
  selectRetest,
  type MisconceptionStat,
} from '../shared/analysis.js';
import type { Confidence, Item, Misconception, OptionLabel, ResponseRecord } from '../shared/types.js';
import { DIAGNOSTIC_ITEMS, MISCONCEPTIONS, TRANSFER_ITEMS } from '../server/seed/fractions.js';
import { buildDemoResponses } from '../server/seed/demoClass.js';

// ——— Küçük, elle kontrol edilebilir fikstür ———
const mis = (id: string): Misconception => ({
  id,
  objectiveId: 'O',
  title: `Yanılgı ${id}`,
  description: '',
  interventionTitle: `Kart ${id}`,
  interventionMinutes: 5,
  interventionSteps: ['a', 'b', 'c'],
});
const MS = [mis('MA'), mis('MB'), mis('MC')];

const mkItem = (id: string, map: Record<OptionLabel, string | null>, kind: Item['kind'] = 'diagnostic', position = 1, target: string | null = null): Item => ({
  id,
  objectiveId: 'O',
  kind,
  position,
  context: id,
  stem: id,
  figureSvg: null,
  targetMisconceptionId: target,
  options: (Object.keys(map) as OptionLabel[]).map((label) => ({
    label,
    text: label,
    isCorrect: map[label] === null,
    misconceptionId: map[label],
  })),
});

// I1: A doğru, B→MA, C→MB, D→MB ; I2: B doğru, A→MA, C→MB, D→MA ; I3: C doğru, diğerleri → MC
const I1 = mkItem('I1', { A: null, B: 'MA', C: 'MB', D: 'MB' }, 'diagnostic', 1);
const I2 = mkItem('I2', { A: 'MA', B: null, C: 'MB', D: 'MA' }, 'diagnostic', 2);
const I3 = mkItem('I3', { A: 'MC', B: 'MC', C: null, D: 'MC' }, 'diagnostic', 3);
const ITEMS = [I1, I2];

const r = (studentNo: number, itemId: string, option: OptionLabel, confidence: Confidence): ResponseRecord => ({
  studentNo,
  itemId,
  option,
  confidence,
});

const transfer = (id: string, target: string, position: number) =>
  mkItem(id, { A: null, B: target, C: target, D: target }, 'transfer', position, target);
const TRANSFER = [
  transfer('TA1', 'MA', 1),
  transfer('TB1', 'MB', 2),
  transfer('TC1', 'MC', 3),
  transfer('TA2', 'MA', 4),
  transfer('TB2', 'MB', 5),
  transfer('TC2', 'MC', 6),
];

describe('4 durumlu sınıflandırma', () => {
  it('doğru/yanlış × emin/emin değil', () => {
    expect(classify(true, 3)).toBe('CORRECT_SURE');
    expect(classify(true, 2)).toBe('CORRECT_UNSURE');
    expect(classify(true, 1)).toBe('CORRECT_UNSURE');
    expect(classify(false, 3)).toBe('WRONG_SURE');
    expect(classify(false, 2)).toBe('WRONG_UNSURE');
    expect(classify(false, 1)).toBe('WRONG_UNSURE');
  });

  it('puanlama, yanlış şıkkı doğru yanılgıya bağlar ve bilinmeyen kayıtları yok sayar', () => {
    const s = scoreResponses(ITEMS, [r(1, 'I1', 'C', 3), r(1, 'YOK', 'A', 3), r(2, 'I2', 'B', 1)]);
    expect(s).toHaveLength(2);
    expect(s[0]).toMatchObject({ misconceptionId: 'MB', state: 'WRONG_SURE', isCorrect: false });
    expect(s[1]).toMatchObject({ misconceptionId: null, state: 'CORRECT_UNSURE', isCorrect: true });
  });
});

describe('Uç durum: boş veri', () => {
  it('çökmez, tüm oranlar 0, baskın yanılgı yok', () => {
    const a = analyze({ items: ITEMS, misconceptions: MS, responses: [] });
    expect(a.summary).toMatchObject({ studentCount: 0, answeredCount: 0, correctRate: 0, blindSpotRate: 0 });
    expect(a.dominantMisconception).toBeNull();
    expect(a.urgentGroup).toEqual([]);
    expect(a.heatmap.cells).toEqual([]);
    expect(a.misconceptions.every((m) => m.priorityScore === 0)).toBe(true);
  });
});

describe('Uç durum: 0 yanlış', () => {
  const responses = [1, 2, 3].flatMap((s) => [r(s, 'I1', 'A', 3), r(s, 'I2', 'B', s === 3 ? 1 : 3)]);
  const a = analyze({ items: ITEMS, misconceptions: MS, responses });

  it('kör nokta oranı 0, doğruluk 1, baskın yanılgı ve acil grup boş', () => {
    expect(a.summary.blindSpotRate).toBe(0);
    expect(a.summary.correctRate).toBe(1);
    expect(a.dominantMisconception).toBeNull();
    expect(a.urgentGroup).toEqual([]);
    expect(a.summary.stateCounts).toEqual({ CORRECT_SURE: 5, CORRECT_UNSURE: 1, WRONG_SURE: 0, WRONG_UNSURE: 0 });
  });

  it('tekrar kâğıdı yine 3 soru döner ve "pekiştirme" olarak işaretlenir', () => {
    const sel = selectRetest(a.misconceptions, TRANSFER, 3);
    expect(sel.reason).toBe('pekistirme');
    expect(sel.itemIds).toEqual(['TA1', 'TB1', 'TC1']);
  });

  it('ısı haritası doğru-emin / doğru-emin değil ayrımını yapar', () => {
    const row3 = a.heatmap.cells[a.heatmap.students.indexOf(3)];
    expect(a.heatmap.cells[0][0]).toBe('CORRECT_SURE');
    expect(row3[0]).toBe('CORRECT_UNSURE');
    expect(a.heatmap.cells[0][2]).toBe('EMPTY'); // MC hiçbir soruda ölçülmüyor
  });
});

describe('Uç durum: %100 emin yanlış', () => {
  const responses = [1, 2, 3, 4].flatMap((s) => [r(s, 'I1', 'B', 3), r(s, 'I2', 'A', 3)]);
  const a = analyze({ items: ITEMS, misconceptions: MS, responses });

  it('kör nokta oranı 1, öncelik skoru 1, herkes acil grupta', () => {
    expect(a.summary.blindSpotRate).toBe(1);
    expect(a.summary.correctRate).toBe(0);
    const ma = a.misconceptions[0];
    expect(ma.id).toBe('MA');
    expect(ma).toMatchObject({ prevalence: 1, avgConfidence: 1, priorityScore: 1, blindSpotCount: 8, rank: 1 });
    expect(a.dominantMisconception?.id).toBe('MA');
    expect(a.urgentGroup).toEqual([1, 2, 3, 4]);
    expect(a.studentGroups.WRONG_SURE).toEqual([1, 2, 3, 4]);
    expect(a.heatmap.cells.every((row) => row[0] === 'WRONG_SURE')).toBe(true);
  });
});

describe('Öncelik skoru = yaygınlık × ortalama güven', () => {
  it('karışık güvenle doğru hesaplanır', () => {
    // 4 öğrenci; MA: öğrenci 1 (güven 3) ve 2 (güven 1) → yaygınlık 0.5, ort. güven (1 + 1/3)/2 = 0.6667
    const responses = [
      r(1, 'I1', 'B', 3),
      r(2, 'I1', 'B', 1),
      r(3, 'I1', 'A', 3),
      r(4, 'I1', 'A', 2),
    ];
    const a = analyze({ items: ITEMS, misconceptions: MS, responses });
    const ma = a.misconceptions.find((m) => m.id === 'MA')!;
    expect(ma.prevalence).toBe(0.5);
    expect(ma.avgConfidence).toBeCloseTo(0.6667, 4);
    expect(ma.priorityScore).toBeCloseTo(0.3333, 4);
    expect(ma.affectedStudents).toEqual([1, 2]);
    expect(ma.blindSpotStudents).toEqual([1]);
    expect(a.urgentGroup).toEqual([1]);
    expect(a.summary.blindSpotRate).toBe(0.25);
  });

  it('yalnızca emin olmayan yanlışlarda acil grup boştur ama baskın yanılgı vardır', () => {
    const a = analyze({ items: ITEMS, misconceptions: MS, responses: [r(1, 'I1', 'C', 1), r(2, 'I1', 'A', 3)] });
    expect(a.dominantMisconception?.id).toBe('MB');
    expect(a.urgentGroup).toEqual([]);
    expect(a.summary.blindSpotRate).toBe(0);
  });
});

describe('Uç durum: eşit öncelik (eşitlik bozma)', () => {
  it('aynı skor → kör nokta sayısı fazla olan önce', () => {
    // MA: öğr.1,2 güven 3 → 0.5 × 1 = 0.5 | MB: 4 öğrenci, güven 1,2,1,2 → 1 × 0.5 = 0.5
    const responses = [
      r(1, 'I1', 'B', 3),
      r(2, 'I1', 'B', 3),
      r(1, 'I2', 'C', 1),
      r(2, 'I2', 'C', 2),
      r(3, 'I1', 'C', 1),
      r(4, 'I1', 'C', 2),
    ];
    const a = analyze({ items: ITEMS, misconceptions: MS, responses });
    const [first, second] = a.misconceptions;
    expect(first.priorityScore).toBe(0.5);
    expect(second.priorityScore).toBe(0.5);
    expect(first.id).toBe('MA');
    expect(second.id).toBe('MB');
  });

  it('aynı skor ve kör nokta → yaygınlığı yüksek olan önce', () => {
    // 8 öğrenci. MA: öğr.5,6 güven 3 → 2/8 × 1 = 0.25 (2 kör nokta)
    // MB: öğr.1–4, 8 yanıt (2× güven 3, 6× güven 1) → 4/8 × 0.5 = 0.25 (2 kör nokta)
    const responses = [
      r(1, 'I1', 'C', 3), r(1, 'I2', 'C', 1),
      r(2, 'I1', 'C', 3), r(2, 'I2', 'C', 1),
      r(3, 'I1', 'D', 1), r(3, 'I2', 'C', 1),
      r(4, 'I1', 'D', 1), r(4, 'I2', 'C', 1),
      r(5, 'I1', 'B', 3), r(6, 'I1', 'B', 3),
      r(7, 'I1', 'A', 3), r(8, 'I1', 'A', 3),
    ];
    const a = analyze({ items: ITEMS, misconceptions: MS, responses });
    const [first, second] = a.misconceptions;
    expect(first.priorityScore).toBe(0.25);
    expect(second.priorityScore).toBe(0.25);
    expect(first.blindSpotCount).toBe(second.blindSpotCount);
    expect(first.id).toBe('MB');
    expect(first.prevalence).toBeGreaterThan(second.prevalence);
  });

  it('tam eşitlik → id artan sırada', () => {
    const responses = [r(1, 'I1', 'B', 3), r(2, 'I1', 'C', 3)];
    const a = analyze({ items: ITEMS, misconceptions: MS, responses });
    expect(a.misconceptions.map((m) => m.id)).toEqual(['MA', 'MB', 'MC']);
    expect(a.misconceptions[0].priorityScore).toBe(a.misconceptions[1].priorityScore);
  });

  it('sıralama, yanıtların giriş sırasından bağımsızdır (deterministik)', () => {
    const responses = [r(1, 'I1', 'B', 3), r(2, 'I1', 'C', 3), r(3, 'I2', 'A', 2), r(3, 'I1', 'D', 1)];
    const a1 = analyze({ items: ITEMS, misconceptions: MS, responses });
    const a2 = analyze({ items: ITEMS, misconceptions: [...MS].reverse(), responses: [...responses].reverse() });
    expect(a2.misconceptions.map((m) => m.id)).toEqual(a1.misconceptions.map((m) => m.id));
    expect(a2.urgentGroup).toEqual(a1.urgentGroup);
    expect(a2.summary).toEqual(a1.summary);
  });
});

describe('Eksik yanıtlar ve ısı haritası hücreleri', () => {
  it('her hücre durumu doğru üretilir', () => {
    const items = [I1, I2, I3];
    const scored = scoreResponses(items, [
      r(1, 'I1', 'C', 3), // MB emin yanlış
      r(1, 'I2', 'D', 1), // MA emin değil yanlış
    ]);
    const rel = (id: string) => new Set(items.filter((i) => i.options.some((o) => o.misconceptionId === id)).map((i) => i.id));
    expect(misconceptionCell(scored, 'MB', rel('MB'))).toBe('WRONG_SURE');
    expect(misconceptionCell(scored, 'MA', rel('MA'))).toBe('WRONG_UNSURE');
    expect(misconceptionCell(scored, 'MC', rel('MC'))).toBe('EMPTY');
    const s2 = scoreResponses(items, [r(2, 'I1', 'C', 1), r(2, 'I2', 'B', 3)]);
    expect(misconceptionCell(s2, 'MA', rel('MA'))).toBe('OTHER'); // I1'de başka yanılgı (MB) var
  });

  it('kısmi veri: cevapsız soru sayıya katılmaz, matris null hücre içerir', () => {
    const a = analyze({ items: ITEMS, misconceptions: MS, responses: [r(5, 'I1', 'A', 3)] });
    expect(a.summary.answeredCount).toBe(1);
    expect(a.items[1].answered).toBe(0);
    expect(a.items[1].correctRate).toBe(0);
    expect(a.itemMatrix.cells[0]).toEqual([
      { option: 'A', confidence: 3, state: 'CORRECT_SURE', misconceptionId: null },
      null,
    ]);
    expect(a.students[0]).toMatchObject({ studentNo: 5, answered: 1, correct: 1, blindSpots: 0 });
  });

  it('soru istatistikleri şık dağılımını sayar', () => {
    const a = analyze({
      items: ITEMS,
      misconceptions: MS,
      responses: [r(1, 'I1', 'A', 3), r(2, 'I1', 'B', 3), r(3, 'I1', 'B', 2)],
    });
    expect(a.items[0]).toMatchObject({
      correctLabel: 'A',
      answered: 3,
      blindSpotCount: 1,
      optionCounts: { A: 1, B: 2, C: 0, D: 0 },
    });
    expect(a.items[0].correctRate).toBeCloseTo(0.3333, 4);
  });
});

describe('Transfer tekrar kâğıdı seçici', () => {
  const stat = (id: string, priorityScore: number, rank: number): MisconceptionStat => ({
    id,
    title: id,
    skillTag: null,
    rank,
    affectedStudents: [],
    affectedCount: 0,
    prevalence: 0,
    avgConfidence: 0,
    priorityScore,
    wrongResponseCount: 0,
    blindSpotCount: 0,
    blindSpotStudents: [],
    interventionTitle: '',
    interventionMinutes: 5,
    interventionSteps: [],
  });

  it('3 aktif yanılgı → her birinden bir soru, öncelik sırasıyla', () => {
    const sel = selectRetest([stat('MB', 0.6, 1), stat('MC', 0.4, 2), stat('MA', 0.1, 3)], TRANSFER);
    expect(sel.itemIds).toEqual(['TB1', 'TC1', 'TA1']);
    expect(sel.targetMisconceptionIds).toEqual(['MB', 'MC', 'MA']);
    expect(sel.reason).toBe('oncelik');
  });

  it('2 aktif yanılgı → round-robin: 1., 2., 1.', () => {
    const sel = selectRetest([stat('MB', 0.6, 1), stat('MA', 0.3, 2), stat('MC', 0, 3)], TRANSFER);
    expect(sel.itemIds).toEqual(['TB1', 'TA1', 'TB2']);
  });

  it('1 aktif yanılgı → onun 2 sorusu + kalan yanılgılardan id sırasıyla', () => {
    const sel = selectRetest([stat('MC', 0.6, 1), stat('MA', 0, 2), stat('MB', 0, 3)], TRANSFER);
    expect(sel.itemIds).toEqual(['TC1', 'TC2', 'TA1']);
  });

  it('havuz küçükse olanı döndürür; transfer sırası girişten bağımsızdır', () => {
    expect(selectRetest([stat('MA', 1, 1)], [TRANSFER[0]]).itemIds).toEqual(['TA1']);
    const shuffled = [...TRANSFER].reverse();
    expect(selectRetest([stat('MA', 1, 1), stat('MB', 0.5, 2)], shuffled).itemIds).toEqual(
      selectRetest([stat('MA', 1, 1), stat('MB', 0.5, 2)], TRANSFER).itemIds
    );
  });

  it('aynı soru iki kez seçilmez', () => {
    const sel = selectRetest([stat('MA', 1, 1)], TRANSFER, 6);
    expect(new Set(sel.itemIds).size).toBe(sel.itemIds.length);
    expect(sel.itemIds).toHaveLength(6);
  });
});

describe('Gerçek içerik + demo sınıfı', () => {
  const responses = buildDemoResponses();
  const a = analyze({ items: DIAGNOSTIC_ITEMS, misconceptions: MISCONCEPTIONS, responses });

  it('30 öğrenci, 180 yanıt; M1 baskın yanılgı', () => {
    expect(a.summary.studentCount).toBe(30);
    expect(a.summary.answeredCount).toBe(180);
    expect(a.dominantMisconception?.id).toBe('M1');
    expect(a.summary.blindSpotRate).toBeGreaterThan(0.05);
    expect(a.summary.blindSpotRate).toBeLessThan(0.4);
  });

  it('acil grup = M1 emin yanlışları; M1 etkilenenlerin alt kümesi', () => {
    const m1 = a.misconceptions[0];
    expect(a.urgentGroup.length).toBeGreaterThanOrEqual(5);
    expect(a.urgentGroup.every((s) => m1.affectedStudents.includes(s))).toBe(true);
  });

  it('ısı haritası 30 × yanılgı sayısı boyutunda', () => {
    expect(a.heatmap.cells).toHaveLength(30);
    expect(a.heatmap.cells.every((row) => row.length === MISCONCEPTIONS.length)).toBe(true);
    expect(a.itemMatrix.cells.every((row) => row.length === 6 && row.every((c) => c !== null))).toBe(true);
  });

  it('tekrar kâğıdı M1 transfer sorusuyla başlar ve 3 sorudur', () => {
    const sel = selectRetest(a.misconceptions, TRANSFER_ITEMS);
    expect(sel.itemIds).toHaveLength(3);
    expect(TRANSFER_ITEMS.find((i) => i.id === sel.itemIds[0])!.targetMisconceptionId).toBe('M1');
  });
});

describe('buildPedagogicalSummary — deterministik pedagojik yorum motoru', () => {
  it('yüksek kör nokta ve baskın yanılgı durumunda 3 maddelik odaklanmış Türkçe özet üretir', () => {
    // I1: A doğru ; I2: B doğru, A→MA
    const report = analyze({
      items: ITEMS,
      misconceptions: MS,
      responses: [
        r(28, 'I1', 'A', 2), // kırılgan doğru
        r(28, 'I2', 'A', 3), // MA kör nokta
        r(43, 'I1', 'A', 3), // doğru + emin
        r(43, 'I2', 'A', 3), // MA kör nokta
      ],
    });
    const out = buildPedagogicalSummary(report);
    expect(out.status).toBe('blind_spot');
    expect(out.items).toHaveLength(3);
    expect(out.items.map((x) => x.key)).toEqual(['overview', 'misconception', 'strategy']);
    expect(out.items[0].body).toContain('%50');
    expect(out.items[0].body).toContain('kırılgan bilgi');
    expect(out.items[0].body).toContain('%100');
    expect(out.items[1].body).toContain('Yanılgı MA');
    expect(out.items[1].body).toContain('karşı-örnek');
    expect(out.items[2].body).toContain('#28 ve #43');
  });

  it('sıfır kör nokta / yalnızca bilgi eksikliği durumunda pozitif ve yönlendirici yorum üretir', () => {
    const report = analyze({
      items: ITEMS,
      misconceptions: MS,
      responses: [
        r(5, 'I1', 'A', 3),
        r(5, 'I2', 'A', 1), // MA yanlış ama emin değil (bilgi eksikliği)
        r(9, 'I1', 'B', 1), // MA yanlış ama emin değil
        r(9, 'I2', 'B', 2), // kırılgan doğru
      ],
    });
    const out = buildPedagogicalSummary(report);
    expect(out.status).toBe('knowledge_gap');
    expect(out.items).toHaveLength(3);
    expect(out.items[0].body).toContain('kör nokta (emin yanlış) oluşmamış');
    expect(out.items[1].body).toContain('bilgi eksikliği');
    expect(out.items[2].body).toContain('kavram hatırlatması');
  });

  it('%100 doğru + emin durumunda müdahale gerekmediğini ve sonraki adımı belirtir', () => {
    const report = analyze({
      items: ITEMS,
      misconceptions: MS,
      responses: [
        r(1, 'I1', 'A', 3),
        r(1, 'I2', 'B', 3),
        r(2, 'I1', 'A', 3),
        r(2, 'I2', 'B', 3),
      ],
    });
    const out = buildPedagogicalSummary(report);
    expect(out.status).toBe('mastered');
    expect(out.items).toHaveLength(3);
    expect(out.items[0].body).toContain('%100');
    expect(out.items[1].body).toContain('aktif bir kavram yanılgısı ortaya çıkmadı');
    expect(out.items[2].body).toMatch(/müdahalesine gerek yok/i);
    expect(out.items[2].body).toContain('transfer tekrar');
  });

  it('%100 doğru ama kırılgan bilgi varsa gerekçe paylaşımı önerir', () => {
    const report = analyze({
      items: ITEMS,
      misconceptions: MS,
      responses: [
        r(3, 'I1', 'A', 1), // kırılgan doğru
        r(3, 'I2', 'B', 3),
      ],
    });
    const out = buildPedagogicalSummary(report);
    expect(out.status).toBe('fragile_mastery');
    expect(out.items[0].body).toContain('kırılgan bilgi');
    expect(out.items[2].body).toContain('#3');
  });
});

describe('buildMaarifDifferentiation — Türkiye Yüzyılı Maarif Modeli farklılaştırma', () => {
  it('her öğrenciyi yanıt profiline göre tam olarak 1 gruba deterministik atar', () => {
    // I1: A doğru ; I2: B doğru
    const report = analyze({
      items: ITEMS,
      misconceptions: MS,
      responses: [
        // #1: 1 KN + 1 D+ → Destekleme (en az 1 KN)
        r(1, 'I1', 'B', 3),
        r(1, 'I2', 'B', 3),
        // #2: 2 YE, 0 KN → Destekleme (yanlış > doğru)
        r(2, 'I1', 'B', 1),
        r(2, 'I2', 'A', 2),
        // #3: 1 D+ + 1 YE (0 KN, yanlış <= doğru) → Pekiştirme
        r(3, 'I1', 'A', 3),
        r(3, 'I2', 'A', 1),
        // #4: 1 DE + 1 D+ (0 yanlış, kırılgan doğru var) → Pekiştirme
        r(4, 'I1', 'A', 2),
        r(4, 'I2', 'B', 3),
        // #5: 2 D+ → Zenginleştirme
        r(5, 'I1', 'A', 3),
        r(5, 'I2', 'B', 3),
        // #6: 1 D+ (kısmi ama tümü D+) → Zenginleştirme
        r(6, 'I1', 'A', 3),
      ],
    });

    const diff = buildMaarifDifferentiation(report);
    expect(diff.support.students).toEqual([1, 2]);
    expect(diff.reinforcement.students).toEqual([3, 4]);
    expect(diff.enrichment.students).toEqual([5, 6]);
    expect(diff.totalStudents).toBe(6);

    // Ayrık ve kapsayıcı bölümleme kontrolü (her öğrenci tam 1 grupta)
    const combined = [...diff.support.students, ...diff.reinforcement.students, ...diff.enrichment.students];
    expect(new Set(combined).size).toBe(combined.length);
    expect([...combined].sort((a, b) => a - b)).toEqual(report.students.map((s) => s.studentNo));
  });

  it('demo sınıfındaki 30 öğrenciyi çakışmasız ve eksiksiz olarak 3 gruba ayırır', () => {
    const report = analyze({
      items: DIAGNOSTIC_ITEMS,
      misconceptions: MISCONCEPTIONS,
      responses: buildDemoResponses(),
    });
    const diff = buildMaarifDifferentiation(report);
    const all = diff.groups.flatMap((g) => g.students);
    expect(diff.totalStudents).toBe(30);
    expect(all).toHaveLength(30);
    expect(new Set(all).size).toBe(30);
    expect([...all].sort((a, b) => a - b)).toEqual(report.students.map((s) => s.studentNo));
  });
});

describe('buildMaarifObservationNote — KVKK güvenli Maarif Süreç Gözlem Notu', () => {
  it('baskın yanılgılı ve alan becerili sınıfta tek paragraflık gözlem notu üretir', () => {
    const taggedMis: Misconception[] = [
      { ...mis('MA'), title: 'Payda büyüdükçe kesir büyür', skillTag: 'Matematiksel Temsil' },
      mis('MB'),
      mis('MC'),
    ];
    const report = analyze({
      items: ITEMS,
      misconceptions: taggedMis,
      responses: [
        r(1, 'I1', 'B', 3), // MA KN
        r(1, 'I2', 'B', 3), // D+
        r(2, 'I1', 'A', 2), // DE
        r(2, 'I2', 'B', 3), // D+
        r(3, 'I1', 'A', 3), // D+
        r(3, 'I2', 'B', 3), // D+
      ],
    });

    const note = buildMaarifObservationNote(report, {
      classLabel: '6-A',
      objectiveCode: 'M.6.1.6',
      objectiveTitle: 'Kesirleri karşılaştırma ve sıralama',
    });

    expect(note).not.toContain('\n');
    expect(note).toContain('6-A');
    expect(note).toContain('M.6.1.6');
    expect(note).toContain('3 öğrencinin');
    expect(note).toContain('%83');
    expect(note).toContain('%17');
    expect(note).toContain('Payda büyüdükçe kesir büyür');
    expect(note).toContain('Matematiksel Temsil');
    expect(note).toContain('1 öğrenci destekleme, 1 öğrenci pekiştirme ve 1 öğrenci zenginleştirme');
    expect(note).toContain('2 gün sonra transfer tekrar');
  });

  it('%100 başarılı ve kör noktasız sınıfta öğrenme çıktısına ulaşıldığını belirtir', () => {
    const report = analyze({
      items: ITEMS,
      misconceptions: MS,
      responses: [
        r(1, 'I1', 'A', 3),
        r(1, 'I2', 'B', 3),
        r(2, 'I1', 'A', 3),
        r(2, 'I2', 'B', 3),
      ],
    });

    const note = buildMaarifObservationNote(report, {
      classLabel: '6-B',
      objectiveCode: 'M.6.1.6',
      objectiveTitle: 'Kesirleri karşılaştırma',
    });

    expect(note).not.toContain('\n');
    expect(note).toContain('6-B');
    expect(note).toContain('M.6.1.6');
    expect(note).toContain('%100');
    expect(note).toContain('%0');
    expect(note).toContain('öğrenme çıktısına ulaşmıştır');
    expect(note).toContain('0 öğrenci destekleme, 0 öğrenci pekiştirme ve 2 öğrenci zenginleştirme');
    expect(note).toContain('zenginleştirme');
    expect(note).toContain('bir sonraki öğrenme çıktısına');
  });

  it('misconceptionId = null olan yanlış şıkları çökmeden genel yanlış olarak işler', () => {
    const nullMisItem: Item = {
      id: 'INULL',
      objectiveId: 'O',
      kind: 'diagnostic',
      position: 1,
      context: 'Test',
      stem: 'Test',
      figureSvg: null,
      targetMisconceptionId: null,
      options: [
        { label: 'A', text: 'A', isCorrect: true, misconceptionId: null },
        { label: 'B', text: 'B', isCorrect: false, misconceptionId: null },
        { label: 'C', text: 'C', isCorrect: false, misconceptionId: 'MA' },
        { label: 'D', text: 'D', isCorrect: false, misconceptionId: 'MB' },
      ],
    };
    const report = analyze({
      items: [nullMisItem],
      misconceptions: MS,
      responses: [r(1, 'INULL', 'B', 3), r(2, 'INULL', 'A', 3)],
    });
    expect(report.summary.correctRate).toBe(0.5);
    expect(report.summary.blindSpotRate).toBe(0.5);
    expect(report.dominantMisconception).toBeNull();
    expect(buildPedagogicalSummary(report).status).toBe('blind_spot');
    expect(buildMaarifDifferentiation(report).support.students).toEqual([1]);
    expect(buildMaarifObservationNote(report, { classLabel: '6-A', objectiveCode: 'M.6.1.6' })).toContain('%50');
  });
});

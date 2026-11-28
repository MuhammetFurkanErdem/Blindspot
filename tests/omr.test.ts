import { describe, it, expect } from 'vitest';
import { decodeOmrImage } from '../shared/omrEngine.js';
import { renderSyntheticOmr, type SyntheticAnswer } from '../shared/omrSynthetic.js';

const SAMPLE_6: SyntheticAnswer[] = [
  { option: 'A', confidence: 3 },
  { option: 'D', confidence: 2 },
  { option: 'C', confidence: 1 },
  { option: 'B', confidence: 3 },
  { option: 'B', confidence: 2 },
  { option: 'A', confidence: 3 },
];

describe('Deterministik OMR motoru', () => {
  it('temiz 6 soruluk optik formu %100 doğru okur', () => {
    const img = renderSyntheticOmr({ studentNo: 24, answers: SAMPLE_6 });
    const res = decodeOmrImage(img, 6);
    expect(res.ok).toBe(true);
    expect(res.fiducialsFound).toBe(true);
    expect(res.studentNo).toBe(24);
    expect(res.studentNoStatus).toBe('ok');
    expect(res.warnings).toEqual([]);
    res.questions.forEach((q, i) => {
      expect(q.option).toBe(SAMPLE_6[i].option);
      expect(q.optionStatus).toBe('ok');
      expect(q.confidence).toBe(SAMPLE_6[i].confidence);
      expect(q.confidenceStatus).toBe('ok');
    });
  });

  it('tek haneli yoklama numarasını (07) doğru okur', () => {
    const img = renderSyntheticOmr({ studentNo: 7, answers: SAMPLE_6 });
    const res = decodeOmrImage(img, 6);
    expect(res.studentNo).toBe(7);
    expect(res.studentNoStatus).toBe('ok');
  });

  it('döndürülmüş ve perspektif eğimli (+3.5°, skew) fotoğrafı homografi ile doğru okur', () => {
    const img = renderSyntheticOmr({
      studentNo: 18,
      answers: SAMPLE_6,
      rotateDeg: 3.5,
      skewX: 0.04,
      padding: 40,
    });
    const res = decodeOmrImage(img, 6);
    expect(res.ok).toBe(true);
    expect(res.fiducialsFound).toBe(true);
    expect(res.studentNo).toBe(18);
    expect(res.questions.map((q) => `${q.option}${q.confidence}`)).toEqual(['A3', 'D2', 'C1', 'B3', 'B2', 'A3']);
  });

  it('loş ışık ve orta kurşun kalemle işaretlenmiş formu doğru okur', () => {
    const img = renderSyntheticOmr({
      studentNo: 30,
      answers: SAMPLE_6,
      paperBrightness: 185,
      inkBrightness: 78,
      rotateDeg: -2.5,
    });
    const res = decodeOmrImage(img, 6);
    expect(res.ok).toBe(true);
    expect(res.studentNo).toBe(30);
    expect(res.questions.map((q) => `${q.option}${q.confidence}`)).toEqual(['A3', 'D2', 'C1', 'B3', 'B2', 'A3']);
  });

  it('boş bırakılan soruyu empty, çift işaretlenen soruyu ambiguous olarak bildirir', () => {
    const answers: SyntheticAnswer[] = [
      { option: 'A', confidence: 3 },
      { option: null, confidence: null }, // boş
      { option: 'B', confidence: 2, extraOption: 'C' }, // çift işaret
      { option: 'D', confidence: 1 },
      { option: 'C', confidence: 3 },
      { option: 'A', confidence: 2 },
    ];
    const img = renderSyntheticOmr({ studentNo: 12, answers });
    const res = decodeOmrImage(img, 6);
    expect(res.studentNo).toBe(12);
    expect(res.questions[1].optionStatus).toBe('empty');
    expect(res.questions[1].option).toBeNull();
    expect(res.questions[2].optionStatus).toBe('ambiguous');
    expect(res.warnings.some((w) => w.includes('S3'))).toBe(true);
  });

  it('3 soruluk transfer tekrar optik formunu destekler', () => {
    const answers = SAMPLE_6.slice(0, 3);
    const img = renderSyntheticOmr({ studentNo: 5, answers });
    const res = decodeOmrImage(img, 3);
    expect(res.ok).toBe(true);
    expect(res.studentNo).toBe(5);
    expect(res.questions).toHaveLength(3);
    expect(res.questions.map((q) => `${q.option}${q.confidence}`)).toEqual(['A3', 'D2', 'C1']);
  });
});

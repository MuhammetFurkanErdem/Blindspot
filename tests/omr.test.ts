import { describe, it, expect } from 'vitest';
import { decodeOmrImage, detectOmrCropBounds, type RgbaImage } from '../shared/omrEngine.js';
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

  it('tam A4 sayfanın altındaki OMR kutusunu 4 köşe işaretiyle bulur, kırpar ve tüm güven skorlarını okur', () => {
    const omr = renderSyntheticOmr({ studentNo: 15, answers: SAMPLE_6, padding: 12 });
    // A4 benzeri dikey sayfa (OMR bloğu sayfanın alt %25'inde yer alır)
    const pageW = omr.width + 60;
    const pageH = omr.height * 4;
    const data = new Uint8ClampedArray(pageW * pageH * 4).fill(245);
    for (let i = 3; i < data.length; i += 4) data[i] = 255;

    // Üst kısma soru metinlerini taklit eden yatay çizgiler ekle
    for (let line = 0; line < 8; line++) {
      const y0 = 40 + line * 48;
      for (let y = y0; y < y0 + 6; y++) {
        for (let x = 40; x < pageW - 60; x++) {
          const p = (y * pageW + x) * 4;
          data[p] = data[p + 1] = data[p + 2] = 60;
        }
      }
    }

    // OMR bloğunu sayfanın altına yerleştir
    const offsetX = 30;
    const offsetY = pageH - omr.height - 24;
    for (let y = 0; y < omr.height; y++) {
      for (let x = 0; x < omr.width; x++) {
        const srcP = (y * omr.width + x) * 4;
        const dstP = ((offsetY + y) * pageW + (offsetX + x)) * 4;
        data[dstP] = omr.data[srcP];
        data[dstP + 1] = omr.data[srcP + 1];
        data[dstP + 2] = omr.data[srcP + 2];
        data[dstP + 3] = 255;
      }
    }

    const fullPage: RgbaImage = { width: pageW, height: pageH, data };
    const crop = detectOmrCropBounds(fullPage);
    expect(crop.found).toBe(true);
    expect(crop.y).toBeGreaterThan(pageH * 0.5);
    expect(crop.height).toBeLessThan(pageH * 0.5);

    const decoded = decodeOmrImage(fullPage, 6);
    expect(decoded.fiducialsFound).toBe(true);
    expect(decoded.studentNo).toBe(15);
    expect(decoded.questions.map((q) => `${q.option}${q.confidence}`)).toEqual(['A3', 'D2', 'C1', 'B3', 'B2', 'A3']);
  });

  it('sağ tarafta belirgin gölge gradyanı varken GÜVEN (1-3) baloncuklarını hatasız okur', () => {
    const img = renderSyntheticOmr({ studentNo: 9, answers: SAMPLE_6, paperBrightness: 245, inkBrightness: 45 });
    // Sağ yarıya güçlü gölge uygula (telefon gölgesi simülasyonu)
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const shadeFactor = 1 - (x / img.width) * 0.32;
        const p = (y * img.width + x) * 4;
        img.data[p] = Math.round(img.data[p] * shadeFactor);
        img.data[p + 1] = Math.round(img.data[p + 1] * shadeFactor);
        img.data[p + 2] = Math.round(img.data[p + 2] * shadeFactor);
      }
    }
    const res = decodeOmrImage(img, 6);
    expect(res.studentNo).toBe(9);
    expect(res.questions.map((q) => q.confidence)).toEqual([3, 2, 1, 3, 2, 3]);
    expect(res.questions.every((q) => q.confidenceStatus === 'ok')).toBe(true);
  });
});

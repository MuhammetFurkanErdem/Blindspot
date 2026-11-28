// Testler ve canlı demo için sentetik optik form RGBA görüntü üretici.
// Gerçek baskı + fotoğraf koşullarını (döndürme, perspektif eğimi, kenar boşluğu, loş ışık) simüle eder.
import { buildOmrLayout, FIDUCIAL_SIZE, FIDUCIALS, OMR_HEIGHT, OMR_WIDTH } from './omrSpec.js';
import type { RgbaImage } from './omrEngine.js';
import type { Confidence, OptionLabel } from './types.js';

export interface SyntheticAnswer {
  option: OptionLabel | null;
  confidence: Confidence | null;
  extraOption?: OptionLabel; // çift işaretleme testi için
}

export interface SyntheticOmrOptions {
  studentNo: number | null;
  answers: SyntheticAnswer[];
  /** Görüntü ölçeği (varsayılan 1 → 720×216 + kenar boşluğu) */
  scale?: number;
  /** Etrafına beyaz kenar boşluğu (px) */
  padding?: number;
  /** Saat yönünde dönme açısı (derece, ör. -4..+4) */
  rotateDeg?: number;
  /** Yatay perspektif kayması (-0.06..+0.06) */
  skewX?: number;
  /** Kağıt parlaklığı (ör. 245 normal, 185 loş ışık) */
  paperBrightness?: number;
  /** İşaret koyuluğu (ör. 25 koyu kalem, 80 orta kurşun kalem) */
  inkBrightness?: number;
}

/** Kanonik koordinatları döndürme/eğim ile hedef görüntüye çizen saf RGBA üretici. */
export function renderSyntheticOmr(opts: SyntheticOmrOptions): RgbaImage {
  const scale = opts.scale ?? 1;
  const pad = opts.padding ?? 28;
  const rad = ((opts.rotateDeg ?? 0) * Math.PI) / 180;
  const skewX = opts.skewX ?? 0;
  const paper = opts.paperBrightness ?? 248;
  const ink = opts.inkBrightness ?? 24;

  const width = Math.round(OMR_WIDTH * scale + pad * 2);
  const height = Math.round(OMR_HEIGHT * scale + pad * 2);
  const data = new Uint8ClampedArray(width * height * 4);

  // Arka planı hafif doğrusal aydınlatma gradyanı ile doldur
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const shade = Math.max(120, Math.min(255, Math.round(paper - (x / width) * 14)));
      const p = (y * width + x) * 4;
      data[p] = shade;
      data[p + 1] = shade;
      data[p + 2] = shade;
      data[p + 3] = 255;
    }
  }

  const cx0 = OMR_WIDTH / 2;
  const cy0 = OMR_HEIGHT / 2;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const mapPt = (x: number, y: number) => {
    const dx = x - cx0;
    const dy = y - cy0;
    const rx = dx * cos - dy * sin + dy * skewX;
    const ry = dx * sin + dy * cos;
    return {
      u: pad + (rx + cx0) * scale,
      v: pad + (ry + cy0) * scale,
    };
  };

  const setPixel = (u: number, v: number, val: number) => {
    const x = Math.round(u);
    const y = Math.round(v);
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const p = (y * width + x) * 4;
    if (val < data[p]) {
      data[p] = val;
      data[p + 1] = val;
      data[p + 2] = val;
    }
  };

  const fillRect = (cx: number, cy: number, rw: number, rh: number, val: number) => {
    const step = 0.5 / scale;
    for (let y = cy - rh / 2; y <= cy + rh / 2; y += step) {
      for (let x = cx - rw / 2; x <= cx + rw / 2; x += step) {
        const pt = mapPt(x, y);
        setPixel(pt.u, pt.v, val);
      }
    }
  };

  const drawBubble = (cx: number, cy: number, r: number, filled: boolean) => {
    const step = 0.5 / scale;
    for (let y = cy - r - 1; y <= cy + r + 1; y += step) {
      for (let x = cx - r - 1; x <= cx + r + 1; x += step) {
        const d = Math.hypot(x - cx, y - cy);
        if (filled && d <= r * 0.85) {
          const pt = mapPt(x, y);
          setPixel(pt.u, pt.v, ink);
        } else if (Math.abs(d - r) <= 0.9) {
          const pt = mapPt(x, y);
          setPixel(pt.u, pt.v, 50);
        }
      }
    }
  };

  const layout = buildOmrLayout(opts.answers.length);

  // 4 köşe siyah hizalama karesi
  for (const key of ['tl', 'tr', 'bl', 'br'] as const) {
    const f = FIDUCIALS[key];
    fillRect(f.x, f.y, FIDUCIAL_SIZE, FIDUCIAL_SIZE, 12);
  }

  // Yoklama No baloncukları
  const tensDigit = opts.studentNo !== null ? Math.floor(opts.studentNo / 10) : null;
  const onesDigit = opts.studentNo !== null ? opts.studentNo % 10 : null;
  for (const b of layout.tens) drawBubble(b.x, b.y, layout.bubbleRadius, tensDigit === b.digit);
  for (const b of layout.ones) drawBubble(b.x, b.y, layout.bubbleRadius, onesDigit === b.digit);

  // Soru baloncukları
  layout.questions.forEach((q, idx) => {
    const ans = opts.answers[idx];
    for (const b of q.options) {
      const filled = ans?.option === b.option || ans?.extraOption === b.option;
      drawBubble(b.x, b.y, layout.bubbleRadius, filled);
    }
    for (const b of q.confidences) {
      drawBubble(b.x, b.y, layout.bubbleRadius, ans?.confidence === b.confidence);
    }
  });

  return { width, height, data };
}

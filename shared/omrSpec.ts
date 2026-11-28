// Optik Form (OMR) kompakt kanonik koordinat sistemi (~%30 dikey sıkıştırma).
// Hem A4 kâğıdındaki SVG bileşeni hem de tarayıcı OMR çözücüsü birebir aynı koordinatları kullanır.
import { OPTION_LABELS, type Confidence, type OptionLabel } from './types.js';

export const OMR_WIDTH = 720;
export const OMR_HEIGHT = 152;
export const FIDUCIAL_SIZE = 15;
export const BUBBLE_RADIUS = 6.8;

export interface Point {
  x: number;
  y: number;
}

export interface BubbleSpec {
  id: string;
  x: number;
  y: number;
  label: string;
}

/** 4 köşe hizalama karesinin (fiducial) merkez koordinatları */
export const FIDUCIALS: Record<'tl' | 'tr' | 'bl' | 'br', Point> = {
  tl: { x: 16, y: 16 },
  tr: { x: OMR_WIDTH - 16, y: 16 },
  bl: { x: 16, y: OMR_HEIGHT - 16 },
  br: { x: OMR_WIDTH - 16, y: OMR_HEIGHT - 16 },
};

export interface QuestionBubbleRow {
  questionIndex: number; // 0-tabanlı (0..5)
  labelX: number;
  y: number;
  dividerX: number;
  options: (BubbleSpec & { option: OptionLabel })[];
  confidences: (BubbleSpec & { confidence: Confidence })[];
}

export interface OmrLayout {
  width: number;
  height: number;
  bubbleRadius: number;
  fiducialSize: number;
  fiducials: typeof FIDUCIALS;
  tens: (BubbleSpec & { digit: number })[];
  ones: (BubbleSpec & { digit: number })[];
  questions: QuestionBubbleRow[];
}

/** Verilen soru sayısı (en fazla 6) için kompakt optik form yerleşimini üretir. */
export function buildOmrLayout(itemCount: number): OmrLayout {
  const count = Math.max(1, Math.min(6, itemCount));

  // Sol blok: Yoklama No (01–60) — Onlar ve Birler başlıkları satır başında (yatay hizalı)
  const tens: (BubbleSpec & { digit: number })[] = Array.from({ length: 6 }, (_, d) => ({
    id: `tens-${d}`,
    x: 84 + d * 24,
    y: 54,
    label: String(d),
    digit: d,
  }));

  const ones: (BubbleSpec & { digit: number })[] = Array.from({ length: 10 }, (_, d) => ({
    id: `ones-${d}`,
    x: 84 + (d % 5) * 24,
    y: d < 5 ? 86 : 116,
    label: String(d),
    digit: d,
  }));

  // Sağ blok: Sorular (2 sütun × 3 satır, kompakt aralık)
  const rowYs = [54, 86, 118];
  const colX0s = [250, 474];
  const questions: QuestionBubbleRow[] = Array.from({ length: count }, (_, idx) => {
    const col = idx < 3 ? 0 : 1;
    const row = idx % 3;
    const x0 = colX0s[col];
    const y = rowYs[row];
    return {
      questionIndex: idx,
      labelX: x0,
      y,
      dividerX: x0 + 102,
      options: OPTION_LABELS.map((opt, i) => ({
        id: `q${idx + 1}-opt-${opt}`,
        x: x0 + 24 + i * 21,
        y,
        label: opt,
        option: opt,
      })),
      confidences: ([1, 2, 3] as Confidence[]).map((c, i) => ({
        id: `q${idx + 1}-conf-${c}`,
        x: x0 + 118 + i * 21,
        y,
        label: String(c),
        confidence: c,
      })),
    };
  });

  return {
    width: OMR_WIDTH,
    height: OMR_HEIGHT,
    bubbleRadius: BUBBLE_RADIUS,
    fiducialSize: FIDUCIAL_SIZE,
    fiducials: FIDUCIALS,
    tens,
    ones,
    questions,
  };
}

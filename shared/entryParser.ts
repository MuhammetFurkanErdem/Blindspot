// Klavye ile hızlı veri girişi için saf ayrıştırıcı ve yardımcılar.
// Kod biçimi: <ŞIK><GÜVEN>  →  "A3" = A şıkkı, Eminim | "b1" = B şıkkı, Emin değilim
import type { Confidence, OptionLabel, ResponseRecord } from './types.js';

export type CellParse =
  | { kind: 'empty' }
  | { kind: 'partial'; option: OptionLabel } // yalnızca şık yazıldı, güven bekleniyor
  | { kind: 'ok'; option: OptionLabel; confidence: Confidence }
  | { kind: 'error'; message: string };

const LETTERS = 'ABCD';

/** Türkçe klavye uyumlu büyük harfe çevirir ve boşlukları atar. */
const normalize = (raw: string) => raw.replace(/\s+/g, '').toLocaleUpperCase('tr-TR').replace('İ', 'I');

export function parseCell(raw: string): CellParse {
  const s = normalize(raw ?? '');
  if (s === '' || s === '-' || s === '.') return { kind: 'empty' };
  if (s.length === 1 && LETTERS.includes(s)) return { kind: 'partial', option: s as OptionLabel };
  let letter: string | undefined;
  let digit: string | undefined;
  const fwd = /^([A-Z])([0-9])$/.exec(s);
  const rev = /^([0-9])([A-Z])$/.exec(s);
  if (fwd) [letter, digit] = [fwd[1], fwd[2]];
  else if (rev) [letter, digit] = [rev[2], rev[1]];
  if (!letter || !digit) return { kind: 'error', message: 'Biçim: şık + güven (ör. A3)' };
  if (!LETTERS.includes(letter)) return { kind: 'error', message: `"${letter}" geçersiz şık (A–D)` };
  const c = Number(digit);
  if (c < 1 || c > 3) return { kind: 'error', message: `"${digit}" geçersiz güven (1–3)` };
  return { kind: 'ok', option: letter as OptionLabel, confidence: c as Confidence };
}

export const formatCell = (option: OptionLabel, confidence: Confidence) => `${option}${confidence}`;

/** Bir satırın tamamını ayrıştırır: "A3 B1 C2", "A3,B1,C2" veya bitişik "A3B1C2". */
export function parseRow(raw: string): CellParse[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const tokens = /[\s,;\t]/.test(trimmed) ? trimmed.split(/[\s,;\t]+/).filter(Boolean) : trimmed.match(/.{1,2}/g) ?? [];
  return tokens.map(parseCell);
}

/** Bir hücreye yapıştırılan metin birden fazla kod içeriyor mu? */
export const isMultiPaste = (raw: string) => parseRow(raw).length > 1;

export type NavKey = 'next' | 'prev' | 'up' | 'down' | 'left' | 'right';

/**
 * Izgara gezinmesi. 'next' satır sonunda bir alt satırın başına geçer (Enter / Tab / otomatik ilerleme).
 * Sınırların dışına çıkmaz.
 */
export function moveCell(row: number, col: number, rows: number, cols: number, key: NavKey): [number, number] {
  const clamp = (v: number, max: number) => Math.max(0, Math.min(max - 1, v));
  switch (key) {
    case 'next':
      if (col < cols - 1) return [row, col + 1];
      return row < rows - 1 ? [row + 1, 0] : [row, col];
    case 'prev':
      if (col > 0) return [row, col - 1];
      return row > 0 ? [row - 1, cols - 1] : [row, col];
    case 'up':
      return [clamp(row - 1, rows), col];
    case 'down':
      return [clamp(row + 1, rows), col];
    case 'left':
      return [row, clamp(col - 1, cols)];
    case 'right':
      return [row, clamp(col + 1, cols)];
  }
}

export interface GridSummary {
  filled: number;
  errors: number;
  partial: number;
  empty: number;
  completeStudents: number;
  /** Hata içeren hücre koordinatları: [satır, sütun] */
  errorCells: [number, number][];
}

/** grid[satır=öğrenci][sütun=soru] ham metinleri için doğrulama özeti. */
export function summarizeGrid(grid: string[][]): GridSummary {
  const s: GridSummary = { filled: 0, errors: 0, partial: 0, empty: 0, completeStudents: 0, errorCells: [] };
  grid.forEach((row, r) => {
    let complete = row.length > 0;
    row.forEach((cell, c) => {
      const p = parseCell(cell);
      if (p.kind === 'ok') s.filled++;
      else {
        complete = false;
        if (p.kind === 'error') {
          s.errors++;
          s.errorCells.push([r, c]);
        } else if (p.kind === 'partial') {
          s.partial++;
          s.errorCells.push([r, c]); // eksik güven kaydedilemez
        } else s.empty++;
      }
    });
    if (complete) s.completeStudents++;
  });
  return s;
}

/** Izgarayı API'ye gönderilecek yanıtlara çevirir. Boş hücreler option:null (silme) olarak gider. */
export function gridToResponses(
  grid: string[][],
  itemIds: string[]
): { responses: { studentNo: number; itemId: string; option: OptionLabel | null; confidence: Confidence | null }[]; invalid: number } {
  const responses: { studentNo: number; itemId: string; option: OptionLabel | null; confidence: Confidence | null }[] = [];
  let invalid = 0;
  grid.forEach((row, r) =>
    row.forEach((cell, c) => {
      const p = parseCell(cell);
      if (p.kind === 'ok') responses.push({ studentNo: r + 1, itemId: itemIds[c], option: p.option, confidence: p.confidence });
      else if (p.kind === 'empty') responses.push({ studentNo: r + 1, itemId: itemIds[c], option: null, confidence: null });
      else invalid++;
    })
  );
  return { responses, invalid };
}

/** Kayıtlı yanıtlardan ham metin ızgarası üretir. */
export function responsesToGrid(responses: ResponseRecord[], studentCount: number, itemIds: string[]): string[][] {
  const grid = Array.from({ length: studentCount }, () => itemIds.map(() => ''));
  const col = new Map(itemIds.map((id, i) => [id, i]));
  for (const r of responses) {
    const c = col.get(r.itemId);
    if (c !== undefined && r.studentNo >= 1 && r.studentNo <= studentCount) grid[r.studentNo - 1][c] = formatCell(r.option, r.confidence);
  }
  return grid;
}

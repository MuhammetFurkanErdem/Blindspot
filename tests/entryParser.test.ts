import { describe, it, expect } from 'vitest';
import {
  formatCell,
  gridToResponses,
  isMultiPaste,
  moveCell,
  parseCell,
  parseRow,
  responsesToGrid,
  summarizeGrid,
} from '../shared/entryParser.js';

describe('parseCell — klavye kısayolu ayrıştırıcı', () => {
  it('geçerli kodları büyük/küçük harf ve boşlukla tanır', () => {
    expect(parseCell('A3')).toEqual({ kind: 'ok', option: 'A', confidence: 3 });
    expect(parseCell('b1')).toEqual({ kind: 'ok', option: 'B', confidence: 1 });
    expect(parseCell(' c 2 ')).toEqual({ kind: 'ok', option: 'C', confidence: 2 });
    expect(parseCell('3d')).toEqual({ kind: 'ok', option: 'D', confidence: 3 });
  });

  it('boş ve tire/nokta girişlerini empty döndürür', () => {
    expect(parseCell('')).toEqual({ kind: 'empty' });
    expect(parseCell('   ')).toEqual({ kind: 'empty' });
    expect(parseCell('-')).toEqual({ kind: 'empty' });
    expect(parseCell('.')).toEqual({ kind: 'empty' });
  });

  it('tek geçerli harfi partial (güven bekleniyor) döndürür', () => {
    expect(parseCell('a')).toEqual({ kind: 'partial', option: 'A' });
    expect(parseCell('D')).toEqual({ kind: 'partial', option: 'D' });
  });

  it('geçersiz şık, geçersiz güven ve bozuk biçimi reddeder', () => {
    expect(parseCell('E3').kind).toBe('error');
    expect(parseCell('A4').kind).toBe('error');
    expect(parseCell('A0').kind).toBe('error');
    expect(parseCell('AB').kind).toBe('error');
    expect(parseCell('123').kind).toBe('error');
    expect(parseCell('Z').kind).toBe('error');
  });

  it('formatCell çıktıyı standartlaştırır', () => {
    expect(formatCell('B', 2)).toBe('B2');
  });
});

describe('parseRow & isMultiPaste', () => {
  it('boşluk, virgül, sekme veya bitişik satırı ayrıştırır', () => {
    expect(parseRow('A3 B1 C2')).toEqual([
      { kind: 'ok', option: 'A', confidence: 3 },
      { kind: 'ok', option: 'B', confidence: 1 },
      { kind: 'ok', option: 'C', confidence: 2 },
    ]);
    expect(parseRow('A3,B1;C2')).toHaveLength(3);
    expect(parseRow('A3B1C2')).toEqual([
      { kind: 'ok', option: 'A', confidence: 3 },
      { kind: 'ok', option: 'B', confidence: 1 },
      { kind: 'ok', option: 'C', confidence: 2 },
    ]);
    expect(parseRow('')).toEqual([]);
  });

  it('tek kodda isMultiPaste false, çoklu kodda true döner', () => {
    expect(isMultiPaste('A3')).toBe(false);
    expect(isMultiPaste('A3 B1')).toBe(true);
    expect(isMultiPaste('A3B1')).toBe(true);
  });
});

describe('moveCell — ızgara gezinmesi', () => {
  it('next satır sonunda alt satır başına sarar, son hücrede kalır', () => {
    expect(moveCell(0, 0, 3, 2, 'next')).toEqual([0, 1]);
    expect(moveCell(0, 1, 3, 2, 'next')).toEqual([1, 0]);
    expect(moveCell(2, 1, 3, 2, 'next')).toEqual([2, 1]);
  });

  it('prev satır başında üst satır sonuna sarar, ilk hücrede kalır', () => {
    expect(moveCell(1, 0, 3, 2, 'prev')).toEqual([0, 1]);
    expect(moveCell(0, 0, 3, 2, 'prev')).toEqual([0, 0]);
  });

  it('ok tuşları sınır içinde hareket eder', () => {
    expect(moveCell(0, 0, 3, 2, 'up')).toEqual([0, 0]);
    expect(moveCell(0, 0, 3, 2, 'down')).toEqual([1, 0]);
    expect(moveCell(0, 0, 3, 2, 'left')).toEqual([0, 0]);
    expect(moveCell(0, 0, 3, 2, 'right')).toEqual([0, 1]);
  });
});

describe('summarizeGrid, gridToResponses & responsesToGrid', () => {
  it('dolu, boş, kısmi ve hatalı hücreleri doğru özetler', () => {
    const grid = [
      ['A3', 'B2'],
      ['C', 'E9'],
      ['', 'D1'],
    ];
    const s = summarizeGrid(grid);
    expect(s).toEqual({
      filled: 3,
      errors: 1,
      partial: 1,
      empty: 1,
      completeStudents: 1,
      errorCells: [
        [1, 0],
        [1, 1],
      ],
    });
  });

  it('grid ↔ responses dönüşümü kayıpsızdır', () => {
    const itemIds = ['D1', 'D2'];
    const grid = [
      ['A3', ''],
      ['b1', 'D2'],
    ];
    const { responses, invalid } = gridToResponses(grid, itemIds);
    expect(invalid).toBe(0);
    expect(responses).toEqual([
      { studentNo: 1, itemId: 'D1', option: 'A', confidence: 3 },
      { studentNo: 1, itemId: 'D2', option: null, confidence: null },
      { studentNo: 2, itemId: 'D1', option: 'B', confidence: 1 },
      { studentNo: 2, itemId: 'D2', option: 'D', confidence: 2 },
    ]);
    const onlyFilled = responses
      .filter((r) => r.option !== null)
      .map((r) => ({ studentNo: r.studentNo, itemId: r.itemId, option: r.option!, confidence: r.confidence! }));
    expect(responsesToGrid(onlyFilled, 2, itemIds)).toEqual([
      ['A3', ''],
      ['B1', 'D2'],
    ]);
  });
});

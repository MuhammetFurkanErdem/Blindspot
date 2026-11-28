// Ortak tipler — sunucu, istemci ve testler tarafından paylaşılır.

export type OptionLabel = 'A' | 'B' | 'C' | 'D';
export const OPTION_LABELS: readonly OptionLabel[] = ['A', 'B', 'C', 'D'] as const;

/** 1 = Emin değilim, 2 = Kısmen eminim, 3 = Eminim */
export type Confidence = 1 | 2 | 3;
export const CONFIDENCE_LABELS: Record<Confidence, string> = {
  1: 'Emin değilim',
  2: 'Kısmen eminim',
  3: 'Eminim',
};

export type ItemKind = 'diagnostic' | 'transfer';

export interface Objective {
  id: string;
  code: string;
  grade: number;
  subject: string;
  title: string;
  description: string;
}

export interface Misconception {
  id: string;
  objectiveId: string;
  title: string;
  description: string;
  /** Türkiye Yüzyılı Maarif Modeli Alan Becerisi etiketi (opsiyonel) */
  skillTag?: string | null;
  interventionTitle: string;
  interventionMinutes: number;
  interventionSteps: string[];
}

export interface Option {
  label: OptionLabel;
  text: string;
  isCorrect: boolean;
  misconceptionId: string | null;
}

export interface Item {
  id: string;
  objectiveId: string;
  kind: ItemKind;
  position: number;
  context: string;
  stem: string;
  figureSvg: string | null;
  targetMisconceptionId: string | null;
  options: Option[];
}

export interface Ticket {
  id: number;
  objectiveId: string;
  classLabel: string;
  studentCount: number;
  createdAt: string;
}

export interface ResponseRecord {
  studentNo: number;
  itemId: string;
  option: OptionLabel;
  confidence: Confidence;
}

export type ResponseState = 'CORRECT_SURE' | 'CORRECT_UNSURE' | 'WRONG_SURE' | 'WRONG_UNSURE';

export const STATE_LABELS: Record<ResponseState, string> = {
  CORRECT_SURE: 'Doğru + Emin',
  CORRECT_UNSURE: 'Doğru + Emin Değil',
  WRONG_SURE: 'Yanlış + Emin (Kör Nokta)',
  WRONG_UNSURE: 'Yanlış + Emin Değil',
};

export type MatrixCellState = ResponseState | 'OTHER' | 'EMPTY';

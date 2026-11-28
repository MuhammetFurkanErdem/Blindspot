// Sunucu tarafı giriş doğrulama — saf fonksiyonlar.
import { OPTION_LABELS, type Confidence, type OptionLabel } from '../shared/types.js';
import type { ResponseUpsert } from './repo.js';

export interface FieldError {
  field: string;
  message: string;
}
export type Result<T> = { ok: true; value: T } | { ok: false; errors: FieldError[] };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

export const MAX_STUDENTS = 60;

export function validateTicketInput(
  body: unknown,
  objectiveExists: (id: string) => boolean
): Result<{ objectiveId: string; classLabel: string; studentCount: number }> {
  const errors: FieldError[] = [];
  if (!isObj(body)) return { ok: false, errors: [{ field: 'body', message: 'Gövde bir nesne olmalı.' }] };
  const objectiveId = typeof body.objectiveId === 'string' ? body.objectiveId : '';
  if (!objectiveId) errors.push({ field: 'objectiveId', message: 'Kazanım seçilmeli.' });
  else if (!objectiveExists(objectiveId)) errors.push({ field: 'objectiveId', message: 'Kazanım bulunamadı.' });

  const classLabel = typeof body.classLabel === 'string' ? body.classLabel.trim() : '';
  if (!classLabel) errors.push({ field: 'classLabel', message: 'Sınıf/şube adı boş olamaz.' });
  else if (classLabel.length > 40) errors.push({ field: 'classLabel', message: 'Sınıf adı en fazla 40 karakter olabilir.' });

  const studentCount = body.studentCount === undefined ? 30 : body.studentCount;
  if (!Number.isInteger(studentCount) || (studentCount as number) < 1 || (studentCount as number) > MAX_STUDENTS) {
    errors.push({ field: 'studentCount', message: `Öğrenci sayısı 1–${MAX_STUDENTS} arasında bir tam sayı olmalı.` });
  }
  return errors.length
    ? { ok: false, errors }
    : { ok: true, value: { objectiveId, classLabel, studentCount: studentCount as number } };
}

export function validateResponseBatch(
  body: unknown,
  ctx: { studentCount: number; itemIds: string[] }
): Result<{ responses: ResponseUpsert[]; replace: boolean }> {
  if (!isObj(body) || !Array.isArray(body.responses)) {
    return { ok: false, errors: [{ field: 'responses', message: '"responses" bir dizi olmalı.' }] };
  }
  const max = ctx.studentCount * ctx.itemIds.length;
  if (body.responses.length > max) {
    return { ok: false, errors: [{ field: 'responses', message: `En fazla ${max} yanıt gönderilebilir.` }] };
  }
  const itemSet = new Set(ctx.itemIds);
  const errors: FieldError[] = [];
  const out: ResponseUpsert[] = [];
  const seen = new Set<string>();

  body.responses.forEach((raw: unknown, i: number) => {
    const f = (name: string) => `responses[${i}].${name}`;
    if (!isObj(raw)) {
      errors.push({ field: `responses[${i}]`, message: 'Yanıt bir nesne olmalı.' });
      return;
    }
    const { studentNo, itemId, option, confidence } = raw;
    let valid = true;
    if (!Number.isInteger(studentNo) || (studentNo as number) < 1 || (studentNo as number) > ctx.studentCount) {
      errors.push({ field: f('studentNo'), message: `Yoklama no 1–${ctx.studentCount} arasında olmalı.` });
      valid = false;
    }
    if (typeof itemId !== 'string' || !itemSet.has(itemId)) {
      errors.push({ field: f('itemId'), message: 'Soru bu bilete ait değil.' });
      valid = false;
    }
    if (option !== null && !OPTION_LABELS.includes(option as OptionLabel)) {
      errors.push({ field: f('option'), message: 'Şık A, B, C veya D olmalı.' });
      valid = false;
    }
    if (option !== null && ![1, 2, 3].includes(confidence as number)) {
      errors.push({ field: f('confidence'), message: 'Güven 1, 2 veya 3 olmalı.' });
      valid = false;
    }
    const key = `${studentNo}|${itemId}`;
    if (valid && seen.has(key)) {
      errors.push({ field: `responses[${i}]`, message: 'Aynı öğrenci/soru iki kez gönderildi.' });
      valid = false;
    }
    if (valid) {
      seen.add(key);
      out.push({
        studentNo: studentNo as number,
        itemId: itemId as string,
        option: option as OptionLabel | null,
        confidence: option === null ? null : (confidence as Confidence),
      });
    }
  });

  return errors.length ? { ok: false, errors } : { ok: true, value: { responses: out, replace: body.replace === true } };
}

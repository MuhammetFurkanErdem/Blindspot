import express, { type NextFunction, type Request, type Response } from 'express';
import type { DB } from './db.js';
import * as repo from './repo.js';
import type { OptionLabel } from '../shared/types.js';
import { analyze, selectRetest } from '../shared/analysis.js';
import { validateResponseBatch, validateTicketInput } from './validation.js';
import { buildDemoResponses } from './seed/demoClass.js';
import { suggest as defaultSuggest, type SuggestFn } from './ai.js';
import { indexDocument } from './rag.js';
import { scanSheetWithAi as defaultScanSheet, type ScanSheetFn } from './sheetScanner.js';
import {
  computeObjectiveCacheKey,
  extractTextFromUpload,
  generateObjectiveDraft as defaultGenerateObjective,
  validateObjectiveDraft,
  type GenerateObjectiveFn,
  type GenerateObjectiveResult,
} from './objectiveGenerator.js';

export interface AppDeps {
  db: DB;
  now?: () => Date;
  suggest?: SuggestFn;
  generateObjective?: GenerateObjectiveFn;
  scanSheet?: ScanSheetFn;
}

class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const RETEST_DELAY_DAYS = 2;

export function createApp({
  db,
  now = () => new Date(),
  suggest = defaultSuggest,
  generateObjective = defaultGenerateObjective,
  scanSheet = defaultScanSheet,
}: AppDeps) {
  const app = express();
  app.use(express.json({ limit: '25mb' }));
  const api = express.Router();

  const parseId = (raw: string) => {
    const id = Number(raw);
    if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'Geçersiz bilet numarası.');
    return id;
  };
  const loadTicket = (raw: string) => {
    const t = repo.getTicket(db, parseId(raw));
    if (!t) throw new HttpError(404, 'Bilet bulunamadı.');
    return t;
  };
  const ticketContext = (raw: string) => {
    const ticket = loadTicket(raw);
    return {
      ticket,
      objective: repo.getObjective(db, ticket.objectiveId)!,
      items: repo.getItems(db, ticket.objectiveId, 'diagnostic'),
      misconceptions: repo.getMisconceptions(db, ticket.objectiveId),
    };
  };

  api.get('/health', (_req, res) =>
    res.json({ ok: true, status: 'ok', timestamp: now().toISOString() })
  );

  // ——— Kazanımlar ———
  api.get('/objectives', (_req, res) => res.json(repo.listObjectives(db)));

  api.get('/objectives/:id', (req, res) => {
    const o = repo.getObjective(db, req.params.id);
    if (!o) throw new HttpError(404, 'Kazanım bulunamadı.');
    res.json({ ...o, misconceptions: repo.getMisconceptions(db, o.id), items: repo.getItems(db, o.id) });
  });

  api.delete('/objectives/:id', (req, res) => {
    const id = req.params.id;
    const { deleted, deletedTickets } = repo.deleteObjective(db, id);
    if (!deleted) throw new HttpError(404, 'Kazanım bulunamadı.');
    res.json({ ok: true, deletedId: id, deletedTickets });
  });

  api.get('/objectives/:id/demo-class', (req, res) => {
    const o = repo.getObjective(db, req.params.id);
    if (!o) throw new HttpError(404, 'Kazanım bulunamadı.');
    const items = repo.getItems(db, o.id, 'diagnostic');
    res.json({ studentCount: 30, responses: buildDemoResponses(items) });
  });

  const VALID_OPTION_LABELS = new Set<OptionLabel>(['A', 'B', 'C', 'D']);

  api.put('/objectives/:objectiveId/answer-key', (req, res) => {
    const objectiveId = req.params.objectiveId;
    if (!repo.getObjective(db, objectiveId)) throw new HttpError(404, 'Kazanım bulunamadı.');

    const rawUpdates = req.body?.updates;
    if (!Array.isArray(rawUpdates) || rawUpdates.length === 0) {
      throw new HttpError(400, 'Güncellenecek en az bir soru (updates) gönderilmelidir.');
    }

    const parsed: repo.AnswerKeyUpdate[] = [];
    const errors: { field: string; message: string }[] = [];
    rawUpdates.forEach((entry: unknown, idx: number) => {
      const row = (entry ?? {}) as Record<string, unknown>;
      const rawId = row.itemId ?? row.item_id;
      const itemId =
        typeof rawId === 'string'
          ? rawId.trim()
          : typeof rawId === 'number' && Number.isFinite(rawId)
            ? String(rawId)
            : '';
      const rawLabel = row.correctOptionLabel ?? row.correct_option_label;
      const label = typeof rawLabel === 'string' ? rawLabel.trim() : '';

      if (!itemId) {
        errors.push({ field: `updates[${idx}].itemId`, message: 'Soru kimliği (itemId) zorunludur.' });
      }
      if (!VALID_OPTION_LABELS.has(label as OptionLabel)) {
        errors.push({
          field: `updates[${idx}].correctOptionLabel`,
          message: 'Doğru şık A, B, C veya D olmalıdır.',
        });
      }
      if (itemId && VALID_OPTION_LABELS.has(label as OptionLabel)) {
        parsed.push({ itemId, correctOptionLabel: label as OptionLabel });
      }
    });

    if (errors.length) throw new HttpError(400, 'Cevap anahtarı güncelleme girdisi geçersiz.', errors);

    try {
      const result = repo.updateAnswerKeys(db, objectiveId, parsed);
      res.json({ ok: true, objectiveId, updatedCount: result.updatedCount, items: result.items });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'ITEM_NOT_FOUND') {
        throw new HttpError(404, err instanceof Error ? err.message : 'Soru bulunamadı.');
      }
      if (code === 'OPTION_NOT_FOUND') {
        throw new HttpError(400, err instanceof Error ? err.message : 'Geçersiz şık.');
      }
      throw err;
    }
  });

  api.patch('/items/:itemId/answer-key', (req, res) => {
    const itemId = req.params.itemId;
    const objectiveId = repo.getItemObjectiveId(db, itemId);
    if (!objectiveId) throw new HttpError(404, 'Soru bulunamadı.');

    const rawLabel = req.body?.correctOptionLabel ?? req.body?.correct_option_label;
    const label = typeof rawLabel === 'string' ? rawLabel.trim() : '';
    if (!VALID_OPTION_LABELS.has(label as OptionLabel)) {
      throw new HttpError(400, 'Doğru şık A, B, C veya D olmalıdır.');
    }

    const result = repo.updateAnswerKeys(db, objectiveId, [{ itemId, correctOptionLabel: label as OptionLabel }]);
    res.json({
      ok: true,
      objectiveId,
      itemId,
      correctOptionLabel: label as OptionLabel,
      item: result.items.find((i) => i.id === itemId) ?? null,
    });
  });

  // ——— Biletler ———
  api.get('/tickets', (_req, res) => res.json(repo.listTickets(db)));

  api.post('/tickets', (req, res) => {
    const v = validateTicketInput(req.body, (id) => !!repo.getObjective(db, id));
    if (!v.ok) throw new HttpError(400, 'Bilet bilgileri geçersiz.', v.errors);
    const t = repo.createTicket(db, v.value.objectiveId, v.value.classLabel, v.value.studentCount, now());
    res.status(201).json(t);
  });

  api.get('/tickets/:id', (req, res) => {
    const ctx = ticketContext(req.params.id);
    res.json({ ...ctx, responses: repo.getResponses(db, ctx.ticket.id) });
  });

  api.delete('/tickets/:id', (req, res) => {
    const id = parseId(req.params.id);
    const deleted = repo.deleteTicket(db, id);
    if (!deleted) throw new HttpError(404, 'Bilet bulunamadı.');
    res.json({ ok: true, deletedId: id });
  });

  api.post('/tickets/:id/responses', (req, res) => {
    const { ticket, items } = ticketContext(req.params.id);
    const v = validateResponseBatch(req.body, { studentCount: ticket.studentCount, itemIds: items.map((i) => i.id) });
    if (!v.ok) throw new HttpError(400, 'Yanıtlar geçersiz.', v.errors);
    const result = repo.upsertResponses(db, ticket.id, v.value.responses, v.value.replace);
    res.json({ ...result, total: repo.getResponses(db, ticket.id).length });
  });

  api.get('/tickets/:id/analytics', (req, res) => {
    const { ticket, objective, items, misconceptions } = ticketContext(req.params.id);
    const report = analyze({ items, misconceptions, responses: repo.getResponses(db, ticket.id) });
    res.json({ ticket, objective, ...report });
  });

  api.get('/tickets/:id/retest', (req, res) => {
    const { ticket, objective, items, misconceptions } = ticketContext(req.params.id);
    const report = analyze({ items, misconceptions, responses: repo.getResponses(db, ticket.id) });
    const transfer = repo.getItems(db, ticket.objectiveId, 'transfer');
    const sel = selectRetest(report.misconceptions, transfer, 3);
    const created = now();
    const scheduled = new Date(created.getTime() + RETEST_DELAY_DAYS * DAY_MS);
    repo.upsertRetest(db, ticket.id, sel.itemIds, sel.targetMisconceptionIds, created.toISOString(), scheduled.toISOString());
    const byId = new Map(transfer.map((i) => [i.id, i]));
    res.json({
      ticket,
      objective,
      ...repo.getRetest(db, ticket.id)!,
      reason: sel.reason,
      items: sel.itemIds.map((id) => byId.get(id)!),
      targetMisconceptions: sel.targetMisconceptionIds.map((id) => misconceptions.find((m) => m.id === id)!),
    });
  });

  // ——— Opsiyonel AI taslak ———
  api.post('/ai/extract-text', async (req, res, next) => {
    try {
      const { filename, contentBase64 } = req.body ?? {};
      if (typeof filename !== 'string' || !filename.trim() || typeof contentBase64 !== 'string' || !contentBase64) {
        throw new HttpError(400, 'filename ve contentBase64 alanları zorunludur.');
      }
      let text: string;
      try {
        text = extractTextFromUpload(filename, contentBase64);
      } catch (e) {
        throw new HttpError(400, e instanceof Error ? e.message : 'Dosya metni çıkarılamadı.');
      }
      let indexedChunks = 0;
      try {
        indexedChunks = await indexDocument(db, {
          sourceName: filename.trim(),
          category: 'uploaded_doc',
          text,
          replaceExisting: true,
        });
      } catch {
        // İndeksleme hatası metin çıkarımını bloklamaz
      }
      res.json({ text, chars: text.length, indexedChunks });
    } catch (e) {
      next(e);
    }
  });

  api.post('/ai/generate-objective', async (req, res, next) => {
    try {
      const b = req.body ?? {};
      const subject = typeof b.subject === 'string' ? b.subject.trim() : '';
      const grade = Number(b.grade);
      const code = typeof b.code === 'string' ? b.code.trim() : undefined;
      const objectiveText = typeof (b.objective_text ?? b.objectiveText) === 'string'
        ? String(b.objective_text ?? b.objectiveText).trim()
        : '';
      const pdfBase64 = typeof (b.pdf_base64 ?? b.pdfBase64) === 'string'
        ? String(b.pdf_base64 ?? b.pdfBase64).trim()
        : undefined;
      const pdfFilename = typeof (b.pdf_filename ?? b.pdfFilename) === 'string'
        ? String(b.pdf_filename ?? b.pdfFilename).trim()
        : undefined;
      const attachmentBase64 = typeof (b.attachment_base64 ?? b.attachmentBase64) === 'string'
        ? String(b.attachment_base64 ?? b.attachmentBase64).trim()
        : undefined;
      const attachmentMimeType = typeof (b.attachment_mime_type ?? b.attachmentMimeType) === 'string'
        ? String(b.attachment_mime_type ?? b.attachmentMimeType).trim()
        : undefined;
      const attachmentFilename = typeof (b.attachment_filename ?? b.attachmentFilename) === 'string'
        ? String(b.attachment_filename ?? b.attachmentFilename).trim()
        : undefined;
      const questionCount = b.question_count ?? b.questionCount;
      const retestCount = b.retest_count ?? b.retestCount;
      const rawMaarif = b.maarif_mode ?? b.maarifMode;
      const maarifMode = rawMaarif === undefined ? true : Boolean(rawMaarif);
      const forceRefresh = Boolean(b.force_refresh ?? b.forceRefresh ?? false);

      const errors: { field: string; message: string }[] = [];
      if (!subject) errors.push({ field: 'subject', message: 'Ders adı boş olamaz.' });
      if (!Number.isInteger(grade) || grade < 1 || grade > 12) {
        errors.push({ field: 'grade', message: 'Sınıf düzeyi 1–12 arası tam sayı olmalı.' });
      }
      if (!objectiveText && !pdfBase64 && !attachmentBase64) {
        errors.push({ field: 'objective_text', message: 'Kazanım metni yazın veya bir kaynak dosyası (PDF, fotoğraf, DOCX) ekleyin.' });
      }
      if (errors.length) throw new HttpError(400, 'Kazanım üretim bilgileri geçersiz.', errors);

      const genInput = {
        subject,
        grade,
        code,
        objectiveText,
        pdfBase64,
        pdfFilename,
        attachmentBase64,
        attachmentMimeType,
        attachmentFilename,
        questionCount: questionCount !== undefined ? Number(questionCount) : 6,
        retestCount: retestCount !== undefined ? Number(retestCount) : 3,
        maarifMode,
      };
      const cacheKey = computeObjectiveCacheKey(genInput);

      // 1. Önbellek kontrolü (force_refresh=false ise LLM'e gitmeden anında dön)
      if (!forceRefresh) {
        const cachedRaw = repo.getAiCache(db, cacheKey);
        if (cachedRaw) {
          try {
            const cached = JSON.parse(cachedRaw) as GenerateObjectiveResult;
            res.json({ ...cached, source: 'cache', cacheKey });
            return;
          } catch {
            // Bozuk önbellek kaydı varsa yoksay ve yeniden üret
          }
        }
      }

      // 1.5 Ham PDF eki varsa seçilebilir metnini RAG knowledge_chunks tablosuna indeksle
      const rawPdfBase64 =
        pdfBase64 ??
        (attachmentBase64 &&
        (attachmentMimeType === 'application/pdf' || (attachmentFilename ?? '').toLowerCase().endsWith('.pdf'))
          ? attachmentBase64
          : undefined);
      const rawPdfName = pdfFilename ?? attachmentFilename ?? 'yuklenen-belge.pdf';
      if (rawPdfBase64) {
        try {
          const pdfText = extractTextFromUpload(rawPdfName.toLowerCase().endsWith('.pdf') ? rawPdfName : `${rawPdfName}.pdf`, rawPdfBase64);
          if (pdfText) {
            await indexDocument(db, {
              sourceName: rawPdfName,
              category: 'uploaded_doc',
              text: pdfText,
              replaceExisting: true,
            });
          }
        } catch {
          // Taranmış görsel PDF olabilir — multimodal olarak modele gitmeye devam eder
        }
      }

      // 2. LLM çağrısı (SQLite RAG + search_curriculum_context JSON Tool destekli)
      const result = await generateObjective(genInput, { db });

      // 3. Yalnızca geçerli AI yanıtlarını önbelleğe yaz (fallback/hata asla cache'lenmez)
      if (result.source === 'ai') {
        repo.setAiCache(db, cacheKey, JSON.stringify(result));
      }

      res.json({ ...result, cacheKey });
    } catch (e) {
      next(e);
    }
  });

  api.post('/objectives/confirm', (req, res) => {
    const b = req.body ?? {};
    const draftPayload = b.draft ?? b;
    const v = validateObjectiveDraft(draftPayload);
    if (!v.ok) throw new HttpError(400, 'Onaylanacak taslak geçersiz.', v.errors);

    const saved = repo.saveConfirmedObjective(db, v.value);

    let ticket = null;
    if (typeof b.classLabel === 'string' && b.classLabel.trim()) {
      const sc = b.studentCount === undefined ? 30 : Number(b.studentCount);
      if (!Number.isInteger(sc) || sc < 1 || sc > 60) {
        throw new HttpError(400, 'Öğrenci sayısı 1–60 arası olmalı.');
      }
      ticket = repo.createTicket(db, saved.objectiveId, b.classLabel.trim(), sc, now());
    }

    res.status(201).json({ ...saved, ticket });
  });

  api.post('/ai/suggest', async (req, res, next) => {
    try {
      const { ticketId, misconceptionId, kind } = req.body ?? {};
      if (kind !== 'activity' && kind !== 'question') throw new HttpError(400, "kind 'activity' veya 'question' olmalı.");
      const { ticket, objective, misconceptions } = ticketContext(String(ticketId));
      const m = misconceptions.find((x) => x.id === misconceptionId);
      if (!m) throw new HttpError(404, 'Yanılgı bulunamadı.');
      const report = analyze({
        items: repo.getItems(db, ticket.objectiveId, 'diagnostic'),
        misconceptions,
        responses: repo.getResponses(db, ticket.id),
      });
      const stat = report.misconceptions.find((x) => x.id === m.id)!;
      res.json(await suggest({ kind, objective, misconception: m, stat }));
    } catch (e) {
      next(e);
    }
  });

  // ——— Anında Optik Kâğıt Tarama (Gemini Vision API, sıfır KVKK/disk kaydı) ———
  api.post('/ai/scan-sheet', async (req, res, next) => {
    try {
      const b = req.body ?? {};
      const imageBase64 = typeof (b.imageBase64 ?? b.image_base64) === 'string'
        ? String(b.imageBase64 ?? b.image_base64).trim()
        : '';
      const rawMime = typeof (b.mimeType ?? b.mime_type) === 'string'
        ? String(b.mimeType ?? b.mime_type).trim().toLowerCase()
        : 'image/jpeg';
      const itemCount = Number(b.itemCount ?? b.item_count ?? 6);
      const studentCount = Number(b.studentCount ?? b.student_count ?? 60);

      if (!imageBase64) throw new HttpError(400, 'Tarama için görsel verisi (imageBase64) zorunludur.');
      if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(rawMime)) {
        throw new HttpError(400, 'Yalnızca JPEG, PNG veya WEBP görselleri taranabilir.');
      }
      if (!Number.isInteger(itemCount) || itemCount < 1 || itemCount > 12) {
        throw new HttpError(400, 'Soru sayısı 1–12 arası tam sayı olmalı.');
      }
      if (!Number.isInteger(studentCount) || studentCount < 1 || studentCount > 99) {
        throw new HttpError(400, 'Öğrenci sayısı 1–99 arası tam sayı olmalı.');
      }

      const result = await scanSheet({
        imageBase64,
        mimeType: rawMime === 'image/jpg' ? 'image/jpeg' : rawMime,
        itemCount,
        studentCount,
      });

      if (result.source === 'error') {
        res.status(503).json({ error: result.error ?? 'AI tarama servisine ulaşılamadı.', ...result });
        return;
      }
      res.json(result);
    } catch (e) {
      next(e);
    }
  });

  api.use((_req, _res, next) => next(new HttpError(404, 'Uç nokta bulunamadı.')));

  app.use('/api', api);

  // Hata yakalayıcı — Türkçe, yapılandırılmış hata yanıtı
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message, details: err.details });
      return;
    }
    if (err instanceof SyntaxError && 'body' in (err as object)) {
      res.status(400).json({ error: 'Geçersiz JSON gövdesi.' });
      return;
    }
    const maybeErr = err as { type?: string; status?: number };
    if (maybeErr?.type === 'entity.too.large' || maybeErr?.status === 413) {
      res.status(413).json({ error: 'Yüklenen dosya boyutu çok büyük (en fazla 18 MB).' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Beklenmeyen sunucu hatası.' });
  });

  return app;
}

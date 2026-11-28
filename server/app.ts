import express, { type NextFunction, type Request, type Response } from 'express';
import type { DB } from './db.js';
import * as repo from './repo.js';
import { analyze, selectRetest } from '../shared/analysis.js';
import { validateResponseBatch, validateTicketInput } from './validation.js';
import { buildDemoResponses } from './seed/demoClass.js';
import { suggest as defaultSuggest, type SuggestFn } from './ai.js';

export interface AppDeps {
  db: DB;
  now?: () => Date;
  suggest?: SuggestFn;
}

class HttpError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const RETEST_DELAY_DAYS = 2;

export function createApp({ db, now = () => new Date(), suggest = defaultSuggest }: AppDeps) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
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

  api.get('/health', (_req, res) => res.json({ ok: true }));

  // ——— Kazanımlar ———
  api.get('/objectives', (_req, res) => res.json(repo.listObjectives(db)));

  api.get('/objectives/:id', (req, res) => {
    const o = repo.getObjective(db, req.params.id);
    if (!o) throw new HttpError(404, 'Kazanım bulunamadı.');
    res.json({ ...o, misconceptions: repo.getMisconceptions(db, o.id), items: repo.getItems(db, o.id) });
  });

  api.get('/objectives/:id/demo-class', (req, res) => {
    const o = repo.getObjective(db, req.params.id);
    if (!o) throw new HttpError(404, 'Kazanım bulunamadı.');
    const items = repo.getItems(db, o.id, 'diagnostic');
    res.json({ studentCount: 30, responses: buildDemoResponses(items) });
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
    console.error(err);
    res.status(500).json({ error: 'Beklenmeyen sunucu hatası.' });
  });

  return app;
}

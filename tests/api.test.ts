import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { openDb, type DB } from '../server/db.js';
import { seed } from '../server/seed/index.js';
import { createApp } from '../server/app.js';
import { OBJECTIVE } from '../server/seed/fractions.js';
import type { SuggestFn } from '../server/ai.js';

const FIXED_NOW = new Date('2026-11-28T09:00:00.000Z');

function setup(opts: { suggest?: SuggestFn } = {}) {
  const db: DB = openDb(':memory:');
  seed(db, { withDemoTicket: false });
  const app = createApp({ db, now: () => FIXED_NOW, ...opts });
  return { db, app };
}

async function newTicket(app: ReturnType<typeof setup>['app'], body: object = {}) {
  const res = await request(app)
    .post('/api/tickets')
    .send({ objectiveId: OBJECTIVE.id, classLabel: '6-B', studentCount: 30, ...body });
  expect(res.status).toBe(201);
  return res.body as { id: number; studentCount: number };
}

describe('API: kazanımlar', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => (ctx = setup()));

  it('GET /api/objectives listeyi sayılarla döner', async () => {
    const res = await request(ctx.app).get('/api/objectives');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ id: OBJECTIVE.id, diagnosticCount: 6, misconceptionCount: 4 });
    expect(res.body[0].transferCount).toBeGreaterThanOrEqual(3);
  });

  it('GET /api/objectives/:id detay döner, bilinmeyen için 404', async () => {
    const ok = await request(ctx.app).get(`/api/objectives/${OBJECTIVE.id}`);
    expect(ok.body.misconceptions).toHaveLength(4);
    expect(ok.body.items.length).toBeGreaterThanOrEqual(9);
    const nf = await request(ctx.app).get('/api/objectives/YOK');
    expect(nf.status).toBe(404);
    expect(nf.body.error).toMatch(/bulunamadı/);
  });

  it('GET demo-class 30 öğrenci × 6 yanıt döner', async () => {
    const res = await request(ctx.app).get(`/api/objectives/${OBJECTIVE.id}/demo-class`);
    expect(res.body.responses).toHaveLength(180);
  });
});

describe('API: biletler', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => (ctx = setup()));

  it('POST /api/tickets bilet oluşturur; GET ile tanılama soruları gelir', async () => {
    const t = await newTicket(ctx.app);
    const res = await request(ctx.app).get(`/api/tickets/${t.id}`);
    expect(res.status).toBe(200);
    expect(res.body.ticket).toMatchObject({ classLabel: '6-B', studentCount: 30, createdAt: FIXED_NOW.toISOString() });
    expect(res.body.items).toHaveLength(6);
    expect(res.body.items.every((i: { kind: string }) => i.kind === 'diagnostic')).toBe(true);
    expect(res.body.responses).toEqual([]);
    const list = await request(ctx.app).get('/api/tickets');
    expect(list.body[0]).toMatchObject({ id: t.id, enteredStudents: 0 });
  });

  it('öğrenci sayısı verilmezse 30 varsayılır', async () => {
    const res = await request(ctx.app).post('/api/tickets').send({ objectiveId: OBJECTIVE.id, classLabel: '6-C' });
    expect(res.status).toBe(201);
    expect(res.body.studentCount).toBe(30);
  });

  it('geçersiz bilet girdisini alan bazlı Türkçe hatalarla reddeder', async () => {
    const res = await request(ctx.app).post('/api/tickets').send({ objectiveId: 'YOK', classLabel: '  ', studentCount: 0 });
    expect(res.status).toBe(400);
    const fields = res.body.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(['objectiveId', 'classLabel', 'studentCount']);
  });

  it('bozuk JSON → 400; olmayan bilet → 404; geçersiz id → 400', async () => {
    const bad = await request(ctx.app).post('/api/tickets').set('Content-Type', 'application/json').send('{bozuk');
    expect(bad.status).toBe(400);
    expect((await request(ctx.app).get('/api/tickets/999')).status).toBe(404);
    expect((await request(ctx.app).get('/api/tickets/abc')).status).toBe(400);
    expect((await request(ctx.app).get('/api/yok')).status).toBe(404);
  });

  it('DELETE /api/tickets/:id quizi ve bağlı responses/retests kayıtlarını temizler', async () => {
    const t = await newTicket(ctx.app);
    await request(ctx.app)
      .post(`/api/tickets/${t.id}/responses`)
      .send({ responses: [{ studentNo: 1, itemId: 'D1', option: 'A', confidence: 3 }] });
    await request(ctx.app).get(`/api/tickets/${t.id}/retest`);

    const del = await request(ctx.app).delete(`/api/tickets/${t.id}`);
    expect(del.status).toBe(200);
    expect(del.body).toEqual({ ok: true, deletedId: t.id });
    expect((await request(ctx.app).get(`/api/tickets/${t.id}`)).status).toBe(404);

    const respCount = ctx.db.prepare('SELECT COUNT(*) AS n FROM responses WHERE ticket_id = ?').get(t.id) as { n: number };
    const retestCount = ctx.db.prepare('SELECT COUNT(*) AS n FROM retests WHERE ticket_id = ?').get(t.id) as { n: number };
    expect(Number(respCount.n)).toBe(0);
    expect(Number(retestCount.n)).toBe(0);

    // Olmayan id için 404
    expect((await request(ctx.app).delete('/api/tickets/999')).status).toBe(404);
  });
});

describe('API: yanıtlar', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => (ctx = setup()));

  it('upsert: ekler, günceller, null ile siler', async () => {
    const t = await newTicket(ctx.app);
    const url = `/api/tickets/${t.id}/responses`;
    let res = await request(ctx.app)
      .post(url)
      .send({ responses: [{ studentNo: 1, itemId: 'D1', option: 'A', confidence: 3 }, { studentNo: 1, itemId: 'D2', option: 'D', confidence: 2 }] });
    expect(res.body).toMatchObject({ saved: 2, deleted: 0, total: 2 });
    res = await request(ctx.app).post(url).send({ responses: [{ studentNo: 1, itemId: 'D1', option: 'B', confidence: 1 }] });
    expect(res.body.total).toBe(2);
    res = await request(ctx.app).post(url).send({ responses: [{ studentNo: 1, itemId: 'D2', option: null, confidence: null }] });
    expect(res.body).toMatchObject({ deleted: 1, total: 1 });
    const got = await request(ctx.app).get(`/api/tickets/${t.id}`);
    expect(got.body.responses).toEqual([{ studentNo: 1, itemId: 'D1', option: 'B', confidence: 1 }]);
  });

  it('replace=true eski yanıtları temizler', async () => {
    const t = await newTicket(ctx.app);
    const url = `/api/tickets/${t.id}/responses`;
    await request(ctx.app).post(url).send({ responses: [{ studentNo: 2, itemId: 'D1', option: 'A', confidence: 3 }] });
    const res = await request(ctx.app).post(url).send({ replace: true, responses: [{ studentNo: 3, itemId: 'D1', option: 'B', confidence: 3 }] });
    expect(res.body.total).toBe(1);
  });

  it('geçersiz yanıtları reddeder ve hiçbirini kaydetmez (atomik)', async () => {
    const t = await newTicket(ctx.app, { studentCount: 25 });
    const url = `/api/tickets/${t.id}/responses`;
    const res = await request(ctx.app)
      .post(url)
      .send({
        responses: [
          { studentNo: 1, itemId: 'D1', option: 'A', confidence: 3 },
          { studentNo: 26, itemId: 'D1', option: 'A', confidence: 3 }, // sınıf mevcudu dışı
          { studentNo: 2, itemId: 'T1', option: 'A', confidence: 3 }, // transfer sorusu bilete ait değil
          { studentNo: 3, itemId: 'D1', option: 'E', confidence: 3 },
          { studentNo: 4, itemId: 'D1', option: 'A', confidence: 5 },
          { studentNo: 1, itemId: 'D1', option: 'B', confidence: 1 }, // tekrar
        ],
      });
    expect(res.status).toBe(400);
    expect(res.body.details.map((d: { field: string }) => d.field)).toEqual([
      'responses[1].studentNo',
      'responses[2].itemId',
      'responses[3].option',
      'responses[4].confidence',
      'responses[5]',
    ]);
    const got = await request(ctx.app).get(`/api/tickets/${t.id}`);
    expect(got.body.responses).toEqual([]);
    expect((await request(ctx.app).post(url).send({})).status).toBe(400);
  });
});

describe('API: analiz ve tekrar kâğıdı (demo sınıfı akışı)', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => (ctx = setup()));

  async function demoTicket() {
    const t = await newTicket(ctx.app);
    const demo = await request(ctx.app).get(`/api/objectives/${OBJECTIVE.id}/demo-class`);
    const res = await request(ctx.app).post(`/api/tickets/${t.id}/responses`).send({ responses: demo.body.responses });
    expect(res.body.total).toBe(180);
    return t;
  }

  it('boş bilette analiz çökmez', async () => {
    const t = await newTicket(ctx.app);
    const res = await request(ctx.app).get(`/api/tickets/${t.id}/analytics`);
    expect(res.status).toBe(200);
    expect(res.body.dominantMisconception).toBeNull();
    expect(res.body.summary.studentCount).toBe(0);
  });

  it('GET analytics: tam rapor', async () => {
    const t = await demoTicket();
    const res = await request(ctx.app).get(`/api/tickets/${t.id}/analytics`);
    expect(res.status).toBe(200);
    expect(res.body.summary.studentCount).toBe(30);
    expect(res.body.dominantMisconception.id).toBe('M1');
    expect(res.body.dominantMisconception.interventionSteps.length).toBeGreaterThanOrEqual(3);
    expect(res.body.urgentGroup.length).toBeGreaterThan(0);
    expect(res.body.heatmap.cells).toHaveLength(30);
    expect(res.body.objective.id).toBe(OBJECTIVE.id);
  });

  it('GET retest: 3 transfer sorusu, +2 gün, kaydedilir ve idempotenttir', async () => {
    const t = await demoTicket();
    const r1 = await request(ctx.app).get(`/api/tickets/${t.id}/retest`);
    expect(r1.status).toBe(200);
    expect(r1.body.items).toHaveLength(3);
    expect(r1.body.items.every((i: { kind: string }) => i.kind === 'transfer')).toBe(true);
    expect(r1.body.reason).toBe('oncelik');
    expect(r1.body.targetMisconceptions[0].id).toBe('M1');
    expect(r1.body.scheduledFor).toBe('2026-11-30T09:00:00.000Z');
    const r2 = await request(ctx.app).get(`/api/tickets/${t.id}/retest`);
    expect(r2.body.itemIds).toEqual(r1.body.itemIds);
    const rows = ctx.db.prepare('SELECT COUNT(*) AS n FROM retests WHERE ticket_id = ?').get(t.id) as { n: number };
    expect(Number(rows.n)).toBe(1);
  });
});

describe('API: AI taslak uç noktası', () => {
  it('anahtar yokken fallback döner, geçersiz girdiyi reddeder', async () => {
    const prev = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const ctx = setup();
      const t = await newTicket(ctx.app);
      const ok = await request(ctx.app).post('/api/ai/suggest').send({ ticketId: t.id, misconceptionId: 'M2', kind: 'activity' });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ source: 'fallback', status: 'taslak', misconceptionId: 'M2' });
      expect(ok.body.draft.steps.length).toBeGreaterThanOrEqual(3);
      const badKind = await request(ctx.app).post('/api/ai/suggest').send({ ticketId: t.id, misconceptionId: 'M2', kind: 'x' });
      expect(badKind.status).toBe(400);
      const badMis = await request(ctx.app).post('/api/ai/suggest').send({ ticketId: t.id, misconceptionId: 'M9', kind: 'question' });
      expect(badMis.status).toBe(404);
    } finally {
      if (prev !== undefined) process.env.GEMINI_API_KEY = prev;
    }
  });

  it('enjekte edilen suggest fonksiyonu kullanılır', async () => {
    const fake: SuggestFn = async (input) => ({
      source: 'ai',
      kind: input.kind,
      misconceptionId: input.misconception.id,
      status: 'taslak',
      notice: 'n',
      draft: { title: `AI ${input.stat?.id}` },
    });
    const ctx = setup({ suggest: fake });
    const t = await newTicket(ctx.app);
    const res = await request(ctx.app).post('/api/ai/suggest').send({ ticketId: t.id, misconceptionId: 'M1', kind: 'question' });
    expect(res.body).toMatchObject({ source: 'ai', draft: { title: 'AI M1' } });
  });
});

describe('API: Öğretmen Onaylı Kazanım Üretimi & Uçtan Uca Akış', () => {
  it('generate-objective DB ye yazmaz; confirm sonrası bilet → yanıt → analytics → retest uçtan uca çalışır', async () => {
    const prevG = process.env.GEMINI_API_KEY;
    const prevO = process.env.OPENAI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      const ctx = setup();

      // 1. TXT metin çıkarımı
      const ext = await request(ctx.app)
        .post('/api/ai/extract-text')
        .send({
          filename: 'basinc.txt',
          contentBase64: Buffer.from('Katı ve sıvı basıncını etkileyen değişkenleri analiz eder.', 'utf8').toString('base64'),
        });
      expect(ext.status).toBe(200);
      expect(ext.body.text).toContain('Katı ve sıvı basıncı');

      // 2. Taslak üretimi — veritabanına yazmamalı
      const gen = await request(ctx.app).post('/api/ai/generate-objective').send({
        subject: 'Fen Bilimleri',
        grade: 8,
        code: 'F.8.3.1',
        objective_text: ext.body.text,
      });
      expect(gen.status).toBe(200);
      expect(gen.body.source).toBe('fallback');
      expect(gen.body.draft.misconceptions).toHaveLength(3);
      expect(gen.body.draft.diagnosticItems).toHaveLength(6);
      expect(gen.body.draft.transferItems).toHaveLength(3);

      const objsBefore = await request(ctx.app).get('/api/objectives');
      expect(objsBefore.body).toHaveLength(1); // Hâlâ yalnızca seed kazanımı var

      // 3. Öğretmen onayı + otomatik bilet oluşturma
      const conf = await request(ctx.app).post('/api/objectives/confirm').send({
        draft: gen.body.draft,
        classLabel: '8-A',
        studentCount: 30,
      });
      expect(conf.status).toBe(201);
      expect(conf.body.objectiveId).toBeTruthy();
      expect(conf.body.diagnosticCount).toBe(6);
      expect(conf.body.transferCount).toBe(3);
      expect(conf.body.ticket).toMatchObject({ classLabel: '8-A', studentCount: 30 });

      const objsAfter = await request(ctx.app).get('/api/objectives');
      expect(objsAfter.body).toHaveLength(2);

      // 4. Yeni kazanımla demo yanıt yükleme → analiz → tekrar kâğıdı
      const ticketId = conf.body.ticket.id;
      const demo = await request(ctx.app).get(`/api/objectives/${conf.body.objectiveId}/demo-class`);
      expect(demo.status).toBe(200);
      expect(demo.body.responses).toHaveLength(180);

      const save = await request(ctx.app)
        .post(`/api/tickets/${ticketId}/responses`)
        .send({ responses: demo.body.responses });
      expect(save.status).toBe(200);
      expect(save.body.total).toBe(180);

      const analytics = await request(ctx.app).get(`/api/tickets/${ticketId}/analytics`);
      expect(analytics.status).toBe(200);
      expect(analytics.body.summary.studentCount).toBe(30);
      expect(analytics.body.dominantMisconception).not.toBeNull();
      expect(analytics.body.heatmap.cells).toHaveLength(30);

      const retest = await request(ctx.app).get(`/api/tickets/${ticketId}/retest`);
      expect(retest.status).toBe(200);
      expect(retest.body.items).toHaveLength(3);
    } finally {
      if (prevG !== undefined) process.env.GEMINI_API_KEY = prevG;
      if (prevO !== undefined) process.env.OPENAI_API_KEY = prevO;
    }
  });
});

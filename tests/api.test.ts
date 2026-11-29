import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { openDb, type DB } from '../server/db.js';
import { seed } from '../server/seed/index.js';
import { createApp } from '../server/app.js';
import { OBJECTIVE } from '../server/seed/fractions.js';
import type { SuggestFn } from '../server/ai.js';
import type { ScanSheetFn } from '../server/sheetScanner.js';
import {
  FALLBACK_PRESSURE_DRAFT,
  type GenerateObjectiveFn,
  type GenerateObjectiveInput,
} from '../server/objectiveGenerator.js';

const FIXED_NOW = new Date('2026-11-28T09:00:00.000Z');

function setup(opts: { suggest?: SuggestFn; generateObjective?: GenerateObjectiveFn; scanSheet?: ScanSheetFn } = {}) {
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

describe('API: sağlık kontrolü', () => {
  it('GET /api/health 200 OK ve { status: "ok", timestamp } döner', async () => {
    const ctx = setup();
    const res = await request(ctx.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      status: 'ok',
      timestamp: FIXED_NOW.toISOString(),
    });
  });
});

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

describe('API: SHA-256 AI Önbellekleme & Maarif Modeli skill_tag Akışı', () => {
  it('aynı girdi 2. kez gönderildiğinde LLM i tekrar çağırmadan source=cache döner; force_refresh ve maarif_mode değişikliği cache i aşar', async () => {
    const calls: GenerateObjectiveInput[] = [];
    const fakeGen: GenerateObjectiveFn = async (input) => {
      calls.push(input);
      const draft = structuredClone(FALLBACK_PRESSURE_DRAFT);
      draft.title = `Üretim #${calls.length} (${input.maarifMode ? 'Maarif' : 'Standart'})`;
      draft.misconceptions[0].skillTag = input.maarifMode ? 'Bilimsel Çıkarım' : null;
      return {
        source: 'ai',
        provider: 'gemini',
        model: 'mock-gemini',
        status: 'taslak',
        notice: 'Test AI taslağı',
        draft,
      };
    };
    const ctx = setup({ generateObjective: fakeGen });

    const payload = {
      subject: 'Fen Bilimleri',
      grade: 8,
      code: 'F.8.3.1',
      objective_text: 'Katı ve sıvı basıncını etkileyen değişkenleri analiz eder.',
      maarif_mode: true,
    };

    // 1. Çağrı — cache miss → LLM çalışır, ai_cache'e yazılır
    const r1 = await request(ctx.app).post('/api/ai/generate-objective').send(payload);
    expect(r1.status).toBe(200);
    expect(r1.body.source).toBe('ai');
    expect(r1.body.draft.title).toBe('Üretim #1 (Maarif)');
    expect(r1.body.cacheKey).toMatch(/^[a-f0-9]{64}$/);
    expect(calls).toHaveLength(1);

    // 2. Çağrı (boşluk/büyük-küçük harf farklı ama normalize aynı) — cache hit, LLM çağrılmaz
    const r2 = await request(ctx.app)
      .post('/api/ai/generate-objective')
      .send({
        ...payload,
        subject: '  fen   bilimleri ',
        objective_text: '  KATI ve sıvı basıncını   etkileyen değişkenleri analiz eder. ',
      });
    expect(r2.status).toBe(200);
    expect(r2.body.source).toBe('cache');
    expect(r2.body.draft.title).toBe('Üretim #1 (Maarif)');
    expect(r2.body.cacheKey).toBe(r1.body.cacheKey);
    expect(calls).toHaveLength(1);

    // 3. force_refresh=true — cache'i atlar, LLM'i tekrar çağırır ve önbelleği günceller
    const r3 = await request(ctx.app)
      .post('/api/ai/generate-objective')
      .send({ ...payload, force_refresh: true });
    expect(r3.status).toBe(200);
    expect(r3.body.source).toBe('ai');
    expect(r3.body.draft.title).toBe('Üretim #2 (Maarif)');
    expect(calls).toHaveLength(2);

    // Güncel cache yeni değeri döndürmeli
    const r3Cached = await request(ctx.app).post('/api/ai/generate-objective').send(payload);
    expect(r3Cached.body.source).toBe('cache');
    expect(r3Cached.body.draft.title).toBe('Üretim #2 (Maarif)');
    expect(calls).toHaveLength(2);

    // 4. maarif_mode=false — farklı cache anahtarı → LLM çağrılır
    const r4 = await request(ctx.app)
      .post('/api/ai/generate-objective')
      .send({ ...payload, maarif_mode: false });
    expect(r4.status).toBe(200);
    expect(r4.body.source).toBe('ai');
    expect(r4.body.cacheKey).not.toBe(r1.body.cacheKey);
    expect(calls).toHaveLength(3);
  });

  it('fallback sonuçları ai_cache tablosuna yazmaz', async () => {
    let callCount = 0;
    const fakeFallback: GenerateObjectiveFn = async () => {
      callCount++;
      return {
        source: 'fallback',
        status: 'taslak',
        notice: 'Test fallback taslağı',
        fallbackReason: 'Test fallback',
        draft: structuredClone(FALLBACK_PRESSURE_DRAFT),
      };
    };
    const ctx = setup({ generateObjective: fakeFallback });
    const payload = { subject: 'Fen Bilimleri', grade: 8, objective_text: 'Katı basıncı' };

    const r1 = await request(ctx.app).post('/api/ai/generate-objective').send(payload);
    const r2 = await request(ctx.app).post('/api/ai/generate-objective').send(payload);
    expect(r1.body.source).toBe('fallback');
    expect(r2.body.source).toBe('fallback');
    expect(callCount).toBe(2);

    const cachedRows = ctx.db.prepare('SELECT COUNT(*) AS n FROM ai_cache').get() as { n: number };
    expect(Number(cachedRows.n)).toBe(0);
  });

  it('skillTag (Alan Becerisi) confirm → analytics uç noktasına kadar korunur', async () => {
    const ctx = setup();
    const draft = structuredClone(FALLBACK_PRESSURE_DRAFT);
    draft.misconceptions[0].skillTag = 'Bilimsel Çıkarım';
    draft.misconceptions[1].skillTag = 'Veri Yorumlama';
    draft.misconceptions[2].skillTag = 'Modelleme';

    const conf = await request(ctx.app).post('/api/objectives/confirm').send({
      draft,
      classLabel: '8-B',
      studentCount: 10,
    });
    expect(conf.status).toBe(201);

    const ticketId = conf.body.ticket.id as number;
    const detail = await request(ctx.app).get(`/api/tickets/${ticketId}`);
    expect(detail.status).toBe(200);

    // İlk sorunun M1 yanılgılı şıkkını bul ve emin yanlış olarak kaydet
    const m1Id = conf.body.misconceptionIds[0] as string;
    const firstItem = detail.body.items[0] as {
      id: string;
      options: { label: string; misconceptionId: string | null }[];
    };
    const m1Opt = firstItem.options.find((o) => o.misconceptionId === m1Id)!;
    expect(m1Opt).toBeTruthy();

    await request(ctx.app)
      .post(`/api/tickets/${ticketId}/responses`)
      .send({ responses: [{ studentNo: 1, itemId: firstItem.id, option: m1Opt.label, confidence: 3 }] });

    const analytics = await request(ctx.app).get(`/api/tickets/${ticketId}/analytics`);
    expect(analytics.status).toBe(200);
    expect(analytics.body.dominantMisconception.skillTag).toBe('Bilimsel Çıkarım');
    const tags = analytics.body.misconceptions.map((m: { skillTag: string | null }) => m.skillTag);
    expect(tags).toEqual(expect.arrayContaining(['Bilimsel Çıkarım', 'Veri Yorumlama', 'Modelleme']));
  });

  it('extract-text yüklenen belgeyi knowledge_chunks tablosuna indeksler ve generate-objective rag_sources alanını ai_cache te korur', async () => {
    const prevG = process.env.GEMINI_API_KEY;
    const prevO = process.env.OPENAI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      let calls = 0;
      const fakeGen: GenerateObjectiveFn = async (_input, opts) => {
        calls++;
        expect(opts?.db).toBeDefined();
        return {
          source: 'ai',
          provider: 'gemini',
          model: 'mock-gemini',
          status: 'taslak',
          notice: 'Test AI taslağı',
          rag_sources: [
            {
              source_name: 'ders-notu.txt',
              category: 'uploaded_doc',
              score: 0.88,
              snippet: 'Fotosentez güneş enerjisi ile besin üretimidir.',
            },
          ],
          draft: structuredClone(FALLBACK_PRESSURE_DRAFT),
        };
      };
      const ctx = setup({ generateObjective: fakeGen });

      // 1. TXT yükleme → uploaded_doc olarak knowledge_chunks tablosuna indekslenmeli
      const ext = await request(ctx.app)
        .post('/api/ai/extract-text')
        .send({
          filename: 'ders-notu.txt',
          contentBase64: Buffer.from('Fotosentez güneş enerjisi ile besin üretimidir.', 'utf8').toString('base64'),
        });
      expect(ext.status).toBe(200);
      expect(ext.body.indexedChunks).toBeGreaterThanOrEqual(1);
      const uploadedRows = ctx.db
        .prepare("SELECT COUNT(*) AS n FROM knowledge_chunks WHERE category = 'uploaded_doc' AND source_name = ?")
        .get('ders-notu.txt') as { n: number };
      expect(Number(uploadedRows.n)).toBeGreaterThanOrEqual(1);

      // 2. generate-objective → rag_sources dönmeli ve 2. çağrıda cache'ten de aynı rag_sources gelmeli
      const payload = { subject: 'Fen Bilimleri', grade: 8, objective_text: 'Fotosentez sürecini açıklar.' };
      const r1 = await request(ctx.app).post('/api/ai/generate-objective').send(payload);
      expect(r1.status).toBe(200);
      expect(r1.body.source).toBe('ai');
      expect(r1.body.rag_sources).toHaveLength(1);
      expect(r1.body.rag_sources[0].source_name).toBe('ders-notu.txt');

      const r2 = await request(ctx.app).post('/api/ai/generate-objective').send(payload);
      expect(r2.status).toBe(200);
      expect(r2.body.source).toBe('cache');
      expect(r2.body.rag_sources).toEqual(r1.body.rag_sources);
      expect(calls).toBe(1);
    } finally {
      if (prevG !== undefined) process.env.GEMINI_API_KEY = prevG;
      if (prevO !== undefined) process.env.OPENAI_API_KEY = prevO;
    }
  });
});

describe('API: Anında Optik Kâğıt Tarama (/api/ai/scan-sheet)', () => {
  it('geçersiz girdiyi 400 ile reddeder; geçerli görseli tarayıp okunan satırı döner', async () => {
    const fakeScan: ScanSheetFn = async (input) => ({
      source: 'ai',
      provider: 'gemini',
      model: 'mock-vision',
      sheetDetected: true,
      studentNo: 12,
      studentNoUncertain: false,
      answers: Array.from({ length: input.itemCount }, (_, i) => ({
        question: i + 1,
        option: 'A',
        confidence: 3,
        uncertain: false,
      })),
      warnings: [],
    });
    const ctx = setup({ scanSheet: fakeScan });

    const badEmpty = await request(ctx.app).post('/api/ai/scan-sheet').send({});
    expect(badEmpty.status).toBe(400);

    const badMime = await request(ctx.app)
      .post('/api/ai/scan-sheet')
      .send({ imageBase64: 'abc', mimeType: 'application/pdf', itemCount: 6 });
    expect(badMime.status).toBe(400);

    const ok = await request(ctx.app)
      .post('/api/ai/scan-sheet')
      .send({ imageBase64: '/9j/4AAQ', mimeType: 'image/jpeg', itemCount: 6, studentCount: 30 });
    expect(ok.status).toBe(200);
    expect(ok.body.source).toBe('ai');
    expect(ok.body.studentNo).toBe(12);
    expect(ok.body.answers).toHaveLength(6);
  });

  it('AI tarama hatasında 503 ve Türkçe hata mesajı döner', async () => {
    const failScan: ScanSheetFn = async () => ({
      source: 'error',
      sheetDetected: false,
      studentNo: null,
      studentNoUncertain: true,
      answers: [],
      warnings: ['Servis meşgul'],
      error: 'Servis meşgul',
    });
    const ctx = setup({ scanSheet: failScan });
    const res = await request(ctx.app)
      .post('/api/ai/scan-sheet')
      .send({ imageBase64: '/9j/4AAQ', itemCount: 6 });
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('Servis meşgul');
  });
});

describe('API: Cevap Anahtarı Güncelleme (PUT /objectives/:id/answer-key & PATCH /items/:id/answer-key)', () => {
  it('doğru şık değiştirildiğinde options tablosunu günceller ve analytics yeni anahtara göre yeniden hesaplanır', async () => {
    const ctx = setup();
    const ticketRes = await request(ctx.app)
      .post('/api/tickets')
      .send({ objectiveId: 'MAT6-KESIR', classLabel: '6-C', studentCount: 10 });
    expect(ticketRes.status).toBe(201);
    const ticketId = ticketRes.body.id as number;

    // D1'in başlangıç doğru şıkkı B, A ise M1 yanılgısıdır
    await request(ctx.app)
      .post(`/api/tickets/${ticketId}/responses`)
      .send({
        responses: [
          { studentNo: 1, itemId: 'D1', option: 'B', confidence: 3 },
          { studentNo: 2, itemId: 'D1', option: 'A', confidence: 3 },
        ],
      });

    const before = await request(ctx.app).get(`/api/tickets/${ticketId}/analytics`);
    expect(before.status).toBe(200);
    expect(before.body.summary.correctRate).toBe(0.5);
    expect(before.body.summary.blindSpotRate).toBe(0.5);
    expect(before.body.students.find((s: { studentNo: number }) => s.studentNo === 1)).toMatchObject({
      correct: 1,
      blindSpots: 0,
    });
    expect(before.body.students.find((s: { studentNo: number }) => s.studentNo === 2)).toMatchObject({
      correct: 0,
      blindSpots: 1,
    });

    // D1 doğru şıkkını A olarak güncelle
    const putRes = await request(ctx.app)
      .put('/api/objectives/MAT6-KESIR/answer-key')
      .send({ updates: [{ itemId: 'D1', correctOptionLabel: 'A' }] });
    expect(putRes.status).toBe(200);
    expect(putRes.body.ok).toBe(true);
    expect(putRes.body.updatedCount).toBe(1);

    // SQLite options tablosunu doğrudan doğrula
    const rows = ctx.db
      .prepare('SELECT label, is_correct, misconception_id FROM options WHERE item_id = ? ORDER BY label')
      .all('D1') as { label: string; is_correct: number; misconception_id: string | null }[];
    expect(rows.find((r) => r.label === 'A')).toEqual({ label: 'A', is_correct: 1, misconception_id: null });
    expect(rows.filter((r) => r.label !== 'A').every((r) => Number(r.is_correct) === 0)).toBe(true);

    // Analytics yeni anahtara göre dönmeli: #2 doğru+emin, #1 yanlış+emin (kör nokta)
    const afterPut = await request(ctx.app).get(`/api/tickets/${ticketId}/analytics`);
    expect(afterPut.status).toBe(200);
    expect(afterPut.body.students.find((s: { studentNo: number }) => s.studentNo === 1)).toMatchObject({
      correct: 0,
      blindSpots: 1,
    });
    expect(afterPut.body.students.find((s: { studentNo: number }) => s.studentNo === 2)).toMatchObject({
      correct: 1,
      blindSpots: 0,
    });

    // Tekil PATCH ile doğru şıkkı C yap → iki öğrenci de artık yanlış+emin → correctRate 0, blindSpotRate 1
    const patchRes = await request(ctx.app)
      .patch('/api/items/D1/answer-key')
      .send({ correctOptionLabel: 'C' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.correctOptionLabel).toBe('C');

    const afterPatch = await request(ctx.app).get(`/api/tickets/${ticketId}/analytics`);
    expect(afterPatch.status).toBe(200);
    expect(afterPatch.body.summary.correctRate).toBe(0);
    expect(afterPatch.body.summary.blindSpotRate).toBe(1);
    expect(afterPatch.body.summary.stateCounts.WRONG_SURE).toBe(2);
  });

  it('geçersiz objectiveId, itemId veya şık harfini 400/404 ile reddeder ve atomik kalır', async () => {
    const ctx = setup();

    const noObj = await request(ctx.app)
      .put('/api/objectives/YOK-OBJ/answer-key')
      .send({ updates: [{ itemId: 'D1', correctOptionLabel: 'A' }] });
    expect(noObj.status).toBe(404);

    const emptyUpdates = await request(ctx.app)
      .put('/api/objectives/MAT6-KESIR/answer-key')
      .send({ updates: [] });
    expect(emptyUpdates.status).toBe(400);

    const badLabel = await request(ctx.app)
      .put('/api/objectives/MAT6-KESIR/answer-key')
      .send({ updates: [{ itemId: 'D1', correctOptionLabel: 'E' }] });
    expect(badLabel.status).toBe(400);

    // İlk kayıt geçerli ama ikinci itemId geçersiz → transaction geri alınmalı (D1 hâlâ B kalmalı)
    const badItem = await request(ctx.app)
      .put('/api/objectives/MAT6-KESIR/answer-key')
      .send({
        updates: [
          { itemId: 'D1', correctOptionLabel: 'A' },
          { itemId: 'OLMAYAN-SORU', correctOptionLabel: 'C' },
        ],
      });
    expect(badItem.status).toBe(404);
    const d1Correct = ctx.db
      .prepare('SELECT label FROM options WHERE item_id = ? AND is_correct = 1')
      .get('D1') as { label: string };
    expect(d1Correct.label).toBe('B');

    const patchMissing = await request(ctx.app)
      .patch('/api/items/OLMAYAN-SORU/answer-key')
      .send({ correctOptionLabel: 'A' });
    expect(patchMissing.status).toBe(404);
  });
});

describe('API: Kazanım Kaldırma (DELETE /api/objectives/:id)', () => {
  it('kazanımı ve bağlı tüm bilet, yanıt, tekrar kâğıdı, soru ve yanılgı kayıtlarını atomik olarak siler', async () => {
    const ctx = setup();
    const conf = await request(ctx.app).post('/api/objectives/confirm').send({
      draft: structuredClone(FALLBACK_PRESSURE_DRAFT),
      classLabel: '8-C',
      studentCount: 15,
    });
    expect(conf.status).toBe(201);
    const objId = conf.body.objectiveId as string;
    const ticketId = conf.body.ticket.id as number;

    const detail = await request(ctx.app).get(`/api/tickets/${ticketId}`);
    const firstItemId = detail.body.items[0].id as string;
    await request(ctx.app)
      .post(`/api/tickets/${ticketId}/responses`)
      .send({ responses: [{ studentNo: 1, itemId: firstItemId, option: 'A', confidence: 3 }] });
    await request(ctx.app).get(`/api/tickets/${ticketId}/retest`);

    const del = await request(ctx.app).delete(`/api/objectives/${encodeURIComponent(objId)}`);
    expect(del.status).toBe(200);
    expect(del.body).toEqual({ ok: true, deletedId: objId, deletedTickets: 1 });

    // Kazanım, bilet ve bağlı tüm alt kayıtlar temizlenmiş olmalı
    const checkObj = await request(ctx.app).get(`/api/objectives/${encodeURIComponent(objId)}`);
    expect(checkObj.status).toBe(404);
    const checkTicket = await request(ctx.app).get(`/api/tickets/${ticketId}`);
    expect(checkTicket.status).toBe(404);

    // Seed kazanımı (MAT6-KESIR) etkilenmemiş olmalı
    const list = await request(ctx.app).get('/api/objectives');
    expect(list.body.map((o: { id: string }) => o.id)).toEqual(['MAT6-KESIR']);

    // Olmayan kazanım → 404
    const delMissing = await request(ctx.app).delete('/api/objectives/OLMAYAN-OBJ');
    expect(delMissing.status).toBe(404);
  });
});

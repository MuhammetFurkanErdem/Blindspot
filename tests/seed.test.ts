import { describe, it, expect, beforeAll } from 'vitest';
import { openDb, type DB } from '../server/db.js';
import { seed, DEMO_TICKET_LABEL } from '../server/seed/index.js';
import * as repo from '../server/repo.js';
import { OBJECTIVE } from '../server/seed/fractions.js';
import { buildDemoResponses, DEMO_ARCHETYPES } from '../server/seed/demoClass.js';

describe('Seed içeriği doğrulama', () => {
  let db: DB;
  beforeAll(() => {
    db = openDb(':memory:');
    expect(seed(db).seeded).toBe(true);
  });

  it('seed idempotenttir', () => {
    expect(seed(db).seeded).toBe(false);
    expect(repo.listObjectives(db)).toHaveLength(1);
  });

  it('6. sınıf kesir kazanımı yüklenir', () => {
    const o = repo.getObjective(db, OBJECTIVE.id)!;
    expect(o.grade).toBe(6);
    expect(o.title).toMatch(/Kesir/);
  });

  it('en az 3 yanılgı ve her biri için ≤5 dk, çok adımlı müdahale kartı vardır', () => {
    const ms = repo.getMisconceptions(db, OBJECTIVE.id);
    expect(ms.length).toBeGreaterThanOrEqual(3);
    expect(ms.map((m) => m.id)).toEqual(expect.arrayContaining(['M1', 'M2', 'M3']));
    for (const m of ms) {
      expect(m.interventionMinutes).toBeLessThanOrEqual(5);
      expect(m.interventionSteps.length).toBeGreaterThanOrEqual(3);
      expect(m.interventionTitle.length).toBeGreaterThan(3);
    }
  });

  it('tam olarak 6 tanılama sorusu; her birinde 4 şık, tek doğru, her yanlış şık bir yanılgıya bağlı', () => {
    const items = repo.getItems(db, OBJECTIVE.id, 'diagnostic');
    expect(items).toHaveLength(6);
    const misIds = new Set(repo.getMisconceptions(db, OBJECTIVE.id).map((m) => m.id));
    for (const it of items) {
      expect(it.options.map((o) => o.label)).toEqual(['A', 'B', 'C', 'D']);
      expect(it.options.filter((o) => o.isCorrect)).toHaveLength(1);
      for (const o of it.options.filter((x) => !x.isCorrect)) {
        expect(o.misconceptionId, `${it.id}-${o.label}`).not.toBeNull();
        expect(misIds.has(o.misconceptionId!)).toBe(true);
      }
    }
  });

  it('her yanılgı en az bir tanılama sorusunda ölçülür', () => {
    const items = repo.getItems(db, OBJECTIVE.id, 'diagnostic');
    const measured = new Set(items.flatMap((i) => i.options.map((o) => o.misconceptionId)).filter(Boolean));
    for (const m of repo.getMisconceptions(db, OBJECTIVE.id)) expect(measured.has(m.id), m.id).toBe(true);
  });

  it('doğru şık konumları çeşitlidir (hep aynı harf değil)', () => {
    const items = repo.getItems(db, OBJECTIVE.id, 'diagnostic');
    const labels = new Set(items.map((i) => i.options.find((o) => o.isCorrect)!.label));
    expect(labels.size).toBeGreaterThanOrEqual(3);
  });

  it('en az 3 transfer sorusu; farklı bağlamlar; her yanılgının transfer sorusu var', () => {
    const items = repo.getItems(db, OBJECTIVE.id, 'transfer');
    expect(items.length).toBeGreaterThanOrEqual(3);
    expect(new Set(items.map((i) => i.context)).size).toBe(items.length);
    const contexts = items.map((i) => i.context.toLowerCase()).join(' ');
    for (const c of ['pizza', 'ölçü kabı', 'yol']) expect(contexts).toContain(c);
    for (const m of repo.getMisconceptions(db, OBJECTIVE.id)) {
      expect(items.some((i) => i.targetMisconceptionId === m.id), m.id).toBe(true);
    }
    for (const it of items) expect(it.options.filter((o) => o.isCorrect)).toHaveLength(1);
  });

  it('şekilli sorular geçerli SVG içerir', () => {
    const withFig = repo.getItems(db, OBJECTIVE.id).filter((i) => i.figureSvg);
    expect(withFig.length).toBeGreaterThanOrEqual(1);
    for (const it of withFig) expect(it.figureSvg).toMatch(/^<svg[\s\S]*<\/svg>$/);
  });

  it('demo bileti: 30 öğrenci (1–30) × 6 soru = 180 geçerli yanıt', () => {
    const t = repo.listTickets(db).find((x) => x.classLabel === DEMO_TICKET_LABEL)!;
    expect(t).toBeDefined();
    const rs = repo.getResponses(db, t.id);
    expect(rs).toHaveLength(180);
    expect(new Set(rs.map((r) => r.studentNo))).toEqual(new Set(Array.from({ length: 30 }, (_, i) => i + 1)));
  });

  it('sentetik veri deterministiktir', () => {
    expect(buildDemoResponses()).toEqual(buildDemoResponses());
    expect(DEMO_ARCHETYPES).toHaveLength(30);
  });

  it('sentetik dağılım gerçekçidir: ne hepsi doğru ne hepsi yanlış; M1 emin yanlışları belirgin', () => {
    const items = repo.getItems(db, OBJECTIVE.id, 'diagnostic');
    const byId = new Map(items.map((i) => [i.id, i]));
    const rs = buildDemoResponses(items);
    const correct = rs.filter((r) => byId.get(r.itemId)!.options.find((o) => o.label === r.option)!.isCorrect);
    const accuracy = correct.length / rs.length;
    expect(accuracy).toBeGreaterThan(0.45);
    expect(accuracy).toBeLessThan(0.85);
    const confCounts = [1, 2, 3].map((c) => rs.filter((r) => r.confidence === c).length);
    for (const n of confCounts) expect(n).toBeGreaterThan(10);
    const m1Sure = rs.filter((r) => {
      const o = byId.get(r.itemId)!.options.find((x) => x.label === r.option)!;
      return o.misconceptionId === 'M1' && r.confidence === 3;
    });
    expect(m1Sure.length).toBeGreaterThanOrEqual(8);
  });

  it('eski veritabanında skill_tag boş kalmış seed yanılgılarını otomatik tamamlar', () => {
    db.prepare('UPDATE misconceptions SET skill_tag = NULL WHERE objective_id = ?').run(OBJECTIVE.id);
    expect(repo.getMisconceptions(db, OBJECTIVE.id).every((m) => m.skillTag === null)).toBe(true);

    expect(seed(db).seeded).toBe(false);
    const patched = repo.getMisconceptions(db, OBJECTIVE.id);
    expect(patched.find((m) => m.id === 'M1')?.skillTag).toBe('Matematiksel Muhakeme');
    expect(patched.every((m) => Boolean(m.skillTag))).toBe(true);
  });
});

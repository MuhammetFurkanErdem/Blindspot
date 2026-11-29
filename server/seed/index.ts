import { fileURLToPath } from 'node:url';
import { type DB, openDb, tx } from '../db.js';
import * as repo from '../repo.js';
import { ALL_ITEMS, MISCONCEPTIONS, OBJECTIVE } from './fractions.js';
import { buildDemoResponses, DEMO_STUDENT_COUNT } from './demoClass.js';
import { seedKnowledgeBaseSync } from './knowledge.js';

export const DEMO_TICKET_LABEL = '6-A (Demo Sınıfı)';

export interface SeedOptions {
  /** Hazır doldurulmuş demo bileti de oluştur. */
  withDemoTicket?: boolean;
}

/** İçeriği yükler. Kazanım zaten varsa tekrar eklemez (idempotent); eksik alan becerilerini ve RAG bilgi tabanını otomatik tamamlar. */
export function seed(db: DB, { withDemoTicket = true }: SeedOptions = {}): { seeded: boolean; knowledgeChunks: number } {
  const knowledge = seedKnowledgeBaseSync(db);
  if (repo.getObjective(db, OBJECTIVE.id)) {
    const patchSkill = db.prepare(
      "UPDATE misconceptions SET skill_tag = ? WHERE id = ? AND objective_id = ? AND (skill_tag IS NULL OR TRIM(skill_tag) = '')"
    );
    for (const m of MISCONCEPTIONS) {
      if (m.skillTag) patchSkill.run(m.skillTag, m.id, OBJECTIVE.id);
    }
    return { seeded: false, knowledgeChunks: knowledge.chunks };
  }
  tx(db, () => {
    repo.insertObjective(db, OBJECTIVE);
    for (const m of MISCONCEPTIONS) repo.insertMisconception(db, m);
    for (const it of ALL_ITEMS) repo.insertItem(db, it);
  });
  if (withDemoTicket) {
    const t = repo.createTicket(db, OBJECTIVE.id, DEMO_TICKET_LABEL, DEMO_STUDENT_COUNT);
    repo.upsertResponses(db, t.id, buildDemoResponses());
  }
  return { seeded: true, knowledgeChunks: knowledge.chunks };
}

export const DEFAULT_DB_PATH = fileURLToPath(new URL('../../data/kornokta.db', import.meta.url));

// CLI: `npm run seed` (veya `npm run seed -- --reset`)
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { rmSync } = await import('node:fs');
  if (process.argv.includes('--reset')) {
    for (const suffix of ['', '-wal', '-shm']) rmSync(DEFAULT_DB_PATH + suffix, { force: true });
  }
  const db = openDb(DEFAULT_DB_PATH);
  const { seeded } = seed(db);
  console.log(seeded ? `✔ Seed yüklendi → ${DEFAULT_DB_PATH}` : '• Veritabanı zaten dolu (sıfırlamak için --reset).');
  db.close();
}

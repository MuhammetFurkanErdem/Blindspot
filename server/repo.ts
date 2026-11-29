// Veri erişim katmanı — yalnızca SQL; iş kuralı içermez.
import type { DB } from './db.js';
import { tx } from './db.js';
import type { ObjectiveDraft } from './objectiveGenerator.js';
import type {
  Confidence,
  Item,
  ItemKind,
  Misconception,
  Objective,
  Option,
  OptionLabel,
  ResponseRecord,
  Ticket,
} from '../shared/types.js';

type Row = Record<string, unknown>;

// ——— Yazma (seed) ———
export function insertObjective(db: DB, o: Objective) {
  db.prepare(
    'INSERT INTO objectives (id, code, grade, subject, title, description) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(o.id, o.code, o.grade, o.subject, o.title, o.description);
}

export function insertMisconception(db: DB, m: Misconception) {
  db.prepare(
    `INSERT INTO misconceptions (id, objective_id, title, description, skill_tag, intervention_title, intervention_minutes, intervention_steps)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    m.id,
    m.objectiveId,
    m.title,
    m.description,
    m.skillTag ?? null,
    m.interventionTitle,
    m.interventionMinutes,
    JSON.stringify(m.interventionSteps)
  );
}

export function insertItem(db: DB, it: Item) {
  db.prepare(
    `INSERT INTO items (id, objective_id, kind, position, context, stem, figure_svg, target_misconception_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(it.id, it.objectiveId, it.kind, it.position, it.context, it.stem, it.figureSvg, it.targetMisconceptionId);
  const stmt = db.prepare(
    'INSERT INTO options (item_id, label, text, is_correct, misconception_id) VALUES (?, ?, ?, ?, ?)'
  );
  for (const o of it.options) stmt.run(it.id, o.label, o.text, o.isCorrect ? 1 : 0, o.misconceptionId);
}

// ——— Okuma ———
const toObjective = (r: Row): Objective => ({
  id: r.id as string,
  code: r.code as string,
  grade: Number(r.grade),
  subject: r.subject as string,
  title: r.title as string,
  description: r.description as string,
});

export function listObjectives(db: DB) {
  const rows = db
    .prepare(
      `SELECT o.*,
        (SELECT COUNT(*) FROM misconceptions m WHERE m.objective_id = o.id) AS misconception_count,
        (SELECT COUNT(*) FROM items i WHERE i.objective_id = o.id AND i.kind = 'diagnostic') AS diagnostic_count,
        (SELECT COUNT(*) FROM items i WHERE i.objective_id = o.id AND i.kind = 'transfer') AS transfer_count
       FROM objectives o ORDER BY o.grade, o.code`
    )
    .all() as Row[];
  return rows.map((r) => ({
    ...toObjective(r),
    misconceptionCount: Number(r.misconception_count),
    diagnosticCount: Number(r.diagnostic_count),
    transferCount: Number(r.transfer_count),
  }));
}

export function getObjective(db: DB, id: string): Objective | null {
  const r = db.prepare('SELECT * FROM objectives WHERE id = ?').get(id) as Row | undefined;
  return r ? toObjective(r) : null;
}

export function getMisconceptions(db: DB, objectiveId: string): Misconception[] {
  const rows = db.prepare('SELECT * FROM misconceptions WHERE objective_id = ? ORDER BY id').all(objectiveId) as Row[];
  return rows.map((r) => ({
    id: r.id as string,
    objectiveId: r.objective_id as string,
    title: r.title as string,
    description: r.description as string,
    skillTag: (r.skill_tag as string | null) ?? null,
    interventionTitle: r.intervention_title as string,
    interventionMinutes: Number(r.intervention_minutes),
    interventionSteps: JSON.parse(r.intervention_steps as string) as string[],
  }));
}

export function getItems(db: DB, objectiveId: string, kind?: ItemKind): Item[] {
  const rows = (
    kind
      ? db.prepare('SELECT * FROM items WHERE objective_id = ? AND kind = ? ORDER BY position').all(objectiveId, kind)
      : db.prepare("SELECT * FROM items WHERE objective_id = ? ORDER BY kind = 'transfer', position").all(objectiveId)
  ) as Row[];
  const optStmt = db.prepare('SELECT * FROM options WHERE item_id = ? ORDER BY label');
  return rows.map((r) => ({
    id: r.id as string,
    objectiveId: r.objective_id as string,
    kind: r.kind as ItemKind,
    position: Number(r.position),
    context: r.context as string,
    stem: r.stem as string,
    figureSvg: (r.figure_svg as string | null) ?? null,
    targetMisconceptionId: (r.target_misconception_id as string | null) ?? null,
    options: (optStmt.all(r.id as string) as Row[]).map(
      (o): Option => ({
        label: o.label as OptionLabel,
        text: o.text as string,
        isCorrect: Number(o.is_correct) === 1,
        misconceptionId: (o.misconception_id as string | null) ?? null,
      })
    ),
  }));
}

// ——— Biletler ———
const toTicket = (r: Row): Ticket => ({
  id: Number(r.id),
  objectiveId: r.objective_id as string,
  classLabel: r.class_label as string,
  studentCount: Number(r.student_count),
  createdAt: r.created_at as string,
});

export function createTicket(db: DB, objectiveId: string, classLabel: string, studentCount: number, now = new Date()): Ticket {
  const res = db
    .prepare('INSERT INTO tickets (objective_id, class_label, student_count, created_at) VALUES (?, ?, ?, ?)')
    .run(objectiveId, classLabel, studentCount, now.toISOString());
  return getTicket(db, Number(res.lastInsertRowid))!;
}

export function getTicket(db: DB, id: number): Ticket | null {
  const r = db.prepare('SELECT * FROM tickets WHERE id = ?').get(id) as Row | undefined;
  return r ? toTicket(r) : null;
}

export function deleteTicket(db: DB, id: number): boolean {
  return tx(db, () => {
    db.prepare('DELETE FROM responses WHERE ticket_id = ?').run(id);
    db.prepare('DELETE FROM retests WHERE ticket_id = ?').run(id);
    const res = db.prepare('DELETE FROM tickets WHERE id = ?').run(id);
    return Number(res.changes) > 0;
  });
}

/** Kazanımı ve bağlı tüm bilet, yanıt, tekrar kâğıdı, soru, şık ve yanılgı kayıtlarını atomik olarak siler. */
export function deleteObjective(db: DB, id: string): { deleted: boolean; deletedTickets: number } {
  return tx(db, () => {
    db.prepare('DELETE FROM retests WHERE ticket_id IN (SELECT id FROM tickets WHERE objective_id = ?)').run(id);
    db.prepare(
      `DELETE FROM responses
       WHERE ticket_id IN (SELECT id FROM tickets WHERE objective_id = ?)
          OR item_id IN (SELECT id FROM items WHERE objective_id = ?)`
    ).run(id, id);
    const ticketRes = db.prepare('DELETE FROM tickets WHERE objective_id = ?').run(id);
    db.prepare('DELETE FROM options WHERE item_id IN (SELECT id FROM items WHERE objective_id = ?)').run(id);
    db.prepare('DELETE FROM items WHERE objective_id = ?').run(id);
    db.prepare('DELETE FROM misconceptions WHERE objective_id = ?').run(id);
    const objRes = db.prepare('DELETE FROM objectives WHERE id = ?').run(id);
    return {
      deleted: Number(objRes.changes) > 0,
      deletedTickets: Number(ticketRes.changes),
    };
  });
}

export function listTickets(db: DB) {
  const rows = db
    .prepare(
      `SELECT t.*, o.title AS objective_title,
        (SELECT COUNT(DISTINCT student_no) FROM responses r WHERE r.ticket_id = t.id) AS entered_students
       FROM tickets t JOIN objectives o ON o.id = t.objective_id ORDER BY t.id DESC`
    )
    .all() as Row[];
  return rows.map((r) => ({
    ...toTicket(r),
    objectiveTitle: r.objective_title as string,
    enteredStudents: Number(r.entered_students),
  }));
}

// ——— Yanıtlar ———
export function getResponses(db: DB, ticketId: number): ResponseRecord[] {
  const rows = db
    .prepare('SELECT student_no, item_id, option_label, confidence FROM responses WHERE ticket_id = ? ORDER BY student_no, item_id')
    .all(ticketId) as Row[];
  return rows.map((r) => ({
    studentNo: Number(r.student_no),
    itemId: r.item_id as string,
    option: r.option_label as OptionLabel,
    confidence: Number(r.confidence) as Confidence,
  }));
}

export interface ResponseUpsert {
  studentNo: number;
  itemId: string;
  option: OptionLabel | null;
  confidence: Confidence | null;
}

/** Yanıtları ekler/günceller; option=null olan hücreyi siler. replace=true tüm eski yanıtları temizler. */
export function upsertResponses(db: DB, ticketId: number, rows: ResponseUpsert[], replace = false) {
  const up = db.prepare(
    `INSERT INTO responses (ticket_id, student_no, item_id, option_label, confidence) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (ticket_id, student_no, item_id) DO UPDATE SET option_label = excluded.option_label, confidence = excluded.confidence`
  );
  const del = db.prepare('DELETE FROM responses WHERE ticket_id = ? AND student_no = ? AND item_id = ?');
  return tx(db, () => {
    if (replace) db.prepare('DELETE FROM responses WHERE ticket_id = ?').run(ticketId);
    let saved = 0;
    let deleted = 0;
    for (const r of rows) {
      if (r.option === null) {
        deleted += Number(del.run(ticketId, r.studentNo, r.itemId).changes);
      } else {
        up.run(ticketId, r.studentNo, r.itemId, r.option, r.confidence);
        saved++;
      }
    }
    return { saved, deleted };
  });
}

// ——— Tekrar kâğıtları ———
export function upsertRetest(
  db: DB,
  ticketId: number,
  itemIds: string[],
  misconceptionIds: string[],
  createdAt: string,
  scheduledFor: string
) {
  db.prepare(
    `INSERT INTO retests (ticket_id, item_ids, target_misconception_ids, created_at, scheduled_for) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (ticket_id) DO UPDATE SET item_ids = excluded.item_ids,
       target_misconception_ids = excluded.target_misconception_ids, created_at = excluded.created_at,
       scheduled_for = excluded.scheduled_for`
  ).run(ticketId, JSON.stringify(itemIds), JSON.stringify(misconceptionIds), createdAt, scheduledFor);
}

export function getRetest(db: DB, ticketId: number) {
  const r = db.prepare('SELECT * FROM retests WHERE ticket_id = ?').get(ticketId) as Row | undefined;
  if (!r) return null;
  return {
    ticketId,
    itemIds: JSON.parse(r.item_ids as string) as string[],
    targetMisconceptionIds: JSON.parse(r.target_misconception_ids as string) as string[],
    createdAt: r.created_at as string,
    scheduledFor: r.scheduled_for as string,
  };
}

/** Öğretmen tarafından onaylanan kazanım taslağını tek transaction içinde kaydeder. */
export function saveConfirmedObjective(db: DB, draft: ObjectiveDraft) {
  return tx(db, () => {
    const countRow = db.prepare('SELECT COUNT(*) AS n FROM objectives').get() as { n: number };
    let seq = Number(countRow.n) + 1;
    let prefix = `K${seq}`;
    while (db.prepare('SELECT 1 FROM objectives WHERE id = ?').get(`${prefix}-OBJ`)) {
      seq++;
      prefix = `K${seq}`;
    }

    const objectiveId = `${prefix}-OBJ`;
    const objective: Objective = {
      id: objectiveId,
      code: draft.code,
      grade: draft.grade,
      subject: draft.subject,
      title: draft.title,
      description: draft.description,
    };
    insertObjective(db, objective);

    const codeToId = new Map<string, string>();
    const misconceptionIds: string[] = [];
    for (const m of draft.misconceptions) {
      const mId = `${prefix}-${m.code}`;
      codeToId.set(m.code, mId);
      misconceptionIds.push(mId);
      insertMisconception(db, {
        id: mId,
        objectiveId,
        title: m.label,
        description: m.description,
        skillTag: m.skillTag ?? null,
        interventionTitle: m.interventionTitle,
        interventionMinutes: m.interventionMinutes,
        interventionSteps: m.interventionSteps,
      });
    }

    draft.diagnosticItems.forEach((q, idx) => {
      insertItem(db, {
        id: `${prefix}-D${idx + 1}`,
        objectiveId,
        kind: 'diagnostic',
        position: idx + 1,
        context: q.topicTag,
        stem: q.stem,
        figureSvg: null,
        targetMisconceptionId: null,
        options: q.options.map((o) => ({
          label: o.label,
          text: o.text,
          isCorrect: o.isCorrect,
          misconceptionId: o.isCorrect ? null : (codeToId.get(o.misconceptionCode!) ?? null),
        })),
      });
    });

    draft.transferItems.forEach((q, idx) => {
      const targetId = q.targetMisconceptionCode ? (codeToId.get(q.targetMisconceptionCode) ?? null) : null;
      insertItem(db, {
        id: `${prefix}-T${idx + 1}`,
        objectiveId,
        kind: 'transfer',
        position: idx + 1,
        context: q.topicTag,
        stem: q.stem,
        figureSvg: null,
        targetMisconceptionId: targetId,
        options: q.options.map((o) => ({
          label: o.label,
          text: o.text,
          isCorrect: o.isCorrect,
          misconceptionId: o.isCorrect ? null : (codeToId.get(o.misconceptionCode!) ?? null),
        })),
      });
    });

    return {
      objectiveId,
      objective,
      misconceptionIds,
      diagnosticCount: draft.diagnosticItems.length,
      transferCount: draft.transferItems.length,
    };
  });
}

// ——— AI Önbellek (SHA-256) ———
export function getAiCache(db: DB, cacheKey: string): string | null {
  const r = db.prepare('SELECT response_json FROM ai_cache WHERE cache_key = ?').get(cacheKey) as
    | { response_json: string }
    | undefined;
  return r ? r.response_json : null;
}

export function setAiCache(db: DB, cacheKey: string, responseJson: string) {
  db.prepare(
    `INSERT OR REPLACE INTO ai_cache (cache_key, response_json, created_at)
     VALUES (?, ?, CURRENT_TIMESTAMP)`
  ).run(cacheKey, responseJson);
}

// ——— Cevap Anahtarı Güncelleme ———
export interface AnswerKeyUpdate {
  itemId: string;
  correctOptionLabel: OptionLabel;
}

export function getItemObjectiveId(db: DB, itemId: string): string | null {
  const r = db.prepare('SELECT objective_id FROM items WHERE id = ?').get(itemId) as
    | { objective_id: string }
    | undefined;
  return r ? r.objective_id : null;
}

/**
 * Bir kazanıma ait bir veya daha fazla sorunun doğru şıkkını atomik transaction içinde günceller.
 * Mevcut options CHECK kısıtını korur: yeni doğru şıkta is_correct=1, misconception_id=NULL olur;
 * eski doğru şık yanlış hâle gelirken yeni doğru şıkkın yanılgı referansını devralır.
 */
export function updateAnswerKeys(
  db: DB,
  objectiveId: string,
  updates: AnswerKeyUpdate[]
): { updatedCount: number; items: Item[] } {
  const itemStmt = db.prepare('SELECT id, target_misconception_id FROM items WHERE id = ? AND objective_id = ?');
  const optsStmt = db.prepare('SELECT label, is_correct, misconception_id FROM options WHERE item_id = ?');
  const firstMisRow = db
    .prepare('SELECT id FROM misconceptions WHERE objective_id = ? ORDER BY id LIMIT 1')
    .get(objectiveId) as { id: string } | undefined;
  const setWrong = db.prepare(
    'UPDATE options SET is_correct = 0, misconception_id = COALESCE(misconception_id, ?) WHERE item_id = ? AND label != ?'
  );
  const setCorrect = db.prepare(
    'UPDATE options SET is_correct = 1, misconception_id = NULL WHERE item_id = ? AND label = ?'
  );

  return tx(db, () => {
    let updatedCount = 0;
    for (const u of updates) {
      const itemRow = itemStmt.get(u.itemId, objectiveId) as
        | { id: string; target_misconception_id: string | null }
        | undefined;
      if (!itemRow) {
        throw Object.assign(new Error(`Soru bulunamadı: ${u.itemId}`), { code: 'ITEM_NOT_FOUND' });
      }

      const opts = optsStmt.all(u.itemId) as {
        label: OptionLabel;
        is_correct: number;
        misconception_id: string | null;
      }[];
      const nextOpt = opts.find((o) => o.label === u.correctOptionLabel);
      if (!nextOpt) {
        throw Object.assign(new Error(`Şık bulunamadı: ${u.itemId} (${u.correctOptionLabel})`), {
          code: 'OPTION_NOT_FOUND',
        });
      }

      const alreadyOnlyCorrect =
        Number(nextOpt.is_correct) === 1 && opts.filter((o) => Number(o.is_correct) === 1).length === 1;
      if (alreadyOnlyCorrect) continue;

      const fallbackMisId =
        nextOpt.misconception_id ??
        itemRow.target_misconception_id ??
        opts.find((o) => o.misconception_id !== null)?.misconception_id ??
        firstMisRow?.id ??
        null;

      setWrong.run(fallbackMisId, u.itemId, u.correctOptionLabel);
      setCorrect.run(u.itemId, u.correctOptionLabel);
      updatedCount++;
    }
    return { updatedCount, items: getItems(db, objectiveId) };
  });
}

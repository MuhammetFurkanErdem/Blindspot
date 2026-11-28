import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type DB = DatabaseSync;

export const TABLES = [
  'objectives',
  'misconceptions',
  'items',
  'options',
  'tickets',
  'responses',
  'retests',
  'ai_cache',
  'knowledge_chunks',
] as const;

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS objectives (
  id          TEXT PRIMARY KEY,
  code        TEXT NOT NULL,
  grade       INTEGER NOT NULL CHECK (grade BETWEEN 1 AND 12),
  subject     TEXT NOT NULL,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS misconceptions (
  id                   TEXT PRIMARY KEY,
  objective_id         TEXT NOT NULL REFERENCES objectives(id) ON DELETE CASCADE,
  title                TEXT NOT NULL,
  description          TEXT NOT NULL,
  skill_tag            TEXT,
  intervention_title   TEXT NOT NULL,
  intervention_minutes INTEGER NOT NULL CHECK (intervention_minutes BETWEEN 1 AND 15),
  intervention_steps   TEXT NOT NULL -- JSON string[]
);

CREATE TABLE IF NOT EXISTS items (
  id                      TEXT PRIMARY KEY,
  objective_id            TEXT NOT NULL REFERENCES objectives(id) ON DELETE CASCADE,
  kind                    TEXT NOT NULL CHECK (kind IN ('diagnostic', 'transfer')),
  position                INTEGER NOT NULL,
  context                 TEXT NOT NULL,
  stem                    TEXT NOT NULL,
  figure_svg              TEXT,
  target_misconception_id TEXT REFERENCES misconceptions(id),
  CHECK (kind = 'diagnostic' OR target_misconception_id IS NOT NULL),
  UNIQUE (objective_id, kind, position)
);

CREATE TABLE IF NOT EXISTS options (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id          TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  label            TEXT NOT NULL CHECK (label IN ('A', 'B', 'C', 'D')),
  text             TEXT NOT NULL,
  is_correct       INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
  misconception_id TEXT REFERENCES misconceptions(id),
  -- Doğru şıkkın yanılgısı olmaz; her yanlış şık bir yanılgıya bağlıdır.
  CHECK ((is_correct = 1 AND misconception_id IS NULL) OR (is_correct = 0 AND misconception_id IS NOT NULL)),
  UNIQUE (item_id, label)
);

CREATE TABLE IF NOT EXISTS tickets (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  objective_id  TEXT NOT NULL REFERENCES objectives(id),
  class_label   TEXT NOT NULL,
  student_count INTEGER NOT NULL CHECK (student_count BETWEEN 1 AND 60),
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS responses (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id    INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  student_no   INTEGER NOT NULL CHECK (student_no BETWEEN 1 AND 99),
  item_id      TEXT NOT NULL REFERENCES items(id),
  option_label TEXT NOT NULL CHECK (option_label IN ('A', 'B', 'C', 'D')),
  confidence   INTEGER NOT NULL CHECK (confidence IN (1, 2, 3)),
  UNIQUE (ticket_id, student_no, item_id)
);

CREATE TABLE IF NOT EXISTS retests (
  id                       INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id                INTEGER NOT NULL UNIQUE REFERENCES tickets(id) ON DELETE CASCADE,
  item_ids                 TEXT NOT NULL, -- JSON string[]
  target_misconception_ids TEXT NOT NULL, -- JSON string[]
  created_at               TEXT NOT NULL,
  scheduled_for            TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_cache (
  cache_key     TEXT PRIMARY KEY,
  response_json TEXT NOT NULL,
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  source_name    TEXT NOT NULL,
  category       TEXT NOT NULL CHECK (category IN ('maarif_guide', 'misconception_bank', 'uploaded_doc')),
  content        TEXT NOT NULL,
  embedding_json TEXT NOT NULL,
  created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_responses_ticket ON responses(ticket_id);
CREATE INDEX IF NOT EXISTS idx_options_item ON options(item_id);
CREATE INDEX IF NOT EXISTS idx_knowledge_category ON knowledge_chunks(category);
`;

/** Veritabanını açar, şemayı uygular ve eski DB dosyaları için güvenli migrasyon yapar. */
export function openDb(path: string = ':memory:'): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON;');
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA_SQL);
  // Mevcut SQLite dosyasında skill_tag sütunu yoksa güvenle ekle
  const misCols = (db.prepare('PRAGMA table_info(misconceptions)').all() as { name: string }[]).map((c) => c.name);
  if (!misCols.includes('skill_tag')) {
    db.exec('ALTER TABLE misconceptions ADD COLUMN skill_tag TEXT;');
  }
  return db;
}

/** Basit transaction yardımcısı. */
export function tx<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

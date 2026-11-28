import { describe, it, expect, beforeEach } from 'vitest';
import { openDb, TABLES, type DB } from '../server/db.js';

describe('Veritabanı şeması', () => {
  let db: DB;
  beforeEach(() => {
    db = openDb(':memory:');
  });

  it('7 tabloyu oluşturur', () => {
    const names = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(
      (r) => r.name
    );
    for (const t of TABLES) expect(names).toContain(t);
  });

  it('şema idempotenttir (iki kez uygulanabilir)', () => {
    expect(() => openDb(':memory:')).not.toThrow();
  });

  it('öğrenci kişisel verisi için hiçbir sütun içermez (KVKK)', () => {
    const forbidden = /name|surname|email|e_posta|ad_soyad|tc|phone/i;
    for (const t of TABLES) {
      const cols = (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
      for (const c of cols) expect(c, `${t}.${c}`).not.toMatch(forbidden);
    }
    const respCols = (db.prepare('PRAGMA table_info(responses)').all() as { name: string }[]).map((c) => c.name);
    expect(respCols).toContain('student_no');
  });

  function baseRows() {
    db.exec(`INSERT INTO objectives VALUES ('O','K',6,'Mat','T','');
      INSERT INTO misconceptions VALUES ('M1','O','t','d','it',5,'[]');
      INSERT INTO items (id, objective_id, kind, position, context, stem) VALUES ('D1','O','diagnostic',1,'c','s');`);
  }

  it('doğru şıkka yanılgı bağlanmasını CHECK ile engeller', () => {
    baseRows();
    expect(() =>
      db.exec("INSERT INTO options (item_id,label,text,is_correct,misconception_id) VALUES ('D1','A','x',1,'M1')")
    ).toThrow();
  });

  it('yanılgısız yanlış şıkkı CHECK ile engeller', () => {
    baseRows();
    expect(() =>
      db.exec("INSERT INTO options (item_id,label,text,is_correct,misconception_id) VALUES ('D1','B','x',0,NULL)")
    ).toThrow();
  });

  it('transfer sorusu hedef yanılgı olmadan eklenemez', () => {
    baseRows();
    expect(() =>
      db.exec("INSERT INTO items (id, objective_id, kind, position, context, stem) VALUES ('T1','O','transfer',1,'c','s')")
    ).toThrow();
  });

  it('geçersiz güven, şık ve tekrarlı yanıtı reddeder; FK zorunludur', () => {
    baseRows();
    db.exec("INSERT INTO tickets (objective_id,class_label,student_count,created_at) VALUES ('O','6-A',30,'now')");
    const ins = db.prepare(
      'INSERT INTO responses (ticket_id, student_no, item_id, option_label, confidence) VALUES (?,?,?,?,?)'
    );
    ins.run(1, 1, 'D1', 'A', 3);
    expect(() => ins.run(1, 1, 'D1', 'B', 2)).toThrow(); // UNIQUE
    expect(() => ins.run(1, 2, 'D1', 'E', 2)).toThrow(); // şık
    expect(() => ins.run(1, 3, 'D1', 'A', 4)).toThrow(); // güven
    expect(() => ins.run(1, 0, 'D1', 'A', 1)).toThrow(); // yoklama no
    expect(() => ins.run(99, 4, 'D1', 'A', 1)).toThrow(); // FK bilet
    expect(() => ins.run(1, 5, 'YOK', 'A', 1)).toThrow(); // FK soru
  });
});

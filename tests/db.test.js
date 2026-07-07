import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDb } from '../electron/db.js';

let db;
beforeEach(async () => { db = await openDb({ inMemory: true }); });

describe('persons/families', () => {
  it('CRUD 與家庭排序', () => {
    const fam = db.families.create({ name: '王宅' });
    db.persons.create({ name: '王二', lunar_year: 90, lunar_month: 2, lunar_day: 2, is_leap_month: 0, birth_hour: '辰', address: 'X', family_id: fam.id, family_order: 2 });
    db.persons.create({ name: '王大戶', lunar_year: 60, lunar_month: 1, lunar_day: 1, is_leap_month: 0, birth_hour: null, address: 'Y', family_id: fam.id, family_order: 1 });
    const f = db.families.list()[0];
    expect(f.members.map(m => m.name)).toEqual(['王大戶', '王二']); // 依 family_order
    const p = db.persons.list()[0];
    db.persons.update(p.id, { ...p, address: 'Z' });
    expect(db.persons.get(p.id).address).toBe('Z');
    db.persons.remove(p.id);
    expect(db.persons.list()).toHaveLength(1);
  });
});

describe('templates blob 與 fields JSON', () => {
  it('存取 BLOB 與欄位陣列', () => {
    const blob = new Uint8Array([1, 2, 3]);
    const t = db.templates.create({
      name: '太歲疏文', kind: 'personal', background_pdf: blob,
      paper_w: 297, paper_h: 420, bg_scale: 1, bg_dx: 0, bg_dy: 0,
      fields: [{ key: 'name', x: 1, y: 2, w: 3, h: 4, fontId: 1, fontSize: 14, direction: 'vertical', columnGap: 2, overflow: 'wrap' }],
    });
    const got = db.templates.get(t.id);
    expect([...got.background_pdf]).toEqual([1, 2, 3]);
    expect(got.fields[0].key).toBe('name');
    expect(db.templates.list()[0].background_pdf).toBeUndefined(); // list 不帶 blob
  });
});

describe('fonts 種子與 printers 校正', () => {
  it('首次開檔 seed 預設字體', () => {
    const fonts = db.fonts.list();
    expect(fonts).toHaveLength(1);
    expect(fonts[0].name).toBe('預設字體');
    expect(db.fonts.get(fonts[0].id).file.length).toBeGreaterThan(1_000_000);
  });
  it('檔案模式：create 回傳正確 id（sql.js export 會重開連線，不可在 persist 後才取 last_insert_rowid）', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'daotan5-')), 'test.db');
    const fdb = await openDb({ filePath: file });
    const fam = fdb.families.create({ name: '王宅' });
    expect(fam.id).toBe(1);
    const p = fdb.persons.create({ name: '王大戶', lunar_year: 60, lunar_month: 1, lunar_day: 1, family_id: fam.id, family_order: 1 });
    expect(p).not.toBeNull();
    expect(p.family_id).toBe(1);
    expect(fdb.families.list()[0].members.map(m => m.name)).toEqual(['王大戶']);
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  });
  it('printers upsert 以 (名稱,紙張) 為鍵', () => {
    db.printers.upsert({ printer_name: 'HP-A3', paper_size: 'A3', offset_x: -1.5, offset_y: 1 });
    db.printers.upsert({ printer_name: 'HP-A3', paper_size: 'A3', offset_x: -2, offset_y: 1 });
    expect(db.printers.list()).toHaveLength(1);
    expect(db.printers.get('HP-A3', 'A3').offset_x).toBe(-2);
  });
});

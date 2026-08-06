import initSqlJs from 'sql.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// 依序尋找存在的路徑，支援三種執行情境：
//   打包後 → process.resourcesPath（electron-builder extraResources 落點）
//   dev    → out/main 的上兩層專案根/resources
//   vitest → 由專案根執行的 cwd
const firstExisting = (...candidates) => candidates.find((p) => p && fs.existsSync(p));

const RES_DIRS = [
  process.resourcesPath && path.join(process.resourcesPath, 'resources'),
  path.resolve(__dirname, '..', '..', 'resources'),
  path.resolve('resources'),
].filter(Boolean);

const findResource = (name) => firstExisting(...RES_DIRS.map((d) => path.join(d, name)));

const FONT_SEED = () => new Uint8Array(fs.readFileSync(findResource('fonts.ttf')));

// sql.js 的 wasm：打包後由 extraResources 放到 resourcesPath/resources，dev/測試用 node_modules
const locateSqlWasm = (f) => firstExisting(
  ...RES_DIRS.map((d) => path.join(d, f)),
  path.resolve('node_modules/sql.js/dist', f),
  path.resolve(__dirname, '..', '..', 'node_modules/sql.js/dist', f),
) ?? path.resolve('node_modules/sql.js/dist', f);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS persons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  lunar_year INTEGER NOT NULL, lunar_month INTEGER NOT NULL, lunar_day INTEGER NOT NULL,
  is_leap_month INTEGER NOT NULL DEFAULT 0,
  birth_hour TEXT, address TEXT,
  family_id INTEGER, family_order INTEGER
);
CREATE TABLE IF NOT EXISTS families (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('personal','family')),
  background_pdf BLOB,
  paper_w REAL NOT NULL, paper_h REAL NOT NULL,
  bg_scale REAL NOT NULL DEFAULT 1, bg_dx REAL NOT NULL DEFAULT 0, bg_dy REAL NOT NULL DEFAULT 0,
  fields TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS fonts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, file BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS printers (
  printer_name TEXT NOT NULL, paper_size TEXT NOT NULL,
  offset_x REAL NOT NULL DEFAULT 0, offset_y REAL NOT NULL DEFAULT 0,
  calibrated_at TEXT,
  PRIMARY KEY (printer_name, paper_size)
);
`;

export async function openDb({ filePath, inMemory = false } = {}) {
  const SQL = await initSqlJs({ locateFile: locateSqlWasm });
  const existing = !inMemory && filePath && fs.existsSync(filePath) ? fs.readFileSync(filePath) : null;
  const sqldb = existing ? new SQL.Database(existing) : new SQL.Database();
  sqldb.run(SCHEMA);

  const persist = () => {
    if (inMemory || !filePath) return;
    const tmp = filePath + '.tmp';
    fs.writeFileSync(tmp, Buffer.from(sqldb.export()));
    fs.renameSync(tmp, filePath); // 原子寫入
  };

  const rows = (sql, params = []) => {
    const stmt = sqldb.prepare(sql);
    stmt.bind(params);
    const out = [];
    while (stmt.step()) out.push(stmt.getAsObject());
    stmt.free();
    return out;
  };
  // sql.js 的 export()（persist 內）會關閉重開連線、重置 last_insert_rowid，
  // 故必須在 persist 之前取得 rowid
  let _lastId = 0;
  const run = (sql, params = []) => {
    sqldb.run(sql, params);
    _lastId = rows('SELECT last_insert_rowid() AS id')[0].id;
    persist();
  };
  const lastId = () => _lastId;

  // 種子：fonts 空 → 塞預設字體
  if (rows('SELECT COUNT(*) AS c FROM fonts')[0].c === 0) {
    run('INSERT INTO fonts (name, file) VALUES (?, ?)', ['預設字體', FONT_SEED()]);
  }

  const persons = {
    list: () => rows('SELECT * FROM persons ORDER BY id'),
    get: (id) => rows('SELECT * FROM persons WHERE id=?', [id])[0] ?? null,
    create: (p) => {
      run(`INSERT INTO persons (name,lunar_year,lunar_month,lunar_day,is_leap_month,birth_hour,address,family_id,family_order)
           VALUES (?,?,?,?,?,?,?,?,?)`,
        [p.name, p.lunar_year, p.lunar_month, p.lunar_day, p.is_leap_month ?? 0,
         p.birth_hour ?? null, p.address ?? null, p.family_id ?? null, p.family_order ?? null]);
      return persons.get(lastId());
    },
    update: (id, p) => {
      run(`UPDATE persons SET name=?,lunar_year=?,lunar_month=?,lunar_day=?,is_leap_month=?,birth_hour=?,address=?,family_id=?,family_order=? WHERE id=?`,
        [p.name, p.lunar_year, p.lunar_month, p.lunar_day, p.is_leap_month ?? 0,
         p.birth_hour ?? null, p.address ?? null, p.family_id ?? null, p.family_order ?? null, id]);
      return persons.get(id);
    },
    remove: (id) => run('DELETE FROM persons WHERE id=?', [id]),
  };

  const families = {
    list: () => rows('SELECT * FROM families ORDER BY id').map((f) => ({
      ...f,
      members: rows('SELECT * FROM persons WHERE family_id=? ORDER BY family_order, id', [f.id]),
    })),
    create: ({ name }) => { run('INSERT INTO families (name) VALUES (?)', [name]); return { id: lastId(), name }; },
    update: (id, { name }) => run('UPDATE families SET name=? WHERE id=?', [name, id]),
    remove: (id) => { run('UPDATE persons SET family_id=NULL, family_order=NULL WHERE family_id=?', [id]); run('DELETE FROM families WHERE id=?', [id]); },
  };

  const parseTemplate = (t) => t && ({ ...t, fields: JSON.parse(t.fields) });
  const templates = {
    list: () => rows('SELECT id,name,kind,paper_w,paper_h,bg_scale,bg_dx,bg_dy,fields FROM templates ORDER BY id').map(parseTemplate),
    get: (id) => parseTemplate(rows('SELECT * FROM templates WHERE id=?', [id])[0] ?? null),
    create: (t) => {
      run(`INSERT INTO templates (name,kind,background_pdf,paper_w,paper_h,bg_scale,bg_dx,bg_dy,fields) VALUES (?,?,?,?,?,?,?,?,?)`,
        [t.name, t.kind, t.background_pdf ?? null, t.paper_w, t.paper_h,
         t.bg_scale ?? 1, t.bg_dx ?? 0, t.bg_dy ?? 0, JSON.stringify(t.fields ?? [])]);
      return templates.get(lastId());
    },
    update: (id, t) => {
      run(`UPDATE templates SET name=?,kind=?,background_pdf=?,paper_w=?,paper_h=?,bg_scale=?,bg_dx=?,bg_dy=?,fields=? WHERE id=?`,
        [t.name, t.kind, t.background_pdf ?? null, t.paper_w, t.paper_h,
         t.bg_scale ?? 1, t.bg_dx ?? 0, t.bg_dy ?? 0, JSON.stringify(t.fields ?? []), id]);
      return templates.get(id);
    },
    remove: (id) => run('DELETE FROM templates WHERE id=?', [id]),
  };

  const fonts = {
    list: () => rows('SELECT id,name FROM fonts ORDER BY id'),
    get: (id) => rows('SELECT * FROM fonts WHERE id=?', [id])[0] ?? null,
    create: ({ name, file }) => { run('INSERT INTO fonts (name,file) VALUES (?,?)', [name, file]); return { id: lastId(), name }; },
    remove: (id) => run('DELETE FROM fonts WHERE id=?', [id]),
  };

  const printers = {
    list: () => rows('SELECT * FROM printers ORDER BY printer_name, paper_size'),
    get: (name, size) => rows('SELECT * FROM printers WHERE printer_name=? AND paper_size=?', [name, size])[0] ?? null,
    upsert: ({ printer_name, paper_size, offset_x, offset_y }) =>
      run(`INSERT INTO printers (printer_name,paper_size,offset_x,offset_y,calibrated_at) VALUES (?,?,?,?,datetime('now'))
           ON CONFLICT(printer_name,paper_size) DO UPDATE SET offset_x=excluded.offset_x, offset_y=excluded.offset_y, calibrated_at=excluded.calibrated_at`,
        [printer_name, paper_size, offset_x, offset_y]),
  };

  return {
    persons, families, templates, fonts, printers,
    backupTo: (dest) => { persist(); fs.copyFileSync(filePath, dest); },
  };
}

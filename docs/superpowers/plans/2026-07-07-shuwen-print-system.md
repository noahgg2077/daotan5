# 疏文套印系統（玄法道壇 5.0）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建一個 Electron 桌面應用，把信眾資料（姓名/農曆生辰/住址）以「預覽即成品」的唯一渲染管線，準確套印到預印 A3 疏文紙上。

**Architecture:** 唯一渲染管線 `renderPdf()` 產出「只含變動文字」的 PDF bytes——編輯預覽、匯出、送印都是這份 bytes（送印時僅多帶印表機偏移參數）。底圖（疏文紙掃描）只是編輯器的視覺參考層，永不進輸出。純邏輯（直書排版/欄位映射/農曆）與 Electron 殼分離，全部可用 vitest 在 Node 測。

**Tech Stack:** Electron + electron-vite + React 18、pdf-lib + @pdf-lib/fontkit（產 PDF）、pdfjs-dist（預覽渲染）、sql.js（WASM SQLite，免原生模組 ABI 地獄）、pdf-to-printer（Windows 靜默列印）、vitest。

**Spec:** `docs/superpowers/specs/2026-07-07-shuwen-print-design.md`（本計畫的唯一需求來源）

## Global Constraints

- 座標全程 **mm**（紙張物理座標，原點=紙左上角，x 向右、y 向下）；只有 render 內部最後一步換 PDF pt（`pt = mm * 72 / 25.4`）
- 輸出 PDF **只含變動文字**，不含底圖（紙上已預印固定層）
- 渲染必須**確定性**：同輸入 → 同 bytes（固定 CreationDate/Producer）
- 時辰空 → 印「**吉**」
- 戶長 = `family_order = 1`；家庭模板成員上限 member_1～member_10
- 預設紙張 A3（297×420mm）；紙張尺寸選項：A3/A4 直橫 + 自訂 mm
- 錯誤永遠明講不吞：缺必填標紅擋人、字體缺失擋印不替換
- 所有 UI 文字繁體中文
- 資產移植來源：`../玄法道壇4.0/frontend/public/fonts.ttf`、`shuwen-template.pdf`、`../玄法道壇4.0/backend/src/utils/calendar.js`
- 打包安裝檔（electron-builder installer）**不在本計畫範圍**；以 `npm run dev` 運行

---

### Task 1: 專案骨架（electron-vite + React + vitest）

**Files:**
- Create: `package.json`, `electron.vite.config.mjs`, `index.html`, `.gitignore`
- Create: `electron/main.js`, `electron/preload.js`
- Create: `src/main.jsx`, `src/App.jsx`, `src/index.css`
- Create: `tests/smoke.test.js`
- Create: `resources/fonts.ttf`, `resources/shuwen-template.pdf`（自 4.0 複製）

**Interfaces:**
- Produces: 可 `npm run dev` 開出視窗的 Electron 應用；`npm test` 可跑 vitest；`resources/` 內含測試/種子資產

- [ ] **Step 1: 建立 package.json 與設定檔**

`package.json`:
```json
{
  "name": "daotan5",
  "version": "0.1.0",
  "private": true,
  "main": "out/main/main.js",
  "type": "module",
  "scripts": {
    "dev": "electron-vite dev",
    "build": "electron-vite build",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dependencies": {
    "@pdf-lib/fontkit": "^1.1.1",
    "lunar-javascript": "^1.4.5",
    "pdf-lib": "^1.17.1",
    "pdf-to-printer": "^5.6.0",
    "pdfjs-dist": "^3.11.174",
    "react": "^18.2.0",
    "react-dom": "^18.2.0",
    "sql.js": "^1.10.2"
  },
  "devDependencies": {
    "@vitejs/plugin-react": "^4.2.1",
    "electron": "^31.0.0",
    "electron-vite": "^2.3.0",
    "vite": "^5.3.0",
    "vitest": "^1.6.0"
  }
}
```

`electron.vite.config.mjs`:
```js
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: { lib: { entry: 'electron/main.js' } },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { lib: { entry: 'electron/preload.js' } },
  },
  renderer: {
    root: '.',
    plugins: [react()],
    build: { rollupOptions: { input: 'index.html' } },
  },
});
```

`.gitignore`:
```
node_modules/
out/
dist/
*.local
```

- [ ] **Step 2: 最小 main / preload / renderer**

`electron/main.js`:
```js
import { app, BrowserWindow } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    webPreferences: { preload: path.join(__dirname, '../preload/preload.mjs') },
  });
  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    win.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
```

`electron/preload.js`:
```js
import { contextBridge } from 'electron';
contextBridge.exposeInMainWorld('api', { ping: () => 'pong' });
```

`index.html`:
```html
<!doctype html>
<html lang="zh-Hant">
  <head><meta charset="UTF-8" /><title>玄法道壇 5.0</title></head>
  <body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body>
</html>
```

`src/main.jsx`:
```jsx
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';
createRoot(document.getElementById('root')).render(<App />);
```

`src/App.jsx`:
```jsx
export default function App() {
  return <h1>玄法道壇 5.0 — 疏文套印</h1>;
}
```

`src/index.css`:
```css
* { box-sizing: border-box; }
body { margin: 0; font-family: "Microsoft JhengHei", sans-serif; background: #faf7f0; color: #333; }
nav { display: flex; gap: 1rem; padding: .6rem 1rem; background: #7a1f1f; }
nav a { color: #fff; text-decoration: none; padding: .3rem .8rem; border-radius: 4px; }
nav a.active { background: rgba(255,255,255,.25); }
main { padding: 1rem; }
button { cursor: pointer; padding: .35rem .8rem; border: 1px solid #b58f4a; background: #fff; border-radius: 4px; }
button.primary { background: #7a1f1f; color: #fff; border-color: #7a1f1f; }
table { border-collapse: collapse; width: 100%; background: #fff; }
th, td { border: 1px solid #ddd; padding: .4rem .6rem; text-align: left; }
.error-row { background: #ffe8e8; }
.tag-red { color: #c0392b; font-weight: bold; }
input, select { padding: .3rem; border: 1px solid #ccc; border-radius: 4px; }
.modal-mask { position: fixed; inset: 0; background: rgba(0,0,0,.4); display: flex; align-items: center; justify-content: center; }
.modal { background: #fff; padding: 1.2rem; border-radius: 8px; min-width: 420px; max-height: 90vh; overflow: auto; }
```

- [ ] **Step 3: 複製資產＋煙霧測試**

```bash
mkdir resources tests
cp "../玄法道壇4.0/frontend/public/fonts.ttf" resources/fonts.ttf
cp "../玄法道壇4.0/frontend/public/shuwen-template.pdf" resources/shuwen-template.pdf
```

`tests/smoke.test.js`:
```js
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

describe('專案骨架', () => {
  it('資產已移植', () => {
    expect(fs.statSync('resources/fonts.ttf').size).toBeGreaterThan(1_000_000);
    expect(fs.statSync('resources/shuwen-template.pdf').size).toBeGreaterThan(100_000);
  });
});
```

- [ ] **Step 4: 安裝並驗證**

Run: `npm install`（Windows 上 sql.js/pdf-to-printer 皆無原生編譯，應無錯誤）
Run: `npm test` → Expected: 1 passed
Run: `npm run dev` → Expected: 開出視窗顯示「玄法道壇 5.0 — 疏文套印」

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "chore: electron-vite + react + vitest 骨架，移植 4.0 字體與疏文模板資產"
```

---

### Task 2: calendar.js 器官移植（農曆/生肖/干支/虛歲/時辰）

**Files:**
- Create: `src/core/calendar.js`
- Test: `tests/calendar.test.js`

**Interfaces:**
- Produces:
  - `currentROCYear(): number`
  - `zodiacOf(rocYear): string`、`stemBranchOf(rocYear): string`、`nominalAge(rocYear, nowRocYear?): number`
  - `lunarToSolar(rocYear, month, day, isLeapMonth): string|null`（'YYYY-MM-DD'）
  - `solarToLunar(adYear, month, day): {rocYear, month, day, isLeapMonth}|null`
  - `BIRTH_HOURS: string[]`（['子','丑','寅','卯','辰','巳','午','未','申','酉','戌','亥']）
  - `hourLabel(birthHour: string|null): string` — 空/null → `'吉'`

- [ ] **Step 1: 寫失敗測試**

`tests/calendar.test.js`:
```js
import { describe, it, expect } from 'vitest';
import {
  zodiacOf, stemBranchOf, nominalAge,
  lunarToSolar, solarToLunar, BIRTH_HOURS, hourLabel,
} from '../src/core/calendar.js';

describe('calendar 核心', () => {
  it('民國89年（西元2000）＝庚辰龍', () => {
    expect(zodiacOf(89)).toBe('龍');
    expect(stemBranchOf(89)).toBe('庚辰');
  });
  it('民國73年（西元1984）＝甲子鼠', () => {
    expect(stemBranchOf(73)).toBe('甲子');
    expect(zodiacOf(73)).toBe('鼠');
  });
  it('虛歲＝當前民國年−生年＋1', () => {
    expect(nominalAge(89, 115)).toBe(27);
  });
  it('農曆→國曆：民國89年正月初一＝2000-02-05', () => {
    expect(lunarToSolar(89, 1, 1, false)).toBe('2000-02-05');
  });
  it('國曆→農曆 反向一致', () => {
    expect(solarToLunar(2000, 2, 5)).toEqual({ rocYear: 89, month: 1, day: 1, isLeapMonth: false });
  });
  it('無效日期回 null', () => {
    expect(lunarToSolar(89, 13, 40, false)).toBeNull();
  });
  it('十二時辰完整', () => {
    expect(BIRTH_HOURS).toHaveLength(12);
    expect(BIRTH_HOURS[0]).toBe('子');
  });
  it('BR1：時辰空 → 吉', () => {
    expect(hourLabel(null)).toBe('吉');
    expect(hourLabel('')).toBe('吉');
    expect(hourLabel('辰')).toBe('辰');
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run tests/calendar.test.js`
Expected: FAIL（模組不存在）

- [ ] **Step 3: 實作（自 4.0 移植＋補時辰）**

`src/core/calendar.js`:
```js
// 自 4.0 backend/src/utils/calendar.js 移植，ESM 化＋補時辰規則
import pkg from 'lunar-javascript';
const { Lunar, Solar } = pkg;

const ZODIAC   = ['鼠','牛','虎','兔','龍','蛇','馬','羊','猴','雞','狗','豬'];
const HEAVENLY = ['甲','乙','丙','丁','戊','己','庚','辛','壬','癸'];
const EARTHLY  = ['子','丑','寅','卯','辰','巳','午','未','申','酉','戌','亥'];

export const BIRTH_HOURS = [...EARTHLY];

export function currentROCYear() { return new Date().getFullYear() - 1911; }

const idx12 = (rocY) => (((rocY + 1911) - 4) % 12 + 12) % 12;
const idx10 = (rocY) => (((rocY + 1911) - 4) % 10 + 10) % 10;

export function zodiacOf(rocYear)     { return ZODIAC[idx12(rocYear)]; }
export function stemBranchOf(rocYear) { return HEAVENLY[idx10(rocYear)] + EARTHLY[idx12(rocYear)]; }
export function nominalAge(rocYear, nowRocYear = currentROCYear()) { return nowRocYear - rocYear + 1; }

// BR1：時辰空 → 印「吉」
export function hourLabel(birthHour) { return birthHour ? birthHour : '吉'; }

export function lunarToSolar(rocYear, month, day, isLeapMonth = false) {
  try {
    const s = Lunar.fromYmd(rocYear + 1911, isLeapMonth ? -month : month, day).getSolar();
    return `${s.getYear()}-${String(s.getMonth()).padStart(2, '0')}-${String(s.getDay()).padStart(2, '0')}`;
  } catch { return null; }
}

export function solarToLunar(adYear, month, day) {
  try {
    const l = Solar.fromYmd(adYear, month, day).getLunar();
    return { rocYear: l.getYear() - 1911, month: Math.abs(l.getMonth()), day: l.getDay(), isLeapMonth: l.getMonth() < 0 };
  } catch { return null; }
}
```

- [ ] **Step 4: 跑測試確認通過**

Run: `npx vitest run tests/calendar.test.js` → Expected: 8 passed

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: 移植農曆/生肖/干支引擎，補時辰與吉時規則(BR1)"
```

---

### Task 3: 直書換列排版引擎（layout.js）＋ mm/pt 單位

**Files:**
- Create: `src/core/units.js`, `src/core/layout.js`
- Test: `tests/layout.test.js`

**Interfaces:**
- Consumes: 無
- Produces:
  - `mmToPt(mm): number`、`ptToMm(pt): number`
  - `layoutField(text, field): { placements: [{ch, xMm, yMm, sizePt}], overflowed: boolean, usedFontSize: number }`
  - `field` 形狀（也是模板 fields JSON 的元素）：
    `{ key, x, y, w, h, fontId, fontSize, direction:'vertical'|'horizontal', columnGap, overflow:'wrap'|'shrink'|'warn', minFontSize? }`
  - 座標約定：placements 的 `xMm,yMm` 是**字格左上角**（原點=紙左上、y 向下）；字格為正方 em（邊長 = 字級換算 mm）

- [ ] **Step 1: 寫失敗測試**

`tests/layout.test.js`:
```js
import { describe, it, expect } from 'vitest';
import { mmToPt, ptToMm } from '../src/core/units.js';
import { layoutField } from '../src/core/layout.js';

const box = (over = {}) => ({
  key: 'address', x: 100, y: 50, w: 30, h: 40,
  fontId: 1, fontSize: 14, direction: 'vertical', columnGap: 2,
  overflow: 'wrap', minFontSize: 8, ...over,
});

describe('units', () => {
  it('mm↔pt 互換', () => {
    expect(mmToPt(25.4)).toBeCloseTo(72, 6);
    expect(ptToMm(72)).toBeCloseTo(25.4, 6);
  });
});

describe('直書排版', () => {
  it('從框右上角開始、由上往下', () => {
    const { placements } = layoutField('王小明', box());
    const cell = ptToMm(14); // ≈4.94mm
    // 第一字：框右緣往左一個字格
    expect(placements[0].xMm).toBeCloseTo(100 + 30 - cell, 4);
    expect(placements[0].yMm).toBeCloseTo(50, 4);
    // 第二字在第一字正下方
    expect(placements[1].xMm).toBeCloseTo(placements[0].xMm, 6);
    expect(placements[1].yMm).toBeCloseTo(50 + cell, 4);
  });

  it('觸底換列：往左另起一列', () => {
    const f = box();           // h=40mm, cell≈4.94 → 每列 8 字
    const text = '一二三四五六七八九';
    const { placements } = layoutField(text, f);
    const cell = ptToMm(14);
    expect(placements[8].yMm).toBeCloseTo(50, 4);                       // 第9字回到頂
    expect(placements[8].xMm).toBeCloseTo(placements[0].xMm - cell - 2, 4); // 左移一列(含列距2mm)
  });

  it('驗收#2：50字住址在 30mm 寬框內換 3 列排下（縮字後）', () => {
    const f = box({ overflow: 'shrink', h: 60 });
    const text = '臺'.repeat(50);
    const r = layoutField(text, f);
    expect(r.overflowed).toBe(false);
    expect(r.placements).toHaveLength(50);
    expect(r.usedFontSize).toBeLessThan(14);
    // 全部字格都在框內
    const cell = ptToMm(r.usedFontSize);
    for (const p of r.placements) {
      expect(p.xMm).toBeGreaterThanOrEqual(f.x - 1e-6);
      expect(p.xMm + cell).toBeLessThanOrEqual(f.x + f.w + 1e-6);
      expect(p.yMm + cell).toBeLessThanOrEqual(f.y + f.h + 1e-6);
    }
  });

  it('wrap 塞不下 → 仍全部排出但 overflowed=true', () => {
    const r = layoutField('臺'.repeat(100), box());
    expect(r.overflowed).toBe(true);
    expect(r.placements).toHaveLength(100);
  });

  it('shrink 到最小字級仍不夠 → overflowed=true', () => {
    const r = layoutField('臺'.repeat(500), box({ overflow: 'shrink' }));
    expect(r.overflowed).toBe(true);
    expect(r.usedFontSize).toBe(8);
  });

  it('橫書：由左往右、觸右緣換行往下', () => {
    const f = box({ direction: 'horizontal', w: 20, h: 30 }); // cell≈4.94 → 每行4字
    const { placements } = layoutField('甲乙丙丁戊', f);
    expect(placements[0].xMm).toBeCloseTo(100, 4);
    expect(placements[0].yMm).toBeCloseTo(50, 4);
    expect(placements[4].xMm).toBeCloseTo(100, 4);         // 第5字換行回左
    const cell = ptToMm(14);
    expect(placements[4].yMm).toBeCloseTo(50 + cell + 2, 4);
  });

  it('空字串：無 placements、不溢出', () => {
    const r = layoutField('', box());
    expect(r.placements).toHaveLength(0);
    expect(r.overflowed).toBe(false);
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run tests/layout.test.js` → Expected: FAIL（模組不存在）

- [ ] **Step 3: 實作**

`src/core/units.js`:
```js
export const mmToPt = (mm) => (mm * 72) / 25.4;
export const ptToMm = (pt) => (pt * 25.4) / 72;
```

`src/core/layout.js`:
```js
import { ptToMm } from './units.js';

// 以指定字級嘗試排版；回傳 placements 與是否溢出框
function tryLayout(text, f, sizePt) {
  const cell = ptToMm(sizePt);          // 正方 em 字格邊長 (mm)
  const chars = [...text];
  const placements = [];
  let overflowed = false;

  if (f.direction === 'horizontal') {
    const perRow = Math.max(1, Math.floor(f.w / cell));
    for (let i = 0; i < chars.length; i++) {
      const row = Math.floor(i / perRow), col = i % perRow;
      const xMm = f.x + col * cell;
      const yMm = f.y + row * (cell + f.columnGap);
      if (yMm + cell > f.y + f.h + 1e-9) overflowed = true;
      placements.push({ ch: chars[i], xMm, yMm, sizePt });
    }
  } else {
    // 直書：右上角起、由上往下；觸底往左另起一列
    const perCol = Math.max(1, Math.floor(f.h / cell));
    for (let i = 0; i < chars.length; i++) {
      const col = Math.floor(i / perCol), row = i % perCol;
      const xMm = f.x + f.w - cell - col * (cell + f.columnGap);
      const yMm = f.y + row * cell;
      if (xMm < f.x - 1e-9) overflowed = true;
      placements.push({ ch: chars[i], xMm, yMm, sizePt });
    }
  }
  return { placements, overflowed };
}

// 對外：依欄位框與溢出策略排版
export function layoutField(text, field) {
  const str = text ?? '';
  if (str.length === 0) return { placements: [], overflowed: false, usedFontSize: field.fontSize };

  if (field.overflow === 'shrink') {
    const min = field.minFontSize ?? 8;
    for (let size = field.fontSize; size >= min; size -= 0.5) {
      const r = tryLayout(str, field, size);
      if (!r.overflowed) return { ...r, usedFontSize: size };
    }
    const r = tryLayout(str, field, min);
    return { ...r, usedFontSize: min };
  }
  // 'wrap' 與 'warn' 排版行為相同（warn 由套印流程擋下）
  const r = tryLayout(str, field, field.fontSize);
  return { ...r, usedFontSize: field.fontSize };
}
```

- [ ] **Step 4: 跑測試確認通過**

Run: `npx vitest run tests/layout.test.js` → Expected: 9 passed

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: 直書換列/橫書排版引擎與 mm-pt 單位（含 wrap/shrink/warn 溢出策略）"
```

---

### Task 4: 欄位映射（fieldmap.js）— 資料 → 欄位值 ＋ 缺漏檢核

**Files:**
- Create: `src/core/fieldmap.js`
- Test: `tests/fieldmap.test.js`

**Interfaces:**
- Consumes: `calendar.js`（zodiacOf/stemBranchOf/nominalAge/hourLabel/currentROCYear）
- Produces:
  - `PERSONAL_FIELD_DEFS` / `FAMILY_FIELD_DEFS`：`[{key, label}]`（模板編輯器的可用欄位清單）
  - `buildRecord({kind, person, members, today}) → { values: {key: string}, issues: [{key, message}] }`
    - `kind`: `'personal'` | `'family'`；`today` 可注入（測試用），預設今天
    - personal keys: `name,address,lunar_year,lunar_month,lunar_day,birth_hour,today_year,today_month,today_day,stem_branch,zodiac,nominal_age`
    - family keys: `today_year,today_month,today_day,address` + `member_{1..10}_{name,year,month,day,hour}`
    - `issues`：缺姓名/缺住址（模板用到才算）等；家庭 >10 人 → issue `{key:'members', message:'第11人起不會出現'}`

- [ ] **Step 1: 寫失敗測試**

`tests/fieldmap.test.js`:
```js
import { describe, it, expect } from 'vitest';
import { buildRecord, PERSONAL_FIELD_DEFS, FAMILY_FIELD_DEFS } from '../src/core/fieldmap.js';

const person = {
  name: '王小明', lunar_year: 89, lunar_month: 1, lunar_day: 1,
  is_leap_month: 0, birth_hour: null, address: '臺中市西屯區文心路三段100號',
};
const today = { rocYear: 115, month: 7, day: 7 };

describe('個人欄位映射', () => {
  it('基本欄位與衍生欄位', () => {
    const { values } = buildRecord({ kind: 'personal', person, today });
    expect(values.name).toBe('王小明');
    expect(values.lunar_year).toBe('89');
    expect(values.birth_hour).toBe('吉');          // BR1
    expect(values.stem_branch).toBe('庚辰');
    expect(values.zodiac).toBe('龍');
    expect(values.nominal_age).toBe('27');
    expect(values.today_year).toBe('115');
  });
  it('缺住址 → issue', () => {
    const { issues } = buildRecord({ kind: 'personal', person: { ...person, address: '' }, today });
    expect(issues.some(i => i.key === 'address')).toBe(true);
  });
});

describe('家庭欄位映射', () => {
  const members = [
    { ...person, name: '王大戶', family_order: 1 },
    { ...person, name: '王二', family_order: 2, birth_hour: '辰' },
  ];
  it('member_1=戶長、時辰吉/實值、不足補空白', () => {
    const { values } = buildRecord({ kind: 'family', members, today });
    expect(values.member_1_name).toBe('王大戶');
    expect(values.member_1_hour).toBe('吉');
    expect(values.member_2_hour).toBe('辰');
    expect(values.member_3_name).toBe('');
    expect(values.address).toBe(person.address);   // 取戶長住址
  });
  it('BR3：超過10人 → issue 明講', () => {
    const many = Array.from({ length: 11 }, (_, i) => ({ ...person, name: `人${i + 1}`, family_order: i + 1 }));
    const { issues } = buildRecord({ kind: 'family', members: many, today });
    expect(issues.some(i => i.key === 'members' && i.message.includes('11'))).toBe(true);
  });
});

describe('欄位定義清單', () => {
  it('個人/家庭欄位定義完整', () => {
    expect(PERSONAL_FIELD_DEFS.map(d => d.key)).toContain('stem_branch');
    expect(FAMILY_FIELD_DEFS.map(d => d.key)).toContain('member_10_hour');
    expect(FAMILY_FIELD_DEFS.length).toBe(4 + 50); // today×3+address + 10人×5欄
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run tests/fieldmap.test.js` → Expected: FAIL

- [ ] **Step 3: 實作**

`src/core/fieldmap.js`:
```js
import { zodiacOf, stemBranchOf, nominalAge, hourLabel, currentROCYear } from './calendar.js';

export const PERSONAL_FIELD_DEFS = [
  { key: 'name',        label: '信士姓名' },
  { key: 'address',     label: '住址' },
  { key: 'lunar_year',  label: '農曆生年' },
  { key: 'lunar_month', label: '農曆生月' },
  { key: 'lunar_day',   label: '農曆生日' },
  { key: 'birth_hour',  label: '時辰' },
  { key: 'today_year',  label: '今日民國年' },
  { key: 'today_month', label: '今日月' },
  { key: 'today_day',   label: '今日日' },
  { key: 'stem_branch', label: '天干地支' },
  { key: 'zodiac',      label: '生肖' },
  { key: 'nominal_age', label: '虛歲' },
];

export const FAMILY_FIELD_DEFS = [
  { key: 'today_year',  label: '今日民國年' },
  { key: 'today_month', label: '今日月' },
  { key: 'today_day',   label: '今日日' },
  { key: 'address',     label: '住址（戶長）' },
  ...Array.from({ length: 10 }, (_, i) => i + 1).flatMap((n) => [
    { key: `member_${n}_name`,  label: `成員${n}-姓名` },
    { key: `member_${n}_year`,  label: `成員${n}-生年` },
    { key: `member_${n}_month`, label: `成員${n}-生月` },
    { key: `member_${n}_day`,   label: `成員${n}-生日` },
    { key: `member_${n}_hour`,  label: `成員${n}-時辰` },
  ]),
];

const todayDefault = () => {
  const d = new Date();
  return { rocYear: currentROCYear(), month: d.getMonth() + 1, day: d.getDate() };
};

export function buildRecord({ kind, person, members, today = todayDefault() }) {
  const issues = [];
  const values = {
    today_year: String(today.rocYear),
    today_month: String(today.month),
    today_day: String(today.day),
  };

  if (kind === 'personal') {
    const p = person;
    if (!p.name) issues.push({ key: 'name', message: '缺姓名' });
    if (!p.address) issues.push({ key: 'address', message: '缺住址' });
    Object.assign(values, {
      name: p.name || '',
      address: p.address || '',
      lunar_year: String(p.lunar_year ?? ''),
      lunar_month: String(p.lunar_month ?? ''),
      lunar_day: String(p.lunar_day ?? ''),
      birth_hour: hourLabel(p.birth_hour),
      stem_branch: stemBranchOf(p.lunar_year),
      zodiac: zodiacOf(p.lunar_year),
      nominal_age: String(nominalAge(p.lunar_year, today.rocYear)),
    });
    return { values, issues };
  }

  // family：依 family_order 排序，member_1=戶長
  const sorted = [...(members ?? [])].sort((a, b) => a.family_order - b.family_order);
  if (sorted.length > 10) issues.push({ key: 'members', message: `家庭有 ${sorted.length} 人，第11人起不會出現在疏文上` });
  const head = sorted[0];
  values.address = head?.address || '';
  if (head && !head.address) issues.push({ key: 'address', message: '戶長缺住址' });

  for (let n = 1; n <= 10; n++) {
    const m = sorted[n - 1];
    values[`member_${n}_name`]  = m?.name || '';
    values[`member_${n}_year`]  = m ? String(m.lunar_year) : '';
    values[`member_${n}_month`] = m ? String(m.lunar_month) : '';
    values[`member_${n}_day`]   = m ? String(m.lunar_day) : '';
    values[`member_${n}_hour`]  = m ? hourLabel(m.birth_hour) : '';
  }
  return { values, issues };
}
```

- [ ] **Step 4: 跑測試確認通過**

Run: `npx vitest run tests/fieldmap.test.js` → Expected: 6 passed

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: 欄位映射與缺漏檢核（BR1 吉時、BR3 家庭排序與>10人警示）"
```

---

### Task 5: 唯一渲染管線（render.js）— 確定性 PDF 產生

**Files:**
- Create: `src/core/render.js`
- Test: `tests/render.test.js`

**Interfaces:**
- Consumes: `layout.js` 的 `layoutField`、`units.js` 的 `mmToPt`
- Produces:
  - `renderPdf({ paperW, paperH, fields, records, fontBytesById, offset }) → Promise<Uint8Array>`
    - `records`: 值映射陣列（`buildRecord().values`），**一筆一頁**
    - `fontBytesById`: `{ [fontId]: Uint8Array }`
    - `offset`: `{dx, dy}` mm，預設 `{dx:0, dy:0}`（列印校正用；預覽/匯出=0）
    - 輸出：只含變動文字、無底圖；固定 metadata（確定性）
  - `renderCalibrationPdf({ paperW, paperH }) → Promise<Uint8Array>`：四角距紙緣 30mm 十字線校正頁
  - `renderOverflows({ fields, record }) → [{key, overflowed}]`：供 UI 標紅（不產 PDF、純 layout）

- [ ] **Step 1: 寫失敗測試**

`tests/render.test.js`:
```js
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { renderPdf, renderCalibrationPdf, renderOverflows } from '../src/core/render.js';
import { mmToPt } from '../src/core/units.js';

const fontBytes = new Uint8Array(fs.readFileSync('resources/fonts.ttf'));
const A3 = { paperW: 297, paperH: 420 };
const fields = [
  { key: 'name', x: 200, y: 60, w: 15, h: 80, fontId: 1, fontSize: 18, direction: 'vertical', columnGap: 2, overflow: 'wrap' },
  { key: 'address', x: 60, y: 60, w: 20, h: 100, fontId: 1, fontSize: 12, direction: 'vertical', columnGap: 2, overflow: 'wrap' },
];
const records = [
  { name: '王小明', address: '臺中市西屯區文心路三段100號' },
  { name: '李四',   address: '彰化縣員林市中山路50號' },
];

describe('唯一渲染管線', () => {
  it('產出正確頁數與 A3 尺寸', async () => {
    const bytes = await renderPdf({ ...A3, fields, records, fontBytesById: { 1: fontBytes } });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(2);
    const { width, height } = doc.getPage(0).getSize();
    expect(width).toBeCloseTo(mmToPt(297), 1);
    expect(height).toBeCloseTo(mmToPt(420), 1);
  });

  it('驗收#1 確定性：同輸入 → 同 bytes', async () => {
    const args = { ...A3, fields, records, fontBytesById: { 1: fontBytes } };
    const a = await renderPdf(args);
    const b = await renderPdf(args);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it('offset 會改變輸出（校正補償生效）', async () => {
    const base = { ...A3, fields, records, fontBytesById: { 1: fontBytes } };
    const a = await renderPdf(base);
    const b = await renderPdf({ ...base, offset: { dx: -1.5, dy: 1 } });
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });

  it('校正頁可產出且為單頁', async () => {
    const bytes = await renderCalibrationPdf(A3);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
  });

  it('renderOverflows 回報溢出欄位', () => {
    const tight = [{ ...fields[1], h: 10 }]; // 高10mm塞不下長住址
    const r = renderOverflows({ fields: tight, record: records[0] });
    expect(r.find(o => o.key === 'address').overflowed).toBe(true);
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run tests/render.test.js` → Expected: FAIL

- [ ] **Step 3: 實作**

`src/core/render.js`:
```js
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { layoutField } from './layout.js';
import { mmToPt } from './units.js';

const FIXED_DATE = new Date('2000-01-01T00:00:00.000Z'); // 確定性：固定 metadata

function setDeterministicMeta(doc) {
  doc.setCreationDate(FIXED_DATE);
  doc.setModificationDate(FIXED_DATE);
  doc.setProducer('daotan5');
  doc.setCreator('daotan5');
}

// 把一個欄位的 placements 畫到頁面。座標系換算集中在此一處：
// 版面座標(mm, 原點左上, y向下) → PDF(pt, 原點左下, y向上)
function drawPlacements(page, placements, font, paperH, offset) {
  for (const p of placements) {
    const sizePt = p.sizePt;
    const cellPt = sizePt; // 字格 = em 正方
    const ascent = font.heightAtSize(sizePt, { descender: false });
    const chW = font.widthOfTextAtSize(p.ch, sizePt);
    const xPt = mmToPt(p.xMm + offset.dx) + (cellPt - chW) / 2;       // 字格內水平置中
    const yTopPt = mmToPt(paperH) - mmToPt(p.yMm + offset.dy);         // y 翻轉
    page.drawText(p.ch, { x: xPt, y: yTopPt - ascent, size: sizePt, font, color: rgb(0, 0, 0) });
  }
}

export async function renderPdf({ paperW, paperH, fields, records, fontBytesById, offset = { dx: 0, dy: 0 } }) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  setDeterministicMeta(doc);

  const embedded = {};
  for (const [id, bytes] of Object.entries(fontBytesById)) {
    embedded[id] = await doc.embedFont(bytes);
  }

  for (const record of records) {
    const page = doc.addPage([mmToPt(paperW), mmToPt(paperH)]);
    for (const f of fields) {
      const font = embedded[f.fontId];
      if (!font) throw new Error(`欄位「${f.key}」的字體(id=${f.fontId})未載入`);
      const { placements } = layoutField(record[f.key] ?? '', f);
      drawPlacements(page, placements, font, paperH, offset);
    }
  }
  return doc.save({ useObjectStreams: false });
}

// 校正頁：四角距紙緣精確 30mm 的十字線（臂長 10mm）＋說明文字（英數用內建字體）
export async function renderCalibrationPdf({ paperW, paperH }) {
  const doc = await PDFDocument.create();
  setDeterministicMeta(doc);
  const page = doc.addPage([mmToPt(paperW), mmToPt(paperH)]);
  const H = mmToPt(paperH);
  const marks = [
    [30, 30], [paperW - 30, 30], [30, paperH - 30], [paperW - 30, paperH - 30],
  ];
  for (const [cx, cy] of marks) {
    const x = mmToPt(cx), y = H - mmToPt(cy), arm = mmToPt(10);
    page.drawLine({ start: { x: x - arm, y }, end: { x: x + arm, y }, thickness: 0.5, color: rgb(0, 0, 0) });
    page.drawLine({ start: { x, y: y - arm }, end: { x, y: y + arm }, thickness: 0.5, color: rgb(0, 0, 0) });
  }
  page.drawText('30mm calibration - measure cross center to paper edges', {
    x: mmToPt(40), y: H - mmToPt(15), size: 10,
  });
  return doc.save({ useObjectStreams: false });
}

// 純 layout 溢出檢查（UI 標紅用，不產 PDF）
export function renderOverflows({ fields, record }) {
  return fields.map((f) => ({ key: f.key, overflowed: layoutField(record[f.key] ?? '', f).overflowed }));
}
```

- [ ] **Step 4: 跑測試確認通過**

Run: `npx vitest run tests/render.test.js` → Expected: 5 passed
（若確定性測試因 pdf-lib 產生隨機 trailer ID 而偶發失敗：改為比對「剔除 `/ID [...]` 一行後的 bytes」，並在 commit message 註明。）

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: 唯一渲染管線 renderPdf（確定性、offset參數、校正頁、溢出檢查）"
```

---

### Task 6: 資料層（sql.js + repos）與種子資料

**Files:**
- Create: `electron/db.js`
- Test: `tests/db.test.js`

**Interfaces:**
- Consumes: `sql.js`、`resources/fonts.ttf`（種子預設字體）
- Produces（全部同步函式；`openDb({ filePath | inMemory })` 後回傳 repo 物件）:
  ```
  db = await openDb({ filePath })   // 或 { inMemory: true } 供測試
  db.persons:   list(), get(id), create({name,lunar_year,lunar_month,lunar_day,is_leap_month,birth_hour,address,family_id,family_order}), update(id, data), remove(id)
  db.families:  list()（含 members 陣列，依 family_order 排序）, create({name}), update(id,{name}), remove(id)
  db.templates: list()（不含 blob）, get(id)（含 blob）, create({name,kind,background_pdf,paper_w,paper_h,bg_scale,bg_dx,bg_dy,fields}), update(id, data), remove(id)
  db.fonts:     list()（不含 blob）, get(id)（含 blob）, create({name,file}), remove(id)
  db.printers:  list(), upsert({printer_name,paper_size,offset_x,offset_y}), get(printer_name,paper_size)
  db.backupTo(destPath)             // 複製 db 檔
  ```
- 首次開檔自動建 schema；`fonts` 空時自動 seed `resources/fonts.ttf` 為「預設字體」

- [ ] **Step 1: 寫失敗測試**

`tests/db.test.js`:
```js
import { describe, it, expect, beforeEach } from 'vitest';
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
  it('printers upsert 以 (名稱,紙張) 為鍵', () => {
    db.printers.upsert({ printer_name: 'HP-A3', paper_size: 'A3', offset_x: -1.5, offset_y: 1 });
    db.printers.upsert({ printer_name: 'HP-A3', paper_size: 'A3', offset_x: -2, offset_y: 1 });
    expect(db.printers.list()).toHaveLength(1);
    expect(db.printers.get('HP-A3', 'A3').offset_x).toBe(-2);
  });
});
```

- [ ] **Step 2: 跑測試確認失敗**

Run: `npx vitest run tests/db.test.js` → Expected: FAIL

- [ ] **Step 3: 實作**

`electron/db.js`:
```js
import initSqlJs from 'sql.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RESOURCES = path.resolve(__dirname, '..', '..', 'resources'); // out/main → 專案根/resources
const FONT_SEED = () => {
  const p = fs.existsSync(path.join(RESOURCES, 'fonts.ttf'))
    ? path.join(RESOURCES, 'fonts.ttf')
    : path.resolve('resources/fonts.ttf'); // vitest 由專案根執行
  return new Uint8Array(fs.readFileSync(p));
};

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
  const SQL = await initSqlJs({
    locateFile: (f) => path.resolve('node_modules/sql.js/dist', f),
  });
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
  const run = (sql, params = []) => { sqldb.run(sql, params); persist(); };
  const lastId = () => rows('SELECT last_insert_rowid() AS id')[0].id;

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
```

- [ ] **Step 4: 跑測試確認通過**

Run: `npx vitest run tests/db.test.js` → Expected: 5 passed

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: sql.js 資料層（單檔原子持久化、預設字體種子、印表機校正鍵=名稱+紙張）"
```

---

### Task 7: IPC 橋接（preload + main handlers）

**Files:**
- Modify: `electron/main.js`（加 IPC handlers 與 db 初始化）
- Modify: `electron/preload.js`（contextBridge 完整 API）

**Interfaces:**
- Consumes: `electron/db.js` 的 repos；（Task 11 會再加 print handlers）
- Produces: renderer 端 `window.api`：
  ```
  api.persons.{list,get,create,update,remove}
  api.families.{list,create,update,remove}
  api.templates.{list,get,create,update,remove}   // blob 以 ArrayBuffer 傳遞
  api.fonts.{list,get,create,remove}
  api.printers.{list,get,upsert}
  api.backupTo() → 開存檔對話框並複製 db
  api.exportPdf(bytes:ArrayBuffer, suggestedName) → 存檔對話框寫出 PDF
  ```
  所有方法回 Promise。

- [ ] **Step 1: main.js 加 handlers**

`electron/main.js`（全檔替換）:
```js
import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let db;

function createWindow() {
  const win = new BrowserWindow({
    width: 1400, height: 900,
    webPreferences: { preload: path.join(__dirname, '../preload/preload.mjs') },
  });
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else win.loadFile(path.join(__dirname, '../renderer/index.html'));
}

// 統一註冊：channel 'repo:method' → db[repo][method](...args)
function registerRepo(repo, methods) {
  for (const m of methods) {
    ipcMain.handle(`${repo}:${m}`, (_e, ...args) => db[repo][m](...args));
  }
}

app.whenReady().then(async () => {
  db = await openDb({ filePath: path.join(app.getPath('userData'), 'daotan5.db') });
  registerRepo('persons',   ['list', 'get', 'create', 'update', 'remove']);
  registerRepo('families',  ['list', 'create', 'update', 'remove']);
  registerRepo('templates', ['list', 'get', 'create', 'update', 'remove']);
  registerRepo('fonts',     ['list', 'get', 'create', 'remove']);
  registerRepo('printers',  ['list', 'get', 'upsert']);

  ipcMain.handle('app:backupTo', async () => {
    const { filePath } = await dialog.showSaveDialog({ defaultPath: 'daotan5-backup.db' });
    if (filePath) db.backupTo(filePath);
    return filePath ?? null;
  });

  ipcMain.handle('app:exportPdf', async (_e, bytes, suggestedName) => {
    const { filePath } = await dialog.showSaveDialog({ defaultPath: suggestedName, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (filePath) fs.writeFileSync(filePath, Buffer.from(bytes));
    return filePath ?? null;
  });

  createWindow();
});
app.on('window-all-closed', () => app.quit());
```

- [ ] **Step 2: preload.js 完整 API**

`electron/preload.js`（全檔替換）:
```js
import { contextBridge, ipcRenderer } from 'electron';

const repo = (name, methods) =>
  Object.fromEntries(methods.map((m) => [m, (...args) => ipcRenderer.invoke(`${name}:${m}`, ...args)]));

contextBridge.exposeInMainWorld('api', {
  persons:   repo('persons',   ['list', 'get', 'create', 'update', 'remove']),
  families:  repo('families',  ['list', 'create', 'update', 'remove']),
  templates: repo('templates', ['list', 'get', 'create', 'update', 'remove']),
  fonts:     repo('fonts',     ['list', 'get', 'create', 'remove']),
  printers:  repo('printers',  ['list', 'get', 'upsert']),
  backupTo:  () => ipcRenderer.invoke('app:backupTo'),
  exportPdf: (bytes, name) => ipcRenderer.invoke('app:exportPdf', bytes, name),
});
```

- [ ] **Step 3: 煙霧驗證**

Run: `npm run dev`，開 DevTools console 執行：
```js
await window.api.fonts.list()
```
Expected: `[{id:1, name:'預設字體'}]`（首次啟動已種子）
再執行 `await window.api.persons.create({name:'測試', lunar_year:89, lunar_month:1, lunar_day:1})` 後 `await window.api.persons.list()` → 含該筆。

- [ ] **Step 4: Commit**

```bash
git add -A && git commit -m "feat: IPC 橋接（repos/備份/匯出PDF），renderer 以 window.api 存取"
```

---

### Task 8: 名冊頁 UI（人＋家庭 CRUD、農國曆換算輔助）

**Files:**
- Modify: `src/App.jsx`（加路由）
- Create: `src/pages/RosterPage.jsx`, `src/components/PersonForm.jsx`

**Interfaces:**
- Consumes: `window.api.persons/families`、`calendar.js`（BIRTH_HOURS, solarToLunar, zodiacOf, nominalAge）
- Produces: 路由 `#/`（名冊）。後續 Task 10 套印頁從 `api.persons.list()`/`api.families.list()` 取同樣資料，無頁面間耦合。

- [ ] **Step 1: App 路由（hash 路由，免依賴 router）**

`src/App.jsx`（全檔替換）:
```jsx
import { useState, useEffect } from 'react';
import RosterPage from './pages/RosterPage.jsx';

const PAGES = { '#/': ['名冊', RosterPage] };
// Task 9 加 '#/templates'，Task 10 加 '#/print'，Task 12 加 '#/settings'

export default function App() {
  const [hash, setHash] = useState(location.hash || '#/');
  useEffect(() => {
    const fn = () => setHash(location.hash || '#/');
    window.addEventListener('hashchange', fn);
    return () => window.removeEventListener('hashchange', fn);
  }, []);
  const Page = (PAGES[hash] ?? PAGES['#/'])[1];
  return (
    <>
      <nav>
        <strong style={{ color: '#fff', marginRight: 8 }}>玄法道壇 5.0</strong>
        {Object.entries(PAGES).map(([h, [label]]) => (
          <a key={h} href={h} className={h === hash ? 'active' : ''}>{label}</a>
        ))}
      </nav>
      <main><Page /></main>
    </>
  );
}
```

- [ ] **Step 2: PersonForm（含換算輔助與時辰）**

`src/components/PersonForm.jsx`:
```jsx
import { useState } from 'react';
import { BIRTH_HOURS, solarToLunar } from '../core/calendar.js';

export default function PersonForm({ initial, families, onSave, onCancel }) {
  const [p, setP] = useState(initial ?? {
    name: '', lunar_year: '', lunar_month: '', lunar_day: '',
    is_leap_month: 0, birth_hour: '', address: '', family_id: null, family_order: null,
  });
  const set = (k, v) => setP((x) => ({ ...x, [k]: v }));

  // 國曆→農曆輔助：輸入 YYYY-MM-DD 自動填農曆
  const fromSolar = (dateStr) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const r = solarToLunar(y, m, d);
    if (r) setP((x) => ({ ...x, lunar_year: r.rocYear, lunar_month: r.month, lunar_day: r.day, is_leap_month: r.isLeapMonth ? 1 : 0 }));
  };

  const submit = () => {
    if (!p.name || !p.lunar_year || !p.lunar_month || !p.lunar_day) {
      alert('姓名與農曆生年月日為必填'); return;
    }
    onSave({
      ...p,
      lunar_year: +p.lunar_year, lunar_month: +p.lunar_month, lunar_day: +p.lunar_day,
      birth_hour: p.birth_hour || null,
      family_id: p.family_id ? +p.family_id : null,
      family_order: p.family_id ? (+p.family_order || 99) : null,
    });
  };

  return (
    <div className="modal-mask">
      <div className="modal">
        <h3>{initial?.id ? '編輯' : '新增'}信眾</h3>
        <p>姓名 <input value={p.name} onChange={(e) => set('name', e.target.value)} /></p>
        <p>國曆生日換算 <input type="date" onChange={(e) => e.target.value && fromSolar(e.target.value)} />（選填，自動填農曆）</p>
        <p>
          農曆 民國<input style={{ width: 60 }} value={p.lunar_year} onChange={(e) => set('lunar_year', e.target.value)} />年
          <input style={{ width: 44 }} value={p.lunar_month} onChange={(e) => set('lunar_month', e.target.value)} />月
          <input style={{ width: 44 }} value={p.lunar_day} onChange={(e) => set('lunar_day', e.target.value)} />日
          <label><input type="checkbox" checked={!!p.is_leap_month} onChange={(e) => set('is_leap_month', e.target.checked ? 1 : 0)} />閏月</label>
        </p>
        <p>時辰
          <select value={p.birth_hour ?? ''} onChange={(e) => set('birth_hour', e.target.value)}>
            <option value="">（不詳→印「吉」）</option>
            {BIRTH_HOURS.map((h) => <option key={h} value={h}>{h}</option>)}
          </select>
        </p>
        <p>住址 <input style={{ width: 320 }} value={p.address ?? ''} onChange={(e) => set('address', e.target.value)} /></p>
        <p>家庭
          <select value={p.family_id ?? ''} onChange={(e) => set('family_id', e.target.value || null)}>
            <option value="">（無）</option>
            {families.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
          {p.family_id && <> 排序(1=戶長) <input style={{ width: 50 }} value={p.family_order ?? ''} onChange={(e) => set('family_order', e.target.value)} /></>}
        </p>
        <p><button className="primary" onClick={submit}>儲存</button> <button onClick={onCancel}>取消</button></p>
      </div>
    </div>
  );
}
```

- [ ] **Step 3: RosterPage**

`src/pages/RosterPage.jsx`:
```jsx
import { useState, useEffect, useCallback } from 'react';
import PersonForm from '../components/PersonForm.jsx';
import { zodiacOf, stemBranchOf, nominalAge, hourLabel } from '../core/calendar.js';

export default function RosterPage() {
  const [persons, setPersons] = useState([]);
  const [families, setFamilies] = useState([]);
  const [editing, setEditing] = useState(null); // null | {} | person
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    setPersons(await window.api.persons.list());
    setFamilies(await window.api.families.list());
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async (p) => {
    if (p.id) await window.api.persons.update(p.id, p);
    else await window.api.persons.create(p);
    setEditing(null); load();
  };
  const removePerson = async (p) => {
    if (confirm(`刪除「${p.name}」？`)) { await window.api.persons.remove(p.id); load(); }
  };
  const addFamily = async () => {
    const name = prompt('家庭名稱（如：王宅）');
    if (name) { await window.api.families.create({ name }); load(); }
  };
  const removeFamily = async (f) => {
    if (confirm(`刪除家庭「${f.name}」？成員將變為無家庭`)) { await window.api.families.remove(f.id); load(); }
  };

  const famName = (id) => families.find((f) => f.id === id)?.name ?? '';
  const shown = persons.filter((p) => !q || p.name.includes(q) || (p.address ?? '').includes(q));

  return (
    <div>
      <h2>信眾名冊</h2>
      <p>
        <button className="primary" onClick={() => setEditing({})}>＋新增信眾</button>{' '}
        <button onClick={addFamily}>＋新增家庭</button>{' '}
        <input placeholder="搜尋姓名/住址" value={q} onChange={(e) => setQ(e.target.value)} />
      </p>
      <table>
        <thead><tr><th>姓名</th><th>農曆生辰</th><th>時辰</th><th>生肖</th><th>干支</th><th>虛歲</th><th>住址</th><th>家庭</th><th></th></tr></thead>
        <tbody>
          {shown.map((p) => (
            <tr key={p.id}>
              <td>{p.name}</td>
              <td>民國{p.lunar_year}年{p.is_leap_month ? '閏' : ''}{p.lunar_month}月{p.lunar_day}日</td>
              <td>{hourLabel(p.birth_hour)}</td>
              <td>{zodiacOf(p.lunar_year)}</td>
              <td>{stemBranchOf(p.lunar_year)}</td>
              <td>{nominalAge(p.lunar_year)}</td>
              <td>{p.address}</td>
              <td>{famName(p.family_id)}{p.family_order === 1 ? '（戶長）' : ''}</td>
              <td><button onClick={() => setEditing(p)}>編輯</button> <button onClick={() => removePerson(p)}>刪除</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>家庭</h3>
      <ul>
        {families.map((f) => (
          <li key={f.id}>{f.name}（{f.members.length} 人：{f.members.map((m) => m.name).join('、')}）
            <button onClick={() => removeFamily(f)}>刪除</button></li>
        ))}
      </ul>
      {editing !== null && <PersonForm initial={editing.id ? editing : null} families={families} onSave={save} onCancel={() => setEditing(null)} />}
    </div>
  );
}
```

- [ ] **Step 4: 手動驗證**

Run: `npm run dev`。操作並確認：
1. 新增家庭「王宅」；新增 2 人（一人排序1、一人排序2、一人不填時辰）
2. 名冊顯示生肖/干支/虛歲正確；時辰空者顯示「吉」；戶長標示正確
3. 國曆生日輸入 `2000-02-05` → 農曆自動填 民國89/1/1
4. 重啟應用（Ctrl+C 再 dev）→ 資料仍在（持久化生效）

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: 名冊頁（人/家庭 CRUD、國曆換算輔助、衍生欄位顯示、吉時顯示）"
```

---

### Task 9: 模板編輯器（底圖參考層＋欄位框拖放＋預覽即成品）

**Files:**
- Create: `src/pages/TemplatesPage.jsx`, `src/pages/TemplateEditorPage.jsx`
- Create: `src/core/preview.js`（pdfjs 渲染工具）
- Modify: `src/App.jsx`（PAGES 加 `'#/templates': ['疏文模板', TemplatesPage]`；編輯器以 `#/templates/edit/:id` 進入——在 TemplatesPage 內部以 state 切換即可，不需真路由）

**Interfaces:**
- Consumes: `window.api.templates/fonts`、`renderPdf`、`renderOverflows`、`buildRecord`、`PERSONAL_FIELD_DEFS/FAMILY_FIELD_DEFS`、`layout` 欄位形狀
- Produces: templates 表中的完整模板資料（fields 為 Task 3 定義的欄位形狀）；`src/core/preview.js` 提供 `renderPdfToCanvas(bytes, canvas, cssWidth)`（Task 10 重用）

- [ ] **Step 1: pdfjs 預覽工具**

`src/core/preview.js`:
```js
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

// 把 PDF 第1頁畫到 canvas，寬度縮放至 cssWidth px；回傳 {heightPx}
export async function renderPdfToCanvas(bytes, canvas, cssWidth) {
  const pdf = await pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
  const page = await pdf.getPage(1);
  const scale = cssWidth / page.getViewport({ scale: 1 }).width;
  const viewport = page.getViewport({ scale });
  canvas.width = cssWidth;
  canvas.height = Math.round(viewport.height);
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  return { heightPx: canvas.height };
}
```

- [ ] **Step 2: TemplatesPage（清單＋建立）**

`src/pages/TemplatesPage.jsx`:
```jsx
import { useState, useEffect } from 'react';
import TemplateEditorPage from './TemplateEditorPage.jsx';

const PAPERS = [
  { label: 'A3 直式 (297×420)', w: 297, h: 420 },
  { label: 'A3 橫式 (420×297)', w: 420, h: 297 },
  { label: 'A4 直式 (210×297)', w: 210, h: 297 },
  { label: 'A4 橫式 (297×210)', w: 297, h: 210 },
];

export default function TemplatesPage() {
  const [templates, setTemplates] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const load = async () => setTemplates(await window.api.templates.list());
  useEffect(() => { load(); }, []);

  const create = async () => {
    const name = prompt('模板名稱（如：太歲疏文）');
    if (!name) return;
    const kind = confirm('這是「家庭疏文」嗎？（確定=家庭一頁全家；取消=個人每人一頁）') ? 'family' : 'personal';
    const idx = +(prompt(`紙張尺寸：\n${PAPERS.map((p, i) => `${i}. ${p.label}`).join('\n')}\n輸入編號（預設0=A3直式），自訂請輸入 9`) ?? 0);
    let w, h;
    if (idx === 9) { w = +prompt('紙寬 mm'); h = +prompt('紙高 mm'); }
    else { ({ w, h } = PAPERS[idx] ?? PAPERS[0]); }
    const t = await window.api.templates.create({ name, kind, background_pdf: null, paper_w: w, paper_h: h, bg_scale: 1, bg_dx: 0, bg_dy: 0, fields: [] });
    setEditingId(t.id);
  };

  if (editingId) return <TemplateEditorPage id={editingId} onBack={() => { setEditingId(null); load(); }} />;

  return (
    <div>
      <h2>疏文模板</h2>
      <p><button className="primary" onClick={create}>＋新增模板</button></p>
      <table>
        <thead><tr><th>名稱</th><th>類型</th><th>紙張</th><th>欄位數</th><th></th></tr></thead>
        <tbody>
          {templates.map((t) => (
            <tr key={t.id}>
              <td>{t.name}</td><td>{t.kind === 'family' ? '家庭' : '個人'}</td>
              <td>{t.paper_w}×{t.paper_h}mm</td><td>{t.fields.length}</td>
              <td>
                <button onClick={() => setEditingId(t.id)}>編輯</button>{' '}
                <button onClick={async () => { if (confirm(`刪除模板「${t.name}」？`)) { await window.api.templates.remove(t.id); load(); } }}>刪除</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
```

- [ ] **Step 3: TemplateEditorPage（核心頁面）**

`src/pages/TemplateEditorPage.jsx`:
```jsx
import { useState, useEffect, useRef, useCallback } from 'react';
import { renderPdf, renderOverflows } from '../core/render.js';
import { renderPdfToCanvas } from '../core/preview.js';
import { buildRecord, PERSONAL_FIELD_DEFS, FAMILY_FIELD_DEFS } from '../core/fieldmap.js';

const CANVAS_W = 760; // 顯示寬(px)；mm↔px 換算比例 = CANVAS_W / paper_w

const SAMPLE_PERSON = {
  name: '王小明', lunar_year: 89, lunar_month: 1, lunar_day: 1,
  is_leap_month: 0, birth_hour: null, address: '臺中市西屯區文心路三段一百號十二樓之三',
};

export default function TemplateEditorPage({ id, onBack }) {
  const [tmpl, setTmpl] = useState(null);
  const [fonts, setFonts] = useState([]);
  const [selected, setSelected] = useState(-1);      // fields index
  const [overflows, setOverflows] = useState([]);
  const bgCanvas = useRef(null);
  const textCanvas = useRef(null);
  const fontCache = useRef({});                      // fontId -> Uint8Array
  const dragRef = useRef(null);

  useEffect(() => {
    (async () => {
      setTmpl(await window.api.templates.get(id));
      setFonts(await window.api.fonts.list());
    })();
  }, [id]);

  const pxPerMm = tmpl ? CANVAS_W / tmpl.paper_w : 1;

  const getFontBytes = useCallback(async (fontId) => {
    if (!fontCache.current[fontId]) {
      const f = await window.api.fonts.get(fontId);
      if (!f) return null; // 字體缺失 → 呼叫端擋
      fontCache.current[fontId] = new Uint8Array(f.file);
    }
    return fontCache.current[fontId];
  }, []);

  // 預覽即成品：底圖(參考層) + renderPdf 真實 bytes(內容層) 疊加
  const refresh = useCallback(async () => {
    if (!tmpl) return;
    const hPx = Math.round(CANVAS_W * (tmpl.paper_h / tmpl.paper_w));
    // 底圖層
    const bg = bgCanvas.current;
    bg.width = CANVAS_W; bg.height = hPx;
    const bctx = bg.getContext('2d');
    bctx.fillStyle = '#fffdf5'; bctx.fillRect(0, 0, CANVAS_W, hPx);
    if (tmpl.background_pdf) {
      const tmp = document.createElement('canvas');
      await renderPdfToCanvas(new Uint8Array(tmpl.background_pdf), tmp, CANVAS_W * tmpl.bg_scale);
      bctx.drawImage(tmp, tmpl.bg_dx * pxPerMm, tmpl.bg_dy * pxPerMm);
    }
    // 內容層 = 真實渲染管線輸出
    const record = buildRecord(
      tmpl.kind === 'family'
        ? { kind: 'family', members: [{ ...SAMPLE_PERSON, family_order: 1 }, { ...SAMPLE_PERSON, name: '王氏眷屬', family_order: 2, birth_hour: '辰' }] }
        : { kind: 'personal', person: SAMPLE_PERSON },
    ).values;
    const fontBytesById = {};
    for (const f of tmpl.fields) {
      const bytes = await getFontBytes(f.fontId);
      if (!bytes) { alert(`欄位「${f.key}」字體缺失，請至設定頁確認`); return; }
      fontBytesById[f.fontId] = bytes;
    }
    if (tmpl.fields.length) {
      const pdfBytes = await renderPdf({
        paperW: tmpl.paper_w, paperH: tmpl.paper_h,
        fields: tmpl.fields, records: [record], fontBytesById,
      });
      await renderPdfToCanvas(pdfBytes, textCanvas.current, CANVAS_W);
    } else {
      textCanvas.current.width = CANVAS_W; textCanvas.current.height = hPx;
    }
    setOverflows(renderOverflows({ fields: tmpl.fields, record }));
  }, [tmpl, pxPerMm, getFontBytes]);

  useEffect(() => { refresh(); }, [refresh]);

  if (!tmpl) return <p>載入中…</p>;
  const DEFS = tmpl.kind === 'family' ? FAMILY_FIELD_DEFS : PERSONAL_FIELD_DEFS;
  const setFields = (fields) => setTmpl((t) => ({ ...t, fields }));
  const sel = tmpl.fields[selected];

  const addField = (key) => {
    const def = DEFS.find((d) => d.key === key);
    setFields([...tmpl.fields, {
      key, label: def.label, x: 20, y: 20, w: 12, h: 60,
      fontId: fonts[0]?.id ?? 1, fontSize: 14, direction: 'vertical', columnGap: 2, overflow: 'wrap', minFontSize: 8,
    }]);
    setSelected(tmpl.fields.length);
  };
  const updateSel = (patch) => setFields(tmpl.fields.map((f, i) => (i === selected ? { ...f, ...patch } : f)));

  const uploadBg = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    const buf = new Uint8Array(await file.arrayBuffer());
    setTmpl((t) => ({ ...t, background_pdf: buf }));
  };

  const save = async () => {
    await window.api.templates.update(tmpl.id, tmpl);
    alert('已儲存');
  };

  // 拖曳：mousedown 記錄起點，mousemove 換算 mm 更新
  const onMouseDown = (i, e) => {
    setSelected(i);
    dragRef.current = { i, sx: e.clientX, sy: e.clientY, ox: tmpl.fields[i].x, oy: tmpl.fields[i].y };
  };
  const onMouseMove = (e) => {
    const d = dragRef.current; if (!d) return;
    const dx = (e.clientX - d.sx) / pxPerMm, dy = (e.clientY - d.sy) / pxPerMm;
    setFields(tmpl.fields.map((f, i) => (i === d.i ? { ...f, x: +(d.ox + dx).toFixed(1), y: +(d.oy + dy).toFixed(1) } : f)));
  };
  const onMouseUp = () => { dragRef.current = null; };

  return (
    <div>
      <p><button onClick={onBack}>← 返回</button> <b>{tmpl.name}</b>（{tmpl.kind === 'family' ? '家庭' : '個人'}，{tmpl.paper_w}×{tmpl.paper_h}mm）
        <button className="primary" style={{ marginLeft: 12 }} onClick={save}>儲存模板</button></p>
      <div style={{ display: 'flex', gap: 16 }}>
        <div style={{ width: 300 }}>
          <h4>底圖（疏文紙掃描，僅供對位參考）</h4>
          <input type="file" accept="application/pdf" onChange={uploadBg} />
          <p>底圖微調 縮放<input style={{ width: 56 }} type="number" step="0.01" value={tmpl.bg_scale}
              onChange={(e) => setTmpl((t) => ({ ...t, bg_scale: +e.target.value }))} />
            平移x<input style={{ width: 48 }} type="number" value={tmpl.bg_dx} onChange={(e) => setTmpl((t) => ({ ...t, bg_dx: +e.target.value }))} />
            y<input style={{ width: 48 }} type="number" value={tmpl.bg_dy} onChange={(e) => setTmpl((t) => ({ ...t, bg_dy: +e.target.value }))} />mm</p>
          <h4>加入欄位</h4>
          <select onChange={(e) => { if (e.target.value) { addField(e.target.value); e.target.value = ''; } }}>
            <option value="">選擇欄位…</option>
            {DEFS.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
          </select>
          {sel && (
            <div style={{ marginTop: 12, borderTop: '1px solid #ccc', paddingTop: 8 }}>
              <h4>選中：{sel.label ?? sel.key} {overflows.find((o) => o.key === sel.key)?.overflowed && <span className="tag-red">溢出!</span>}</h4>
              <p>位置 x<input style={{ width: 56 }} type="number" step="0.5" value={sel.x} onChange={(e) => updateSel({ x: +e.target.value })} />
                 y<input style={{ width: 56 }} type="number" step="0.5" value={sel.y} onChange={(e) => updateSel({ y: +e.target.value })} />mm</p>
              <p>框 寬<input style={{ width: 56 }} type="number" step="0.5" value={sel.w} onChange={(e) => updateSel({ w: +e.target.value })} />
                 高<input style={{ width: 56 }} type="number" step="0.5" value={sel.h} onChange={(e) => updateSel({ h: +e.target.value })} />mm</p>
              <p>字級<input style={{ width: 50 }} type="number" value={sel.fontSize} onChange={(e) => updateSel({ fontSize: +e.target.value })} />pt
                 字體<select value={sel.fontId} onChange={(e) => updateSel({ fontId: +e.target.value })}>
                   {fonts.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                 </select></p>
              <p>方向<select value={sel.direction} onChange={(e) => updateSel({ direction: e.target.value })}>
                   <option value="vertical">直書</option><option value="horizontal">橫書</option></select>
                 溢出<select value={sel.overflow} onChange={(e) => updateSel({ overflow: e.target.value })}>
                   <option value="wrap">換列</option><option value="shrink">縮字</option><option value="warn">警示擋印</option></select></p>
              <p>列距<input style={{ width: 50 }} type="number" step="0.5" value={sel.columnGap} onChange={(e) => updateSel({ columnGap: +e.target.value })} />mm
                 <button onClick={() => { setFields(tmpl.fields.filter((_, i) => i !== selected)); setSelected(-1); }}>刪除欄位</button></p>
            </div>
          )}
        </div>
        <div style={{ position: 'relative', border: '1px solid #999', width: CANVAS_W }}
             onMouseMove={onMouseMove} onMouseUp={onMouseUp} onMouseLeave={onMouseUp}>
          <canvas ref={bgCanvas} style={{ display: 'block' }} />
          <canvas ref={textCanvas} style={{ position: 'absolute', left: 0, top: 0 }} />
          {tmpl.fields.map((f, i) => (
            <div key={i} onMouseDown={(e) => onMouseDown(i, e)}
              style={{
                position: 'absolute', left: f.x * pxPerMm, top: f.y * pxPerMm,
                width: f.w * pxPerMm, height: f.h * pxPerMm, cursor: 'move',
                border: `1.5px ${i === selected ? 'solid #c0392b' : 'dashed #2980b9'}`,
                background: overflows.find((o) => o.key === f.key)?.overflowed ? 'rgba(255,0,0,.12)' : 'transparent',
              }}
              title={f.label ?? f.key}
            />
          ))}
        </div>
      </div>
      <p style={{ color: '#888' }}>預覽中的文字是「真實渲染管線」輸出（示範資料），所見即最終列印內容；虛線框只是編輯把手，不會被印出。</p>
    </div>
  );
}
```

- [ ] **Step 4: App.jsx 掛頁面**

`src/App.jsx` PAGES 改為：
```jsx
import RosterPage from './pages/RosterPage.jsx';
import TemplatesPage from './pages/TemplatesPage.jsx';

const PAGES = {
  '#/': ['名冊', RosterPage],
  '#/templates': ['疏文模板', TemplatesPage],
};
```

- [ ] **Step 5: 手動驗證（含 IPC blob 往返）**

Run: `npm run dev`。操作並確認：
1. 建「太歲疏文」（個人/A3直式）→ 上傳 `resources/shuwen-template.pdf` 當底圖 → 底圖顯示
2. 加「信士姓名」欄位（直書）→ 畫布上立刻看到「王小明」以真實字體直書渲染（不是標籤框）
3. 拖曳欄位 → 文字跟著移動（debounce 重渲染）；右側 x/y 以 mm 顯示，手改數字位置精確變化
4. 加「住址」欄位、框高改 30mm → 長住址自動往左換列；框高改 10mm → 欄位紅底＋「溢出!」
5. 儲存 → 返回列表 → 重新進入 → 欄位/底圖完整保留（templates BLOB 往返 OK）

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat: 模板編輯器（底圖參考層+bg微調、欄位框拖放、預覽即成品、溢出即時標紅）"
```

---

### Task 10: 套印頁（選人/選家庭、缺漏標紅、預覽、匯出 PDF）

**Files:**
- Create: `src/pages/PrintPage.jsx`
- Modify: `src/App.jsx`（PAGES 加 `'#/print': ['套印', PrintPage]`）

**Interfaces:**
- Consumes: `window.api.{templates,persons,families,fonts,printers,exportPdf}`、`renderPdf`、`buildRecord`、`renderOverflows`、`renderPdfToCanvas`
- Produces: `buildJob(tmpl, selection, db数据) → { records, issuesByTarget }` 的頁內邏輯；Task 11 在本頁接上實體列印按鈕

- [ ] **Step 1: PrintPage**

`src/pages/PrintPage.jsx`:
```jsx
import { useState, useEffect, useCallback } from 'react';
import { renderPdf, renderOverflows } from '../core/render.js';
import { renderPdfToCanvas } from '../core/preview.js';
import { buildRecord } from '../core/fieldmap.js';

export default function PrintPage() {
  const [templates, setTemplates] = useState([]);
  const [tmplId, setTmplId] = useState('');
  const [tmpl, setTmpl] = useState(null);
  const [persons, setPersons] = useState([]);
  const [families, setFamilies] = useState([]);
  const [picked, setPicked] = useState(new Set());   // personal: person.id / family: family.id
  const [job, setJob] = useState(null);              // { records, rows:[{id,label,issues,overflowKeys,ok}] }
  const [previewIdx, setPreviewIdx] = useState(0);

  useEffect(() => {
    (async () => {
      setTemplates(await window.api.templates.list());
      setPersons(await window.api.persons.list());
      setFamilies(await window.api.families.list());
    })();
  }, []);
  useEffect(() => {
    (async () => setTmpl(tmplId ? await window.api.templates.get(+tmplId) : null))();
    setPicked(new Set()); setJob(null);
  }, [tmplId]);

  // 組工單：每個勾選對象 → record + issues + overflow 檢查
  const build = useCallback(() => {
    if (!tmpl) return null;
    const rows = [];
    const records = [];
    for (const id of picked) {
      let rec, label;
      if (tmpl.kind === 'family') {
        const f = families.find((x) => x.id === id);
        label = f.name;
        rec = buildRecord({ kind: 'family', members: f.members });
      } else {
        const p = persons.find((x) => x.id === id);
        label = p.name;
        rec = buildRecord({ kind: 'personal', person: p });
      }
      const ovf = renderOverflows({ fields: tmpl.fields, record: rec.values })
        .filter((o) => o.overflowed).map((o) => o.key);
      const blocking = rec.issues.length > 0 ||
        ovf.some((k) => tmpl.fields.find((f) => f.key === k)?.overflow === 'warn');
      rows.push({ id, label, issues: rec.issues, overflowKeys: ovf, ok: !blocking });
      if (!blocking) records.push(rec.values);
    }
    return { rows, records };
  }, [tmpl, picked, persons, families]);

  useEffect(() => { setJob(build()); setPreviewIdx(0); }, [build]);

  const getFonts = async () => {
    const map = {};
    for (const f of tmpl.fields) {
      if (!map[f.fontId]) {
        const font = await window.api.fonts.get(f.fontId);
        if (!font) { alert(`字體(id=${f.fontId})缺失，已擋下套印`); return null; }
        map[f.fontId] = new Uint8Array(font.file);
      }
    }
    return map;
  };

  const makePdf = async (offset = { dx: 0, dy: 0 }) => {
    const fontBytesById = await getFonts();
    if (!fontBytesById || !job || job.records.length === 0) return null;
    return renderPdf({ paperW: tmpl.paper_w, paperH: tmpl.paper_h, fields: tmpl.fields, records: job.records, fontBytesById, offset });
  };

  const preview = async () => {
    const bytes = await makePdf();
    if (bytes) await renderPdfToCanvas(bytes, document.getElementById('print-preview'), 500);
  };
  useEffect(() => { if (job?.records.length) preview(); }, [job]); // eslint-disable-line

  const exportPdf = async () => {
    let offset = { dx: 0, dy: 0 };
    const withOffset = confirm('要內含某台印表機的校正偏移嗎？（取消=純淨版，建議）');
    if (withOffset) {
      const list = await window.api.printers.list();
      if (!list.length) { alert('尚無已校正的印表機，改輸出純淨版'); }
      else {
        const name = prompt(`輸入印表機名稱：\n${list.map((p) => `${p.printer_name} [${p.paper_size}] (${p.offset_x},${p.offset_y})`).join('\n')}`);
        const hit = list.find((p) => p.printer_name === name);
        if (hit) offset = { dx: hit.offset_x, dy: hit.offset_y };
      }
    }
    const bytes = await makePdf(offset);
    if (!bytes) return;
    const path = await window.api.exportPdf(bytes.buffer, `疏文_${tmpl.name}.pdf`);
    if (path) alert(`已匯出：${path}\n提醒：自行列印時務必選「實際大小/100%」，勿讓閱讀器自動縮放。`);
  };

  const targets = tmpl?.kind === 'family' ? families : persons;
  const toggle = (id) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  return (
    <div>
      <h2>套印疏文</h2>
      <p>模板：
        <select value={tmplId} onChange={(e) => setTmplId(e.target.value)}>
          <option value="">請選擇…</option>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}（{t.kind === 'family' ? '家庭' : '個人'}）</option>)}
        </select>
      </p>
      {tmpl && (
        <div style={{ display: 'flex', gap: 16 }}>
          <div style={{ flex: 1 }}>
            <h4>勾選{tmpl.kind === 'family' ? '家庭' : '信眾'}</h4>
            <table>
              <tbody>
                {targets.map((t) => {
                  const row = job?.rows.find((r) => r.id === t.id);
                  return (
                    <tr key={t.id} className={row && !row.ok ? 'error-row' : ''}>
                      <td><input type="checkbox" checked={picked.has(t.id)} onChange={() => toggle(t.id)} /></td>
                      <td>{t.name}</td>
                      <td>
                        {row?.issues.map((i) => <span key={i.key} className="tag-red">{i.message} </span>)}
                        {row?.overflowKeys.map((k) => <span key={k} className="tag-red">「{k}」溢出 </span>)}
                        {row && !row.ok && <b className="tag-red">— 已擋下，不會印出</b>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p>
              <button className="primary" onClick={exportPdf} disabled={!job?.records.length}>匯出 PDF（{job?.records.length ?? 0} 頁）</button>
              {/* Task 11 在此加：試印白紙一張 / 直接列印 */}
            </p>
          </div>
          <div>
            <h4>預覽（真實輸出，第 1 頁）</h4>
            <canvas id="print-preview" style={{ border: '1px solid #999', background: '#fffdf5' }} />
            <p style={{ color: '#888', width: 500 }}>畫面 = 匯出/列印的同一份 PDF。紙上已有固定文字，這裡只顯示будет印出的變動字。</p>
          </div>
        </div>
      )}
    </div>
  );
}
```

（注意：上段字串「這裡只顯示будет印出的變動字」為誤植示範——**實作時寫成「這裡只顯示會印出的變動字」**。）

- [ ] **Step 2: App.jsx 掛頁**

```jsx
import PrintPage from './pages/PrintPage.jsx';
// PAGES 加：
'#/print': ['套印', PrintPage],
```

- [ ] **Step 3: 手動驗證**

Run: `npm run dev`。操作並確認：
1. 選個人模板 → 勾 2 人（其中 1 人先把住址清空）→ 缺住址者整列紅底、訊息「缺住址」且標「已擋下」
2. 匯出 PDF → 開啟檔案：只有 1 頁（被擋者不在內）、A3 尺寸、變動字位置與編輯器預覽一致、無底圖
3. 選家庭模板 → 勾「王宅」→ member_1=戶長、無時辰者印「吉」
4. 匯出時選「內含偏移」而尚無校正印表機 → 提示改純淨版（不中斷）

- [ ] **Step 4: Commit**

```bash
git add -A && git commit -m "feat: 套印頁（缺漏/溢出標紅擋人、真實PDF預覽、匯出純淨版或含偏移版）"
```

---

### Task 11: 實體列印與校正（pdf-to-printer + 校正頁 + 白紙試印）

**Files:**
- Modify: `electron/main.js`（加 print handlers）
- Modify: `electron/preload.js`（加 print API）
- Create: `src/components/CalibrationPanel.jsx`
- Modify: `src/pages/PrintPage.jsx`（加「試印白紙一張」「直接列印」按鈕與印表機選擇）

**Interfaces:**
- Consumes: `pdf-to-printer`、`renderCalibrationPdf`、`window.api.printers`
- Produces:
  - main handler `print:list() → [{name}]`、`print:send(bytes, {printerName, paperSizeName}) → void`
  - preload：`api.print.list()`、`api.print.send(bytes, opts)`
  - 偏移公式（固定約定）：`offset = 30 − measured`（量到 31.5 → −1.5；量到 29 → +1）
  - 紙張尺寸名稱映射：297×420→'A3'、210×297→'A4'、420×297/297×210 同名橫放；其他 → null（僅能匯出 PDF，UI 明講）

- [ ] **Step 1: main/preload 加列印**

`electron/main.js` 頂部加 `import os from 'node:os';` 與 `import { print, getPrinters } from 'pdf-to-printer';`，`app.whenReady` 內加：
```js
ipcMain.handle('print:list', async () => (await getPrinters()).map((p) => ({ name: p.name })));

ipcMain.handle('print:send', async (_e, bytes, { printerName, paperSizeName }) => {
  const tmp = path.join(os.tmpdir(), `daotan5-${Date.now()}.pdf`);
  fs.writeFileSync(tmp, Buffer.from(bytes));
  try {
    await print(tmp, {
      printer: printerName,
      scale: 'noscale',                       // 消滅隱形縮放
      ...(paperSizeName ? { paperSize: paperSizeName } : {}),
    });
  } finally {
    fs.unlinkSync(tmp);
  }
});
```

`electron/preload.js` 的 exposeInMainWorld 物件加：
```js
print: {
  list: () => ipcRenderer.invoke('print:list'),
  send: (bytes, opts) => ipcRenderer.invoke('print:send', bytes, opts),
},
```

- [ ] **Step 2: 校正面板元件**

`src/components/CalibrationPanel.jsx`:
```jsx
import { useState, useEffect } from 'react';
import { renderCalibrationPdf } from '../core/render.js';

export function paperSizeName(w, h) {
  const key = [w, h].sort((a, b) => a - b).join('x');
  return { '297x420': 'A3', '210x297': 'A4' }[key] ?? null;
}

export default function CalibrationPanel({ paperW, paperH }) {
  const [printers, setPrinters] = useState([]);
  const [printer, setPrinter] = useState('');
  const [mx, setMx] = useState('30');
  const [my, setMy] = useState('30');
  const [saved, setSaved] = useState(null);
  const sizeName = paperSizeName(paperW, paperH);

  useEffect(() => {
    window.api.print.list().then((l) => { setPrinters(l); if (l[0]) setPrinter(l[0].name); });
  }, []);
  useEffect(() => {
    if (printer && sizeName) window.api.printers.get(printer, sizeName).then(setSaved);
  }, [printer, sizeName]);

  const printCalib = async () => {
    const bytes = await renderCalibrationPdf({ paperW, paperH });
    await window.api.print.send(bytes.buffer, { printerName: printer, paperSizeName: sizeName });
    alert('校正頁已送印（白紙即可）。請用尺量「左上十字線中心」到紙左緣與上緣的距離(mm)後輸入。');
  };

  const save = async () => {
    // 固定公式：offset = 30 − 實測值
    const offset_x = +(30 - parseFloat(mx)).toFixed(2);
    const offset_y = +(30 - parseFloat(my)).toFixed(2);
    await window.api.printers.upsert({ printer_name: printer, paper_size: sizeName, offset_x, offset_y });
    setSaved(await window.api.printers.get(printer, sizeName));
    alert(`已儲存 ${printer} [${sizeName}] 偏移 (${offset_x}, ${offset_y})mm，之後自動補償。`);
  };

  if (!sizeName) return <p className="tag-red">此紙張為自訂尺寸，直接列印僅支援 A3/A4——請改用「匯出 PDF」。</p>;

  return (
    <div style={{ border: '1px solid #b58f4a', padding: 8, borderRadius: 6, marginTop: 8 }}>
      <b>印表機校正（{sizeName}）</b>
      <p>印表機：
        <select value={printer} onChange={(e) => setPrinter(e.target.value)}>
          {printers.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
        </select>
        {saved ? <span> 已校正 ({saved.offset_x}, {saved.offset_y})mm</span> : <span className="tag-red"> 未校正</span>}
      </p>
      <p><button onClick={printCalib}>① 印校正頁</button>{' '}
        ② 左上十字實測 距左緣<input style={{ width: 56 }} value={mx} onChange={(e) => setMx(e.target.value)} />mm
        距上緣<input style={{ width: 56 }} value={my} onChange={(e) => setMy(e.target.value)} />mm{' '}
        <button className="primary" onClick={save}>③ 儲存偏移</button></p>
    </div>
  );
}
```

- [ ] **Step 3: PrintPage 接上直接列印與白紙試印**

`src/pages/PrintPage.jsx` 修改：
1. 頂部加 import：
```jsx
import CalibrationPanel, { paperSizeName } from '../components/CalibrationPanel.jsx';
```
2. 元件內加狀態與函式（放在 exportPdf 之後）：
```jsx
const [printerName, setPrinterName] = useState('');
const [printerList, setPrinterList] = useState([]);
useEffect(() => { window.api.print.list().then((l) => { setPrinterList(l); if (l[0]) setPrinterName(l[0].name); }); }, []);

const directPrint = async (onlyFirstPage) => {
  if (!printerName) return alert('請先選印表機');
  const sizeName = paperSizeName(tmpl.paper_w, tmpl.paper_h);
  if (!sizeName) return alert('自訂紙張尺寸僅支援匯出 PDF');
  const calib = await window.api.printers.get(printerName, sizeName);
  if (!calib && !confirm('此印表機尚未校正，仍要列印嗎？（建議先做下方校正）')) return;
  const offset = calib ? { dx: calib.offset_x, dy: calib.offset_y } : { dx: 0, dy: 0 };
  let bytes = await makePdf(offset);
  if (!bytes) return;
  if (onlyFirstPage && job.records.length > 1) {
    const fontBytesById = await getFonts();
    bytes = await renderPdf({ paperW: tmpl.paper_w, paperH: tmpl.paper_h, fields: tmpl.fields, records: [job.records[0]], fontBytesById, offset });
  }
  await window.api.print.send(bytes.buffer, { printerName, paperSizeName: sizeName });
  alert(onlyFirstPage
    ? '已送出白紙試印 1 張。請將白紙疊在疏文紙上對光檢查對位，正確後再正式列印。'
    : `已送出 ${job.records.length} 頁至「${printerName}」。`);
};
```
3. 按鈕區（原「Task 11 在此加」註解處）替換為：
```jsx
<p>印表機：
  <select value={printerName} onChange={(e) => setPrinterName(e.target.value)}>
    {printerList.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
  </select>{' '}
  <button onClick={() => directPrint(true)} disabled={!job?.records.length}>試印白紙一張</button>{' '}
  <button className="primary" onClick={() => directPrint(false)} disabled={!job?.records.length}>直接列印（{job?.records.length ?? 0} 頁）</button>
</p>
<CalibrationPanel paperW={tmpl.paper_w} paperH={tmpl.paper_h} />
```

- [ ] **Step 4: 實機驗證（需接一台實體/虛擬印表機）**

1. `npm run dev` → 套印頁能列出系統印表機（無實體機時 Windows 內建「Microsoft Print to PDF」也會列出，可作煙霧驗證）
2. 「①印校正頁」→ 用 Microsoft Print to PDF 產出的檔案量測（或實機印白紙尺量）→ 輸入實測 → 儲存 → 面板顯示「已校正」
3. 「試印白紙一張」→ 只出 1 頁且套用偏移
4. **實體機驗收（驗收#3/#4，法會前必做）**：實 A3 印表機印校正頁 → 尺量誤差 → 輸入 → 再印一次校正頁確認十字線距紙緣 30±0.5mm → 白紙試印對光 → 正式印一張全家疏文
5. 校正值以（印表機,紙張）為鍵：同機換 A4 模板時另行校正、互不干擾

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: 直接列印(noscale+明確紙張宣告)、校正頁流程(offset=30−實測)、白紙試印"
```

---

### Task 12: 設定頁（字體管理、備份）＋驗收清單

**Files:**
- Create: `src/pages/SettingsPage.jsx`
- Modify: `src/App.jsx`（PAGES 加 `'#/settings': ['設定', SettingsPage]`）
- Create: `docs/acceptance-checklist.md`

**Interfaces:**
- Consumes: `window.api.fonts/backupTo`

- [ ] **Step 1: SettingsPage**

`src/pages/SettingsPage.jsx`:
```jsx
import { useState, useEffect } from 'react';

export default function SettingsPage() {
  const [fonts, setFonts] = useState([]);
  const load = async () => setFonts(await window.api.fonts.list());
  useEffect(() => { load(); }, []);

  const upload = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    const name = prompt('字體顯示名稱', file.name.replace(/\.(ttf|otf)$/i, ''));
    if (!name) return;
    await window.api.fonts.create({ name, file: new Uint8Array(await file.arrayBuffer()) });
    load();
  };
  const remove = async (f) => {
    if (confirm(`刪除字體「${f.name}」？使用中的模板欄位將被擋印直到改選其他字體。`)) {
      await window.api.fonts.remove(f.id); load();
    }
  };
  const backup = async () => {
    const p = await window.api.backupTo();
    if (p) alert(`已備份至 ${p}\n（還原方式：關閉程式，用備份檔覆蓋 userData 下的 daotan5.db）`);
  };

  return (
    <div>
      <h2>設定</h2>
      <h4>字體（TTF/OTF）</h4>
      <input type="file" accept=".ttf,.otf" onChange={upload} />
      <ul>{fonts.map((f) => <li key={f.id}>{f.name} <button onClick={() => remove(f)}>刪除</button></li>)}</ul>
      <h4>資料備份</h4>
      <p><button className="primary" onClick={backup}>立即備份（複製資料庫檔）</button></p>
      <p style={{ color: '#888' }}>備份檔內含：名冊、家庭、模板（含底圖）、字體、印表機校正值——一個檔案就是全部。</p>
    </div>
  );
}
```

- [ ] **Step 2: 驗收清單文件**

`docs/acceptance-checklist.md`:
```markdown
# 驗收清單（對應 spec §5）

自動化（npm test 全綠即過）：
- [x] #1 所見即所得：renderPdf 確定性（tests/render.test.js）
- [x] #2 直書換列：50字住址 3 列排下（tests/layout.test.js）

手動（法會前實機執行）：
- [ ] #3 物理精度：A3 實機印校正頁→尺量→輸入→再印，十字線距紙緣 30±0.5mm
- [ ] #4 端到端：建3人1家庭→A3家庭模板→白紙試印對光→正式印全家疏文，欄位全落格
- [ ] #5 資料完整性：設定頁備份→關程式→刪 userData/daotan5.db→以備份檔放回→重啟，
      名冊/模板(含底圖)/字體/校正值全數完好
```

- [ ] **Step 3: 全套回歸**

Run: `npm test` → Expected: 全部通過（smoke+calendar+layout+fieldmap+render+db ≈ 34 tests）
Run: `npm run dev` → 四個頁籤（名冊/疏文模板/套印/設定）皆可用；上傳一個新字體後，模板編輯器欄位可改選它並即時重渲染。

- [ ] **Step 4: Commit**

```bash
git add -A && git commit -m "feat: 設定頁（字體管理/一鍵備份）與驗收清單"
```

---

## Self-Review 記錄

- **Spec 覆蓋**：§1 架構(T1,T7)、§2 欄位框/直書/溢出(T3)、§3 資料模型含 BR1-3(T2,T4,T6)、§4 三道防線/校正/A3/底圖微調/匯出偏移選項(T5,T9,T10,T11)、§5 錯誤表(T4,T9,T10,T11 各擋點)與驗收(#1,#2 自動化、#3-#5 手動清單 T12)。無缺漏。
- **佔位掃描**：無 TBD；PrintPage Step 1 內一處俄文誤植已加註更正指示。
- **型別一致性**：欄位形狀 `{key,x,y,w,h,fontId,fontSize,direction,columnGap,overflow,minFontSize}` 貫穿 T3/T5/T6/T9/T10；`buildRecord` 簽名 T4=T9=T10；`paperSizeName` 定義於 T11 並由 PrintPage 匯入使用；IPC channel 命名 T7=T11。

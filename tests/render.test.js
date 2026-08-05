import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { PDFDocument, PDFName } from 'pdf-lib';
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

  it('整頁列印：background 合成進輸出（白紙用），且不影響套印模式', async () => {
    const bg = new Uint8Array(fs.readFileSync('resources/shuwen-template.pdf'));
    const plain = await renderPdf({ ...A3, fields, records, fontBytesById: { 1: fontBytes } });
    const withBg = await renderPdf({ ...A3, fields, records, fontBytesById: { 1: fontBytes }, background: { bytes: bg, scale: 1, dx: 0, dy: 0 } });
    // 含底圖版位元組更大且與純淨版不同（底圖被嵌入）
    expect(withBg.length).toBeGreaterThan(plain.length);
    expect(Buffer.from(withBg).equals(Buffer.from(plain))).toBe(false);
    // 頁數與尺寸不變
    const doc = await PDFDocument.load(withBg);
    expect(doc.getPageCount()).toBe(2);
    // 每頁資源含 XObject（嵌入的底圖 Form）
    const page = doc.getPage(0);
    const xobj = page.node.Resources().lookup(PDFName.of('XObject'));
    expect(xobj).toBeTruthy();
  });

  it('background 為空時行為與純套印相同（確定性不破）', async () => {
    const a = await renderPdf({ ...A3, fields, records, fontBytesById: { 1: fontBytes }, background: null });
    const b = await renderPdf({ ...A3, fields, records, fontBytesById: { 1: fontBytes } });
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });
});

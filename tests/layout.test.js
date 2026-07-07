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

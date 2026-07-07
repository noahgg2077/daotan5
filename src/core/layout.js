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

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

// 整頁列印用：把底圖 PDF 第1頁畫到頁面底層，位置/縮放完全比照編輯器參考層
// （寬=paperW*scale mm、依底圖原始比例定高、原點左上偏移(dx,dy)mm），並跟著 offset 一起位移
function drawBackground(page, bgEmbed, paperW, paperH, bg, offset) {
  const wPt = mmToPt(paperW * (bg.scale ?? 1));
  const hPt = wPt * (bgEmbed.height / bgEmbed.width);
  const xPt = mmToPt((bg.dx ?? 0) + offset.dx);
  const yTopPt = mmToPt(paperH) - mmToPt((bg.dy ?? 0) + offset.dy);
  page.drawPage(bgEmbed, { x: xPt, y: yTopPt - hPt, width: wPt, height: hPt });
}

export async function renderPdf({ paperW, paperH, fields, records, fontBytesById, offset = { dx: 0, dy: 0 }, background = null }) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  setDeterministicMeta(doc);

  const embedded = {};
  for (const [id, bytes] of Object.entries(fontBytesById)) {
    embedded[id] = await doc.embedFont(bytes);
  }

  // 整頁列印模式：嵌入底圖 PDF 第1頁（白紙用；套印預印紙時 background=null 不含底圖）
  let bgEmbed = null;
  if (background && background.bytes) {
    [bgEmbed] = await doc.embedPdf(background.bytes, [0]);
  }

  for (const record of records) {
    const page = doc.addPage([mmToPt(paperW), mmToPt(paperH)]);
    if (bgEmbed) drawBackground(page, bgEmbed, paperW, paperH, background, offset);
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

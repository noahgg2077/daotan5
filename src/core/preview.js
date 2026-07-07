import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

async function doRender(bytes, canvas, cssWidth) {
  const pdf = await pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
  const page = await pdf.getPage(1);
  const scale = cssWidth / page.getViewport({ scale: 1 }).width;
  const viewport = page.getViewport({ scale });
  canvas.width = cssWidth;
  canvas.height = Math.round(viewport.height);
  // 透明背景：內容層要疊在底圖參考層上，不能鋪白
  await page.render({ canvasContext: canvas.getContext('2d'), viewport, background: 'rgba(0,0,0,0)' }).promise;
  return { heightPx: canvas.height };
}

// pdfjs 禁止同一 canvas 併發 render()——以 per-canvas 佇列序列化
const queues = new WeakMap();

// 把 PDF 第1頁畫到 canvas，寬度縮放至 cssWidth px；回傳 {heightPx}
export function renderPdfToCanvas(bytes, canvas, cssWidth) {
  const next = (queues.get(canvas) ?? Promise.resolve())
    .catch(() => {})
    .then(() => doRender(bytes, canvas, cssWidth));
  queues.set(canvas, next);
  return next;
}

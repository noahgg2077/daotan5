import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.js?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

async function doRender(bytes, canvas, cssWidth) {
  const pdf = await pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
  const page = await pdf.getPage(1);
  const scale = cssWidth / page.getViewport({ scale: 1 }).width;
  const viewport = page.getViewport({ scale });
  canvas.width = cssWidth;
  canvas.height = Math.round(viewport.height);
  // 透明背景：內容層要疊在底圖參考層上，不能鋪白
  // intent:'print'：display intent 以 requestAnimationFrame 分步繪製，
  // 視窗被遮蔽/背景化時 RAF 停擺會使 render 永不完成
  await page.render({ canvasContext: canvas.getContext('2d'), viewport, background: 'rgba(0,0,0,0)', intent: 'print' }).promise;
  await pdf.destroy();
  return { heightPx: canvas.height };
}

// pdfjs 禁止同 canvas 併發 render()——全域佇列序列化所有渲染
let chain = Promise.resolve();

// 把 PDF 第1頁畫到 canvas，寬度縮放至 cssWidth px；回傳 {heightPx}
export function renderPdfToCanvas(bytes, canvas, cssWidth) {
  const next = chain.catch(() => {}).then(() => doRender(bytes, canvas, cssWidth));
  chain = next;
  return next;
}

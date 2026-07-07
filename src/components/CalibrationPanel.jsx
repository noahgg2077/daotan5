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

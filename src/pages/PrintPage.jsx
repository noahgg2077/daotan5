import { useState, useEffect, useCallback } from 'react';
import { renderPdf, renderOverflows } from '../core/render.js';
import { renderPdfToCanvas } from '../core/preview.js';
import { buildRecord } from '../core/fieldmap.js';
import CalibrationPanel, { paperSizeName } from '../components/CalibrationPanel.jsx';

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
            </p>
            <p>印表機：
              <select value={printerName} onChange={(e) => setPrinterName(e.target.value)}>
                {printerList.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
              </select>{' '}
              <button onClick={() => directPrint(true)} disabled={!job?.records.length}>試印白紙一張</button>{' '}
              <button className="primary" onClick={() => directPrint(false)} disabled={!job?.records.length}>直接列印（{job?.records.length ?? 0} 頁）</button>
            </p>
            <CalibrationPanel paperW={tmpl.paper_w} paperH={tmpl.paper_h} />
          </div>
          <div>
            <h4>預覽（真實輸出，第 1 頁）</h4>
            <canvas id="print-preview" style={{ border: '1px solid #999', background: '#fffdf5' }} />
            <p style={{ color: '#888', width: 500 }}>畫面 = 匯出/列印的同一份 PDF。紙上已有固定文字，這裡只顯示會印出的變動字。</p>
          </div>
        </div>
      )}
    </div>
  );
}

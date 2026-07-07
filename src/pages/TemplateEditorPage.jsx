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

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

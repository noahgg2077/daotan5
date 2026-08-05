import { useState, useEffect } from 'react';
import { uiPrompt, uiConfirm } from '../core/dialog.js';

export default function SettingsPage() {
  const [fonts, setFonts] = useState([]);
  const load = async () => setFonts(await window.api.fonts.list());
  useEffect(() => { load(); }, []);

  const upload = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    const name = await uiPrompt('字體顯示名稱', file.name.replace(/\.(ttf|otf)$/i, ''));
    if (!name) return;
    await window.api.fonts.create({ name, file: new Uint8Array(await file.arrayBuffer()) });
    load();
  };
  const remove = async (f) => {
    if (await uiConfirm(`刪除字體「${f.name}」？使用中的模板欄位將被擋印直到改選其他字體。`)) {
      await window.api.fonts.remove(f.id); load();
    }
  };
  const backup = async () => {
    const p = await window.api.backupTo();
    if (p) alert(`已備份至 ${p}\n（還原方式：關閉程式，用備份檔覆蓋 userData 下的 daotan5.db）`);
  };

  return (
    <div>
      <h2>設定</h2>
      <h4>字體（TTF/OTF）</h4>
      <input type="file" accept=".ttf,.otf" onChange={upload} />
      <ul>{fonts.map((f) => <li key={f.id}>{f.name} <button onClick={() => remove(f)}>刪除</button></li>)}</ul>
      <h4>資料備份</h4>
      <p><button className="primary" onClick={backup}>立即備份（複製資料庫檔）</button></p>
      <p style={{ color: '#888' }}>備份檔內含：名冊、家庭、模板（含底圖）、字體、印表機校正值——一個檔案就是全部。</p>
    </div>
  );
}

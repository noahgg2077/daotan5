import { useState } from 'react';
import { BIRTH_HOURS, solarToLunar } from '../core/calendar.js';

export default function PersonForm({ initial, families, onSave, onCancel }) {
  const [p, setP] = useState(initial ?? {
    name: '', lunar_year: '', lunar_month: '', lunar_day: '',
    is_leap_month: 0, birth_hour: '', address: '', family_id: null, family_order: null,
  });
  const set = (k, v) => setP((x) => ({ ...x, [k]: v }));

  // 國曆→農曆輔助：輸入 YYYY-MM-DD 自動填農曆
  const fromSolar = (dateStr) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const r = solarToLunar(y, m, d);
    if (r) setP((x) => ({ ...x, lunar_year: r.rocYear, lunar_month: r.month, lunar_day: r.day, is_leap_month: r.isLeapMonth ? 1 : 0 }));
  };

  const submit = () => {
    if (!p.name || !p.lunar_year || !p.lunar_month || !p.lunar_day) {
      alert('姓名與農曆生年月日為必填'); return;
    }
    onSave({
      ...p,
      lunar_year: +p.lunar_year, lunar_month: +p.lunar_month, lunar_day: +p.lunar_day,
      birth_hour: p.birth_hour || null,
      family_id: p.family_id ? +p.family_id : null,
      family_order: p.family_id ? (+p.family_order || 99) : null,
    });
  };

  return (
    <div className="modal-mask">
      <div className="modal">
        <h3>{initial?.id ? '編輯' : '新增'}信眾</h3>
        <p>姓名 <input value={p.name} onChange={(e) => set('name', e.target.value)} /></p>
        <p>國曆生日換算 <input type="date" onChange={(e) => e.target.value && fromSolar(e.target.value)} />（選填，自動填農曆）</p>
        <p>
          農曆 民國<input style={{ width: 60 }} value={p.lunar_year} onChange={(e) => set('lunar_year', e.target.value)} />年
          <input style={{ width: 44 }} value={p.lunar_month} onChange={(e) => set('lunar_month', e.target.value)} />月
          <input style={{ width: 44 }} value={p.lunar_day} onChange={(e) => set('lunar_day', e.target.value)} />日
          <label><input type="checkbox" checked={!!p.is_leap_month} onChange={(e) => set('is_leap_month', e.target.checked ? 1 : 0)} />閏月</label>
        </p>
        <p>時辰
          <select value={p.birth_hour ?? ''} onChange={(e) => set('birth_hour', e.target.value)}>
            <option value="">（不詳→印「吉」）</option>
            {BIRTH_HOURS.map((h) => <option key={h} value={h}>{h}</option>)}
          </select>
        </p>
        <p>住址 <input style={{ width: 320 }} value={p.address ?? ''} onChange={(e) => set('address', e.target.value)} /></p>
        <p>家庭
          <select value={p.family_id ?? ''} onChange={(e) => set('family_id', e.target.value || null)}>
            <option value="">（無）</option>
            {families.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
          {p.family_id && <> 排序(1=戶長) <input style={{ width: 50 }} value={p.family_order ?? ''} onChange={(e) => set('family_order', e.target.value)} /></>}
        </p>
        <p><button className="primary" onClick={submit}>儲存</button> <button onClick={onCancel}>取消</button></p>
      </div>
    </div>
  );
}

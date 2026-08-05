import { useState, useEffect, useCallback } from 'react';
import PersonForm from '../components/PersonForm.jsx';
import { zodiacOf, stemBranchOf, nominalAge, hourLabel } from '../core/calendar.js';
import { uiPrompt, uiConfirm } from '../core/dialog.js';

export default function RosterPage() {
  const [persons, setPersons] = useState([]);
  const [families, setFamilies] = useState([]);
  const [editing, setEditing] = useState(null); // null | {} | person
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    setPersons(await window.api.persons.list());
    setFamilies(await window.api.families.list());
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async (p) => {
    if (p.id) await window.api.persons.update(p.id, p);
    else await window.api.persons.create(p);
    setEditing(null); load();
  };
  const removePerson = async (p) => {
    if (await uiConfirm(`刪除「${p.name}」？`)) { await window.api.persons.remove(p.id); load(); }
  };
  const addFamily = async () => {
    const name = await uiPrompt('家庭名稱（如：王宅）');
    if (name) { await window.api.families.create({ name }); load(); }
  };
  const removeFamily = async (f) => {
    if (await uiConfirm(`刪除家庭「${f.name}」？成員將變為無家庭`)) { await window.api.families.remove(f.id); load(); }
  };

  const famName = (id) => families.find((f) => f.id === id)?.name ?? '';
  const shown = persons.filter((p) => !q || p.name.includes(q) || (p.address ?? '').includes(q));

  return (
    <div>
      <h2>信眾名冊</h2>
      <p>
        <button className="primary" onClick={() => setEditing({})}>＋新增信眾</button>{' '}
        <button onClick={addFamily}>＋新增家庭</button>{' '}
        <input placeholder="搜尋姓名/住址" value={q} onChange={(e) => setQ(e.target.value)} />
      </p>
      <table>
        <thead><tr><th>姓名</th><th>農曆生辰</th><th>時辰</th><th>生肖</th><th>干支</th><th>虛歲</th><th>住址</th><th>家庭</th><th></th></tr></thead>
        <tbody>
          {shown.map((p) => (
            <tr key={p.id}>
              <td>{p.name}</td>
              <td>民國{p.lunar_year}年{p.is_leap_month ? '閏' : ''}{p.lunar_month}月{p.lunar_day}日</td>
              <td>{hourLabel(p.birth_hour)}</td>
              <td>{zodiacOf(p.lunar_year)}</td>
              <td>{stemBranchOf(p.lunar_year)}</td>
              <td>{nominalAge(p.lunar_year)}</td>
              <td>{p.address}</td>
              <td>{famName(p.family_id)}{p.family_order === 1 ? '（戶長）' : ''}</td>
              <td><button onClick={() => setEditing(p)}>編輯</button> <button onClick={() => removePerson(p)}>刪除</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>家庭</h3>
      <ul>
        {families.map((f) => (
          <li key={f.id}>{f.name}（{f.members.length} 人：{f.members.map((m) => m.name).join('、')}）
            <button onClick={() => removeFamily(f)}>刪除</button></li>
        ))}
      </ul>
      {editing !== null && <PersonForm initial={editing.id ? editing : null} families={families} onSave={save} onCancel={() => setEditing(null)} />}
    </div>
  );
}

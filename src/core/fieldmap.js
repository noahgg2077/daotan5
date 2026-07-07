import { zodiacOf, stemBranchOf, nominalAge, hourLabel, currentROCYear } from './calendar.js';

export const PERSONAL_FIELD_DEFS = [
  { key: 'name',        label: '信士姓名' },
  { key: 'address',     label: '住址' },
  { key: 'lunar_year',  label: '農曆生年' },
  { key: 'lunar_month', label: '農曆生月' },
  { key: 'lunar_day',   label: '農曆生日' },
  { key: 'birth_hour',  label: '時辰' },
  { key: 'today_year',  label: '今日民國年' },
  { key: 'today_month', label: '今日月' },
  { key: 'today_day',   label: '今日日' },
  { key: 'stem_branch', label: '天干地支' },
  { key: 'zodiac',      label: '生肖' },
  { key: 'nominal_age', label: '虛歲' },
];

export const FAMILY_FIELD_DEFS = [
  { key: 'today_year',  label: '今日民國年' },
  { key: 'today_month', label: '今日月' },
  { key: 'today_day',   label: '今日日' },
  { key: 'address',     label: '住址（戶長）' },
  ...Array.from({ length: 10 }, (_, i) => i + 1).flatMap((n) => [
    { key: `member_${n}_name`,  label: `成員${n}-姓名` },
    { key: `member_${n}_year`,  label: `成員${n}-生年` },
    { key: `member_${n}_month`, label: `成員${n}-生月` },
    { key: `member_${n}_day`,   label: `成員${n}-生日` },
    { key: `member_${n}_hour`,  label: `成員${n}-時辰` },
  ]),
];

const todayDefault = () => {
  const d = new Date();
  return { rocYear: currentROCYear(), month: d.getMonth() + 1, day: d.getDate() };
};

export function buildRecord({ kind, person, members, today = todayDefault() }) {
  const issues = [];
  const values = {
    today_year: String(today.rocYear),
    today_month: String(today.month),
    today_day: String(today.day),
  };

  if (kind === 'personal') {
    const p = person;
    if (!p.name) issues.push({ key: 'name', message: '缺姓名' });
    if (!p.address) issues.push({ key: 'address', message: '缺住址' });
    Object.assign(values, {
      name: p.name || '',
      address: p.address || '',
      lunar_year: String(p.lunar_year ?? ''),
      lunar_month: String(p.lunar_month ?? ''),
      lunar_day: String(p.lunar_day ?? ''),
      birth_hour: hourLabel(p.birth_hour),
      stem_branch: stemBranchOf(p.lunar_year),
      zodiac: zodiacOf(p.lunar_year),
      nominal_age: String(nominalAge(p.lunar_year, today.rocYear)),
    });
    return { values, issues };
  }

  // family：依 family_order 排序，member_1=戶長
  const sorted = [...(members ?? [])].sort((a, b) => a.family_order - b.family_order);
  if (sorted.length > 10) issues.push({ key: 'members', message: `家庭有 ${sorted.length} 人，第11人起不會出現在疏文上` });
  const head = sorted[0];
  values.address = head?.address || '';
  if (head && !head.address) issues.push({ key: 'address', message: '戶長缺住址' });

  for (let n = 1; n <= 10; n++) {
    const m = sorted[n - 1];
    values[`member_${n}_name`]  = m?.name || '';
    values[`member_${n}_year`]  = m ? String(m.lunar_year) : '';
    values[`member_${n}_month`] = m ? String(m.lunar_month) : '';
    values[`member_${n}_day`]   = m ? String(m.lunar_day) : '';
    values[`member_${n}_hour`]  = m ? hourLabel(m.birth_hour) : '';
  }
  return { values, issues };
}

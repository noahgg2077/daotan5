import { describe, it, expect } from 'vitest';
import { buildRecord, PERSONAL_FIELD_DEFS, FAMILY_FIELD_DEFS } from '../src/core/fieldmap.js';

const person = {
  name: '王小明', lunar_year: 89, lunar_month: 1, lunar_day: 1,
  is_leap_month: 0, birth_hour: null, address: '臺中市西屯區文心路三段100號',
};
const today = { rocYear: 115, month: 7, day: 7 };

describe('個人欄位映射', () => {
  it('基本欄位與衍生欄位', () => {
    const { values } = buildRecord({ kind: 'personal', person, today });
    expect(values.name).toBe('王小明');
    expect(values.lunar_year).toBe('89');
    expect(values.birth_hour).toBe('吉');          // BR1
    expect(values.stem_branch).toBe('庚辰');
    expect(values.zodiac).toBe('龍');
    expect(values.nominal_age).toBe('27');
    expect(values.today_year).toBe('115');
  });
  it('缺住址 → issue', () => {
    const { issues } = buildRecord({ kind: 'personal', person: { ...person, address: '' }, today });
    expect(issues.some(i => i.key === 'address')).toBe(true);
  });
});

describe('家庭欄位映射', () => {
  const members = [
    { ...person, name: '王大戶', family_order: 1 },
    { ...person, name: '王二', family_order: 2, birth_hour: '辰' },
  ];
  it('member_1=戶長、時辰吉/實值、不足補空白', () => {
    const { values } = buildRecord({ kind: 'family', members, today });
    expect(values.member_1_name).toBe('王大戶');
    expect(values.member_1_hour).toBe('吉');
    expect(values.member_2_hour).toBe('辰');
    expect(values.member_3_name).toBe('');
    expect(values.address).toBe(person.address);   // 取戶長住址
  });
  it('BR3：超過10人 → issue 明講', () => {
    const many = Array.from({ length: 11 }, (_, i) => ({ ...person, name: `人${i + 1}`, family_order: i + 1 }));
    const { issues } = buildRecord({ kind: 'family', members: many, today });
    expect(issues.some(i => i.key === 'members' && i.message.includes('11'))).toBe(true);
  });
});

describe('欄位定義清單', () => {
  it('個人/家庭欄位定義完整', () => {
    expect(PERSONAL_FIELD_DEFS.map(d => d.key)).toContain('stem_branch');
    expect(FAMILY_FIELD_DEFS.map(d => d.key)).toContain('member_10_hour');
    expect(FAMILY_FIELD_DEFS.length).toBe(4 + 50); // today×3+address + 10人×5欄
  });
});

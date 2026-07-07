// 自 4.0 backend/src/utils/calendar.js 移植，ESM 化＋補時辰規則
import pkg from 'lunar-javascript';
const { Lunar, Solar } = pkg;

const ZODIAC   = ['鼠','牛','虎','兔','龍','蛇','馬','羊','猴','雞','狗','豬'];
const HEAVENLY = ['甲','乙','丙','丁','戊','己','庚','辛','壬','癸'];
const EARTHLY  = ['子','丑','寅','卯','辰','巳','午','未','申','酉','戌','亥'];

export const BIRTH_HOURS = [...EARTHLY];

export function currentROCYear() { return new Date().getFullYear() - 1911; }

const idx12 = (rocY) => (((rocY + 1911) - 4) % 12 + 12) % 12;
const idx10 = (rocY) => (((rocY + 1911) - 4) % 10 + 10) % 10;

export function zodiacOf(rocYear)     { return ZODIAC[idx12(rocYear)]; }
export function stemBranchOf(rocYear) { return HEAVENLY[idx10(rocYear)] + EARTHLY[idx12(rocYear)]; }
export function nominalAge(rocYear, nowRocYear = currentROCYear()) { return nowRocYear - rocYear + 1; }

// BR1：時辰空 → 印「吉」
export function hourLabel(birthHour) { return birthHour ? birthHour : '吉'; }

export function lunarToSolar(rocYear, month, day, isLeapMonth = false) {
  try {
    const s = Lunar.fromYmd(rocYear + 1911, isLeapMonth ? -month : month, day).getSolar();
    return `${s.getYear()}-${String(s.getMonth()).padStart(2, '0')}-${String(s.getDay()).padStart(2, '0')}`;
  } catch { return null; }
}

export function solarToLunar(adYear, month, day) {
  try {
    const l = Solar.fromYmd(adYear, month, day).getLunar();
    return { rocYear: l.getYear() - 1911, month: Math.abs(l.getMonth()), day: l.getDay(), isLeapMonth: l.getMonth() < 0 };
  } catch { return null; }
}

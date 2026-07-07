import { describe, it, expect } from 'vitest';
import {
  zodiacOf, stemBranchOf, nominalAge,
  lunarToSolar, solarToLunar, BIRTH_HOURS, hourLabel,
} from '../src/core/calendar.js';

describe('calendar 核心', () => {
  it('民國89年（西元2000）＝庚辰龍', () => {
    expect(zodiacOf(89)).toBe('龍');
    expect(stemBranchOf(89)).toBe('庚辰');
  });
  it('民國73年（西元1984）＝甲子鼠', () => {
    expect(stemBranchOf(73)).toBe('甲子');
    expect(zodiacOf(73)).toBe('鼠');
  });
  it('虛歲＝當前民國年−生年＋1', () => {
    expect(nominalAge(89, 115)).toBe(27);
  });
  it('農曆→國曆：民國89年正月初一＝2000-02-05', () => {
    expect(lunarToSolar(89, 1, 1, false)).toBe('2000-02-05');
  });
  it('國曆→農曆 反向一致', () => {
    expect(solarToLunar(2000, 2, 5)).toEqual({ rocYear: 89, month: 1, day: 1, isLeapMonth: false });
  });
  it('無效日期回 null', () => {
    expect(lunarToSolar(89, 13, 40, false)).toBeNull();
  });
  it('十二時辰完整', () => {
    expect(BIRTH_HOURS).toHaveLength(12);
    expect(BIRTH_HOURS[0]).toBe('子');
  });
  it('BR1：時辰空 → 吉', () => {
    expect(hourLabel(null)).toBe('吉');
    expect(hourLabel('')).toBe('吉');
    expect(hourLabel('辰')).toBe('辰');
  });
});

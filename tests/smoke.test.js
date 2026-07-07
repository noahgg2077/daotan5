import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

describe('專案骨架', () => {
  it('資產已移植', () => {
    expect(fs.statSync('resources/fonts.ttf').size).toBeGreaterThan(1_000_000);
    expect(fs.statSync('resources/shuwen-template.pdf').size).toBeGreaterThan(100_000);
  });
});

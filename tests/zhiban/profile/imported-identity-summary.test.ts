import { expect, it } from 'vitest';
import { importedIdentitySummary } from '@/lib/zhiban/domain/onboarding/birth-password';
import { profileCommand } from '@/lib/zhiban/domain/profile/model';

const base = '11010120000101123';
const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
const number = base + '10X98765432'[weights.reduce((n, w, i) => n + Number(base[i]) * w, 0) % 11];
it('retains only a validated masked summary for directory display', () => {
  const value = importedIdentitySummary('居民身份证', number.toLowerCase());
  expect(value).toEqual({
    identityType: '身份证',
    identityNumberMask: number.slice(0, 4) + '**********' + number.slice(-4),
  });
  expect(JSON.stringify(value)).not.toContain(number);
  expect(JSON.stringify(value)).not.toContain('20000101');
});
it('never produces a display summary from an invalid or incomplete identity', () => {
  for (const bad of [
    '',
    number.slice(0, -1),
    number.slice(0, -1) + (number.endsWith('0') ? '1' : '0'),
    '1'.repeat(18),
    123,
  ])
    expect(importedIdentitySummary('身份证', bad)).toBeNull();
  expect(importedIdentitySummary('护照', number)).toBeNull();
});
it('keeps identity summaries outside ordinary directory-edit commands', () => {
  const command = {
    type: 'SAVE_DIRECTORY',
    revision: null,
    membershipId: '018f0000-0000-7000-8000-000000000001',
    formalName: '测试成员',
    studentNo: 'S001',
    employeeNo: '',
  };
  for (const key of ['identityType', 'identityNumber', 'identityNumberMask'])
    expect(() => profileCommand({ ...command, [key]: 'injected' })).toThrow();
});

import { describe, it, expect } from 'vitest';
import { v7 } from 'uuid';
import { pblCommand } from '../../../lib/zhiban/domain/pbl/model';

describe('personal PBL support input boundary', () => {
  const request = {
    type: 'REQUEST_SUPPORT',
    id: v7(),
    milestone: 'milestone-1',
    moment: 'FEEDBACK',
    difficulty: '希望解释反馈要求',
    confidence: 'UNSURE',
    preference: 'TEACHER',
  };
  it('accepts voluntary support and excludes client-selected identity and achievement facts', () => {
    expect(pblCommand(request)).toEqual(request);
    for (const extra of [
      { enrollmentId: v7() },
      { actor: v7() },
      { score: 100 },
      { baseline: v7() },
    ]) {
      expect(() => pblCommand({ ...request, ...extra })).toThrow();
    }
  });
  it('rejects coercible enum values, empty difficulties and invalid follow-up revisions', () => {
    expect(() => pblCommand({ ...request, moment: ['FEEDBACK'] })).toThrow();
    expect(() => pblCommand({ ...request, difficulty: ' ' })).toThrow();
    expect(() =>
      pblCommand({
        type: 'CHECK_SUPPORT',
        id: v7(),
        request: v7(),
        revision: '0',
        outcome: 'RESUMED',
        message: '能继续了',
      }),
    ).toThrow();
  });
});

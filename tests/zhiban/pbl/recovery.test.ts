import { it, expect } from 'vitest';
import { v7 } from 'uuid';
import {
  recovery,
  recoveryRounds,
  recoveryCommand,
  strategies,
  type RecoveryHistory,
} from '../../../lib/zhiban/domain/pbl/recovery';
import { protocol, observe } from '../../../lib/zhiban/domain/pbl/observation';
import { guidance } from '../../../lib/zhiban/domain/pbl/cooperation';
const sample = {
  version: 'v1',
  dimensions: ['GOAL', 'RESUME'],
  condition: 'SINGLE',
  scope: '模拟项目',
  retention: '合成样本验证后清除',
  limits: '非因果',
  approved: true,
};
it('accepts only reviewed, finite, explicit observation categories and leaves missing data unknown', () => {
  for (const value of [
    { approved: false },
    { dimensions: [] },
    { dimensions: ['HELP', 'HELP'] },
    { dimensions: ['RANK'] },
    { condition: 'ASSIGN_RANDOMLY' },
    { chat: 'private' },
  ])
    expect(() => protocol({ ...sample, ...value })).toThrow();
  expect(observe(protocol(sample), [])).toEqual({ GOAL: null, RESUME: null });
});
it('uses self report, never a generated score; corrections, pause and new requests can reverse the recommendation', () => {
  const event = (move: RecoveryHistory['move']): RecoveryHistory => ({
    id: v7(),
    action: 'RECOVERY_STEP',
    move,
    at: '1',
    message: '说明',
  });
  const facts = { preference: 'EXAMPLE' };
  expect(recovery(facts, []).suggested).toBeNull();
  const history: RecoveryHistory[] = [{ ...event('CORRECT'), category: 'TIME' }];
  expect(recovery(facts, history).suggested).toBe('PLAN');
  history.push(event('PAUSE'));
  expect(recovery(facts, history).suggested).toBe('RESUME');
  history.push(event('TRY'), { ...event('CORRECT'), category: 'KNOWLEDGE' });
  expect(recovery(facts, history).suggested).toBe('RECALL');
  expect(recovery({ ...facts, preference: 'TEACHER' }, history).suggested).toBe('HUMAN');
  expect(strategies).toHaveLength(12);
});
it('does not let students inject strategy receipts, model outputs or identity', () => {
  const common = {
    id: v7(),
    revision: '1',
    message: '我需要对照示例',
    request: v7(),
    type: 'RECOVERY_STEP',
    move: 'ADOPT',
  };
  for (const extra of [
    { offerRef: v7() },
    { actor: v7() },
    { summary: [] },
    { category: 'TEAM' },
    { move: 'SCORE' },
  ])
    expect(() => recoveryCommand({ ...common, ...extra })).toThrow();
  const ai = {
    type: 'PBL_GUIDE',
    id: v7(),
    revision: '1',
    count: 1,
    level: '轻提示',
    task: 't',
    route: 'TIME',
    support: v7(),
  };
  expect(() => guidance(ai)).toThrow();
  expect(guidance({ ...ai, offer: v7() }).sequence).toEqual(['PLANNER']);
});
it('keeps prior reviews pinned and never infers a recovery from a later group submission', () => {
  const event = (
    at: string,
    action: string,
    fields: Partial<RecoveryHistory> = {},
  ): RecoveryHistory => ({ at, id: at, action, message: '说明', ...fields });
  const facts = { workRevision: '1', category: 'KNOWLEDGE', preference: 'EXAMPLE' };
  const history = [
    event('2', 'RECOVERY_STEP', {
      move: 'OFFER',
      offer: { ...strategies.find((s) => s.code === 'RECALL')!, version: '2', intensity: '轻提示' },
    }),
    event('4', 'RECOVERY_STEP', { move: 'ADOPT', workRevision: '2' }),
    event('5', 'CHECK_SUPPORT', { outcome: 'STUCK' }),
  ];
  expect(recovery(facts, history).suggested).toBe('PRACTICE');
  const submit = (at: string, work: string) => ({ at, work, id: at, version: work });
  const rows = recoveryRounds(
    facts,
    '1',
    [
      ...history,
      { ...event('7', 'REVIEW_SUPPORT', { outcome: 'FOLLOW_UP' }), reviewedSubmission: '6' },
      event('9', 'RECOVERY_STEP', { move: 'PAUSE', workRevision: '4' }),
    ],
    [submit('3', '2'), submit('6', '3'), submit('8', '4'), submit('10', '4')],
  );
  expect(rows[1]).toMatchObject({
    report: 'STUCK',
    choice: 'ADOPT',
    review: { submission: '6' },
    submission: { id: '8' },
  });
  expect(rows[2]).toMatchObject({ report: null, choice: null, review: null, submission: null });
  expect(
    recovery(facts, [...history, event('9', 'RECOVERY_STEP', { move: 'PAUSE' })]),
  ).toMatchObject({ proposal: null, decision: null, reviewed: false, paused: true });
});

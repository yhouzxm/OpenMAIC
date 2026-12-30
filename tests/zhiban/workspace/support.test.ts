import { expect, it } from 'vitest';
import { v7 } from 'uuid';
import {
  advanceSupport,
  supportPriority,
  supportFacts,
  supportCommand,
} from '@/lib/zhiban/application/workspace/support';

const target = { activity: v7(), offering: v7(), version: 1 };
const send = {
  ...target,
  action: 'SEND',
  token: 'a'.repeat(64),
  message: '请提供练习。',
  confirmed: true,
  difficulty: null,
};
const evidence = { attempt: v7(), submission: v7(), practice: 1, version: 1, revision: '2' };
const step = (action: string) => ({ action, evidence });
it('requires a confirmed bounded summary, never accepts an attached transcript, grade or recipient override', () => {
  for (const difficulty of [
    null,
    'KNOWLEDGE',
    'TIME',
    'METHOD',
    'TOOLS',
    'REQUIREMENTS',
    'TEAM',
    'RESOURCES',
    'OTHER',
  ])
    expect(supportCommand({ ...send, difficulty })).toMatchObject({ difficulty });
  for (const patch of [
    { confirmed: false },
    { transcript: [] },
    { recipient: v7() },
    { score: 80 },
    { message: ' ' },
    { difficulty: 'AUTO' },
    { message: 'x'.repeat(801) },
  ])
    expect(() => supportCommand({ ...send, ...patch })).toThrow();
});
it('keeps delivery, voluntary feedback, observed practice and revisions separate per response', () => {
  const steps = [step('SEND'), step('REPLY'), step('RECEIVED')];
  const receipt = supportFacts(steps, evidence);
  expect(receipt).toMatchObject({
    received: true,
    adopted: false,
    studied: false,
    reviewed: false,
    resolved: false,
  });
  expect(() => advanceSupport('WAITING', 'CLOSE', true, receipt)).toThrow();
  expect(advanceSupport('WAITING', 'REVIEW', true, receipt)).toBe('WAITING');
  expect(supportFacts(steps, { ...evidence, attempt: v7(), submission: v7() })).toMatchObject({
    studied: true,
    submitted: true,
    revised: false,
  });
  expect(supportFacts(steps, { ...evidence, revision: '3' })).toMatchObject({
    studied: true,
    submitted: false,
  });
  expect(
    supportFacts(steps, { ...evidence, revision: '4', version: 2, submission: v7() }),
  ).toMatchObject({ revised: true, resolved: false });
  expect(
    supportFacts([{ action: 'REPLY', evidence: { ...evidence, submission: null } }], evidence),
  ).toMatchObject({ submitted: true, revised: false });
  const follow = steps.concat([step('ADOPTED'), step('MORE')]);
  expect(() => advanceSupport('MORE', 'CLOSE', true, supportFacts(follow, evidence))).toThrow();
  expect(supportFacts(follow.concat(step('REPLY')), evidence)).toMatchObject({
    adopted: false,
    more: false,
    received: false,
  });
});
it('rejects crossed roles and post-closure mutations', () => {
  const facts = supportFacts([step('REPLY'), step('RESOLVED')], evidence);
  expect(advanceSupport('REVIEW', 'CLOSE', true, facts)).toBe('CLOSED');
  for (const action of ['MORE', 'RECEIVED', 'ADOPTED', 'RESOLVED'])
    expect(() => advanceSupport('REVIEW', action, true, facts)).toThrow();
  for (const action of ['REPLY', 'REVIEW', 'CLOSE'])
    expect(() => advanceSupport('REVIEW', action, false, facts)).toThrow();
  expect(() => advanceSupport('CLOSED', 'REPLY', true, facts)).toThrow();
});

it('binds ordinary moments to the validated activity without a support recipient or research fields', () => {
  const view = { ...target, action: 'MOMENT', decision: 'VIEW' };
  expect(supportCommand(view)).toMatchObject({ sampling: null });
  const answer = {
    ...view,
    decision: 'ANSWER',
    ratings: { confidence: 2, difficulty: 5, mood: 1 },
    token: send.token,
  };
  expect(supportCommand(answer)).toMatchObject({
    sampling: { id: target.activity, ratings: answer.ratings },
  });
  for (const patch of [
    { id: v7() },
    { research: true },
    { decision: 'SKIP' },
    { token: '' },
    { ratings: { ...answer.ratings, mood: 0 } },
    { ratings: { ...answer.ratings, message: 'private' } },
  ])
    expect(() => supportCommand({ ...answer, ...patch })).toThrow();
});

it('derives trend scope from enrollment or teaching assignment, not caller fields', () => {
  const input = { action: 'TREND', offering: target.offering };
  expect(supportCommand(input)).toEqual({ ...input, trend: true });
  for (const patch of [
    { teacher: true },
    { member: v7() },
    { activity: target.activity },
    { offering: 'all' },
    { research: true },
  ])
    expect(() => supportCommand({ ...input, ...patch })).toThrow();
});

it('accepts only the three context sources on moment commands, never a client stage or student', () => {
  const base = { ...target, action: 'MOMENT', decision: 'VIEW' };
  for (const source of ['LECTURE', 'INTERACTIVE', 'CLASSROOM']) {
    expect(supportCommand({ ...base, source })).toMatchObject({ source, sampling: null });
    for (const patch of [{ stage: 'START' }, { student: v7() }, { action: 'CONTEXT' }])
      expect(() => supportCommand({ ...base, source, ...patch })).toThrow();
  }
  for (const source of [null, 'PBL', 'DRAFT', {}])
    expect(() => supportCommand({ ...base, source })).toThrow();
});

it('keeps voluntary task impact separate from ratings and accepts it only with a request', () => {
  expect(supportCommand({ ...send, impact: 5 })).toMatchObject({ impact: 5 });
  for (const impact of [null, 0, 6, 1.2, '5', {}, true])
    expect(() => supportCommand({ ...send, impact })).toThrow();
  const decision = { offering: target.offering, action: 'DECISIONS' };
  expect(supportCommand(decision)).toMatchObject({ trend: true });
  for (const k of ['student', 'study', 'impact', 'teacher', 'ratings'])
    expect(() => supportCommand({ ...decision, [k]: 1 })).toThrow();
  const change = { ...target, id: v7(), revision: 2 };
  expect(
    supportCommand({ ...change, action: 'MORE', message: '补充问题', impact: 3 }),
  ).toMatchObject({ impact: 3 });
  expect(() => supportCommand({ ...change, action: 'RECEIVED', impact: 3 })).toThrow();
});

it('only prioritizes outstanding reports, by distinct days, monotonically on both axes', () => {
  expect(supportPriority('MORE', 0, 5)).toBeNull();
  expect(supportPriority('PENDING', 8, null)).toBeNull();
  expect(supportPriority('WAITING', 4, 4)).toBeNull();
  expect(supportPriority('CLOSED', 9, 5)).toBeNull();
  for (let i = 1; i <= 5; i++) {
    let last = 0;
    for (let d = 1; d <= 30; d++) {
      const v = supportPriority('MORE', d, i)!;
      expect(v.level).toBeGreaterThanOrEqual(last);
      if (i > 1)
        expect(v.level).toBeGreaterThanOrEqual(supportPriority('PENDING', d, i - 1)!.level);
      last = v.level;
    }
  }
});

it('binds confirmed help to one context and never includes private sample fields', () => {
  for (const source of ['LECTURE', 'INTERACTIVE', 'CLASSROOM']) {
    const request = { ...send, source, impact: 3 };
    expect(supportCommand(request)).toMatchObject({ source, impact: 3 });
    for (const extra of [
      { ratings: {} },
      { mood: 1 },
      { context_title: 'forged' },
      { unit: v7() },
      { decision: 'ANSWER' },
      { confirmed: false },
    ])
      expect(() => supportCommand({ ...request, ...extra })).toThrow();
  }
  for (const source of [null, 'DRAFT', 'RESEARCH', 'PBL'])
    expect(() => supportCommand({ ...send, source })).toThrow();
});

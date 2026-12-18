import { expect, it } from 'vitest';
import { v7 } from 'uuid';
import {
  advanceSupport,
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

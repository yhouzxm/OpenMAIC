import { describe, expect, it } from 'vitest';
import { pblCommand } from '../../../lib/zhiban/domain/pbl/model';
import {
  supportRouting,
  type SupportHistory,
} from '../../../lib/zhiban/domain/pbl/support-routing';
import { v7 } from 'uuid';
const policy = { enabled: true, stuckThreshold: 2, revision: '1' };
const facts = { confidence: 'UNSURE', preference: 'EXAMPLE' };
const event = (id: string, action: string, more: Partial<SupportHistory> = {}): SupportHistory => ({
  id,
  action,
  at: '1',
  message: '依据',
  ...more,
});
describe('Zhiban explicit teaching support routing', () => {
  it('defaults off, honours explicit teacher requests and explains the three support routes', () => {
    expect(supportRouting(facts, [], { ...policy, enabled: false }).route).toBe('NONE');
    expect(supportRouting(facts, [], policy).route).toBe('PEER');
    expect(supportRouting({ ...facts, confidence: 'LOW' }, [], policy).route).toBe('TUTOR');
    expect(
      supportRouting({ ...facts, preference: 'TEACHER' }, [], { ...policy, enabled: false }).route,
    ).toBe('TEACHER');
    const history = [
      event('1', 'CHECK_SUPPORT', { outcome: 'STUCK' }),
      event('2', 'CHECK_SUPPORT', { outcome: 'STUCK' }),
    ];
    expect(supportRouting(facts, history, policy).reasons.join()).toContain('2 次');
    expect(supportRouting(facts, history, policy).route).toBe('TEACHER');
  });
  it('invalidates an old teacher decision after new evidence or policy changes and preserves learner opt-out', () => {
    const decision = event('1', 'SET_SUPPORT_ROUTE', {
      route: 'NONE',
      policyRevision: '1',
      actor: 'teacher',
    });
    expect(supportRouting(facts, [decision], policy).route).toBe('NONE');
    expect(supportRouting(facts, [decision], { ...policy, revision: '2' }).decisionStale).toBe(
      true,
    );
    expect(
      supportRouting(facts, [decision, event('2', 'CHOOSE_SUPPORT', { choice: 'TEACHER' })], policy)
        .route,
    ).toBe('TEACHER');
    expect(
      supportRouting(
        facts,
        [event('1', 'CHOOSE_SUPPORT', { choice: 'DECLINE', policyRevision: '1' })],
        policy,
      ).declined,
    ).toBe(true);
    const resolved = [event('2', 'REVIEW_SUPPORT', { outcome: 'CONFIRMED' })];
    expect(supportRouting(facts, resolved, policy).resolved).toBe(true);
    expect(
      supportRouting(
        facts,
        [...resolved, event('3', 'CHOOSE_SUPPORT', { choice: 'TEACHER' })],
        policy,
      ).route,
    ).toBe('TEACHER');
  });
  it('treats a later learner recovery report as new evidence after teacher takeover', () => {
    const history = [
      event('1', 'CHOOSE_SUPPORT', { choice: 'TEACHER' }),
      event('2', 'SET_SUPPORT_ROUTE', { route: 'TEACHER', actor: 'teacher', policyRevision: '1' }),
      event('3', 'CHECK_SUPPORT', { outcome: 'RESUMED', confidence: 'READY' }),
    ];
    expect(supportRouting(facts, history, policy).route).toBe('NONE');
    expect(supportRouting(facts, history, policy).decisionStale).toBe(true);
  });
  it('rejects forged routing facts, unsafe policy revisions and student-selected assignees', () => {
    expect(() =>
      pblCommand({
        type: 'SET_SUPPORT_POLICY',
        id: v7(),
        revision: 1,
        enabled: true,
        stuckThreshold: 2,
      }),
    ).toThrow();
    expect(() =>
      pblCommand({
        type: 'SET_SUPPORT_ROUTE',
        id: v7(),
        request: v7(),
        revision: '1',
        route: 'TEACHER',
        message: '依据',
        actor: v7(),
      }),
    ).toThrow();
  });
});

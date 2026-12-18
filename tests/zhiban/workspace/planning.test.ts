import { expect, it } from 'vitest';
import { v7 } from 'uuid';
import { WorkspaceService, type StudyPlanner } from '@/lib/zhiban/application/workspace/service';
import { planChange } from '@/lib/zhiban/application/workspace/plan';
import type { AcademicContext, AcademicStore } from '@/lib/zhiban/application/academic/service';

const context = { tenantId: v7(), actorMembershipId: v7() } as AcademicContext;
const task = {
  source: 'ab'.repeat(32),
  id: v7(),
  version: 1,
  title: '读数对照',
  course_name: '机电',
  type: 'TEXT_RESPONSE',
  planRevision: null,
  answer: '课堂答案',
  plan: { minutes: 20 },
  grade: 88,
};
function fixture(engine?: StudyPlanner, timeoutMs = 250) {
  const state = { row: { ...task }, enabled: true };
  const store = {
    run: async (_ctx: unknown, _related: unknown, work: Parameters<AcademicStore['run']>[2]) =>
      work(
        {
          userId: v7(),
          tenantId: context.tenantId,
          membershipId: context.actorMembershipId,
          now: 10,
          expiresAt: 200,
          grants: state.enabled
            ? [
                {
                  roleCode: 'STUDENT',
                  scopeKind: 'SELF',
                  scopeId: null,
                  validFrom: 0,
                  validUntil: null,
                },
              ]
            : [],
        },
        {
          workspace: { read: async () => ({ rows: [{ ...state.row }], next: null }) },
        } as unknown as Parameters<Parameters<AcademicStore['run']>[2]>[1],
      ),
  } as AcademicStore;
  const service = new WorkspaceService(store, engine, { concurrent: 1, perHour: 1, timeoutMs });
  const scope = async () => {
    const result = await service.read(context, 'tasks', { limit: '50' });
    if (!('scope' in result)) throw Error('missing scope');
    return result.scope;
  };
  return { state, service, scope };
}
const query = { intent: '只有十分钟，想核对读数', minutes: 10 };
const pick = { choice: 1, minutes: 30, reason: '比较两次读数，解释差异' };
it('does not accept a different actor, an unpaired duration, or a cancellation without a revision', () => {
  const cmd = {
    source: task.source,
    id: task.id,
    offering: v7(),
    minutes: 10,
    startsAt: 60000,
    revision: null,
  };
  expect(planChange(cmd)).toEqual(cmd);
  for (const bad of [
    { member: v7() },
    { minutes: null },
    { minutes: 721 },
    { startsAt: 60001 },
    { startsAt: null, minutes: null },
    { source: '' },
    { revision: '1' },
  ])
    expect(() => planChange({ ...cmd, ...bad })).toThrow();
});
it('limits a suggestion to sanitized authorized facts and clamps to the available minutes', async () => {
  let sent = '';
  const { service, scope } = fixture(async (_t, _m, prompt) => {
    sent = prompt;
    return pick;
  });
  const request = { ...query, scope: await scope() };
  await expect(service.suggest(context, request)).resolves.toMatchObject({
    mode: 'MODEL',
    minutes: 10,
    id: task.id,
  });
  for (const value of [
    task.source,
    task.id,
    task.answer,
    context.actorMembershipId,
    'grade',
    'planRevision',
    '"plan"',
  ])
    expect(sent).not.toContain(value);
  await expect(service.suggest(context, request)).resolves.toEqual({ mode: 'RULES' });
});
it('rejects stale sources, revoked grants, or another scope before returning any suggestion', async () => {
  for (const revoke of [true, false]) {
    const { state, service, scope } = fixture(async () => {
      if (revoke) state.enabled = false;
      else state.row.source = 'ef'.repeat(32);
      return pick;
    });
    await expect(service.suggest(context, { ...query, scope: 'wrong' })).rejects.toThrow();
    await expect(service.suggest(context, { ...query, scope: await scope() })).rejects.toThrow();
  }
});
it('falls back on provider timeout, no service, invalid output or an invented selection', async () => {
  for (const engine of [
    undefined,
    async () => ({ ...pick, choice: 99 }),
    async () => ({ ...pick, reason: 'https://bad.invalid' }),
    async () => {
      throw Error('offline');
    },
    async () => new Promise(() => {}),
  ]) {
    const { service, scope } = fixture(engine, 12);
    await expect(service.suggest(context, { ...query, scope: await scope() })).resolves.toEqual({
      mode: 'RULES',
    });
  }
});
it('does not dispatch a second provider call concurrently for the same student', async () => {
  let calls = 0;
  const { service, scope } = fixture(async () => {
    calls++;
    await new Promise((r) => setTimeout(r, 20));
    return pick;
  });
  const request = { ...query, scope: await scope() };
  const results = await Promise.all([
    service.suggest(context, request),
    service.suggest(context, request),
  ]);
  expect(calls).toBe(1);
  expect(results.map((x) => x.mode).sort()).toEqual(['MODEL', 'RULES']);
});

// Test-only policy sketch for T3. No business route or role grant imports this code.
it('T3 synthetic minimum handoff denies unapproved classes, expired and revoked relationships', () => {
  const active = {
    tenant: 'a',
    administrativeClass: 'c',
    member: 'm',
    approvedCourse: 'q',
    purpose: 'SUPPORT',
    until: 100,
    revoked: false,
  };
  const item = {
    tenant: 'a',
    administrativeClass: 'c',
    member: 'm',
    course: 'q',
    requested: true,
    active: true,
    alias: '学员甲',
    issue: '学习入口',
    lastContact: '2026-12-01',
    answer: 'private',
    grade: 90,
    chat: 'private',
    research: true,
    plan: 'private',
  };
  const audit: { at: number; allowed: boolean }[] = [];
  function minimum(scope: typeof active, row: typeof item, now = 20) {
    const allowed =
      scope.tenant === row.tenant &&
      scope.administrativeClass === row.administrativeClass &&
      scope.member === row.member &&
      scope.approvedCourse === row.course &&
      scope.purpose === 'SUPPORT' &&
      scope.until > now &&
      !scope.revoked &&
      row.requested &&
      row.active;
    audit.push({ at: now, allowed });
    return allowed
      ? {
          alias: row.alias,
          administrativeClass: row.administrativeClass,
          issue: row.issue,
          lastContact: row.lastContact,
        }
      : null;
  }
  expect(Object.keys(minimum(active, item)!)).toEqual([
    'alias',
    'administrativeClass',
    'issue',
    'lastContact',
  ]);
  for (const change of [
    { tenant: 'b' },
    { administrativeClass: 'd' },
    { member: 'n' },
    { approvedCourse: '' },
    { until: 20 },
    { revoked: true },
    { purpose: 'RESEARCH' },
  ])
    expect(minimum({ ...active, ...change }, item)).toBeNull();
  expect(minimum(active, { ...item, active: false })).toBeNull();
  expect(minimum(active, { ...item, requested: false })).toBeNull();
  expect(audit.filter((x) => x.allowed)).toHaveLength(1);
});

it('keeps paused, cancelled, not-yet-due and corrected reviews out of planner calls', async () => {
  let calls = 0;
  const { state, service, scope } = fixture(async () => {
    calls++;
    return pick;
  });
  for (const practice of [
    { paused: true },
    { cancelled: true },
    { reviewAt: 11 },
    { stage: 3, needsPractice: false },
  ]) {
    Object.assign(state.row, { practice });
    await expect(service.suggest(context, { ...query, scope: await scope() })).resolves.toEqual({
      mode: 'RULES',
    });
  }
  expect(calls).toBe(0);
  Object.assign(state.row, { practice: { stage: 3, reviewAt: 10 } });
  await expect(service.suggest(context, { ...query, scope: await scope() })).resolves.toMatchObject(
    { mode: 'MODEL' },
  );
  expect(calls).toBe(1);
});

import { v7 } from 'uuid';
import { it, expect } from 'vitest';
import { WorkspaceService, type StudyPlanner } from '@/lib/zhiban/application/workspace/service';
import { AcademicError } from '@/lib/zhiban/domain/academic/model';
import type { AcademicContext, AcademicStore } from '@/lib/zhiban/application/academic/service';

const context = { tenantId: v7(), actorMembershipId: v7() } as AcademicContext;
const id = v7();
function setup(model?: StudyPlanner) {
  const state = { active: true, reads: 0, audit: [] as string[] };
  const advising = {
    find: async () => [{ id, member: v7(), advisor: context.actorMembershipId }],
    log: async (_a: unknown, _id: string, event: string) => state.audit.push(event),
    access: async () => {
      if (!state.active) throw new AcademicError('FORBIDDEN');
      state.reads++;
      return {
        seq: 0,
        name: 'private',
        tasks: [{ title: 'personal', overdue: true, points: 9234 }],
      };
    },
  };
  const run = async (_c: unknown, _m: unknown, cb: (a: unknown, t: unknown) => unknown) =>
    cb({}, { advising });
  const store = { run, runForRelated: run } as unknown as AcademicStore;
  const service = new WorkspaceService(store, model);
  return {
    state,
    ask: (payload: unknown = { action: 'ASSIST', id }) => service.advising(context, payload),
  };
}
it('rejects caller-provided identities, text and grade mutations before discovery', async () => {
  const { ask, state } = setup();
  for (const x of [
    { action: 'LIST', member: v7() },
    { action: 'CONTACT', id, seq: 0, body: 'private' },
    { action: 'GRADE', id, seq: 0 },
    { action: 'ACK', id },
  ])
    await expect(ask(x)).rejects.toThrow('INVALID_INPUT');
  expect(state.reads).toBe(0);
});
it('only passes a coarse signal, permits only approved replies, rechecks scope', async () => {
  let input = '';
  const { state, ask } = setup(async (_t, _m, prompt) => {
    input = prompt;
    return { choice: 2, reason: 'private' };
  });
  const value = await ask();
  expect(input).toContain('逾期');
  for (const term of ['private', '9234', 'personal', id]) expect(input).not.toContain(term);
  expect(value).toMatchObject({ mode: 'MODEL' });
  expect(JSON.stringify(value)).not.toContain('private');
  expect(state.reads).toBe(2);
});
it('drops advice on scope loss and degrades to rules on provider outage', async () => {
  const fixture = setup(async () => {
    fixture.state.active = false;
    return { choice: 1 };
  });
  await expect(fixture.ask()).rejects.toThrow('FORBIDDEN');
  expect(fixture.state.audit).toEqual(['DENIED']);
  await expect(
    setup(async () => {
      throw Error();
    }).ask(),
  ).resolves.toMatchObject({ mode: 'RULES' });
});

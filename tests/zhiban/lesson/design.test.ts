import { describe, expect, it, vi } from 'vitest';
import { DesignQueue, readDesign } from '../../../lib/zhiban/infrastructure/lesson/design';

const design = {
  analysis: '结构',
  objective: '核对',
  steps: '十分钟',
  example: '岗位案例',
  task: '记录',
  criteria: '明确',
  support: '提示',
  review: '复核',
};
const sample = { model: 'unit-only', design };
describe('private design proposals', () => {
  it('requires exact bounded text fields and rejects injected tool fields', () => {
    expect(readDesign(design)).toEqual(design);
    for (const other of [
      { ...design, tool: 'publish' },
      { ...design, task: ' ' },
      { ...design, criteria: 'a'.repeat(601) },
      { ...design, objective: ['x'] },
    ])
      expect(() => readDesign(other)).toThrow();
  });
  it('isolates owners, replays identical commands and refuses concurrent or altered requests', async () => {
    const run = vi.fn(async () => sample);
    const q = new DesignQueue(run);
    const call = (id: string) => q.request('a', id, 'digest', 'DESIGN', '');
    expect(call('one').state).toBe('running');
    expect(call('one').state).toBe('running');
    expect(() => call('two')).toThrow('CONFLICT');
    expect(() => q.request('a', 'one', 'changed', 'READ_DESIGN', '')).toThrow('CONFLICT');
    expect(() => q.request('b', 'one', 'digest', 'READ_DESIGN', '')).toThrow('NOT_FOUND');
    await Promise.resolve();
    expect(call('one').design).toEqual(design);
    expect(run).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 5; i++) {
      call(String(i));
      await Promise.resolve();
    }
    expect(() => call('overflow')).toThrow('DESIGN_LIMIT');
  });
  it('keeps confirmed proposals on provider failure or cancellation and ignores late results', async () => {
    const q = new DesignQueue(async (_owner, prompt) => {
      if (prompt === 'failure') throw Error('private upstream detail');
      return sample;
    });
    const call = (id: string, type = 'DESIGN') => q.request('owner', id, id, type, id);
    call('success');
    await Promise.resolve();
    call('failure');
    await Promise.resolve();
    await Promise.resolve();
    expect(call('failure')).toEqual({ state: 'failed' });
    call('cancel');
    call('cancel', 'CANCEL_DESIGN');
    await Promise.resolve();
    expect(call('cancel')).toEqual({ state: 'cancelled' });
    expect(call('success').design).toEqual(design);
  });
  it('stops a stalled provider and never restarts it on status polls', async () => {
    const deadline = new AbortController();
    const timer = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    try {
      const run = vi.fn(async () => new Promise<typeof sample>(() => {}));
      const queue = new DesignQueue(run);
      expect(queue.request('t', 'k', 'd', 'DESIGN', '').state).toBe('running');
      deadline.abort();
      expect(queue.request('t', 'k', 'd', 'READ_DESIGN', '')).toEqual({ state: 'failed' });
      expect(run).toHaveBeenCalledTimes(1);
    } finally {
      timer.mockRestore();
    }
  });
});

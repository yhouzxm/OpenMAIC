import { describe, expect, it } from 'vitest';
import { v7 } from 'uuid';
import { randomUUID } from 'node:crypto';
import { curriculumCommand } from '@/lib/zhiban/domain/curriculum/model';
const chapter = () => ({
  id: v7(),
  title: '第一章',
  units: [{ id: v7(), title: '讲义', kind: 'LECTURE', target: v7() }],
});
describe('curriculum authoring input boundary', () => {
  it('accepts an ordered outline and an empty published outline', () => {
    const c = chapter();
    c.id = randomUUID();
    c.units[0].id = randomUUID();
    expect(curriculumCommand({ type: 'SAVE_OUTLINE', revision: '1', chapters: [c] })).toMatchObject(
      { chapters: [c] },
    );
    expect(curriculumCommand({ type: 'SAVE_OUTLINE', revision: '1', chapters: [] })).toMatchObject({
      chapters: [],
    });
    expect(curriculumCommand({ type: 'PUBLISH_OUTLINE', revision: '2' })).toMatchObject({
      revision: '2',
    });
  });
  it('rejects duplicate chapter/unit identity and forged fields', () => {
    const c = chapter();
    c.units[0].id = c.id;
    expect(() =>
      curriculumCommand({ type: 'SAVE_OUTLINE', revision: '1', chapters: [c] }),
    ).toThrow();
    expect(() =>
      curriculumCommand({ type: 'PUBLISH_OUTLINE', revision: '2', teacher: true }),
    ).toThrow();
  });
  it('rejects unsafe target, blank titles, malformed revisions and unknown kinds', () => {
    for (const patch of [{ target: 'https://evil.example' }, { title: ' ' }, { kind: 'HTML' }]) {
      const c = chapter();
      Object.assign(c.units[0], patch);
      expect(() =>
        curriculumCommand({ type: 'SAVE_OUTLINE', revision: '1', chapters: [c] }),
      ).toThrow();
    }
    expect(() => curriculumCommand({ type: 'PUBLISH_OUTLINE', revision: '0' })).toThrow();
  });
  it('requires an explicit published-unit identity and a different scoped target', () => {
    const command = {
      type: 'REPLACE_UNIT',
      revision: '3',
      unitId: randomUUID(),
      kind: 'ACTIVITY',
      fromTarget: v7(),
      target: v7(),
      title: '修订后的作业',
    };
    expect(curriculumCommand(command)).toEqual(command);
    for (const patch of [
      { unitId: 'not-an-id' },
      { target: command.fromTarget },
      { kind: 'HTML' },
      { progress: { required: false } },
    ]) {
      expect(() => curriculumCommand({ ...command, ...patch })).toThrow();
    }
  });
  it('restores only a numbered publication with a recorded reason', () => {
    const restore = {
      type: 'RESTORE_OUTLINE',
      revision: '3',
      version: 1,
      reason: '恢复原章节编排',
    };
    expect(curriculumCommand(restore)).toEqual(restore);
    for (const patch of [
      { version: 0 },
      { version: '1' },
      { version: 2147483648 },
      { reason: ' ' },
      { chapters: [] },
    ]) {
      expect(() => curriculumCommand({ ...restore, ...patch })).toThrow();
    }
  });
  it('accepts optional chapter study plans without changing existing outlines', () => {
    const save = (studyPlan: unknown) =>
      curriculumCommand({
        type: 'SAVE_OUTLINE',
        revision: '1',
        chapters: [{ ...chapter(), studyPlan }],
      });
    for (const studyPlan of [
      { objective: '能写清交接事项' },
      { deliverable: '交接报告', criteria: '时间与责任人清楚', device: 'PHONE', minutes: 15 },
    ]) {
      expect(save(studyPlan)).toMatchObject({ chapters: [{ studyPlan }] });
    }
    for (const invalid of [
      {},
      null,
      [],
      { minutes: 0 },
      { minutes: 1441 },
      { minutes: 1.5 },
      { device: 'ipad' },
      { criteria: ' ' },
      { objective: '文'.repeat(241) },
      { deliverable: '作品', deadlineAt: 123 },
      { attemptId: v7() },
    ])
      expect(() => save(invalid)).toThrow();
  });
  it('bounds total chapters and units', () => {
    expect(() =>
      curriculumCommand({
        type: 'SAVE_OUTLINE',
        revision: '1',
        chapters: Array.from({ length: 51 }, chapter),
      }),
    ).toThrow();
    const c = chapter();
    c.units = Array.from({ length: 201 }, () => chapter().units[0]);
    expect(() =>
      curriculumCommand({ type: 'SAVE_OUTLINE', revision: '1', chapters: [c] }),
    ).toThrow();
  });
  it('binds a reteaching arrangement to a chapter objective and its own formal activity reference', () => {
    const c = chapter();
    c.units[0].kind = 'ACTIVITY';
    const reteaching = { activityId: c.units[0].target, version: 1, guidance: '补做一次复测。' };
    const save = (studyPlan: unknown) =>
      curriculumCommand({ type: 'SAVE_OUTLINE', revision: '1', chapters: [{ ...c, studyPlan }] });
    expect(save({ objective: '能核对读数', reteaching })).toMatchObject({
      chapters: [{ studyPlan: { reteaching } }],
    });
    expect(() => save({ reteaching })).toThrow();
    for (const invalid of [
      { activityId: v7() },
      { version: 0 },
      { guidance: ' ' },
      { startedAt: 123 },
    ]) {
      expect(() =>
        save({ objective: '能核对读数', reteaching: { ...reteaching, ...invalid } }),
      ).toThrow();
    }
  });
});

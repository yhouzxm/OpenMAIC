import { expect, it } from 'vitest';
import { v7 } from 'uuid';
import { randomUUID } from 'node:crypto';
import { assetCommand, selectedDesign } from '@/lib/zhiban/application/workspace/assets';
import type { CurriculumChapter } from '@/lib/zhiban/domain/curriculum/model';

const id = randomUUID(),
  unit = randomUUID(),
  activity = v7(),
  target = v7(),
  template = v7(),
  key = randomUUID(),
  fingerprint = 'a'.repeat(64);
const input = {
  target,
  template,
  action: 'IMPORT',
  key,
  revision: '2',
  destination: id,
  fingerprint,
};
const chapter: CurriculumChapter = {
  id,
  title: '记录',
  studyPlan: {
    objective: '比较两次读数',
    minutes: 10,
    device: 'EITHER',
    criteria: '指出差异',
    reteaching: { activityId: activity, version: 2, guidance: '本班补讲' },
  },
  units: [
    {
      id: unit,
      kind: 'ACTIVITY',
      target: activity,
      title: '复核',
      progress: {
        kind: 'PUBLISHED_GRADE',
        thresholdBps: 6000,
        version: 2,
        requires: [],
        required: true,
      },
    },
  ],
};
it('uses only published source selectors and a bounded target revision', () => {
  expect(assetCommand(input)).toEqual(input);
  expect(assetCommand({ ...input, destination: null })).toEqual({ ...input, destination: null });
  for (const patch of [
    { revision: '0' },
    { fingerprint: null },
    { template: null },
    { key: 'x' },
    { target: undefined },
    { source: v7() },
    { role: 'TEACHER' },
    { tenant: v7() },
    { grades: [] },
    { deadlineAt: null },
    { scope: 'COURSE' },
    { destination: 'x' },
    { answers: [] },
    { draft: chapter },
  ])
    expect(() => assetCommand({ ...input, ...patch })).toThrow();
});
it('allows only explicit selectors at save and forbids user-asserted versions or private ACLs', () => {
  const save = {
    action: 'SAVE',
    source: v7(),
    target,
    publication: 1,
    scope: 'COURSE',
    selection: '',
    fingerprint,
  };
  expect(assetCommand(save)).toEqual(save);
  for (const patch of [
    { publication: 0 },
    { publication: 1.1 },
    { scope: 'PBL' },
    { selection: id },
    { scope: 'UNIT' },
    { shared: true },
    { content: {} },
    { owner: v7() },
    { plan: {} },
  ])
    expect(() => assetCommand({ ...save, ...patch })).toThrow();
});
it('retains study design, never carries runtime rules or source reteaching evidence into independent drafts', () => {
  const selected = selectedDesign([chapter], { scope: 'CHAPTER', selection: id });
  expect(selected.rows[0].studyPlan).toEqual({
    objective: '比较两次读数',
    minutes: 10,
    device: 'EITHER',
    criteria: '指出差异',
  });
  expect(selected.rows[0].units[0]).not.toHaveProperty('progress');
  expect(selected.warnings).toHaveLength(2);
  expect(chapter.studyPlan?.reteaching).toBeDefined();
  expect(chapter.units[0].progress).toBeDefined();
});
it('limits a single unit to that item and rejects stale selection', () => {
  expect(selectedDesign([chapter], { scope: 'UNIT', selection: unit }).rows[0]).not.toHaveProperty(
    'studyPlan',
  );
  expect(() => selectedDesign([chapter], { scope: 'UNIT', selection: id })).toThrow('NOT_FOUND');
  expect(
    selectedDesign([chapter, { id: v7(), units: [], title: '计划' }], {
      scope: 'COURSE',
      selection: '',
    }).rows,
  ).toHaveLength(2);
});

import { describe, it, expect } from 'vitest';
import { v7 } from 'uuid';
import { pblCommand } from '../../../lib/zhiban/domain/pbl/model';
import {
  surveyTotal,
  summarizeStudy,
  studyCsv,
  type StudyEvidence,
} from '../../../lib/zhiban/domain/pbl/study';
const item = [
  { id: 'q1', prompt: '能找到下一步', reverse: false },
  { id: 'q2', prompt: '容易放弃', reverse: true },
];
const row: StudyEvidence = {
  code: 'P123',
  group: 'G123',
  arm: 'SUPPORT',
  pre: 4,
  post: 7,
  submitted: true,
  firstScore: 40,
  latestScore: 70,
  supportRecords: 1,
  membershipChanged: false,
};
describe('Zhiban research evidence and voluntary questionnaire boundary', () => {
  it('keeps matched instrument keys and explicit reverse scoring', () => {
    expect(surveyTotal(item, { q1: 3, q2: 2 })).toBe(7);
    expect(() => surveyTotal(item, { q1: 3, q3: 2 })).toThrow();
    expect(() =>
      pblCommand({
        type: 'STUDY_SURVEY',
        id: v7(),
        study: v7(),
        revision: '1',
        stage: 'PRE',
        answers: { q1: 0 },
      }),
    ).toThrow();
  });
  it('counts missing measurements separately and computes changes only for paired observations', () => {
    const stats = summarizeStudy([
      row,
      { ...row, code: 'P456', pre: 8, post: null, latestScore: null },
    ])[0];
    expect(stats.participants).toBe(2);
    expect(stats.clusters).toBe(1);
    expect(stats.pre).toBe(2);
    expect(stats.post).toBe(1);
    expect(stats.paired).toBe(1);
    expect(
      summarizeStudy([
        row,
        { ...row, post: null },
        { ...row, pre: null },
        { ...row, pre: null, post: null },
      ])[0],
    ).toMatchObject({ paired: 1, preOnly: 1, postOnly: 1, neither: 1, meanChange: 3 });
    expect(stats.meanPre).toBe(4);
    expect(stats.meanChange).toBe(3);
    expect(stats.awaitingGrade).toBe(1);
    expect(summarizeStudy([])[0].meanChange).toBeNull();
    expect(studyCsv([{ ...row, post: null }])).toContain('P123,G123,SUPPORT,4,,,');
    const csv = studyCsv([{ ...row, courseWithdrawn: true }])
      .trim()
      .split('\r\n');
    expect(csv[0].split(',').length).toBe(csv[1].split(',').length);
    expect(summarizeStudy([{ ...row, courseWithdrawn: true }])[0].courseWithdrawn).toBe(1);
  });
  it('keeps single-arm pilot data descriptive and never pairs different people or arms', () => {
    const groups = Array.from({ length: 4 }, (_, index) => ({
      ...row,
      code: 'P' + index,
      group: 'G' + index,
      pre: index === 1 ? null : row.pre,
      post: index === 0 ? null : row.post,
    }));
    const [support, usual] = summarizeStudy(groups);
    expect(support).toMatchObject({
      clusters: 4,
      participants: 4,
      paired: 2,
      preOnly: 1,
      postOnly: 1,
      meanChange: 3,
    });
    expect(usual).toMatchObject({ participants: 0, paired: 0, meanChange: null });
    const remaining = summarizeStudy([groups[0], { ...groups[1], arm: 'USUAL' }]);
    for (const arm of remaining)
      expect(arm).toMatchObject({ paired: 0, meanPre: null, meanPost: null, meanChange: null });
    expect(studyCsv([]).trim().split('\r\n')).toHaveLength(1);
  });
  it('rejects forged participant identity and mutable questionnaire definitions on submission', () => {
    expect(() =>
      pblCommand({
        type: 'STUDY_CONSENT',
        id: v7(),
        study: v7(),
        revision: '1',
        armRevision: '1',
        enrollment: v7(),
      }),
    ).toThrow();
    expect(() =>
      pblCommand({
        type: 'STUDY_SURVEY',
        id: v7(),
        study: v7(),
        revision: '1',
        stage: 'PRE',
        answers: { q1: 2 },
        items: item,
      }),
    ).toThrow();
  });
});

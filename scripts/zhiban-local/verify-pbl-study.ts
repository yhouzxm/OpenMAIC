import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { v7 } from 'uuid';
import { expect, type Page } from '@playwright/test';
import type { Pool, QueryResultRow } from 'pg';
import type { prepareTrial } from './prepare-trial';
type Trial = Parameters<typeof prepareTrial>[0];
type Actor = Trial['actors'][number];
type Row = QueryResultRow;
export async function verifyPblStudy(input: {
  admin: Pool;
  teacher: Actor;
  student: Actor;
  peers: Actor[];
  other: Actor;
  group: Row;
  project: Row;
  http: Trial['http'];
  send: (c: unknown, a?: Actor, key?: string) => Promise<Row>;
  request: (c: unknown, a?: Actor, key?: string) => ReturnType<Trial['http']>;
  read: (query?: string, a?: Actor) => Promise<Row>;
  manageSend: (c: unknown) => Promise<void>;
  pageFor: (a: Actor, role: string, fragment?: string) => Promise<Page>;
  tp: Page;
  url: (role: string, fragment?: string) => string;
  settled: (page: Page) => Promise<void>;
  record: (s: string) => void;
  tenant: string;
  offering: string;
  origin: string;
  errors: string[];
}) {
  const {
    admin,
    teacher,
    student,
    peers,
    other,
    group,
    project,
    http,
    send,
    request,
    read,
    manageSend,
    pageFor,
    tp,
    url,
    settled,
    record,
    tenant: t,
    offering: o,
    origin,
    errors,
  } = input;
  const usual = await send({
    type: 'CREATE_GROUP',
    projectId: project.id,
    name: '研究常规支持组',
    members: [other.member],
  });
  await tp.goto(url('teacher', '#group-' + group.id));
  await tp.getByText('干预效果与研究评估', { exact: true }).click();
  await tp.getByText('新建研究轮次', { exact: true }).click();
  await tp.getByLabel('研究轮次名称', { exact: true }).fill('第一轮 · 项目学习支持观察');
  await tp.getByLabel('研究目的', { exact: true }).fill('比较学员自报学习应对变化与后续共同作品。');
  await tp.getByLabel('反向计分', { exact: true }).nth(1).check();
  await tp.getByRole('button', { name: '创建研究轮次', exact: true }).click();
  await expect(
    tp.getByRole('heading', { name: '第一轮 · 项目学习支持观察', exact: true }),
  ).toBeVisible();
  await settled(tp);
  let view = await read(`?kind=STUDY&group=${group.id}`);
  const study = view.study.id;
  const query = (g = group.id) => `?kind=STUDY&group=${g}&study=${study}`;
  const snapshot = () => read(query());
  await tp.getByRole('button', { name: '保存本组研究安排', exact: true }).click();
  await settled(tp);
  view = await snapshot();
  const allocation = {
    type: 'SET_STUDY_ARM',
    id: usual.id,
    study,
    revision: view.study.revision,
    arm: 'USUAL',
  };
  assert.equal((await request(allocation, student)).status, 403);
  const assigned = await Promise.all([request(allocation), request(allocation)]);
  assert.deepEqual(assigned.map((r) => r.status).sort(), [200, 409]);
  const consent = async (actor: Actor, g = group.id) => {
    const own = await read(query(g), actor);
    const command = {
      type: 'STUDY_CONSENT',
      id: g,
      study,
      revision: own.study.phaseRevision,
      armRevision: own.arm.revision,
    };
    const key = v7(),
      result = await send(command, actor, key);
    assert.deepEqual(await send(command, actor, key), result);
    assert.equal((await request(command, actor)).status, 409);
  };
  const sp = await pageFor(student, 'student', '#group-' + group.id);
  await sp.setViewportSize({ width: 390, height: 844 });
  await sp.getByText('干预效果与研究评估', { exact: true }).click();
  await sp.getByLabel('我已阅读参与说明，自愿参加本轮研究', { exact: true }).check();
  await sp.getByRole('button', { name: '自愿参加', exact: true }).click();
  await expect(sp.getByRole('button', { name: '保存前测', exact: true })).toBeVisible();
  await settled(sp);
  await consent(peers[0]);
  await consent(other, usual.id);
  const answer = async (
    actor: Actor,
    stage: string,
    answers: Record<string, number>,
    g = group.id,
  ) => {
    const own = await read(query(g), actor);
    return send(
      { type: 'STUDY_SURVEY', id: g, study, revision: own.participant.revision, stage, answers },
      actor,
    );
  };
  const own = await read(query(), student);
  assert.equal(Object.hasOwn(own, 'rows'), false);
  assert.equal(Object.hasOwn(own, 'datasetDigest'), false);
  assert.equal(JSON.stringify(own).includes('seed'), false);
  const items = own.study.items;
  for (const item of items) await sp.getByLabel(item.prompt, { exact: true }).selectOption('2');
  await sp.getByRole('button', { name: '保存前测', exact: true }).click();
  await settled(sp);
  assert.equal((await read(query(), student)).participant.answers.at(-1).total, 8);
  await answer(peers[0], 'PRE', { q1: 1, q2: 5, q3: 1 });
  await answer(other, 'PRE', { q1: 2, q2: 4, q3: 2 }, usual.id);
  view = await snapshot();
  assert.equal(
    (
      await request({
        type: 'SET_STUDY_ARM',
        id: group.id,
        study,
        revision: view.study.revision,
        arm: 'USUAL',
      })
    ).status,
    409,
  );
  const phase = async (next: string) => {
    const data = await snapshot();
    return send({
      type: 'SET_STUDY_PHASE',
      id: group.id,
      study,
      revision: data.study.revision,
      phase: next,
    });
  };
  await phase('ACTIVE');
  assert.equal(
    (
      await request(
        {
          type: 'STUDY_SURVEY',
          id: group.id,
          study,
          revision: '2',
          stage: 'PRE',
          answers: { q1: 5, q2: 1, q3: 5 },
        },
        student,
      )
    ).status,
    409,
  );
  // Nonparticipants still jointly confirm and submit work during the teaching study.
  const current = await read('?group=' + group.id);
  await send(
    {
      type: 'SAVE_WORK',
      id: group.id,
      revision: current.group.revision,
      work: {
        answers: { 'task-1': '研究期记录两组数据', 'task-2': '研究期第一次方案' },
        reflection: '先给出可核对的方案。',
      },
    },
    student,
  );
  let work = await read('?group=' + group.id);
  for (const actor of [student, ...peers])
    await send({ type: 'CONFIRM_WORK', id: group.id, revision: work.group.revision }, actor);
  const first = await send(
    { type: 'SUBMIT_GROUP', id: group.id, revision: work.group.revision },
    student,
  );
  await send({
    type: 'PUBLISH_EVALUATION',
    id: first.id,
    revision: '0',
    score: 60,
    feedback: '补充解释数据差值。',
    reason: '',
  });
  work = await read('?group=' + group.id);
  await send(
    {
      type: 'SAVE_WORK',
      id: group.id,
      revision: work.group.revision,
      work: { ...work.group.work, reflection: '根据反馈补充了差值与判断依据。' },
    },
    student,
  );
  work = await read('?group=' + group.id);
  for (const actor of [student, ...peers])
    await send({ type: 'CONFIRM_WORK', id: group.id, revision: work.group.revision }, actor);
  const retry = await send(
    { type: 'SUBMIT_GROUP', id: group.id, revision: work.group.revision },
    student,
  );
  view = await snapshot();
  assert.equal(view.summary[0].awaitingGrade, 2);
  assert.equal(view.summary[0].meanGradeChange, null);
  await send({
    type: 'PUBLISH_EVALUATION',
    id: retry.id,
    revision: '0',
    score: 80,
    feedback: '已补充数据与判断依据。',
    reason: '',
  });
  await phase('POST');
  await answer(student, 'POST', { q1: 5, q2: 1, q3: 5 });
  await answer(other, 'POST', { q1: 3, q2: 3, q3: 3 }, usual.id);
  view = await snapshot();
  assert.equal(view.summary[0].participants, 2);
  assert.equal(view.summary[0].paired, 1);
  assert.equal(view.summary[0].post, 1);
  assert.equal(view.summary[0].meanChange, 7);
  assert.equal(view.summary[1].meanChange, 3);
  assert.equal(view.summary[0].meanGradeChange, 20);
  const review = {
    type: 'REVIEW_STUDY',
    id: group.id,
    study,
    revision: view.study.revision,
    datasetDigest: view.datasetDigest,
    message: '本轮支持组配对记录显示自报与作品变化，缺测及小组安排差异须继续核对。',
  };
  const race = await Promise.all([request(review), request(review)]);
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  await phase('CLOSED');
  view = await snapshot();
  const exportCommand = {
    type: 'EXPORT_STUDY',
    id: group.id,
    study,
    revision: view.study.revision,
    datasetDigest: view.datasetDigest,
  };
  const exportKey = v7(),
    exported = await send(exportCommand, teacher, exportKey);
  assert.deepEqual(await send(exportCommand, teacher, exportKey), exported);
  for (const actor of [teacher, student, ...peers, other])
    assert.equal(exported.download.text.includes(actor.member), false);
  assert.equal(exported.download.text.includes('PRIVATE'), false);
  assert.equal(exported.download.text.split('\r\n').filter(Boolean).length, 4);
  assert.equal(
    (await request({ ...exportCommand, revision: (await snapshot()).study.revision }, student))
      .status,
    403,
  );
  const before = await read(query(), student);
  assert.equal(
    (
      await request(
        {
          type: 'STUDY_SURVEY',
          id: group.id,
          study,
          revision: before.participant.revision,
          stage: 'POST',
          answers: { q1: 1, q2: 5, q3: 1 },
        },
        student,
      )
    ).status,
    409,
  );
  await tp.goto(url('teacher', '#group-' + group.id));
  await tp.getByRole('button', { name: '刷新当前页', exact: true }).click();
  await settled(tp);
  if (!(await tp.getByRole('button', { name: '导出去标识研究数据', exact: true }).isVisible()))
    await tp.getByText('干预效果与研究评估', { exact: true }).click();
  const downloaded = tp.waitForEvent('download');
  await tp.getByRole('button', { name: '导出去标识研究数据', exact: true }).click();
  const file = await downloaded;
  const path = await file.path();
  assert.ok(path);
  const csv = await readFile(path, 'utf8');
  assert.ok(csv.includes('participant_code'));
  assert.equal(csv.includes(student.member), false);
  await settled(tp);
  await tp.screenshot({ path: '/tmp/zhiban-study-teacher.png', fullPage: true });
  await sp.getByRole('button', { name: '刷新当前页', exact: true }).click();
  await settled(sp);
  await sp.screenshot({ path: '/tmp/zhiban-study-student.png', fullPage: true });
  assert.equal(await sp.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  // A departed learner can use the self-service research page to withdraw historical participation.
  const enrollment = (
    await admin.query(
      "SELECT id,revision::text FROM zhiban_academic.enrollments WHERE tenant_id=$1 AND offering_id=$2 AND membership_id=$3 AND status='ACTIVE'",
      [t, o, peers[0].member],
    )
  ).rows[0];
  await manageSend({ type: 'WITHDRAW', id: enrollment.id, revision: enrollment.revision });
  const wp = await pageFor(other, 'student', '#group-' + usual.id); // obtain an authenticated page, then use the departed learner cookie
  const [cookieName, ...cookieValue] = peers[0].cookie!.split('=');
  await wp.context().addCookies([
    {
      name: cookieName,
      value: cookieValue.join('='),
      url: origin,
      httpOnly: true,
      secure: true,
      sameSite: 'Strict',
    },
  ]);
  await wp.goto(
    origin +
      '/zhiban/research?' +
      new URLSearchParams({ tenant: t, offering: o, group: group.id, study }),
  );
  await wp.getByRole('button', { name: '退出本轮研究', exact: true }).click();
  await expect(
    wp.getByText('你已退出本轮研究，后续分析和导出将排除你的记录。', { exact: true }),
  ).toBeVisible();
  view = await snapshot();
  assert.equal(view.withdrawn, 1);
  assert.equal(view.rows.length, 2);
  assert.equal(view.review.stale, true);
  assert.equal((await request(exportCommand, teacher, exportKey)).status, 409);
  assert.equal((await read(query(), peers[0])).participant.answers.length, 0);
  assert.equal(
    (await http(`/api/zhiban/pbl/${v7()}/offerings/${o}` + query(), student)).status,
    403,
  );
  // A second round has a distinct instrument instance and distinct pseudonyms.
  const currentRound = await snapshot();
  const second = await send({
    type: 'CREATE_STUDY',
    id: group.id,
    revision: currentRound.projectRevision,
    title: '第二轮支持观察',
    purpose: '复核改进后的任务提示。',
    invitation: '自愿参与，可退出。',
    instrument: '学习应对自编问卷 v2',
    items: [{ id: 'q1', prompt: '能够确定下一步', reverse: false }],
  });
  let next = await read(`?kind=STUDY&group=${group.id}&study=${second.study}`);
  await send({
    type: 'SET_STUDY_ARM',
    id: group.id,
    study: second.study,
    revision: next.study.revision,
    arm: 'SUPPORT',
  });
  next = await read(`?kind=STUDY&group=${group.id}&study=${second.study}`, student);
  await send(
    {
      type: 'STUDY_CONSENT',
      id: group.id,
      study: second.study,
      revision: next.study.phaseRevision,
      armRevision: next.arm.revision,
    },
    student,
  );
  next = await read(`?kind=STUDY&group=${group.id}&study=${second.study}`, student);
  assert.notEqual(next.participant.code, before.participant.code);
  await send({
    type: 'PUBLISH_EVALUATION',
    id: retry.id,
    revision: '1',
    score: 90,
    feedback: '结束后更正评价。',
    reason: '更正说明',
  });
  assert.equal((await snapshot()).summary[0].meanGradeChange, 20);
  assert.equal((await snapshot()).summary[0].courseWithdrawn, 0);
  assert.deepEqual(errors, []);
  await writeFile(
    '/tmp/zhiban-study-result.json',
    JSON.stringify(
      {
        status: 'PASS',
        study,
        secondRound: second.study,
        pairedMeanChangeSupport: 7,
        pairedMeanChangeUsual: 3,
        withdrawn: 1,
        browserErrors: errors,
      },
      null,
      2,
    ),
  );
  record(
    'Zhiban study: real PG16/Identity, two group arms, voluntary participation, immutable questionnaire, paired missingness, published work comparison, phase/CAS guards, deidentified download, withdrawal after course departure, stale export replay refusal and two rounds PASS',
  );
}

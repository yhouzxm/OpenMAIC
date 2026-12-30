import JSZip from 'jszip';
import assert from 'node:assert/strict';
import { expect } from '@playwright/test';
import { v7 } from 'uuid';
import { encodeLecture, lectureFromText } from '../../lib/zhiban/domain/content/lecture';
import type { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';

// Isolated installation only. Exercise the existing submission and grading routes.
export async function verifyCollection(
  input: Awaited<ReturnType<typeof prepareProductionTeaching>>,
) {
  const { actors, tenant, trial, browser, origin } = input;
  const [teacher, student, , , , peer] = actors;
  const offering = trial.offeringId;
  const url = (kind: string) => '/api/zhiban/' + kind + '/' + tenant + '/offerings/' + offering;
  const tutor = url('tutor'),
    learn = url('learning'),
    content = url('content'),
    outline = learn + '/outline',
    assessment = url('assessment'),
    hub = '/api/zhiban/workspace/' + tenant + '/';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Row = Record<string, any>;
  async function call(path: string, actor: typeof student, cmd?: Row) {
    const result = await input.http(path, actor, cmd);
    assert.equal(
      result.status,
      200,
      String(cmd?.action || cmd?.type || 'GET') +
        ' ' +
        path.split('/').at(-1) +
        ' ' +
        JSON.stringify(result.json).slice(0, 400),
    );
    return result.json as Row;
  }
  const source = await call(content, teacher, { type: 'CREATE_CONTENT', title: '交接英语短讲义' });
  const getSource = async () =>
    (await call(content, teacher)).resources.find((d: Row) => d.id === source.id);
  const draft = await getSource();
  draft.draft.slides[0].elements = [
    {
      id: v7(),
      text: encodeLecture(
        lectureFromText(
          '交接记录先写读数变化，再给出核查建议。用 fell from ... to ... 表达读数下降。',
        ),
      ),
      x: 30,
      y: 30,
      width: 800,
      height: 100,
    },
  ];
  await call(content, teacher, {
    type: 'SAVE_CONTENT',
    id: source.id,
    revision: draft.revision,
    ...draft.draft,
  });
  await call(content, teacher, {
    type: 'PUBLISH_CONTENT',
    id: source.id,
    revision: (await getSource()).revision,
  });
  const title = '英文交接说明';
  const activity = await call(learn, teacher, {
    type: 'CREATE_ACTIVITY',
    title,
    prompt: '用英语说明从20下降至18的情况。',
    allowResubmit: true,
    maxAttempts: 3,
    deadlineAt: null,
  });
  await call(learn, teacher, {
    type: 'PUBLISH_ACTIVITY',
    id: activity.id,
    revision: activity.revision,
  });
  const exercises = [];
  for (const topic of ['基础诊断', '词汇', '语法', '阅读理解', '长难句', '综合模拟']) {
    const sample = { type: 'ENGLISH_DRAFT', topic };
    assert.equal((await input.http(tutor, student, sample)).status, 403);
    const { content: questions } = await call(tutor, teacher, sample);
    assert.equal(questions.questions.length, 4);
    const quiz = await call(learn + '/quizzes', teacher, {
      type: 'CREATE_QUIZ',
      title: '合成练习 ' + topic,
      mode: 'PRACTICE',
      content: questions,
      deadlineAt: null,
      allowResubmit: true,
      maxAttempts: null,
    });
    await call(learn + '/quizzes', teacher, {
      type: 'PUBLISH_QUIZ',
      id: quiz.id,
      revision: quiz.revision,
    });
    exercises.push({ id: quiz.id, topic, questions: questions.questions });
  }
  const chapter = {
    id: v7(),
    title: '面授后补学',
    studyPlan: {
      minutes: 15,
      objective: '用英语描述读数变化',
      device: 'EITHER',
      criteria: '前后读数和下一步建议',
      deliverable: '一份交接记录',
    },
    units: [
      ...exercises.map((z) => ({ id: v7(), kind: 'ACTIVITY', target: z.id, title: z.topic })),
      { id: v7(), kind: 'LECTURE', target: source.id, title: '交接英语短讲义' },
      { id: v7(), kind: 'ACTIVITY', target: activity.id, title },
    ],
  };
  const saved = await call(outline, teacher, {
    type: 'SAVE_OUTLINE',
    revision: (await call(outline, teacher)).revision,
    chapters: [chapter],
  });
  await call(outline, teacher, { type: 'PUBLISH_OUTLINE', revision: saved.revision });
  const catalog = await call(tutor, teacher, {
    type: 'KNOWLEDGE',
    mode: 'TEACHER',
    action: 'CATALOG',
    style: '基础讲解',
    query: '',
  });
  const pin = catalog.documents.find((d: Row) => d.id === source.id).pin;
  const me = { type: 'COLLECTION', mode: 'STUDENT', action: 'LIST' };
  const staff = { ...me, mode: 'TEACHER' };
  const shelf = () => call(tutor, student, me);
  const task = (await shelf()).tasks.find((d: Row) => d.id === activity.id);
  const data = {
    title,
    tag: '面授后补学',
    place: '15 分钟',
    text: '核对两次读数，说明变化，最后提出建议。',
    task: task.key,
    page: 1,
    proof: '',
    rank: 1,
  };
  const create = { ...staff, action: 'SAVE', anchor: pin, id: null, revision: 0 };
  let offline: Row | undefined;
  for (const [kind, tag] of [
    ['UNIT', '面授后补学'],
    ['ENGLISH', '写作修订'],
    ['MAP', '模拟车间交接'],
  ]) {
    const r = await call(tutor, teacher, {
      ...create,
      kind,
      data: {
        ...data,
        tag,
        ...(kind === 'UNIT' ? { offline: 'ALLOW_TEXT', clip: 'CAPTION_V1' } : {}),
      },
    });
    const published = await call(tutor, teacher, { ...staff, ...r, action: 'PUBLISH' });
    if (kind === 'UNIT') offline = published;
    if (kind === 'ENGLISH')
      assert.equal(
        (await input.http(tutor, student, { type: 'OFFLINE_READING', ...published })).status,
        403,
      );
  }
  const paths = { type: 'PRACTICE_PATH', mode: 'STUDENT', action: 'LIST' };
  for (const exercise of exercises) {
    const config = { id: exercise.id, version: 1, pin, link: 0 };
    await call(tutor, teacher, {
      ...paths,
      ...config,
      mode: 'TEACHER',
      action: 'LINK',
      cause: '知识混淆',
      enabled: true,
    });
    const lesson = await call(tutor, teacher, {
      ...create,
      kind: 'ENGLISH',
      data: { ...data, tag: exercise.topic, task: exercise.id + '@1', title: exercise.topic },
    });
    await call(tutor, teacher, { ...staff, ...lesson, action: 'PUBLISH' });
    const status = async () =>
      (await call(tutor, student, paths)).paths.find((r: Row) => r.id === exercise.id);
    let state = await status();
    const step = async (action: string, value: unknown) => {
      await call(tutor, student, {
        ...paths,
        ...config,
        link: state.link,
        revision: state.revision,
        action,
        value,
      });
      state = await status();
    };
    for (const [index, question] of exercise.questions.slice(0, 3).entries()) {
      assert.equal(state.question.text, question.question);
      assert(!Object.hasOwn(state.question, 'answer'));
      const expected = question.options.findIndex((q: Row) => q.value === question.answer[0]);
      const fail = index === 0 && exercise.topic === '基础诊断';
      await step('ANSWER', fail ? 1 - expected : expected);
      if (fail) {
        const note = {
          ...me,
          action: 'ANNOTATE',
          id: null,
          revision: 0,
          activity: exercise.id,
          link: state.link,
          seq: state.mistakes[0].seq,
          anchor: pin,
          cause: '概念理解',
        };
        const marked = await call(tutor, student, note);
        assert.equal((await input.http(tutor, peer, note)).status, 409);
        const req = await call(tutor, student, { ...me, ...marked, action: 'SHARE' });
        const done = await call(tutor, teacher, {
          ...staff,
          ...req,
          action: 'REVIEW',
          comment: '复核方向词和语境',
        });
        const privateRecord = await call(tutor, student, { ...me, ...done, action: 'WITHDRAW' });
        await call(tutor, student, { ...note, ...privateRecord, cause: '情境应用' });
        await step('CORRECT', '情境应用');
      }
    }
    await step('SCHEDULE', Math.floor(Date.now() / 60000) * 60000 + 86400000);
    assert(state.evidence.reviewAt && state.evidence.steps[2].correct);
  }
  console.log(
    'PASS teacher-only English drafts, six published practice sets, opt-in error correction, transfer and scheduled review',
  );
  assert(offline);
  const permit = { type: 'OFFLINE_READING', ...offline };
  assert.match((await call(tutor, student, permit)).text, /fell from/);
  assert.equal((await input.http(tutor, teacher, permit)).status, 403);
  console.log('PASS explicit published offline text grant, default denial and instructor denial');
  const find = async () =>
    (await call(hub + 'tasks', student)).rows.find((r: Row) => r.id === activity.id);
  const row = await find();
  const startsAt = Math.floor(Date.now() / 60000) * 60000;
  await call(hub + 'plan', student, {
    id: activity.id,
    offering,
    source: row.source,
    revision: row.planRevision,
    startsAt,
    minutes: 15,
  });
  assert.equal((await find()).plan.startsAt, startsAt);
  console.log('PASS released micro-unit, English writing, workplace criteria and learner plan');
  const tc = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const p = await tc.newPage();
    p.setDefaultTimeout(15000);
    await p.goto(origin + '/zhiban');
    await p.getByLabel('账号', { exact: true }).fill(teacher.uid);
    await p.getByLabel('密码', { exact: true }).fill(teacher.password);
    await p.getByRole('button', { name: '登录', exact: true }).click();
    await expect(p.locator('.zb-task-hub').first()).toBeVisible({ timeout: 15000 });
    await p.goto(
      origin +
        '/zhiban/teacher/courses/' +
        trial.courseId +
        '/classrooms?space=' +
        tenant +
        '&offering=' +
        offering +
        '#course-assessments',
    );
    await p.locator('summary').filter({ hasText: '新建文字活动' }).first().click();
    await p.getByText('通用英语 · 文字练习模板', { exact: true }).first().click();
    await p.getByText('载入翻译草稿', { exact: true }).first().click();
    await expect(p.getByLabel('活动要求', { exact: true }).first()).toHaveValue(/回译/);
    await p.locator('summary').filter({ hasText: '新建课程测验' }).first().click();
    await p.getByText('通用英语 · 自主练习模板', { exact: true }).first().click();
    await p.getByLabel('专项类型', { exact: true }).first().selectOption('综合模拟');
    await p.getByText('载入自主练习草稿', { exact: true }).first().click();
    await expect(p.getByLabel('测验标题', { exact: true }).first()).toHaveValue(/综合模拟/, {
      timeout: 12000,
    });
    console.log('PASS desktop teacher editable translation and mock practice drafts');
  } finally {
    await tc.close();
  }
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
  try {
    const p = await ctx.newPage();
    p.setDefaultTimeout(14000);
    await p.goto(origin + '/zhiban');
    await p.getByLabel('账号', { exact: true }).fill(student.uid);
    await p.getByLabel('密码', { exact: true }).fill(student.password);
    await p.getByRole('button', { name: '登录', exact: true }).click();
    await expect(p.locator('.zb-task-hub').first()).toBeVisible({ timeout: 14000 });
    await p.goto(
      origin +
        '/zhiban/tutor?' +
        new URLSearchParams({ tenant, offering, course: trial.courseId, role: 'student' }) +
        '#collection',
    );
    const library = p.locator('.kb-library');
    await library
      .locator('summary')
      .filter({ hasText: '异步补学 · ' + title })
      .click();
    await library.getByText('播放字幕短片', { exact: true }).click();
    await expect
      .poll(() =>
        library.locator('video').evaluateAll((v) => (v[0] as HTMLVideoElement)?.videoWidth),
      )
      .toBe(896);
    await library.getByText('结束播放').click();
    console.log('PASS authorized caption video decoded on mobile host');
    const pending = p.waitForEvent('download');
    await library.getByText('下载讲义与课件文字版', { exact: true }).click();
    const file = await pending;
    assert.equal(file.suggestedFilename(), '离线讲义.txt');
    assert.match(
      await (await import('node:fs/promises')).readFile(await file.path(), 'utf8'),
      /交接英语短讲义 v1[\s\S]*fell from/,
    );
    const link = await library
      .getByText('到原单元查看下载与导出选项', { exact: true })
      .getAttribute('href');
    assert(link);
    const files = await ctx.newPage();
    await files.goto(new URL(link, origin).href);
    await files.getByText('下载与导出', { exact: true }).click({ timeout: 15000 });
    for (const format of ['PPTX', '离线 HTML']) {
      const region = files.getByRole('region', { name: '导出已发布单元' });
      const [download] = await Promise.all([
        files.waitForEvent('download', { timeout: 35000 }),
        region
          .getByRole('button', {
            name: format === 'PPTX' ? '导出 PPTX' : '导出离线 HTML',
            exact: true,
          })
          .click({ timeout: 12000 }),
      ]).catch(async (error) => {
        console.error(
          format,
          await region.innerText({ timeout: 1500 }).catch(() => '导出区不可见'),
        );
        throw error;
      });
      const path = await download.path();
      assert(path);
      const bytes = await (await import('node:fs/promises')).readFile(path);
      if (format === 'PPTX') {
        const zip = await JSZip.loadAsync(bytes);
        const slide = await zip.file('ppt/slides/slide1.xml')!.async('string');
        assert.match(slide, /fell from/);
        assert(!slide.includes('@zhiban-lecture'));
        console.log('PASS decoded lecture body in PPTX slide XML');
      } else {
        const html = bytes.toString();
        assert(
          html.includes("connect-src 'none'") && !html.includes(tenant) && !html.includes(offering),
        );
        const sandbox = await browser.newContext({ offline: true });
        try {
          const page = await sandbox.newPage();
          const requests: string[] = [];
          page.on('request', (req) => {
            if (/^https?:/.test(req.url())) requests.push(req.url());
          });
          const local = path + '.html';
          await download.saveAs(local);
          try {
            await page.goto('file://' + local);
          } finally {
            await (await import('node:fs/promises')).unlink(local);
          }
          await expect(page.locator('#openmaic-player')).toContainText('fell from', {
            timeout: 14000,
          });
          assert.deepEqual(requests, []);
        } finally {
          await sandbox.close();
        }
      }
    }
    await files.close();
    console.log('PASS rich lecture PPTX decoded text, HTML player offline with no HTTP requests');
    await library.getByRole('link', { name: '打开原任务 · ' + title }).click();
    await expect(p.locator('.learning-activity').first()).toContainText(title, { timeout: 14000 });
    assert(p.url().endsWith('#activity-' + activity.id));
    console.log('PASS mobile published short lesson to original writing activity');
  } finally {
    await ctx.close();
  }
  const submit = async (answer: string) => {
    const attempt = await call(learn, student, { type: 'START_ATTEMPT', id: activity.id });
    const submission = await call(learn, student, {
      type: 'SUBMIT',
      id: attempt.id,
      revision: attempt.revision,
      answer,
    });
    assert(submission.submissionId);
    return submission.submissionId;
  };
  const first = await submit('The reading fell from 20 to 18.');
  const feedback = '补充核查建议。';
  const grade = await call(assessment, teacher, {
    type: 'SAVE_GRADE',
    submissionId: first,
    revision: null,
    score: '80',
    maxScore: '100',
    feedback,
  });
  assert(!JSON.stringify(await shelf()).includes(feedback));
  await call(assessment, teacher, {
    type: 'PUBLISH_GRADE',
    submissionId: first,
    revision: grade.revision,
  });
  const second = await submit('The reading fell from 20 to 18. Please check the meter.');
  const current = await shelf();
  assert.equal(current.proofs.find((r: Row) => r.id === first).feedback, feedback);
  assert(current.proofs.some((r: Row) => r.id === second && !r.feedback));
  const timeline = (await call(tutor, student, { ...me, action: 'INDEX' })).activities.find(
    (a: Row) => a.title === title,
  );
  assert.equal(timeline.feedback, null);
  assert.deepEqual(
    timeline.revisions.map((v: Row) => v.feedback),
    [feedback, null],
  );
  assert.equal((await call(tutor, student, { ...me, proofId: first })).proofs.length, 1);
  assert.equal((await input.http(tutor, peer, { ...me, proofId: first })).status, 403);
  console.log('PASS archive revision feedback isolation and scoped proof lookup');
  const map = current.records.find((r: Row) => r.kind === 'MAP');
  const proof = await call(tutor, student, {
    ...create,
    mode: 'STUDENT',
    kind: 'WORK',
    data: {
      ...data,
      proof: second,
      text: '我补充了核对仪表的建议。',
      criterion: map.id + '@' + map.revision,
    },
  });
  const visible = await call(tutor, student, { ...me, ...proof, action: 'SHARE' });
  const checked = await call(tutor, teacher, {
    ...staff,
    ...visible,
    action: 'REVIEW',
    comment: '包含变化描述与核查建议。',
  });
  assert(!(await call(tutor, peer, me)).records.some((r: Row) => r.id === proof.id));
  assert.equal((await shelf()).records.find((r: Row) => r.id === proof.id).state, 'REVIEWED');
  await call(tutor, student, { ...me, ...checked, action: 'WITHDRAW' });
  assert(!(await call(tutor, teacher, staff)).records.some((r: Row) => r.id === proof.id));
  console.log(
    'PASS submission, unpublished feedback denial, feedback release, revision, reflection, peer denial, teacher review and withdrawal',
  );

  // Only the original attainment rules can issue an internal award. All records
  // here belong to this throwaway installation, including the synthetic total.
  const manager = actors[4];
  const attainment = '/api/zhiban/attainment/' + tenant;
  const mine = attainment + '?mode=STUDENT&view=RECORDS';
  const temp = await call(tutor, teacher, {
    ...create,
    kind: 'MICRO',
    data: {
      ...data,
      tag: '校内演练单位',
      title: '演练用英文交接微证书',
      place: '英文记录和核对建议均须齐备',
    },
  });
  const tpl = await call(tutor, teacher, { ...staff, ...temp, action: 'PUBLISH' });
  const request = await call(tutor, student, {
    ...create,
    kind: 'WORK',
    mode: 'STUDENT',
    data: { ...data, proof: second, criterion: tpl.id + '@' + tpl.revision },
  });
  const shared = await call(tutor, student, { ...me, ...request, action: 'SHARE' });
  const endorsed = await call(tutor, teacher, {
    ...staff,
    ...shared,
    action: 'ENDORSE',
    comment: '演练核对通过',
  });
  assert.equal(
    (await shelf()).records.find((r: Row) => r.id === request.id).data.endorsement,
    'TRIAL',
  );
  const check = { ...me, action: 'TRIAL', id: request.id };
  const trialRecord = (await call(tutor, student, check)).trial;
  assert.equal(trialRecord.state, 'TRIAL');
  assert.equal(trialRecord.issuer, '校内演练单位');
  assert.equal((await input.http(tutor, peer, check)).status, 403);
  assert.equal((await call(mine, student)).rows.length, 0);
  await call(tutor, teacher, { ...staff, ...endorsed, action: 'RETRACT', comment: '模拟复核结束' });
  console.log('PASS simulated micro-credential review and retraction issue no actual award');
  const revision = await call(assessment, teacher, {
    type: 'SAVE_GRADE',
    submissionId: second,
    revision: null,
    score: '90',
    maxScore: '100',
    feedback: '演练确认',
  });
  await call(assessment, teacher, {
    type: 'PUBLISH_GRADE',
    submissionId: second,
    revision: revision.revision,
  });
  const totals = assessment + '/finalgrades';
  const weights = await call(totals, teacher, {
    type: 'SAVE_WEIGHTS',
    revision: '1',
    items: [{ activityId: activity.id, version: 1, weightBps: 10000 }],
  });
  await call(totals, teacher, { type: 'PUBLISH_WEIGHTS', revision: weights.revision });
  const preview = (await call(totals + '?member=' + student.member, teacher)).preview;
  await call(totals, teacher, {
    type: 'PUBLISH_TOTAL',
    memberId: student.member,
    sourceDigest: preview.sourceDigest,
    previousId: null,
    reason: '仅合成课程测试总评',
  });
  const ev = (
    await call(
      attainment + '?mode=TEACHER&view=TOTAL&offering=' + offering + '&member=' + student.member,
      teacher,
    )
  ).evidence;
  const evidence = {
    offeringId: offering,
    memberId: student.member,
    totalId: ev.latest.id,
    sourceDigest: ev.sourceDigest,
  };
  const rule = await call(attainment, teacher, {
    type: 'SET_CERT_RULE',
    offeringId: offering,
    revision: '1',
    title: '合成课程校内证明（演示）',
    threshold: 6000,
    enabled: true,
  });
  const issue = { type: 'ISSUE_CERT', ...evidence, ruleRevision: rule.revision };
  const cert = await call(attainment, teacher, issue);
  assert.equal((await input.http(attainment, teacher, issue)).status, 409);
  const credit = await call(attainment, manager, {
    type: 'SET_CREDIT_RULE',
    id: v7(),
    revision: '1',
    sourceCourse: trial.courseId,
    targetCourse: trial.courseId,
    title: '合成课程跨班学分演示',
    creditsTenths: 15,
    threshold: 6000,
    enabled: true,
  });
  const award = {
    type: 'AWARD_CREDIT',
    ...evidence,
    ruleId: credit.id,
    ruleRevision: credit.revision,
    reason: '合成教学班的演示学分',
  };
  assert.equal((await input.http(attainment, teacher, award)).status, 403);
  const attempts = await Promise.all([
    input.http(attainment, manager, award),
    input.http(attainment, manager, award),
  ]);
  assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 409]);
  const owned = (await call(mine, student)).rows;
  assert.equal(owned.length, 2);
  assert(owned.every((r: Row) => r.source.current && r.state === 'ACTIVE'));
  assert.equal((await call(mine, peer)).rows.length, 0);
  await call(attainment, teacher, {
    type: 'REVOKE_CERT',
    id: cert.id,
    revision: cert.revision,
    reason: '演练结束，保留核验历史',
  });
  assert.equal(
    (await call(mine, student)).rows.find((r: Row) => r.id === cert.id).state,
    'REVOKED',
  );
  console.log(
    'PASS original attainment: scoped total, internal test certificate, duplicate denial, credit authorization and race, owner history after revocation',
  );

  const revoked = (await call(tutor, student, check)).trial;
  assert.equal(revoked.state, 'REVOKED');
  assert.deepEqual(
    revoked.history.map((e: Row) => e.action),
    ['RETRACT', 'ENDORSE'],
  );
  await call(tutor, teacher, { ...staff, ...offline, action: 'UNPUBLISH' });
  assert.equal((await input.http(tutor, student, permit)).status, 403);
  const before = await call(tutor, student, { ...me, action: 'INDEX' });
  assert(
    before.activities.some(
      (z: Row) => z.title === title && z.submitted === 2 && z.feedback === '演练确认',
    ),
  );
  const offeringRow = (
    await input.admin.query(
      'SELECT id,revision::text,capacity,name FROM zhiban_academic.offerings WHERE tenant_id=$1 AND id=$2',
      [tenant, offering],
    )
  ).rows[0];
  await call('/api/zhiban/management/' + tenant + '/commands', manager, {
    type: 'UPDATE_OFFERING',
    ...offeringRow,
    status: 'CLOSED',
  });
  const history = await call(tutor, student, { ...me, action: 'INDEX' });
  assert(history.closed);
  assert.deepEqual(history.activities, before.activities);
  assert.deepEqual(history.practiceHistory, before.practiceHistory);
  assert(history.practiceHistory.some((r: Row) => r.events.some((e: Row) => e.stage === 3)));
  assert(
    !/"(choice|answer|question|reflection|cause)":/.test(JSON.stringify(history.practiceHistory)),
  );
  assert.equal((await input.http(tutor, student, me)).status, 403);
  assert.equal((await call(tutor, student, check)).trial.state, 'REVOKED');
  const carry = await call(tutor, student, {
    ...me,
    action: 'EXPORT',
    items: history.entries
      .filter((r: Row) => r.id === proof.id)
      .map((r: Row) => ({ id: r.id, revision: r.revision })),
  });
  assert.equal(carry.works[0].submission, second);
  console.log(
    'PASS closed offering scoped history, portfolio export, revoked trial history and denied live access',
  );
}

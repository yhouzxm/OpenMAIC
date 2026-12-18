import assert from 'node:assert/strict';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { v7 } from 'uuid';
import type { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';

export async function verifyActivitySupport(
  input: Awaited<ReturnType<typeof prepareProductionTeaching>>,
) {
  const { admin, actors, tenant, browser, origin, trial } = input;
  type ResponseBody = {
    id: string;
    revision: number;
    token: string;
    submissionId?: string;
    policy: { revision: string };
    request: { revision: number; facts: Record<string, boolean>; steps: unknown[] };
    rows: Array<{
      id: string;
      state: string;
      error_code: string;
      model?: { provider: string; model: string };
    }>;
  };
  const http = async (...args: Parameters<typeof input.http>) => {
    const r = await input.http(...args);
    return { ...r, json: r.json as ResponseBody };
  };
  const [teacher, student, outsider, , manager, peer] = actors;
  const api = '/api/zhiban/workspace/' + tenant + '/';
  const offering = trial.offeringId,
    base = '/api/zhiban/learning/' + tenant + '/offerings/' + offering,
    content = '/api/zhiban/content/' + tenant + '/offerings/' + offering,
    tutor = '/api/zhiban/tutor/' + tenant + '/offerings/' + offering;
  const send = async (path: string, actor: typeof teacher, command: object) => {
    const r = await http(path, actor, command);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json as unknown as { id: string; revision: string };
  };
  const manage = (command: object) =>
    send('/api/zhiban/management/' + tenant + '/commands', manager, command);
  const load = async (kind: string, actor = student) => {
    const res = await http(api + kind, actor);
    assert.equal(res.status, 200, kind);
    return (
      res.json as unknown as {
        rows: {
          id: string;
          version: number;
          title: string;
          submitted: number;
          feedback: boolean;
        }[];
      }
    ).rows;
  };
  const rows = await load('tasks');
  const task = rows.find((r) => r.submitted && !r.feedback)!;
  const target = { offering, activity: task.id, version: task.version };
  const support = api + 'support';
  const ctx = await http(support, student, { ...target, action: 'CONTEXT' });
  assert.equal(ctx.status, 200, 'current published assignment');
  assert.equal(
    (
      await http(support, student, {
        ...target,
        action: 'SEND',
        confirmed: false,
        token: ctx.json.token,
        difficulty: null,
        message: 'no',
      })
    ).status,
    400,
  );
  for (const actor of [outsider, manager, actors[3], student])
    assert.equal((await http(api + 'inbox', actor)).status, 403);
  const handout = await send(content, teacher, { type: 'CREATE_CONTENT', title: '交接记录方法' });
  const material = async () =>
    (
      (await http(content, teacher)).json as unknown as {
        resources: { id: string; revision: string; draft: { slides: { elements: unknown[] }[] } }[];
      }
    ).resources.find((r) => r.id === handout.id)!;
  const source = await material();
  source.draft.slides[0].elements = [
    {
      id: v7(),
      text: '本课用“青竹四格”记录法，依次记录时间、读数、差异、待核实事项。观察事实与推测要分栏。',
      x: 30,
      y: 30,
      width: 800,
      height: 100,
    },
  ];
  await send(content, teacher, {
    type: 'SAVE_CONTENT',
    id: handout.id,
    revision: source.revision,
    ...source.draft,
  });
  await send(content, teacher, {
    type: 'PUBLISH_CONTENT',
    id: handout.id,
    revision: (await material()).revision,
  });
  const policy = (await http(tutor + '?mode=TEACHER', teacher)).json;
  await send(tutor, teacher, {
    type: 'SET_POLICY',
    mode: 'TEACHER',
    revision: policy.policy.revision,
    enabled: true,
    guidance: '用讲义中记录法的全名解释方法，保留学生思考空间。',
  });
  const quiz = await send(base + '/quizzes', teacher, {
    type: 'CREATE_QUIZ',
    title: '读数练习测验',
    mode: 'PRACTICE',
    content: {
      type: 'quiz',
      questions: [
        {
          id: 'check',
          type: 'single',
          question: '两次读数为18和22，差值为多少？',
          options: [
            { value: 'A', label: '4' },
            { value: 'B', label: '2' },
          ],
          answer: ['A'],
          points: 2,
        },
      ],
    },
    deadlineAt: null,
    allowResubmit: true,
    maxAttempts: 2,
  });
  await send(base + '/quizzes', teacher, {
    type: 'PUBLISH_QUIZ',
    id: quiz.id,
    revision: quiz.revision,
  });
  const errors: string[] = [];
  const login = async (actor: typeof student, width: number) => {
    const ctx = await browser.newContext({ viewport: { width, height: 812 } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('response', (res) => {
      if (res.status() >= 400 && /\/workspace\/|\/tutor\/|\/csrf$/.test(res.url()))
        console.log('HTTP', res.status(), new URL(res.url()).pathname.split('/').at(-1));
    });
    await p.goto(origin + '/zhiban');
    await p.getByLabel('账号', { exact: true }).fill(actor.uid);
    await p.getByLabel('密码', { exact: true }).fill(actor.password);
    await p.getByRole('button', { name: '登录', exact: true }).click();
    await expect(p.locator('.zb-task-hub').first()).toBeVisible();
    return p;
  };
  const page = await login(student, 375);
  const teacherPage = await login(teacher, 1366);
  const shot = async (p: typeof page, file: string) => {
    const dir = process.env.ZHIBAN_STUDENT_UX_SCREENSHOTS;
    if (dir) await p.screenshot({ path: join(dir, file + '.png') });
    assert(
      await p.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('dialog[open]')].every(
            (d) => d.scrollWidth <= d.clientWidth + 1,
          ),
      ),
    );
  };
  const dialog = page.locator('dialog.zb-support'),
    td = teacherPage.locator('dialog.zb-support');
  const activityUrl = (id: string) =>
    origin +
    '/zhiban/student/courses/' +
    trial.courseId +
    '/coursework?space=' +
    tenant +
    '&offering=' +
    offering +
    '#activity-' +
    id;
  const open = async (id: string) => {
    await page.goto(activityUrl(id));
    await page
      .locator('.learning-activity')
      .first()
      .getByRole('button', { name: '学习求助' })
      .click();
    await expect(dialog.locator('h2')).toHaveText(
      id === quiz.id ? '读数练习测验' : rows.find((r) => r.id === id)!.title,
    );
  };
  const confirm = async (message: string) => {
    await dialog.getByLabel('发给教师的问题摘要').fill(message);
    await dialog.getByText('预览求助', { exact: true }).click();
    await expect(dialog.locator('.support-preview')).toContainText(message);
    await dialog.getByText('确认发送给教师', { exact: true }).click();
    await expect(dialog).toContainText('待教师回应');
  };
  const inbox = async (p: typeof page) => {
    await p.goto(origin + '/zhiban?space=' + tenant);
    const box = p.locator('.hub-support');
    await box.locator('summary').click();
    await box.locator('.hub-row').filter({ hasText: task.title }).getByRole('button').click();
  };
  let real = false;
  try {
    await open(task.id);
    await dialog.getByLabel('哪里遇到了困难').selectOption('METHOD');
    await dialog.locator('summary').click();
    if (process.env.ZHIBAN_STUDY_MODEL_CONFIG) {
      await dialog.getByLabel('参考讲义').selectOption(handout.id);
      await dialog
        .getByLabel('我的问题')
        .fill('私人标记C37。讲义记录法的全名是什么？怎样区分事实和推测？');
      await dialog.getByText('获取提示', { exact: true }).click();
      await expect(dialog.locator('.support-answer')).toContainText(/请自行核对|未能获取提示/, {
        timeout: 110000,
      });
      real =
        (await dialog.locator('.support-hint').count()) > 0 &&
        (await dialog.locator('.support-hint').innerText()).includes('青竹四格');
      const sessions = await http(tutor + '?mode=STUDENT', student);
      if (sessions.json.rows?.length) {
        const id = sessions.json.rows[0].id;
        const turn = (await http(tutor + '?mode=STUDENT&id=' + id, student)).json.rows[0];
        console.log(
          'Tutor result',
          turn?.state,
          turn?.error_code,
          turn?.model?.provider,
          turn?.model?.model,
          'grounding',
          real,
        );
        real = real && turn?.state === 'COMPLETED' && turn.model?.provider === 'glm';
        assert.notEqual((await http(tutor + '?mode=TEACHER&id=' + id, teacher)).status, 200);
      } else real = false;
      if (await dialog.getByText('将建议提问填入摘要').count()) {
        await dialog.getByText('将建议提问填入摘要').click();
        assert((await dialog.getByLabel('发给教师的问题摘要').inputValue()).length > 0);
      }
      await shot(page, '01-learner-hint');
    }
    assert.equal((await load('inbox', teacher)).length, 0);
    await confirm('哪些信息要单列为待核实事项？');
    const req = (await load('requests'))[0];
    const detail = { ...target, id: req.id, action: 'DETAIL' };
    for (const actor of [manager, peer, actors[3]])
      assert.equal((await http(support, actor, detail)).status, 403);
    assert.equal((await load('requests', peer)).length, 0);
    const projection = await http(support, teacher, detail);
    assert.equal(projection.status, 200);
    assert(
      !/C37|青竹四格|私人标记|answer|score|draft|question/.test(JSON.stringify(projection.json)),
    );
    assert.equal((await load('inbox?q=PENDING', teacher)).length, 1);
    assert.equal((await load('inbox?q=REVIEW', teacher)).length, 0);
    await inbox(teacherPage);
    await td.getByLabel('支持方式').selectOption('STEPS');
    await td.getByLabel('给学生的回应').fill('区分直接读到的数据和还需要查证的原因。');
    await td.getByLabel('下一步学习建议').fill('补一条核实方法，再提交修订记录。');
    await td.getByText('发送回应', { exact: true }).click();
    await expect(td).toContainText('待学生反馈');
    await shot(teacherPage, '02-reply');
    await inbox(page);
    await dialog.getByText('我已收到', { exact: true }).click();
    await expect(dialog.locator('.support-facts')).toContainText('已确认收到');
    const received = (await http(support, teacher, detail)).json;
    assert(
      !received.request.facts.adopted &&
        !received.request.facts.resolved &&
        !received.request.facts.studied,
    );
    const close = {
      ...detail,
      action: 'CLOSE',
      revision: received.request.revision,
      token: received.token,
      message: 'premature',
    };
    assert.equal((await http(support, teacher, close)).status, 409);
    await dialog.getByText('我已采用建议', { exact: true }).click();
    await expect(dialog.locator('.support-facts')).toContainText('已采用建议');
    const before = (await http(support, teacher, detail)).json;
    await dialog.getByText('返回原活动', { exact: true }).click();
    await expect(page).toHaveURL(activityUrl(task.id));
    const editor = page.locator('.learning-answer-editor').first();
    await expect(page.locator('.learning-submission').first()).toBeVisible();
    const count = await page.locator('.learning-submission').count();
    await editor.locator('summary').first().click();
    await editor
      .locator('textarea')
      .fill('08时计数20，10时18，差2。待核实数据是否漏记，下一班查看原始记录。');
    await editor.getByText('提交新版本', { exact: true }).click();
    await expect(page.locator('.learning-submission')).toHaveCount(count + 1);
    assert.equal(
      (
        await http(support, teacher, {
          ...close,
          revision: before.request.revision,
          token: before.token,
        })
      ).status,
      409,
    );
    const after = (await http(support, teacher, detail)).json;
    assert(
      after.request.facts.studied && after.request.facts.revised && !after.request.facts.resolved,
    );
    await inbox(page);
    await dialog.getByText('问题已解决', { exact: true }).click();
    await expect(dialog.locator('.support-facts')).toContainText('本人认为已解决');
    await inbox(teacherPage);
    await expect(td).toContainText('已提交修订作品');
    await expect(td).toContainText('当时提交第 1 版');
    assert.equal((await load('inbox?q=REVIEW', teacher)).length, 1);
    const href = await td.getByText('查看这份作品', { exact: true }).getAttribute('href');
    assert(href?.endsWith('#hub-review-' + after.submissionId));
    await td.getByLabel('复核依据').fill('核对修订提交，已有具体复核方法，学生确认已解决。');
    await shot(teacherPage, '03-review');
    await td.getByText('复核并结案', { exact: true }).click();
    await expect(td).toContainText('已结案');
    assert.equal((await load('inbox', teacher)).length, 0);
    assert.equal((await load('inbox?q=CLOSED', teacher))[0].id, req.id);
    console.log(
      'PASS private preview -> authorized inbox -> reply -> receipt -> adoption -> return to original -> immutable revision -> explicit resolution -> reviewed closure',
    );
    let hits = 0;
    await page.route('**/api/zhiban/tutor/**', (route) => {
      hits++;
      return route.abort();
    });
    await open(quiz.id);
    await confirm('不用 AI，能介绍测验的操作吗？');
    assert.equal(hits, 0);
    await shot(page, '04-quiz');
    const unstarted = rows.find((r) => !r.submitted)!;
    await page.evaluate(() => {
      location.hash = 'activity-switch';
    });
    await expect(dialog).toHaveCount(0);
    await page.goto(origin + '/zhiban?space=' + tenant);
    await open(unstarted.id);
    await dialog.locator('summary').click();
    await expect(dialog).toContainText('AI 暂不可用');
    await confirm('无法获得提示，想请教师解释活动要求。');
    assert(hits > 0);
    console.log(
      'PASS direct quiz without tutor; blocked tutor network with working human fallback',
    );
    assert.deepEqual(errors, []);
  } catch (error) {
    await shot(page, 'failed-student');
    await shot(teacherPage, 'failed-teacher');
    throw error;
  } finally {
    await page.context().close();
    await teacherPage.context().close();
  }
  const second = rows.find((r) => r.feedback)!;
  const key = { offering, activity: second.id, version: second.version };
  const prep = await http(support, student, { ...key, action: 'CONTEXT' });
  const create = {
    ...key,
    action: 'SEND',
    confirmed: true,
    token: prep.json.token,
    difficulty: null,
    message: '需要一个小练习。',
  };
  const race = async (actor: typeof student, cmd: object) => {
    const results = await Promise.all([http(support, actor, cmd), http(support, actor, cmd)]);
    assert.deepEqual(results.map((x) => x.status).sort(), [200, 409]);
    return results.find((r) => r.status === 200)!.json;
  };
  const record = await race(student, create);
  const reply = {
    ...key,
    ...record,
    action: 'REPLY',
    strategy: 'PRACTICE',
    message: '举个例子。',
    nextStep: '比较两份记录。',
  };
  assert.equal((await http(support, student, reply)).status, 403);
  const sent = await race(teacher, reply);
  const detail = { ...key, id: sent.id, action: 'DETAIL' };
  const more = await send(support, student, {
    ...key,
    ...sent,
    action: 'MORE',
    message: '请举个例子。',
  });
  await send(support, teacher, { ...reply, revision: more.revision, strategy: 'EXAMPLE' });
  const round = (await http(support, teacher, detail)).json.request;
  assert(!round.facts.received && !round.facts.more && round.steps.length === 4);
  const initial = (
    await admin.query(
      'SELECT term_id,class_id FROM zhiban_academic.offerings WHERE tenant_id=$1 AND id=$2',
      [tenant, offering],
    )
  ).rows[0];
  await manage({
    type: 'CREATE_COURSE',
    code: 'SUPCOURSE',
    name: '跨班验证',
    description: '隔离',
    ownerMembershipId: teacher.member,
  });
  const course = (
    await admin.query(
      "SELECT id,revision::text FROM zhiban_academic.courses WHERE tenant_id=$1 AND code='SUPCOURSE'",
      [tenant],
    )
  ).rows[0];
  await manage({ type: 'PUBLISH_COURSE', ...course });
  await manage({
    type: 'CREATE_OFFERING',
    code: 'SUPCLASS',
    name: '跨班验证',
    courseId: course.id,
    termId: initial.term_id,
    classId: initial.class_id,
    capacity: 20,
  });
  const last = (
    await admin.query(
      "SELECT id FROM zhiban_academic.offerings WHERE tenant_id=$1 AND code='SUPCLASS'",
      [tenant],
    )
  ).rows[0].id;
  await manage({ type: 'ENROLL', offeringId: last, membershipId: student.member, revision: null });
  const cross = '/api/zhiban/learning/' + tenant + '/offerings/' + last;
  const fields = {
    title: '跨班检查',
    prompt: '核对两次读数',
    deadlineAt: null,
    maxAttempts: 2,
    allowResubmit: true,
  };
  const created = await send(cross, teacher, { type: 'CREATE_ACTIVITY', ...fields });
  const published = await send(cross, teacher, {
    type: 'PUBLISH_ACTIVITY',
    id: created.id,
    revision: created.revision,
  });
  const dest = { activity: created.id, version: 1, offering: last };
  const templateCommand = {
    type: 'CREATE_ACTIVITY',
    ...fields,
    allowResubmit: false,
    maxAttempts: null,
    template: dest,
  };
  const templates = api + 'templates?offering=' + offering;
  for (const actor of [student, manager, actors[3]])
    assert.equal((await http(templates, actor)).status, 403);
  assert.equal((await http(base, student, templateCommand)).status, 403);
  assert.equal(
    (await http(base, teacher, { ...templateCommand, deadlineAt: Date.now() + 900000 })).status,
    400,
  );
  assert.equal((await http(base, teacher, { ...templateCommand, prompt: 'changed' })).status, 409);
  const templatesPage = await login(teacher, 1366);
  try {
    await templatesPage.goto(
      origin +
        '/zhiban/teacher/courses/' +
        trial.courseId +
        '/classrooms?space=' +
        tenant +
        '&offering=' +
        offering +
        '#course-assessments',
    );
    await templatesPage.getByText('新建文字活动', { exact: true }).click();
    const choices = templatesPage.locator('.activity-templates');
    await choices.locator(':scope > summary').click();
    await choices.getByText(/跨班检查 · /).click();
    await expect(choices).toContainText('核对两次读数');
    await shot(templatesPage, '05-template');
    const saved = templatesPage.waitForResponse(
      (r) => new URL(r.url()).pathname === base && r.request().method() === 'POST',
      { timeout: 12000 },
    );
    await choices.getByText('复制到本班草稿', { exact: true }).click();
    const createdCopy = await saved;
    assert.equal(createdCopy.status(), 200);
    const copied = await createdCopy.json();
    const result = (
      await admin.query(
        'SELECT title,prompt,deadline_at,max_attempts,allow_resubmit,status FROM zhiban_learning.activities WHERE tenant_id=$1 AND offering_id=$2 AND id=$3',
        [tenant, offering, copied.id],
      )
    ).rows[0];
    assert.deepEqual(result, {
      title: fields.title,
      prompt: fields.prompt,
      deadline_at: null,
      max_attempts: null,
      allow_resubmit: false,
      status: 'DRAFT',
    });
    assert(!(await load('tasks')).some((r) => r.id === copied.id));
    await send(base, teacher, {
      type: 'PUBLISH_ACTIVITY',
      id: copied.id,
      revision: copied.revision,
    });
    assert((await load('tasks')).some((r) => r.id === copied.id));
  } catch (error) {
    await shot(templatesPage, 'failed-template');
    throw error;
  } finally {
    await templatesPage.context().close();
  }
  for (const actor of [teacher, student])
    assert.equal((await http(support, actor, { ...detail, ...dest })).status, 403);
  const from = await http(support, student, { ...dest, action: 'CONTEXT' });
  const old = await send(support, student, { ...create, ...dest, token: from.json.token });
  const edited = await send(cross, teacher, {
    type: 'EDIT_ACTIVITY',
    ...fields,
    title: '新版',
    id: created.id,
    revision: published.revision,
  });
  await send(cross, teacher, {
    type: 'PUBLISH_ACTIVITY',
    id: created.id,
    revision: edited.revision,
  });
  assert.equal((await http(support, teacher, { ...reply, ...dest, ...old })).status, 409);
  assert.equal((await http(base, teacher, templateCommand)).status, 409);
  console.log(
    'PASS authorized cross-class text template preview, draft isolation, rule reset, independent publication and stale source refusal',
  );
  assert(!(await load('inbox', teacher)).some((r) => r.id === old.id));
  const enrollment = (
    await admin.query(
      'SELECT id,revision::text FROM zhiban_academic.enrollments WHERE tenant_id=$1 AND offering_id=$2 AND membership_id=$3',
      [tenant, offering, student.member],
    )
  ).rows[0];
  await manage({ type: 'WITHDRAW', ...enrollment });
  assert.equal((await http(support, teacher, detail)).status, 403);
  assert.equal((await http(support, student, detail)).status, 403);
  const withdrawn = (
    await admin.query(
      'SELECT revision::text FROM zhiban_academic.enrollments WHERE tenant_id=$1 AND id=$2',
      [tenant, enrollment.id],
    )
  ).rows[0];
  await manage({
    type: 'ENROLL',
    offeringId: offering,
    membershipId: student.member,
    revision: withdrawn.revision,
  });
  assert.equal((await http(support, teacher, detail)).status, 403);
  assert.equal((await http(support, student, create)).status, 409);
  const fresh = await http(support, student, { ...key, action: 'CONTEXT' });
  const lastRequest = await send(support, student, { ...create, token: fresh.json.token });
  await admin.query('UPDATE zhiban_identity.role_grants SET revoked_at=$2 WHERE grant_id=$1', [
    teacher.grant,
    Date.now(),
  ]);
  assert([401, 403].includes((await http(support, teacher, { ...reply, ...lastRequest })).status));
  assert([401, 403].includes((await http(api + 'inbox', teacher)).status));
  console.log(
    'PASS duplicate send and reply CAS, follow-up round, cross-class refusal, republication, withdrawal/rejoin and teacher revocation',
  );
  if (process.env.ZHIBAN_STUDY_MODEL_CONFIG) assert(real, 'No verified grounded GLM response');
  else console.log('SKIP real model: missing ZHIBAN_STUDY_MODEL_CONFIG');
}

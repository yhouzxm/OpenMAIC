import { interactiveExample } from '../../app/zhiban/local/interactive-client';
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
    assert.equal(r.status, 200, (command as { type: string }).type + ' ' + JSON.stringify(r.json));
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
  const view = { ...target, action: 'MOMENT', decision: 'VIEW' };
  const momentInitial = await http(support, student, view);
  assert.equal(momentInitial.status, 200);
  for (const actor of [teacher, outsider, manager])
    assert.equal((await http(support, actor, view)).status, 403);
  const begin = { ...view, decision: 'BEGIN', token: momentInitial.json.token, ratings: null };
  const pair = await Promise.all([http(support, student, begin), http(support, student, begin)]);
  assert.deepEqual(
    pair.map((x) => x.status),
    [200, 200],
  );
  assert.equal(pair[0].json.token, pair[1].json.token);
  assert.equal((await http(support, student, { ...begin, decision: 'SKIP' })).status, 409);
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
  const material = async (id = handout.id) =>
    (
      (await http(content, teacher)).json as unknown as {
        resources: { id: string; revision: string; draft: { slides: { elements: unknown[] }[] } }[];
      }
    ).resources.find((r) => r.id === id)!;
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
      if (res.status() >= 500 && new URL(res.url()).pathname === '/api/zhiban/identity/csrf')
        errors.push(
          'CSRF HTTP ' + res.status() + ' on ' + new URL(p.url()).pathname.split('/').at(-1),
        );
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
    const evidence = process.env.ZHIBAN_TEACHER_AUDIT_SCREENSHOTS;
    if (
      process.env.ZHIBAN_TEACHER_PHASE_FOUR === '1' &&
      evidence &&
      [
        'course-heat-teacher',
        'r72-matrix',
        'r72-trajectory',
        '04-intervene',
        '02-reply',
        '04-series',
      ].includes(file)
    ) {
      const original = p.viewportSize()!;
      for (const width of [320, 768, 375, 1366]) {
        await p.setViewportSize({ width, height: 812 });
        if (file === '04-series') await p.getByText('看班级动态', { exact: true }).click();
        else if (file === 'r72-matrix') await p.evaluate(() => window.scrollTo(0, 0));
        assert(
          await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          file + width,
        );
        if ([375, 1366].includes(width))
          await p.screenshot({
            path: join(evidence, file + '-' + width + '.png'),
            animations: 'disabled',
          });
      }
      await p.setViewportSize(original);
    }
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
  const dialog = page.locator('dialog.zb-support[open]:not(.zb-course-heat)'),
    td = teacherPage.locator('dialog.zb-support[open]:not(.zb-course-heat)');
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
    if (!(await box.evaluate((el) => el.hasAttribute('open'))))
      await box.locator('summary').click();
    await box.locator('.hub-row').filter({ hasText: task.title }).getByRole('button').click();
  };
  let real = false;
  try {
    const self = async (id: string) => {
      await page.goto(activityUrl(id));
      await page
        .locator('.learning-activity')
        .first()
        .getByRole('button', { name: '即时自评' })
        .click();
    };
    await self(task.id);
    await dialog.getByLabel('信心').selectOption('2');
    await dialog.getByLabel('困难程度').selectOption('4');
    await dialog.getByLabel('心情').selectOption('3');
    await dialog.getByText('保存自评').click();
    await expect(dialog).toContainText('本阶段已记录');
    await dialog.locator('summary').click();
    await expect(dialog).toContainText('信心 2 / 困难 4 / 心情 3');
    await shot(page, 'ordinary-ema-mobile');
    await dialog.getByText('本班学习热力图').click();
    const personal = page.locator('dialog.zb-course-heat');
    await personal.getByRole('button', { name: /信心 2/ }).click();
    await expect(personal.locator('output')).toContainText('信心 2 / 5');
    await shot(page, 'course-heat-student');
    await personal.getByText('更早', { exact: true }).click();
    await expect(personal.getByText('更近', { exact: true })).toBeEnabled();
    await personal.getByText('关闭', { exact: true }).click();
    const trend = { action: 'TREND', offering };
    for (const actor of [manager, outsider])
      assert.equal((await http(support, actor, trend)).status, 403);
    assert.equal((await http(support, teacher, { ...trend, member: student.member })).status, 400);
    for (const actor of [peer, teacher]) {
      const res = await http(support, actor, trend);
      assert.equal(res.status, 200);
      assert(!/confidence|difficulty|mood/.test(JSON.stringify(res.json)));
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    await self(task.id);
    await expect(dialog).toContainText('本阶段已记录');
    await self(quiz.id);
    await dialog.getByText('开始即时自评').click();
    await dialog.getByText('本活动今天跳过').click();
    await expect(dialog).toContainText('今天已跳过');
    await shot(page, 'ordinary-ema-desktop');
    await page.setViewportSize({ width: 375, height: 812 });
    console.log(
      'PASS private coursework EMA: mobile save, desktop reload, quiz skip, duplicate and conflicting decisions',
    );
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
    await dialog.getByLabel('对当前任务的影响').selectOption('5');
    await confirm('哪些信息要单列为待核实事项？');
    const scope = { action: 'DECISIONS', offering };
    for (const who of [student, peer, manager, outsider])
      assert.equal((await http(support, who, scope)).status, 403);
    assert.equal((await http(support, teacher, { ...scope, student: student.member })).status, 400);
    const result = await http(support, teacher, scope);
    assert.equal(result.status, 200);
    assert(
      !/private|mood|confidence|difficulty|个人|待核实事项|submissionId|enrollment_id|membership_id/.test(
        JSON.stringify(result.json),
      ),
    );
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
    await teacherPage.goto(origin + '/zhiban?space=' + tenant);
    const supportBox = teacherPage.locator('.hub-support');
    await expect(teacherPage.locator('.help-preview')).toContainText(task.title);
    await shot(teacherPage, 'teacher-home');
    await teacherPage
      .locator('.role-nav')
      .getByRole('link', { name: '学生求助', exact: true })
      .click();
    await expect(supportBox.locator('.hub-row')).toContainText(task.title);
    await shot(teacherPage, 'teacher-inbox');
    await teacherPage.setViewportSize({ width: 375, height: 812 });
    await shot(teacherPage, 'teacher-inbox-mobile');
    await supportBox.locator('.hub-row').getByRole('button').first().click();
    await expect(td).toBeVisible();
    await td.press('Escape');
    await teacherPage.setViewportSize({ width: 1366, height: 812 });
    await teacherPage.goto(origin + '/zhiban?space=' + tenant);
    await supportBox.locator('summary').click();
    await supportBox.getByLabel('热力图教学班').selectOption(offering);
    await supportBox.getByText('班级韧性热力图', { exact: true }).click();
    const heat = teacherPage.locator('dialog.zb-course-heat');
    await expect(heat).toContainText('学习方法');
    await expect(heat).not.toContainText('哪些信息要单列');
    await heat.getByRole('button', { name: /主动求助 1 次/ }).click();
    await shot(teacherPage, 'course-heat-teacher');
    await heat.getByText('打开支持矩阵与恢复轨迹').click();
    const panel = teacherPage.locator('.zb-decisions');
    const high = panel.getByRole('button', { name: /暂时无法继续 · 1 天 · 重点跟进 · 1 人/ });
    await expect(high).toBeVisible({ timeout: 12000 });
    await shot(teacherPage, 'r72-matrix');
    await high.click();
    await expect(panel).toContainText('班级动态热力图 · 1 人');
    await teacherPage.setViewportSize({ width: 375, height: 812 });
    await panel.getByText('按日查看').click();
    await shot(teacherPage, 'r72-mobile');
    if (process.env.ZHIBAN_TEACHER_PHASE_FOUR === '1') await shot(teacherPage, '04-series');
    await panel.getByText('更早', { exact: true }).click();
    await panel.getByText('更近', { exact: true }).click();
    await teacherPage.setViewportSize({ width: 1366, height: 812 });
    await panel.locator('.decision-series td button').last().click({ timeout: 5000 });
    const drawer = teacherPage.locator('.zb-decision-drawer');
    await expect(drawer).toContainText('发起求助');
    await shot(teacherPage, 'r72-trajectory');
    if (process.env.ZHIBAN_TEACHER_PHASE_FOUR === '1') {
      await drawer.getByRole('button', { name: '关闭', exact: true }).click();
      await expect(high).toHaveAttribute('aria-pressed', 'true');
      await expect(panel).toContainText('班级动态热力图 · 1 人');
      await panel.locator('.decision-series td button').last().click({ timeout: 5000 });
      await expect(drawer).toContainText('发起求助');
    }
    await drawer.getByText('核对与跟进').click();
    await expect(td).toContainText('任务影响 · 暂时无法继续');
    await td.getByText('采用建议并编辑').click();
    await expect(td.getByLabel('支持方式')).toHaveValue('STEPS');
    await expect(td.getByLabel('下一步学习建议')).toHaveValue(/拆成两步/);
    console.log(
      'PASS ordinary heat mobile and teacher, isolated ratings, authorized follow-up and editable suggestion',
    );
    if (process.env.ZHIBAN_TEACHER_PHASE_FOUR === '1') await shot(teacherPage, '04-intervene');
    await td.getByLabel('给学生的回应').fill('区分直接读到的数据和还需要查证的原因。');
    await td.getByLabel('下一步学习建议').fill('补一条核实方法，再提交修订记录。');
    await td.getByText('发送回应', { exact: true }).click();
    await expect(td).toContainText('待学生反馈');
    await expect(panel).toContainText('支持优先级矩阵　0 人');
    await expect(td.locator('.zb-comparison')).toContainText('指导前后');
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
    assert.equal((await load('inbox?q=REVIEW', teacher)).length, 1);
    await td.getByRole('button', { name: '关闭', exact: true }).click();
    await panel.getByRole('button', { name: '刷新证据' }).click();
    await panel.getByLabel('处理状态').selectOption('REVIEW', { timeout: 8000 });
    await expect(panel).toContainText('班级动态热力图 · 1 人');
    await panel.locator('.decision-series th button').first().click({ timeout: 5000 });
    await drawer.getByText('核对与跟进').click();
    await expect(td.locator('.zb-comparison')).toContainText('提交 v1 → 第 1 次作答 · 提交 v2');
    await expect(td).toContainText('已提交修订作品');
    await expect(td).toContainText('当时提交第 1 版');
    assert.equal((await load('inbox?q=REVIEW', teacher)).length, 1);
    const href = await td.getByText('查看这份作品', { exact: true }).getAttribute('href');
    assert(href?.endsWith('#hub-review-' + after.submissionId));
    await td.getByLabel('复核依据').fill('核对修订提交，已有具体复核方法，学生确认已解决。');
    await shot(teacherPage, '03-review');
    await td.getByText('复核并结案', { exact: true }).click();
    await expect(td).toContainText('已结案');
    await td.getByRole('button', { name: '关闭', exact: true }).click();
    await expect(panel).toContainText('班级动态热力图 · 0 人');
    await panel.getByLabel('处理状态').selectOption('CLOSED');
    await expect(panel.locator('.decision-outcome')).toContainText(
      /采用 1.*新提交 1.*自报解决 1.*已复核 1/,
    );
    await expect(panel.locator('.decision-series td button').last()).toHaveAccessibleName(
      /最近动作 结案 · 共 [1-9]\d* 条事件/,
    );
    await panel.locator('.decision-outcome').scrollIntoViewIfNeeded();
    await shot(teacherPage, 'r72-reviewed');
    console.log(
      'PASS R7.2 teacher matrix -> mobile and desktop trajectory -> reply -> adopted -> revision v2 -> human review and strategy evidence; unauthorized reads denied',
    );
    assert.equal((await load('inbox', teacher)).length, 0);
    assert.equal((await load('inbox?q=CLOSED', teacher))[0].id, req.id);
    const trendResult = (await http(support, teacher, trend)).json as unknown as {
      days: Record<string, number>[];
      queue: unknown[];
    };
    assert.equal(trendResult.queue.length, 0);
    for (const event of ['ADOPTED', 'RESOLVED', 'REPLY', 'CLOSE', 'RETRY'])
      assert(
        trendResult.days.some((d) => d[event] > 0),
        event,
      );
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
    const web = await send(content, teacher, {
      type: 'CREATE_INTERACTIVE',
      title: '电压调节',
      html: interactiveExample,
    });
    await send(content, teacher, {
      type: 'PUBLISH_CONTENT',
      id: web.id,
      revision: (await material(web.id)).revision,
    });
    const outline = base + '/outline';
    const units = [handout, web].map((item, i) => ({
      id: v7(),
      kind: 'LECTURE',
      target: item.id,
      title: i ? '调节练习' : '读数讲义',
    }));
    units.push({ id: v7(), kind: 'ACTIVITY', target: quiz.id, title: '课堂练习' });
    const saved = await send(outline, teacher, {
      type: 'SAVE_OUTLINE',
      revision: (await http(outline, teacher)).json.revision,
      chapters: [{ id: v7(), title: '异步学习', units }],
    });
    await send(outline, teacher, { type: 'PUBLISH_OUTLINE', revision: saved.revision });
    const lecture = { ...view, activity: handout.id, version: 1, source: 'LECTURE' };
    for (const who of [teacher, manager, outsider])
      assert.equal((await http(support, who, lecture)).status, 403);
    for (const bad of [{ version: 2 }, { source: 'INTERACTIVE' }, { activity: task.id }])
      assert.equal((await http(support, student, { ...lecture, ...bad })).status, 409);
    const center = (i: number) =>
      origin +
      '/zhiban/student/courses/' +
      trial.courseId +
      '/learning-center/' +
      units[i].id +
      '?space=' +
      tenant +
      '&offering=' +
      offering;
    const sample = async (name: string, label: string, level: string) => {
      await page.getByRole('button', { name, exact: true }).click({ timeout: 10000 });
      await expect(dialog).toContainText(label);
      await dialog.getByText('开始即时自评').click();
      for (const k of ['信心', '困难程度', '心情']) await dialog.getByLabel(k).selectOption(level);
      await dialog.getByText('保存自评').click();
      await expect(dialog).toContainText('本阶段已记录');
    };
    const contextReview = async (
      source: string,
      activity: string,
      title: string,
      back: string,
      question: string,
      guidance: string,
    ) => {
      const subject = { offering, activity, version: 1, source };
      const before = await load('inbox', teacher);
      assert(
        !before.some((r) => r.title.includes(title)),
        'private sample cannot create a request',
      );
      await dialog.getByText('学习求助', { exact: true }).click({ timeout: 5000 });
      await expect(dialog.locator('h2')).toContainText(title);
      await expect(dialog).toContainText('不会发送自评分值');
      await dialog.getByLabel('哪里遇到了困难').selectOption('METHOD');
      await dialog.getByLabel('对当前任务的影响').selectOption('5');
      await confirm(question);
      const item = (await load('inbox', teacher)).find((r) => r.title.includes(title))!;
      assert(item);
      const contextDetail = { ...subject, id: item.id, action: 'DETAIL' };
      for (const who of [peer, manager, outsider])
        assert.equal((await http(support, who, contextDetail)).status, 403);
      const projection = await http(support, teacher, contextDetail);
      assert.equal(projection.status, 200);
      assert(
        !/confidence|ratings|mood|submissionId|context_moments/.test(
          JSON.stringify(projection.json),
        ),
      );
      assert.equal(
        (
          await http(support, teacher, {
            ...contextDetail,
            source: source === 'LECTURE' ? 'INTERACTIVE' : 'LECTURE',
          })
        ).status,
        403,
      );
      await teacherPage.goto(origin + '/zhiban?space=' + tenant);
      await expect(supportBox).toHaveJSProperty('open', true);
      await supportBox.getByLabel('热力图教学班').selectOption(offering);
      await supportBox.getByText('班级韧性热力图', { exact: true }).click();
      await expect(heat).toContainText(title);
      await heat.getByText('打开支持矩阵与恢复轨迹').click();
      await high.click({ timeout: 10000 });
      await panel.locator('.decision-series th button').first().click({ timeout: 5000 });
      const follow = drawer.locator('section').filter({ hasText: title });
      await follow.getByText('核对与跟进').click({ timeout: 5000 });
      await expect(td).toContainText(question);
      await expect(td.getByText('查看评分')).toHaveCount(0);
      await td.getByText('采用建议并编辑').click();
      await td.getByLabel('给学生的回应').fill(guidance);
      await td.getByLabel('下一步学习建议').fill('按提示核对一次，再反馈是否解决。');
      await td.getByText('发送回应', { exact: true }).click();
      await expect(td).toContainText('待学生反馈');
      await expect(panel).toContainText('支持优先级矩阵　0 人');
      await dialog.getByRole('button', { name: '关闭', exact: true }).click();
      await page
        .getByRole('button', {
          name:
            source === 'LECTURE'
              ? '即时自评'
              : source === 'INTERACTIVE'
                ? '互动自评'
                : '课堂即时自评',
          exact: true,
        })
        .click();
      await expect(dialog).toContainText('本阶段已记录');
      await dialog.getByText('学习求助', { exact: true }).click();
      await expect(dialog).toContainText(guidance);
      await expect(dialog.getByText('返回原活动')).toHaveAttribute('href', back);
      await dialog.getByText('我已收到', { exact: true }).click();
      await expect(dialog).toContainText('已确认收到');
      await dialog.getByText('我已采用建议', { exact: true }).click();
      await expect(dialog.locator('.support-facts')).toContainText('已采用建议');
      await dialog.getByText('问题已解决', { exact: true }).click();
      await expect(dialog.locator('.support-facts')).toContainText('本人认为已解决');
      await shot(page, 'student-' + source);
      await td.getByRole('button', { name: '关闭', exact: true }).click();
      await panel.getByRole('button', { name: '刷新证据' }).click();
      await panel.getByLabel('处理状态').selectOption('REVIEW', { timeout: 8000 });
      await expect(panel).toContainText('班级动态热力图 · 1 人');
      await panel.locator('.decision-series th button').first().click();
      await follow.getByText('核对与跟进').click({ timeout: 5000 });
      await expect(td).toContainText('本人反馈解决');
      await td.getByLabel('复核依据').fill('已核对学习问题及学生反馈，保留原活动记录。');
      await td.getByText('复核并结案', { exact: true }).click();
      await expect(td).toContainText('已结案');
      await shot(teacherPage, 'review-' + source);
      const closed = await http(support, student, contextDetail);
      assert(
        closed.json.request.facts.reviewed &&
          closed.json.request.facts.resolved &&
          !closed.json.request.facts.submitted,
      );
      await dialog.getByRole('button', { name: '关闭', exact: true }).click();
      console.log(
        'PASS',
        source,
        'private EMA -> confirmed help -> matrix -> tailored guidance -> receipt, adoption, resolution -> human closure, version link, peer denial',
      );
      return contextDetail;
    };
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(center(0));
    await sample('即时自评', '阅读中', '3');
    await shot(page, 'reading-ema');
    await contextReview(
      'LECTURE',
      handout.id,
      '讲义阅读',
      center(0).slice(origin.length),
      '怎么记录不确定的读数？',
      '把观察到的读数与待核实原因分栏。',
    );
    await page.goto(center(1));
    await page.getByRole('link', { name: '打开互动课件', exact: true }).click({ timeout: 10000 });
    await page.getByRole('button', { name: '播放课堂', exact: true }).click({ timeout: 10000 });
    const sandbox = page.frameLocator('iframe');
    await sandbox.getByRole('slider', { name: '电压', exact: true }).fill('18', { timeout: 10000 });
    await expect(sandbox.locator('#result')).toHaveText('电流 I = 3.00 A');
    await sample('互动自评', '互动练习中', '4');
    await shot(page, 'interactive-ema');
    await dialog.getByText('本班学习热力图').click();
    await personal.getByLabel(/个人自评范围/).selectOption('INTERACTIVE');
    await personal.getByRole('button', { name: /信心 4/ }).click();
    await expect(personal.locator('output')).toContainText('信心 4 / 5');
    await shot(page, 'interactive-heat');
    await personal.getByText('关闭', { exact: true }).click();
    await contextReview(
      'INTERACTIVE',
      web.id,
      '交互课件',
      center(1).slice(origin.length),
      '先调整哪个滑块？',
      '先保持电阻不变，比较两次电压调节后的电流。',
    );
    await expect(sandbox.locator('#result')).toHaveText('电流 I = 3.00 A');
    console.log('PASS reading and live interactive player EMA, iframe state preserved');
    const room = base + '/classrooms';
    let session = await send(room, teacher, {
      type: 'CREATE_CLASSROOM',
      title: '操作练习',
      description: '',
      opensAt: null,
      closesAt: null,
    });
    session = {
      ...session,
      ...(await send(room, teacher, {
        type: 'PUBLISH_CLASSROOM',
        id: session.id,
        revision: session.revision,
      })),
    };
    const dispatch = (await send(room, teacher, {
      type: 'DISPATCH_TASK',
      id: session.id,
      revision: session.revision,
      kind: 'LECTURE',
      target: web.id,
      version: '1',
    })) as { id: string; revision: string; dispatchId: string };
    const classroom = { ...lecture, source: 'CLASSROOM', activity: dispatch.dispatchId };
    const pre = await http(support, student, classroom);
    assert.equal(pre.status, 200);
    await send(room, student, {
      type: 'ENTER_TASK',
      id: session.id,
      revision: dispatch.revision,
      dispatchId: dispatch.dispatchId,
    });
    assert.equal(
      (
        await http(support, student, {
          ...classroom,
          decision: 'BEGIN',
          token: pre.json.token,
          ratings: null,
        })
      ).status,
      409,
    );
    await page.setViewportSize({ width: 1366, height: 812 });
    await page.goto(activityUrl(task.id).split('#')[0] + '#classroom-' + session.id);
    await sample('课堂即时自评', '已进入课堂任务', '5');
    await dialog.getByText('本班学习热力图').click();
    for (const [kind, n] of [
      ['LECTURE', 3],
      ['INTERACTIVE', 4],
      ['CLASSROOM', 5],
    ] as const) {
      await personal.getByLabel(/个人自评范围/).selectOption(kind);
      await expect(personal.getByRole('button', { name: new RegExp('信心 ' + n) })).toHaveCount(1);
    }
    await shot(page, 'contexts-heat');
    const overview = await http(support, teacher, trend);
    assert.equal(overview.status, 200);
    assert(JSON.stringify(overview.json).includes('"ENTER":1'));
    assert(!/confidence|mood|contexts|difficulty/.test(JSON.stringify(overview.json)));
    assert(
      !/confidence|mood|contexts|difficulty/.test(
        JSON.stringify((await http(support, peer, trend)).json),
      ),
    );
    await personal.getByText('关闭', { exact: true }).click();
    const roomDetail = await contextReview(
      'CLASSROOM',
      dispatch.dispatchId,
      '课堂任务',
      activityUrl(task.id).slice(origin.length).split('#')[0] + '#classroom-' + session.id,
      '课堂练习如何核对变化？',
      '按课堂演示顺序先核对输入值，再比较结果。',
    );
    const ended = await send(room, teacher, {
      type: 'END_TASK',
      id: session.id,
      revision: dispatch.revision,
    });
    assert.equal((await http(support, student, classroom)).status, 409);
    const archived = await http(support, student, roomDetail);
    assert.equal(archived.status, 200);
    assert(!('returnSession' in archived.json));
    assert.equal(
      (
        await http(support, student, {
          action: 'CONTEXT',
          offering,
          source: 'CLASSROOM',
          activity: dispatch.dispatchId,
          version: 1,
        })
      ).status,
      409,
    );
    const next = (await send(room, teacher, {
      type: 'DISPATCH_TASK',
      id: session.id,
      revision: ended.revision,
      kind: 'ACTIVITY',
      target: quiz.id,
      version: '1',
    })) as { dispatchId: string; id: string; revision: string };
    const preEntry = { ...classroom, activity: next.dispatchId };
    const early = await http(support, student, preEntry);
    assert.equal(early.status, 200);
    const skip = { ...preEntry, decision: 'SKIP', token: early.json.token, ratings: null };
    const twins = await Promise.all([http(support, student, skip), http(support, student, skip)]);
    assert.deepEqual(
      twins.map((r) => r.status),
      [200, 200],
    );
    assert.equal(twins[0].json.token, twins[1].json.token);
    assert.equal((await http(support, student, { ...skip, decision: 'BEGIN' })).status, 409);
    await page.goto(center(0).replace('/learning-center/' + units[0].id, ''));
    const tools = page.locator('.course-view-options');
    const chapterHeat = page.getByRole('button', { name: '我的学习韧性热力图', exact: true });
    await expect(
      page.locator('.outline-heading-actions').getByText('我的学习韧性热力图'),
    ).toHaveCount(1);
    if (await tools.count()) await tools.locator(':scope > summary').click({ timeout: 5000 });
    await chapterHeat.click({ timeout: 5000 });
    await personal.getByLabel(/个人自评范围/).selectOption('CLASSROOM');
    await expect(personal.getByRole('button', { name: /信心 5/ })).toHaveCount(1);
    await expect(personal.getByRole('button', { name: /进入课堂任务 1/ })).toHaveCount(1);
    console.log(
      'PASS mobile interactive heat and chapter reopen; classroom quiz skip race isolated from prior dispatch and attendance',
    );
    console.log(
      'PASS classroom entry and stage change, source-filtered heat, staff privacy and ended task denial',
    );
    assert.deepEqual(errors, []);
  } catch (error) {
    console.log('Teacher page errors:', errors);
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
  const checkPanel = async (p: typeof page, staff: boolean) => {
    await p.bringToFront();
    const box = p.locator('.hub-support');
    const summary = box.locator('summary');
    const choice = box.getByLabel('热力图教学班');
    const status = box.getByLabel('求助状态');
    await summary.click();
    await choice.selectOption(offering);
    await choice.selectOption(last);
    await status.selectOption('CLOSED');
    const state = async () => {
      await expect(box).toHaveJSProperty('open', true);
      await expect(choice).toHaveValue(last);
      await expect(status).toHaveValue('CLOSED');
      await expect(p.locator('.hub-support[open]')).toHaveCount(1);
    };
    await state();
    await expect(box.locator('summary')).toContainText('已结案');
    const original = await choice.elementHandle();
    assert(original);
    const check = async (reason: 'timer' | 'visibility') => {
      // Observe the production timer without simulating time or returning fixture data.
      const started = Date.now();
      const authenticated = p.waitForResponse(
        (r) => new URL(r.url()).pathname === '/api/zhiban/identity/me' && r.ok(),
        { timeout: reason === 'timer' ? 75000 : 15000 },
      );
      const catalogRead = p.waitForResponse(
        (r) => {
          const url = new URL(r.url());
          return (
            url.pathname === api + 'courses' && url.searchParams.get('state') === 'OPEN' && r.ok()
          );
        },
        { timeout: reason === 'timer' ? 80000 : 20000 },
      );
      const checks = Promise.all([authenticated, catalogRead]);
      if (reason === 'visibility')
        await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      try {
        await checks;
      } catch (error) {
        console.log(
          'Panel refresh failed',
          reason,
          staff ? 'teacher' : 'student',
          await p.evaluate(() => ({
            visibility: document.visibilityState,
            unsaved: document.querySelectorAll('[data-unsaved]').length,
            open: !!document.querySelector('.hub-support[open]'),
            reads: performance
              .getEntriesByType('resource')
              .filter((r) => new URL(r.name).pathname.endsWith('/identity/me'))
              .map((r) => Math.round(r.startTime)),
            elapsed: Math.round(performance.now()),
          })),
        );
        throw error;
      }
      await state();
      assert(
        await original.evaluate((el) => el.isConnected),
        'background recheck replaced selection',
      );
      console.log('PASS panel', staff ? 'teacher' : 'student', reason, Date.now() - started, 'ms');
    };
    await check('timer');
    await check('visibility');
    await box.getByText('刷新求助', { exact: true }).click();
    await state();
    await p.reload();
    await state();
    if (staff) {
      await box.getByText('班级韧性热力图', { exact: true }).click();
      await p.getByText('打开支持矩阵与恢复轨迹').click();
      await expect(p.locator('.zb-decisions')).toBeVisible({ timeout: 12000 });
    } else {
      await p.goto(activityUrl(task.id));
      await expect(p.locator('.learning-activity').first()).toBeVisible();
    }
    await p.goBack();
    await state();
    await summary.click();
    await expect(box).toHaveJSProperty('open', false);
    await p.reload();
    await expect(box).toHaveJSProperty('open', false);
    await summary.click();
    await state();
    await status.selectOption('');
    await expect(box.locator('summary')).not.toContainText('已结案');
    console.log(
      'PASS',
      staff ? 'teacher desktop' : 'student mobile',
      'support: timer, visibility, course switch, filters, refresh, reload, back and intentional close',
    );
  };
  const catalog = await login(student, 375);
  try {
    const box = catalog.locator('.hub-support');
    await checkPanel(catalog, false);
    const choice = box.getByLabel('热力图教学班');
    await choice.selectOption(last, { timeout: 8000 });
    await box.getByText('我的学习韧性热力图', { exact: true }).click();
    const empty = catalog.locator('dialog.zb-course-heat');
    await expect(empty).toContainText('跨班验证');
    await expect(empty).toContainText('近 30 天暂无记录');
    await shot(catalog, 'no-task-heat');
    await empty.getByText('关闭', { exact: true }).click();
    await choice.selectOption(offering);
    await box.getByText('我的学习韧性热力图', { exact: true }).click();
    await expect(empty.getByRole('button', { name: /信心 5/ })).toHaveCount(1);
    await empty.getByLabel(/个人自评范围/).selectOption('INTERACTIVE');
    await empty.getByText('更早', { exact: true }).click();
    const range = await empty.locator('.heat-nav strong').innerText();
    await empty.getByText('刷新热力图', { exact: true }).click();
    await expect(empty.getByLabel(/个人自评范围/)).toHaveValue('INTERACTIVE');
    await expect(empty.locator('.heat-nav strong')).toHaveText(range);
    await empty.getByText('关闭', { exact: true }).click();
    await shot(catalog, 'enrolled-heat');
    console.log(
      'PASS mobile offering selector: enrollment without tasks, empty heat, switch back to populated course',
    );
  } finally {
    await catalog.context().close();
  }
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
    await checkPanel(templatesPage, true);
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
  assert.equal((await http(support, student, { ...view, ...dest })).status, 409);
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
  const withdrawing = await login(student, 375);
  try {
    const box = withdrawing.locator('.hub-support');
    await box.locator('summary').click();
    const choice = box.getByLabel('热力图教学班');
    await choice.selectOption(offering);
    await box.getByText('我的学习韧性热力图', { exact: true }).click();
    await expect(withdrawing.locator('dialog.zb-course-heat h2')).toBeVisible();
    await manage({ type: 'WITHDRAW', ...enrollment });
    await withdrawing.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(withdrawing.locator('dialog.zb-course-heat[open]')).toHaveCount(0);
    await expect(choice).toHaveValue(last);
    await withdrawing.reload();
    await expect(choice).toHaveValue(last);
    await expect(choice.locator('option')).toHaveCount(1);
    console.log('PASS withdrawn offering removed from open heat, panel and restored selection');
  } finally {
    await withdrawing.context().close();
  }
  assert.equal((await http(support, student, view)).status, 403);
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

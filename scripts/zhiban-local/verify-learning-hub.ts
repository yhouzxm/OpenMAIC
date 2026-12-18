import { projectExample } from '../../tests/zhiban/pbl/fixtures';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import type { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';
import { verifyStudentExperience } from './verify-student-experience';

export async function verifyLearningHub(
  input: Awaited<ReturnType<typeof prepareProductionTeaching>>,
) {
  const { admin, actors, http, tenant, browser, origin, trial } = input;
  const [teacher, student, outsider, , manager, peer] = actors;
  const api = '/api/zhiban/workspace/' + tenant + '/';
  const send = async (path: string, actor: typeof teacher, command: object) => {
    const r = await http(path, actor, command);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json as { id: string; revision: string };
  };
  const load = async (kind: string, actor = student) => {
    const response = await http(api + kind, actor);
    assert.equal(response.status, 200, JSON.stringify(response.json));
    return response.json as { nextCursor: string | null; rows: Record<string, unknown>[] };
  };
  for (const other of [student, actors[3], manager])
    assert.equal((await http(api + 'reviews', other)).status, 403);
  const initialQueue = (await load('reviews', teacher)).rows;
  assert.equal(initialQueue.length, 1);
  assert(
    !['answer', 'membership_id', 'prompt', 'score', 'feedback'].some((key) =>
      Object.hasOwn(initialQueue[0], key),
    ),
  );
  const current = await load('tasks');
  assert.equal(current.rows.length, 3);
  assert.equal(current.rows.filter((r) => r.feedback).length, 1);
  for (const row of current.rows)
    for (const key of ['membership_id', 'answer', 'prompt', 'score', 'enrollment_id'])
      assert(!Object.hasOwn(row, key));
  assert.equal((await load('work', teacher)).rows[0].pending, 1);
  assert.equal((await http(api + 'tasks', teacher)).status, 403);
  assert.equal((await http(api + 'tasks', manager)).status, 403);
  assert.equal((await http(api + 'tasks', outsider)).status, 403);
  assert.equal((await http(api + 'tasks', actors[3])).status, 403);
  assert.equal((await http(api + 'work', student)).status, 403);
  assert.equal((await http(api + 'tasks?member=' + peer.member, student)).status, 400);
  assert((await load('tasks', peer)).rows.every((r) => !r.submitted && !r.feedback));
  console.log('PASS scoped read, published feedback only, other role and institution refusal');
  await verifyStudentExperience(input, true);
  const pbl = '/api/zhiban/pbl/' + tenant + '/offerings/' + trial.offeringId;
  const room = '/api/zhiban/learning/' + tenant + '/offerings/' + trial.offeringId + '/classrooms';
  const deadline = Date.now() + 3600000;
  const sample = projectExample();
  sample.title = '学习日程节能项目';
  const project = await send(pbl, teacher, {
    type: 'CREATE_PROJECT',
    design: sample,
    allowResubmit: true,
    deadlineAt: deadline,
  });
  await send(pbl, teacher, { type: 'PUBLISH_PROJECT', id: project.id, revision: project.revision });
  const session = await send(room, teacher, {
    type: 'CREATE_CLASSROOM',
    title: '学习日程课堂',
    description: '学习日程核对',
    opensAt: null,
    closesAt: deadline + 3600000,
  });
  await send(room, teacher, {
    type: 'PUBLISH_CLASSROOM',
    id: session.id,
    revision: session.revision,
  });
  const study = api + 'study';
  assert.equal(
    (await http(study + '?action=MARK&offering=' + trial.offeringId, student)).status,
    400,
  );
  assert.equal(
    (await http(study + '?action=MARKERS&offering=' + trial.offeringId, teacher)).status,
    403,
  );
  const report = {
    action: 'REPORT',
    offering: trial.offeringId,
    category: 'FIND',
    id: randomUUID(),
    seq: 0,
    event: 'REQUEST',
  };
  const reports = { action: 'REPORTS', offering: trial.offeringId };
  assert.equal((await http(study, student, { ...report, answer: 'x' })).status, 400);
  await send(study, student, report);
  assert.equal((await http(study, student, report)).status, 409);
  assert(!JSON.stringify((await http(study, peer, reports)).json).includes(report.id));
  const reply = { ...report, event: 'LOCATE', seq: 1 };
  assert.equal((await http(study, student, reply)).status, 403);
  const responses = await Promise.all([http(study, teacher, reply), http(study, teacher, reply)]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  await send(study, student, { ...report, event: 'CLOSED', seq: 2 });
  assert.equal((await http(study, manager, reports)).status, 403);
  console.log(
    'PASS mobile bookmark to desktop, voluntary issue, peer isolation, staff reply race, closure',
  );
  const resubmitted = (await load('tasks')).rows.find((r) => Number(r.submitted) > 1)!;
  assert(resubmitted && !resubmitted.feedback && !resubmitted.published);
  console.log('PASS updated submission does not inherit prior feedback');
  const manage = (command: object) =>
    send('/api/zhiban/management/' + tenant + '/commands', manager, command);
  const initial = (
    await admin.query(
      'SELECT term_id,class_id FROM zhiban_academic.offerings WHERE tenant_id=$1 AND id=$2',
      [tenant, trial.offeringId],
    )
  ).rows[0];
  const find = async (table: 'offerings' | 'courses', code: string) =>
    (
      await admin.query(
        'SELECT id,revision::text FROM zhiban_academic.' +
          table +
          ' WHERE tenant_id=$1 AND code=$2',
        [tenant, code],
      )
    ).rows[0] as { id: string; revision: string };
  let last = '';
  // Real courses beyond the default 20-row catalog boundary.
  for (let index = 1; index <= 20; index++) {
    const code = 'HUB_' + index;
    await manage({
      type: 'CREATE_COURSE',
      code,
      name: index === 20 ? '机电一体化系统' : '跨课测试 ' + index,
      description: '隔离核对',
      ownerMembershipId: teacher.member,
    });
    const course = await find('courses', code);
    await manage({ type: 'PUBLISH_COURSE', ...course });
    await manage({
      type: 'CREATE_OFFERING',
      code,
      name: '教学班 ' + index,
      courseId: course.id,
      termId: initial.term_id,
      classId: initial.class_id,
      capacity: 20,
    });
    last = (await find('offerings', code)).id;
    await manage({
      type: 'ENROLL',
      offeringId: last,
      membershipId: student.member,
      revision: null,
    });
  }
  const catalog = await load('courses');
  assert(catalog.nextCursor && !catalog.rows.some((r) => r.id === last));
  const base = '/api/zhiban/learning/' + tenant + '/offerings/' + last;
  const fields = {
    title: '传感器读数比较',
    prompt: '写下两次读数',
    allowResubmit: true,
    maxAttempts: 2,
    deadlineAt: Date.now() + 86400000,
  };
  const make = async (title: string, deadlineAt: number | null) => {
    const activity = await send(base, teacher, {
      type: 'CREATE_ACTIVITY',
      ...fields,
      title,
      deadlineAt,
    });
    const version = await send(base, teacher, {
      type: 'PUBLISH_ACTIVITY',
      id: activity.id,
      revision: activity.revision,
    });
    return { id: activity.id, revision: version.revision };
  };
  const target = await make(fields.title, fields.deadlineAt);
  const outline = base + '/outline';
  const save = await send(outline, teacher, {
    type: 'SAVE_OUTLINE',
    revision: ((await http(outline, teacher)).json as { revision: string }).revision,
    chapters: [
      {
        id: randomUUID(),
        title: '传感器信号',
        studyPlan: {
          minutes: 15,
          objective: '比较同一传感器的两次读数，区分观察值与解释。',
          device: 'EITHER',
        },
        units: [{ id: randomUUID(), kind: 'ACTIVITY', target: target.id, title: fields.title }],
      },
    ],
  });
  await send(outline, teacher, { type: 'PUBLISH_OUTLINE', revision: save.revision });
  const attempt = await send(base, student, { type: 'START_ATTEMPT', id: target.id });
  const draft = {
    type: 'SAVE_DRAFT',
    id: attempt.id,
    revision: attempt.revision,
    answer: '两次读数为 18 与 22。',
  };
  const savedDraft = await send(base, student, draft);
  assert.equal((await http(base, student, { ...draft, answer: '并发覆盖' })).status, 409);
  const oldTask = await make('再次选课时应隐藏原草稿', null);
  const oldAttempt = await send(base, student, { type: 'START_ATTEMPT', id: oldTask.id });
  await send(base, student, { ...draft, id: oldAttempt.id, revision: oldAttempt.revision });
  for (let n = 0; n < 7; n++) await make('练习 ' + n, null);
  const end = Date.now() + 4000;
  const expired = await make('已过期的任务', end);
  const page = await load('tasks?limit=10');
  assert(page.nextCursor);
  const next = 'tasks?limit=10&cursor=' + page.nextCursor;
  assert((await load(next)).rows.length > 0);
  assert.equal((await http(api + next, peer)).status, 400);
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, end - Date.now() + 100)));
  assert((await load('tasks')).rows.find((r) => r.id === expired.id)?.expired);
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
  const getTarget = async () => (await load('tasks')).rows.find((r) => r.id === target.id)!;
  const quizRows = (await load('tasks')).rows.filter((r) => r.id === quiz.id);
  assert(
    quizRows.length === 1 &&
      quizRows[0].type === 'QUIZ' &&
      !JSON.stringify(quizRows).includes('answer'),
  );
  const source = (await getTarget()).source;
  const change = {
    id: target.id,
    offering: last,
    source,
    minutes: 15,
    startsAt: Math.floor(Date.now() / 60000) * 60000,
    revision: null,
  };
  assert.equal((await http(api + 'plan', teacher, change)).status, 403);
  assert.equal((await http(api + 'plan', manager, change)).status, 403);
  assert.equal((await http(api + 'plan', student, { ...change, member: peer.member })).status, 400);
  assert.equal((await http(api + 'plan', student, { ...change, minutes: -1 })).status, 400);
  const simultaneous = await Promise.all([
    http(api + 'plan', student, change),
    http(api + 'plan', student, change),
  ]);
  assert.deepEqual(simultaneous.map((x) => x.status).sort(), [200, 409]);
  const before = (await getTarget()).planRevision;
  await send(api + 'plan', student, {
    ...change,
    revision: before,
    startsAt: change.startsAt + 172800000,
  });
  const conflict = await getTarget();
  assert.equal((conflict.plan as { conflict: boolean }).conflict, true);
  assert.equal((await http(api + 'plan', student, { ...change, revision: before })).status, 409);
  await send(api + 'plan', student, {
    ...change,
    startsAt: null,
    minutes: null,
    revision: conflict.planRevision,
  });
  assert.equal((await getTarget()).plan, null);
  assert.equal((await http(api + 'plan', student, change)).status, 409);
  console.log(
    'PASS quiz projection, personal plan CAS, cancellation tombstone, scope and official deadline conflict',
  );
  const errors: string[] = [];
  for (const [actor, width] of [
    [student, 375],
    [teacher, 1440],
    [student, 1366],
  ] as const) {
    const ctx = await browser.newContext({ viewport: { width, height: 812 } });
    try {
      const p = await ctx.newPage();
      p.setDefaultTimeout(15000);
      p.on('response', (res) => {
        if (res.status() >= 400 && res.url().includes('/api/zhiban/'))
          console.log('HTTP diagnostic', res.status(), new URL(res.url()).pathname.split('/')[3]);
      });
      p.on('pageerror', (e) => errors.push(e.message));
      await p.goto(origin + '/zhiban');
      await p.locator('#userId').fill(actor.uid);
      await p.locator('#password').fill(actor.password);
      await p.keyboard.press('Enter');
      const isStudent = actor === student;
      const hub = p.locator('.zb-task-hub');
      await expect(hub).toHaveCount(1);
      if (isStudent) await expect(hub.locator('.hub-lead')).toContainText(fields.title);
      if (width === 375) {
        await hub.getByRole('button', { name: '全部任务' }).click();
        const guide = hub.locator('.hub-guide');
        await guide.locator('summary').click();
        await guide.getByText('继续指引').click();
        await guide.getByText('暂时跳过').click();
        const beforeRetry = p.url();
        await p.route(
          '**/api/zhiban/identity/me',
          (route) => route.fulfill({ status: 503, json: {} }),
          { times: 1 },
        );
        await p.reload();
        await p.getByRole('button', { name: '重试', exact: true }).click();
        await expect(hub.locator('.hub-lead')).toContainText(fields.title, { timeout: 20000 });
        if (!(await guide.isVisible())) await hub.getByRole('button', { name: '全部任务' }).click();
        assert.equal(p.url(), beforeRetry);
        console.log('PASS transient identity 503 retry preserves original URL');
        await guide.locator('summary').click();
        await expect(guide).toContainText('保存并继续');
        const table = hub.locator('.hub-continuity');
        await table.locator('summary').first().click();
        await table.getByLabel('查找学习内容').selectOption('REPORTS');
        await expect(table).toContainText('本人已确认解决', { timeout: 20000 });
        await table.getByLabel('选择开课班').selectOption(trial.offeringId);
        await table.getByLabel('查找学习内容').selectOption('outline');
        await expect(table.getByRole('status')).toContainText('共 ', { timeout: 20000 });
        await expect(table.locator('details').first()).toBeVisible();
        await table.locator('details summary').first().click();
        await table.getByLabel('个人学习步骤').first().selectOption('TRY');
        await table
          .getByLabel('本人安排（北京时间）')
          .first()
          .fill(new Date(Date.now() + 28800000).toISOString().slice(0, 16));
        await table.getByRole('button', { name: '保存个人步骤' }).first().click();
        await expect(table.getByRole('status')).toContainText('已同步', { timeout: 20000 });
        await expect(table).toContainText('已读材料');
        await table.getByLabel('本周预算（分钟）').fill('2');
        await expect(table).toContainText('超出');
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        await table.getByLabel('查找学习内容').selectOption('ALL');
        await expect(table.getByRole('status')).toHaveText(/^共 [1-9]/, { timeout: 20000 });
        const entries = await table.locator('details summary').allTextContents();
        const pi = entries.findIndex((s) => s.includes('学习日程节能项目'));
        const ci = entries.findIndex((s) => s.includes('学习日程课堂'));
        assert(pi >= 0 && ci > pi, JSON.stringify(entries));
        await expect(table.locator('a[href$="#project-' + project.id + '"]')).toHaveCount(1);
        await expect(table.locator('a[href$="#classroom-' + session.id + '"]')).toHaveCount(1);
        console.log(
          'PASS authorized all-domain schedule read, PBL deadline, classroom window and links',
        );
        await table.locator('summary').first().click();
        console.log(
          'PASS mobile guide skip/re-entry, feedback receipt and authorized reading step',
        );
      }
      if (width !== 375)
        await hub.getByRole('button', { name: isStudent ? '全部任务' : '查看各班' }).click();
      const filter = hub.getByLabel('任务范围');
      if (isStudent) {
        const search = hub.getByRole('searchbox');
        for (const text of [
          '我这周上夜班，只有周日下午有时间。',
          '我已经两周没学习，现在应该从哪里开始？',
          '我想先复习机电一体化课程中的传感器知识。',
        ]) {
          await search.fill(text);
          await search.press('Enter');
          await expect(hub.locator('.hub-message')).toContainText('建议先看');
          await expect(hub.locator('.hub-row').first()).toContainText(fields.title);
        }
        await hub.getByRole('button', { name: '重置' }).click();
        await hub.getByLabel('本章预计用时').selectOption('10');
        await expect(hub.locator('.hub-message')).toContainText('可先核对要求');
        await hub.getByLabel('本章预计用时').selectOption('15');
        await expect(hub.locator('.hub-row')).toHaveCount(1);
        if (width === 375) {
          await hub.locator('.hub-row').first().getByRole('button', { name: '学习求助' }).click();
          const dialog = p.locator('.zb-support');
          const summary = dialog.locator('textarea[placeholder^="例如：我算出"]');
          await summary.fill('如何说明变化？');
          await dialog.getByText('预览求助', { exact: true }).click();
          await dialog.getByText('放弃未发摘要', { exact: true }).click();
          await expect(summary).toHaveValue('');
          await expect(dialog.getByText('确认发送给教师', { exact: true })).toHaveCount(0);
          await dialog.getByRole('button', { name: '关闭', exact: true }).click();
          console.log('PASS short preparation, private support preview and discard');
          if (process.env.ZHIBAN_STUDY_MODEL_CONFIG) {
            await search.fill(
              '下班了，只有15分钟。我想接着昨天没写完的那份传感器记录，第一步该做什么？',
            );
            await hub.getByRole('button', { name: 'AI 学习建议' }).click();
            const response = p.waitForResponse((r) => r.url().endsWith('/suggest'), {
              timeout: 55000,
            });
            await hub.getByRole('button', { name: '确认请求建议' }).click();
            const advice = await (await response).json();
            if (advice.mode === 'MODEL') {
              assert.equal(advice.id, target.id);
              await expect(hub.locator('.study-suggestion')).toContainText(fields.title);
              assert.equal((await getTarget()).plan, null);
              if (process.env.ZHIBAN_STUDENT_UX_SCREENSHOTS)
                await p.screenshot({
                  path: join(process.env.ZHIBAN_STUDENT_UX_SCREENSHOTS, 'suggestion.png'),
                });
              await hub.getByRole('button', { name: '调整并安排' }).click();
              console.log('PASS real model choice revalidated, student confirmation required');
            } else {
              throw new Error('Configured model did not return a verified suggestion');
            }
          } else await hub.getByRole('button', { name: '加入今天' }).click();
        } else {
          await filter.selectOption('week');
          await expect(hub.locator('.hub-slot')).toContainText('16 分钟');
          await hub.getByRole('button', { name: '调整安排' }).click();
        }
        if (process.env.ZHIBAN_STUDENT_UX_SCREENSHOTS)
          await p.screenshot({
            path: join(process.env.ZHIBAN_STUDENT_UX_SCREENSHOTS, 'plan-' + width + '.png'),
          });
        await hub.getByLabel('可用分钟').fill(width === 375 ? '16' : '20');
        await hub.getByRole('button', { name: '保存安排' }).click();
        await expect(hub.locator('.hub-flash').first()).toContainText('已保存个人安排');
        await hub.getByRole('button', { name: '重置' }).click();
        await filter.selectOption('plan');
        await expect(hub.locator('.hub-row')).toHaveCount(1);
        await expect(hub.locator('.hub-slot')).toContainText(width === 375 ? '16 分钟' : '20 分钟');
        console.log('PASS personal schedule browser ' + width);
      } else {
        await filter.selectOption('pending');
        await expect(hub.locator('.hub-row')).toHaveCount(1);
      }
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      const dir = process.env.ZHIBAN_STUDENT_UX_SCREENSHOTS;
      if (dir) await p.screenshot({ path: join(dir, 'hub-' + width + '.png') });
      if (!isStudent) {
        await filter.selectOption('reviews');
        const targetRow = hub.locator('.hub-row').filter({ hasText: String(resubmitted.title) });
        await expect(targetRow).toHaveCount(1);
        assert.equal((await load('reviews?q=机电入门', teacher)).rows.length, 2);
        if (dir) await p.screenshot({ path: join(dir, 'teacher-reviews.png') });
        await targetRow.getByRole('link', { name: '打开评分', exact: true }).click();
        await p.getByLabel('满分', { exact: true }).fill('100');
        await p.getByLabel('得分', { exact: true }).fill('84');
        await p.getByLabel('评分反馈', { exact: true }).fill('请在新版补充时间范围。');
        await p.getByRole('button', { name: '保存评分草稿', exact: true }).click();
        await p.getByRole('button', { name: '发布成绩', exact: true }).click();
        await expect(p.getByText(/成绩版本 1/).first()).toBeVisible();
        await p.getByRole('link', { name: '返回跨班待办' }).click();
        await expect(filter).toHaveValue('reviews');
        await expect(hub.locator('.hub-row')).toHaveCount(1);
        await expect(targetRow).toHaveCount(0);
        await filter.selectOption('pending');
        await hub.getByRole('link', { name: '跟进名单' }).click();
        await expect(p.getByLabel('待跟进汇总')).toBeVisible();
        await p.getByRole('link', { name: '返回跨班待办' }).click();
        await expect(filter).toHaveValue('pending');
        await hub.getByRole('link', { name: '待评分', exact: true }).click();
        await expect(p.locator('.grading-rows > article')).toHaveCount(1);
      } else if (width === 375) {
        await hub.getByRole('link', { name: '继续作答' }).click();
        await expect(p.locator('.learning-answer-editor textarea').first()).toHaveValue(
          draft.answer,
        );
      } else {
        await hub.getByRole('button', { name: '重置' }).click();
        await filter.selectOption('quiz');
        const quizLink = hub
          .locator('.hub-row')
          .filter({ hasText: '读数练习测验' })
          .getByRole('link', { name: '查看任务', exact: true });
        const taskPage = await ctx.newPage();
        await taskPage.goto(new URL((await quizLink.getAttribute('href'))!, origin).href);
        await expect(taskPage.getByText(/读数练习测验.*练习/).first()).toBeVisible({
          timeout: 12000,
        });
        await taskPage.close();
        await hub.getByText('按课程查阅讲义、课堂、项目、实验与补救', { exact: true }).click();
        await hub.getByLabel('查阅课程').selectOption(trial.offeringId);
        const reader = hub.getByRole('link', { name: '打开内容', exact: true }).first();
        await expect(reader).toBeVisible();
        const lecture = await ctx.newPage();
        await lecture.goto(new URL((await reader.getAttribute('href'))!, origin).href);
        await expect(lecture.locator('.outline-lecture-page')).toContainText('记录观察事实', {
          timeout: 12000,
        });
        await lecture.close();
        console.log('PASS quiz deep link and authorized chapter reading');
        await filter.selectOption('feedback');
        await hub
          .locator('.hub-row')
          .filter({ hasText: String(resubmitted.title) })
          .getByRole('link', { name: '查看反馈' })
          .click();
        await expect(
          p.locator('.personal-activity[tabindex="-1"] .published-feedback'),
        ).toContainText('请在新版补充时间范围。');
      }
    } finally {
      await ctx.close();
    }
  }
  assert.deepEqual(errors, []);
  console.log(
    'PASS mobile task plan, local intent filters, teacher review and return, published feedback',
  );
  // A study-identity lease is read-only and cannot authorize assignment access.
  const profile = '/api/zhiban/profile/' + tenant;
  for (const [actor, number] of [
    [student, 'LEARN01'],
    [peer, 'LEARN02'],
  ] as const) {
    await admin.query(
      `INSERT INTO zhiban_profile.directory_records
      (tenant_id,membership_id,formal_name,student_no,employee_no,updated_at)
      VALUES($1,$2,'学号切换核对',$3,'',1)`,
      [tenant, actor.member, number],
    );
  }
  const links = profile + '/student-links',
    identities = profile + '/study-identities';
  const review = { evidenceRef: 'TRIAL-HUB-01', rows: [{ primary: 'LEARN01', linked: 'LEARN02' }] };
  const preview = await http(links, manager, { type: 'PREVIEW_STUDENT_LINKS', ...review });
  assert.equal(preview.status, 200, JSON.stringify(preview.json));
  await send(links, manager, {
    type: 'RECORD_STUDENT_LINKS',
    ...review,
    preview: (preview.json as { preview: string }).preview,
  });
  const switched = await http(identities, student, {
    type: 'SWITCH_STUDY_IDENTITY',
    target: peer.member,
  });
  assert.equal(switched.status, 200, JSON.stringify(switched.json));
  const lease = (switched.json as { lease: string }).lease;
  assert.equal((await http(api + 'tasks?lease=' + encodeURIComponent(lease), student)).status, 400);
  const primaryTasks = await load('tasks'),
    otherTasks = await load('tasks', peer);
  assert(primaryTasks.rows.some((r) => r.draft && r.id === target.id));
  assert(!otherTasks.rows.some((r) => r.offering_id === last || r.draft || r.submitted));
  assert.notEqual(
    (primaryTasks as { scope?: string }).scope,
    (otherTasks as { scope?: string }).scope,
  );
  await send(links, manager, {
    type: 'REVOKE_STUDENT_LINK',
    primary: 'LEARN01',
    target: 'LEARN02',
    evidenceRef: 'TRIAL-HUB-02',
  });
  assert.equal(
    (
      await http(identities, student, {
        type: 'READ_STUDY_IDENTITY',
        target: peer.member,
        lease,
        after: null,
      })
    ).status,
    403,
  );
  console.log(
    'PASS linked student numbers are distinct task scopes, read-only lease and revocation',
  );
  const firstVersion = await send(base, student, {
    ...draft,
    type: 'SUBMIT',
    revision: savedDraft.revision,
  });
  assert('submissionId' in firstVersion && typeof firstVersion.submissionId === 'string');
  assert(firstVersion.submissionId.length > 0);
  const check = await load('reviews', teacher);
  assert(check.rows.some((r) => r.id === firstVersion.submissionId && r.offering_id === last));
  const latest = await send(base, student, {
    ...draft,
    type: 'SUBMIT',
    revision: firstVersion.revision,
    answer: '第二版读数记录。',
  });
  assert('submissionId' in latest && typeof latest.submissionId === 'string');
  assert(latest.submissionId.length > 0);
  assert.notEqual(latest.submissionId, firstVersion.submissionId);
  const nextQueue = (await load('reviews', teacher)).rows;
  assert(!nextQueue.some((r) => r.id === firstVersion.submissionId));
  assert(nextQueue.some((r) => r.id === latest.submissionId));
  const stale = await http(
    '/api/zhiban/assessment/' +
      tenant +
      '/offerings/' +
      last +
      '/queue?state=ALL&id=' +
      firstVersion.submissionId,
    teacher,
  );
  assert.equal(stale.status, 200);
  assert.deepEqual((stale.json as { rows: unknown[] }).rows, []);
  console.log('PASS cross-class latest submission replacement and stale grading target refusal');
  const revised = await send(base, teacher, {
    type: 'EDIT_ACTIVITY',
    ...target,
    ...fields,
    title: '新版任务',
  });
  await send(base, teacher, {
    type: 'PUBLISH_ACTIVITY',
    id: target.id,
    revision: revised.revision,
  });
  const changed = (await load('tasks')).rows.find((r) => r.id === target.id);
  assert(changed?.changed && !changed.draft && !changed.started);
  assert.equal((changed.plan as { stale: boolean }).stale, true);
  assert.equal(
    (await http(api + 'plan', student, { ...change, revision: changed.planRevision })).status,
    409,
  );
  const enrollment = (
    await admin.query(
      'SELECT id,revision::text FROM zhiban_academic.enrollments WHERE tenant_id=$1 AND offering_id=$2 AND membership_id=$3',
      [tenant, last, student.member],
    )
  ).rows[0];
  await manage({ type: 'WITHDRAW', ...enrollment });
  assert(!(await load('tasks')).rows.some((r) => r.offering_id === last));
  assert.equal((await http(base, student)).status, 403);
  assert.equal((await http(api + 'plan', student, change)).status, 403);
  const withdrawn = (
    await admin.query(
      'SELECT revision::text FROM zhiban_academic.enrollments WHERE tenant_id=$1 AND id=$2',
      [tenant, enrollment.id],
    )
  ).rows[0];
  await manage({
    type: 'ENROLL',
    offeringId: last,
    membershipId: student.member,
    revision: withdrawn.revision,
  });
  assert(!(await load('tasks')).rows.find((r) => r.id === target.id)?.draft);
  assert.equal((await getTarget()).plan, null);
  const rejoined = (await load('tasks')).rows.find((r) => r.id === oldTask.id);
  assert(rejoined?.changed && !rejoined.draft);
  const rejoinedCard = (await load('courses?q=' + last)).rows[0];
  assert(rejoinedCard && !rejoinedCard.resume_activity_id);
  console.log('PASS version change, withdrawal, rejoining without carrying over drafts');
  // Add non-empty sources only after checking the original version and grading fixtures.
  const lab = await make('读数复核实验报告', null);
  const exercise = await make('读数巩固练习', null);
  const caseRef = await send(
    '/api/zhiban/analytics/' + tenant + '/offerings/' + last + '/followup-cases',
    teacher,
    {
      type: 'CREATE_CASE',
      activityId: lab.id,
      version: 1,
      membershipId: student.member,
      body: '单独核对读数',
    },
  );
  const plan = await send('/api/zhiban/remediation/' + tenant + '/offerings/' + last, teacher, {
    type: 'ASSIGN_PLAN',
    caseId: caseRef.id,
    revision: caseRef.revision,
    title: '日程专项巩固',
    goal: '复核读数',
    dueAt: Date.now() + 1800000,
    tasks: [{ activityId: exercise.id, version: 1 }],
  });
  const saved = await send(outline, teacher, {
    type: 'SAVE_OUTLINE',
    revision: ((await http(outline, teacher)).json as { revision: string }).revision,
    chapters: [
      {
        id: randomUUID(),
        title: '测量复核',
        units: [{ id: randomUUID(), kind: 'ACTIVITY', target: lab.id, title: '记录实验' }],
      },
    ],
  });
  await send(outline, teacher, { type: 'PUBLISH_OUTLINE', revision: saved.revision });
  const labs = base + '/classrooms';
  const roomRef = await send(labs, teacher, {
    type: 'CREATE_CLASSROOM',
    title: '复核课堂',
    description: '实验记录',
    opensAt: null,
    closesAt: null,
  });
  const publishedRoom = await send(labs, teacher, {
    type: 'PUBLISH_CLASSROOM',
    id: roomRef.id,
    revision: roomRef.revision,
  });
  const flow = '/api/zhiban/flow/' + tenant + '/offerings/' + last;
  const classroomId = roomRef.id;
  await send(flow, teacher, {
    type: 'SAVE_PLAN',
    classroomId,
    revision: '0',
    steps: [
      {
        id: randomUUID(),
        title: '日程专项实验',
        kind: 'LAB',
        target: lab.id,
        version: '1',
        interactiveId: null,
        publicationId: null,
        requires: [],
        lab: {
          instructions: '记录仪表读数',
          parameters: [{ key: 'voltage', label: '电压', unit: 'V', min: 0, max: 24, initial: 6 }],
          measurements: [{ key: 'current', label: '电流', unit: 'A', min: 0, max: 5, initial: 0 }],
          conclusionPrompt: '说明测量结果、依据与误差。',
        },
      },
    ],
  });
  const fp = (await send(flow, teacher, {
    type: 'PUBLISH_PLAN',
    classroomId,
    revision: '1',
  })) as unknown as { planVersion: string };
  const run = (await send(flow, teacher, {
    type: 'START_FLOW',
    classroomId,
    planVersion: fp.planVersion,
    classroomRevision: publishedRoom.revision,
  })) as unknown as { dispatchId: string };
  const notebook = await send(flow, student, {
    type: 'OPEN_LAB',
    classroomId,
    dispatchId: run.dispatchId,
  });
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
  try {
    const p = await ctx.newPage();
    await p.goto(origin + '/zhiban');
    await p.locator('#userId').fill(student.uid);
    await p.locator('#password').fill(student.password);
    await p.keyboard.press('Enter');
    const hub = p.locator('.zb-task-hub');
    await hub.getByRole('button', { name: '全部任务' }).click();
    const box = hub.locator('.hub-continuity');
    await box.locator('summary').first().click();
    await box.getByLabel('选择开课班').selectOption(last);
    for (const [kind, title, suffix] of [
      ['remediation', '日程专项巩固', '#plan-' + plan.id],
      ['flow', '日程专项实验', '#notebook-' + notebook.id],
    ]) {
      await box.getByLabel('查找学习内容').selectOption(kind);
      await expect(box.locator('details summary').first()).toContainText(title, { timeout: 15000 });
      const ref = box.locator('a[href$="' + suffix + '"]');
      await expect(ref).toHaveCount(1);
      const detail = await ctx.newPage();
      await detail.goto(new URL((await ref.getAttribute('href'))!, origin).href);
      await expect(detail.locator('main')).toContainText(title, { timeout: 15000 });
      await detail.close();
    }
  } finally {
    await ctx.close();
  }
  console.log(
    'PASS nonempty published remediation and laboratory records, mobile schedule and original detail links',
  );
  await admin.query('UPDATE zhiban_identity.role_grants SET revoked_at=$2 WHERE grant_id=$1', [
    student.grant,
    Date.now(),
  ]);
  assert([401, 403].includes((await http(api + 'tasks', student)).status));
  assert([401, 403].includes((await http(api + 'plan', student, change)).status));
  console.log(
    'PASS second page, isolation, stale draft, deadline, mobile and desktop, feedback, queue, new version, withdrawal',
  );
}

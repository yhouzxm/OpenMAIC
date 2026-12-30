import assert from 'node:assert/strict';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import type { prepareTrial } from './prepare-trial';

type Input = Parameters<typeof prepareTrial>[0] & {
  trial: Awaited<ReturnType<typeof prepareTrial>>;
};

export async function verifyTeachingWorklist({
  admin,
  browser,
  http,
  actors,
  origin,
  trial,
  tenant,
}: Input) {
  const [teacher, student, outsider, , , peer] = actors;
  const endpoint = (domain: string) =>
    `/api/zhiban/${domain}/${tenant}/offerings/${trial.offeringId}`;
  const course = (role: string, section: string) =>
    `${origin}/zhiban/${role}/courses/${trial.courseId}/${section}?space=${tenant}&offering=${trial.offeringId}`;
  type Result = { id: string; revision: string; submissionId: string };
  const send = async (path: string, actor: typeof teacher, command: object) => {
    const result = await http(path, actor, command);
    assert.equal(result.status, 200, JSON.stringify(result.json));
    return result.json as Result;
  };
  const learning = endpoint('learning');
  const cases = endpoint('analytics') + '/followup-cases';
  const cutoff = Date.now() + 8000;
  const title = '交接表核对';
  const prompt = '比较两次读数，并写出下一班如何复核。';
  const activity = await send(learning, teacher, {
    type: 'CREATE_ACTIVITY',
    title,
    prompt,
    deadlineAt: cutoff,
    allowResubmit: true,
    maxAttempts: 1,
  });
  await send(learning, teacher, {
    type: 'PUBLISH_ACTIVITY',
    id: activity.id,
    revision: activity.revision,
  });
  const caseFor = (member: string) => ({
    type: 'CREATE_CASE',
    activityId: activity.id,
    version: 1,
    membershipId: member,
    body: '教师核对学习安排。',
  });
  const oldCase = await send(cases, teacher, caseFor(student.member));
  const attempt = await send(learning, student, { type: 'START_ATTEMPT', id: activity.id });
  const work = '第一次读数为 20，第二次为 18。下个班次按时间戳核对原始记录。';
  const first = await send(learning, student, {
    type: 'SUBMIT',
    id: attempt.id,
    revision: attempt.revision,
    answer: '旧交接表',
  });
  const latest = await send(learning, student, {
    type: 'SUBMIT',
    id: attempt.id,
    revision: first.revision,
    answer: work,
  });
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, cutoff + 150 - Date.now())));
  const overdueReminder = {
    type: 'SEND_REMINDER',
    caseId: oldCase.id,
    revision: oldCase.revision,
    title: '请核对提交状态',
    body: '请查看课程中的交接表。',
    onlyIfOverdue: true,
  };
  const blocked = await http(endpoint('reminders'), teacher, overdueReminder);
  assert.equal(blocked.status, 409);
  assert.equal((blocked.json as { error: { code: string } }).error.code, 'INVALID_STATE');
  const staleQueue = endpoint('assessment') + '/queue?state=ALL&id=' + first.submissionId;
  assert.deepEqual(((await http(staleQueue, teacher)).json as { rows: unknown[] }).rows, []);
  assert.equal((await http(staleQueue, outsider)).status, 403);
  assert.equal((await http(staleQueue, student)).status, 403);

  const login = async (page: Page, actor: typeof teacher) => {
    await page.goto(origin + '/zhiban');
    await page.getByLabel('账号', { exact: true }).fill(actor.uid);
    await page.getByLabel('密码', { exact: true }).fill(actor.password);
    const response = page.waitForResponse((r) => r.url().endsWith('/identity/login'));
    await page.getByRole('button', { name: '登录', exact: true }).click();
    assert.equal((await response).status(), 200);
  };
  const teacherContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const peerContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const teacherPage = await teacherContext.newPage();
    await login(teacherPage, teacher);
    const analytics = course('teacher', 'analytics');
    const capture = async (name: string) => {
      const evidence = process.env.ZHIBAN_TEACHER_AUDIT_SCREENSHOTS;
      if (process.env.ZHIBAN_TEACHER_PHASE_FOUR === '1' && evidence) {
        for (const width of [320, 768, 375, 1366]) {
          await teacherPage.setViewportSize({ width, height: 812 });
          await teacherPage.evaluate(() => window.scrollTo(0, 0));
          assert(
            await teacherPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            name + width,
          );
          if ([375, 1366].includes(width))
            await teacherPage.screenshot({
              path: join(evidence, name + '-' + width + '.png'),
              animations: 'disabled',
            });
        }
      }
      const dir = process.env.ZHIBAN_ANALYTICS_SCREENSHOTS;
      if (dir) {
        await teacherPage.evaluate(() => window.scrollTo(0, 0));
        await teacherPage.screenshot({ path: join(dir, name + '.png'), animations: 'disabled' });
      }
    };
    await teacherPage.goto(analytics + '#statistics');
    await expect(teacherPage.getByRole('heading', { name: '课程活动', exact: true })).toBeVisible();
    await teacherPage.getByLabel('查看活动', { exact: true }).selectOption(activity.id + ':1');
    await expect(teacherPage.getByRole('table', { name: /学生明细 · 交接表核对/ })).toBeVisible();
    await teacherPage.getByLabel('学习状态', { exact: true }).selectOption('WAITING');
    await expect(teacherPage.getByText('显示 1 / 2 位学生')).toBeVisible();
    await teacherPage.getByLabel('查找学生', { exact: true }).fill('没有匹配的学生');
    await expect(teacherPage.getByText('没有符合筛选条件的学生。')).toBeVisible();
    await teacherPage.getByLabel('查找学生', { exact: true }).fill('');
    await teacherPage.getByLabel('学习状态', { exact: true }).selectOption('ALL');
    await capture('course-activity');
    await teacherPage.getByRole('button', { name: '待跟进名单', exact: true }).click();
    await expect(teacherPage).toHaveURL(/#followups$/);
    await expect(teacherPage.getByRole('button', { name: /^待我处理 / })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const search = teacherPage.getByLabel('搜索待跟进学生或活动', { exact: true });
    await search.fill(title);
    await teacherPage.getByRole('button', { name: '查询待跟进名单', exact: true }).click();
    const rows = teacherPage.getByRole('row').filter({ hasText: title });
    await expect(rows).toHaveCount(2);
    await capture('followup-worklist');
    const submitted = rows.filter({ hasText: '已提交待发布成绩' });
    await expect(submitted.getByRole('button', { name: '记录跟进', exact: true })).toHaveCount(0);
    const grading = submitted.getByRole('link', { name: '查看提交与评分', exact: true });
    expect(await grading.getAttribute('href')).toContain(latest.submissionId);
    await grading.click();
    await expect(teacherPage.getByText(work, { exact: true })).toBeVisible();
    await teacherPage.locator('#grading-editor summary').filter({ hasText: '作业要求' }).click();
    await expect(teacherPage.getByText(prompt, { exact: true })).toBeVisible();
    await teacherPage.getByLabel('满分', { exact: true }).fill('100');
    await teacherPage.getByLabel('得分', { exact: true }).fill('90');
    await teacherPage
      .getByLabel('评分反馈', { exact: true })
      .fill('差值正确。请在下次记录中注明复核时间。');
    await teacherPage.getByRole('button', { name: '保存评分草稿', exact: true }).click();
    await teacherPage.getByRole('button', { name: '发布成绩', exact: true }).click();
    await expect(teacherPage.getByText(/成绩版本 1/).first()).toBeVisible();
    const feedback = await http(
      endpoint('assessment') + '/publications?submission=' + latest.submissionId,
      student,
    );
    assert.equal(feedback.status, 200);
    assert.equal(
      (feedback.json as { rows: { feedback: string }[] }).rows[0].feedback,
      '差值正确。请在下次记录中注明复核时间。',
    );
    await teacherPage.getByRole('link', { name: '返回待跟进名单', exact: true }).click();
    await teacherPage.getByText('教学负担对照', { exact: true }).click();
    await teacherPage.getByLabel('每批作品数').fill('10');
    for (const [a, b, c] of [
      ['10', '5', '2'],
      ['8', '7', '1'],
    ]) {
      await teacherPage.getByLabel('原流程分钟').fill(a);
      await teacherPage.getByLabel('调整后分钟').fill(b);
      await teacherPage.getByLabel('额外联系次数').fill(c);
      await teacherPage.getByRole('button', { name: '加入对照' }).click();
    }
    await expect(teacherPage.getByText(/用时中位数 9 → 6 分钟 · 额外联系共 3 次/)).toBeVisible();
    console.log('PASS anonymous paired workload, median and contacts');
    await teacherPage.getByRole('button', { name: /^逾期未交 / }).click();
    await rows
      .filter({ hasText: '逾期未交' })
      .getByRole('button', { name: '记录跟进', exact: true })
      .click();
    await teacherPage
      .getByLabel('跟进内容／处理说明', { exact: true })
      .fill('约定周末复核学习安排。');
    await teacherPage.getByRole('button', { name: '保存跟进', exact: true }).click();
    await expect(
      teacherPage.getByText('逾期未交提醒，发送前会复核当前发布版本和提交记录。'),
    ).toBeVisible();
    await teacherPage.getByLabel('学生可见提醒标题', { exact: true }).fill('交接表学习提醒');
    await teacherPage
      .getByLabel('学生可见提醒正文', { exact: true })
      .fill('请选择合适时间返回课程查看学习安排。');
    await teacherPage.getByRole('button', { name: '发送站内提醒', exact: true }).click();
    await expect(teacherPage.getByText('已送达学生站内，等待学生确认。')).toBeVisible();
    const studentPage = await peerContext.newPage();
    await login(studentPage, peer);
    await studentPage.goto(course('student', 'reminders'));
    await expect(
      studentPage.getByRole('heading', { name: '交接表学习提醒', exact: true }),
    ).toBeVisible();
    await studentPage.getByRole('button', { name: '我已知悉', exact: true }).click();
    await expect(studentPage.getByText('已记录确认回执。')).toBeVisible();
    await teacherPage.getByRole('button', { name: '刷新提醒与回执', exact: true }).click();
    await expect(teacherPage.getByText(/学生已确认/)).toBeVisible();
    await teacherPage.getByRole('button', { name: '返回跟进记录列表' }).click();
    const boxes = teacherPage.getByRole('checkbox', { name: /选择提醒 .*交接表核对/ });
    await expect(boxes).toHaveCount(2);
    for (const box of await boxes.all()) await box.check();
    await teacherPage.getByLabel('提醒标题', { exact: true }).fill('第二次核对');
    await teacherPage.getByLabel('学生可见正文', { exact: true }).fill('请核对自己的课程安排。');
    await teacherPage.getByRole('button', { name: '预览提醒' }).click();
    await expect(teacherPage.getByText('跳过 · 已有提交')).toBeVisible();
    await expect(teacherPage.getByText(/待发送 1 人/)).toBeVisible();
    const inbox = endpoint('reminders');
    const messages = async () => ((await http(inbox, peer)).json as { rows: unknown[] }).rows;
    assert.equal((await messages()).length, 1);
    assert.equal((await http(inbox + '?case=' + oldCase.id, student)).status, 403);
    await teacherPage
      .getByRole('button', { name: '确认逐人发送' })
      .evaluate((b: HTMLButtonElement) => {
        b.click();
        b.click();
      });
    await expect(teacherPage.getByText(/本批处理结束/)).toBeVisible();
    assert.equal((await messages()).length, 2);
    await teacherPage.getByRole('button', { name: '预览提醒' }).click();
    await expect(teacherPage.getByText('跳过 · 已有待确认提醒')).toBeVisible();
    console.log(
      'PASS guarded batch preview: submitted skipped, student denied, double click once, outstanding blocked',
    );
    await teacherPage
      .getByRole('row')
      .filter({ hasText: '交接表核对' })
      .filter({ has: teacherPage.locator('input:checked') })
      .first()
      .getByRole('button', { name: '查看跟进记录' })
      .click();
    await expect(teacherPage.getByText(/上次站内联系/)).toBeVisible();
    await teacherPage.getByRole('button', { name: '追加跟进或结案', exact: true }).click();
    await teacherPage.getByLabel('处理动作', { exact: true }).selectOption('CLOSE_CASE');
    await teacherPage
      .getByLabel('跟进内容／处理说明', { exact: true })
      .fill('已确认学生收到学习安排。');
    await teacherPage.getByRole('button', { name: '保存跟进', exact: true }).click();
    await expect(teacherPage.getByText(/人工跟进：已结案/)).toBeVisible();
    await expect(teacherPage.getByRole('heading', { name: '处理历史' })).toBeVisible();
    await capture('followup-timeline');
    await teacherPage.getByRole('button', { name: '返回跟进记录列表' }).click();
    await expect(teacherPage).toHaveURL(/#cases$/);
    await teacherPage.getByLabel('跟进记录状态').selectOption('CLOSED');
    await teacherPage.getByRole('button', { name: '查询跟进记录' }).click();
    const records = teacherPage.getByRole('table', { name: '跟进记录', exact: true });
    await expect(records.getByRole('row').filter({ hasText: title })).toHaveCount(1);
    await capture('followup-records');
    await teacherPage.setViewportSize({ width: 390, height: 844 });
    await records.getByRole('button', { name: '查看跟进记录' }).click();
    await expect(teacherPage.getByText(/人工跟进：已结案/)).toBeVisible();
    assert(await teacherPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await capture('followup-timeline-mobile');
    await teacherPage.getByRole('button', { name: '跟进记录与结案', exact: true }).click();
    await expect(teacherPage).toHaveURL(/#cases$/);
    const endpointA = '/api/zhiban/workspace/' + tenant + '/advising';
    const manage = (command: object) =>
      send('/api/zhiban/management/' + tenant + '/commands', actors[4], command);
    const list = async (who: typeof teacher) => {
      const result = await http(endpointA, who, { action: 'LIST' });
      assert.equal(result.status, 200, JSON.stringify(result.json));
      return (
        result.json as {
          rows: {
            id: string;
            seq: number;
            person: string;
            tasks: { points: number; overdue: boolean }[];
            message: string;
          }[];
        }
      ).rows;
    };
    const classInfo = async () =>
      (
        await admin.query(
          "SELECT id,revision FROM zhiban_academic.classes WHERE tenant_id=$1 AND code='TRY_CLASS'",
          [tenant],
        )
      ).rows[0];
    const current = await classInfo();
    await manage({ type: 'CLASS_HEAD_TEACHER', ...current, membershipId: teacher.member });
    assert.deepEqual(await list(teacher), []);
    await manage({
      type: 'CREATE_COURSE',
      code: 'ADVISOR2',
      name: '合成第二课程',
      description: '仅验收',
      ownerMembershipId: teacher.member,
    });
    const extra = (
      await admin.query(
        "SELECT id,revision FROM zhiban_academic.courses WHERE tenant_id=$1 AND code='ADVISOR2'",
        [tenant],
      )
    ).rows[0];
    await manage({ type: 'PUBLISH_COURSE', id: extra.id, revision: extra.revision });
    const termId = (
      await admin.query(
        'SELECT term_id FROM zhiban_academic.offerings WHERE tenant_id=$1 AND id=$2',
        [tenant, trial.offeringId],
      )
    ).rows[0].term_id;
    await manage({
      type: 'CREATE_OFFERING',
      code: 'ADVISE2',
      name: '合成二班',
      courseId: extra.id,
      termId,
      classId: current.id,
      capacity: 10,
    });
    const second = (
      await admin.query(
        "SELECT id FROM zhiban_academic.offerings WHERE tenant_id=$1 AND code='ADVISE2'",
        [tenant],
      )
    ).rows[0];
    await manage({
      type: 'ENROLL',
      offeringId: second.id,
      membershipId: student.member,
      revision: null,
    });
    const provision = async (who: typeof teacher, staff = false) =>
      admin.query(
        `INSERT INTO zhiban_learner.advisor_scope
    (tenant_id,id,actor,role_grant,job,approval,class_id,class_revision,member_row,member_revision,enrollment_id,enrollment_revision,starts,expires,scores,support,outreach)
    SELECT c.tenant_id,uuidv7(),$2,g.grant_id,$3,'LOCAL-ONLY',c.id,c.revision,m.id,m.revision,e.id,e.revision,1,$4,$5,$5,$5
    FROM zhiban_academic.classes c JOIN zhiban_academic.class_members m ON m.tenant_id=c.tenant_id AND m.class_id=c.id
    JOIN zhiban_academic.enrollments e ON e.tenant_id=m.tenant_id AND e.membership_id=m.membership_id
    JOIN zhiban_identity.role_grants g ON g.tenant_id=c.tenant_id AND g.membership_id=$2 AND g.role_code=$6
    WHERE c.tenant_id=$1 AND c.id=$7 AND ($5 OR e.membership_id=$8)`,
        [
          tenant,
          who.member,
          staff ? 'STAFF' : 'HEAD',
          Date.now() + 600000,
          !staff,
          staff ? 'TENANT_ADMIN' : 'TEACHER',
          current.id,
          peer.member,
        ],
      );
    await provision(teacher);
    const result = await list(teacher);
    assert.equal(result.length, 3);
    assert.equal(new Set(result.map((r) => r.person)).size, 2);
    assert(result.some((r) => r.tasks.some((t) => t.points === 9000)));
    assert(!JSON.stringify(result).includes('差值正确'));
    assert.deepEqual(await list(actors[4]), []);
    await provision(actors[4], true);
    const staff = await list(actors[4]);
    assert.equal(staff.length, 1);
    assert.equal(
      (await http(endpointA, actors[4], { action: 'CONTACT', id: staff[0].id, seq: 0 })).status,
      403,
    );
    const target = result.find((r) => r.tasks.some((t) => t.overdue))!;
    const write = { id: target.id, action: 'REMIND', seq: 0 };
    assert.equal((await http(endpointA, student, write)).status, 403);
    assert.equal((await http(endpointA, teacher, { action: 'ASSIST', id: target.id })).status, 403);
    const attempts = await Promise.all([
      http(endpointA, teacher, write),
      http(endpointA, teacher, write),
    ]);
    assert.deepEqual(attempts.map((x) => x.status).sort(), [200, 409]);
    assert.deepEqual(await list(student), []);
    assert.equal((await list(peer))[0].message, 'REMIND');
    await studentPage.goto(origin + '/zhiban?space=' + tenant);
    await studentPage.getByRole('button', { name: '确认收到', exact: true }).click();
    await expect(studentPage.getByText('已确认收到学习支持消息。')).toBeVisible();
    await teacherPage.setViewportSize({ width: 1440, height: 900 });
    await teacherPage.goto(origin + '/zhiban?space=' + tenant);
    await teacherPage.getByText('班级学习支持', { exact: true }).click();
    await expect(teacherPage.getByText(/2 人 · 3 条选课/)).toBeVisible();
    await teacherPage.getByRole('button', { name: '仅看预警' }).click();
    await teacherPage
      .locator('.advisor-panel article[data-scope="' + target.id + '"] button')
      .first()
      .click();
    await expect(teacherPage.locator('.advisor-panel').getByText(/学生已确认收到/)).toBeVisible();
    await send(endpointA, teacher, { ...write, action: 'CONTACT', seq: 2 });
    await send(endpointA, teacher, { ...write, action: 'FOLLOW', seq: 3 });
    await send(endpointA, teacher, { ...write, action: 'RECOVER', seq: 4 });
    assert.equal((await list(peer))[0].message, 'RECOVER');
    await send(endpointA, teacher, { ...write, action: 'DONE', seq: 5 });
    await admin.query(
      'UPDATE zhiban_learner.advisor_scope SET revoked_at=1 WHERE tenant_id=$1 AND id=$2',
      [tenant, target.id],
    );
    assert.deepEqual(await list(peer), []);
    assert.equal((await http(endpointA, teacher, write)).status, 403);
    await manage({ type: 'CLASS_HEAD_TEACHER', ...(await classInfo()), membershipId: null });
    assert.deepEqual(await list(teacher), []);
    assert(
      (
        await admin.query(
          "SELECT 1 FROM zhiban_learner.advisor_log WHERE tenant_id=$1 AND action='DENIED'",
          [tenant],
        )
      ).rowCount,
    );
    console.log(
      'PASS class advising cross-course, published only, role masks, concurrent send, mobile receipt, recovery, revocation',
    );
  } finally {
    await Promise.all([teacherContext.close(), peerContext.close()]);
  }
}

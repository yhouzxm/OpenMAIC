import assert from 'node:assert/strict';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import type { prepareTrial } from './prepare-trial';

type Input = Parameters<typeof prepareTrial>[0] & {
  trial: Awaited<ReturnType<typeof prepareTrial>>;
};

export async function verifyTeachingWorklist({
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
  } finally {
    await Promise.all([teacherContext.close(), peerContext.close()]);
  }
}

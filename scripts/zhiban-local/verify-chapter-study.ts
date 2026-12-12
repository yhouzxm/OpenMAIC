import assert from 'node:assert/strict';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import type { prepareTrial } from './prepare-trial';

type Input = Parameters<typeof prepareTrial>[0];
export async function verifyChapterStudy(
  { browser, actors, origin, http, admin, tenant }: Input,
  trial: Awaited<ReturnType<typeof prepareTrial>>,
) {
  const [teacher, student] = actors;
  const base = `/api/zhiban/learning/${tenant}/offerings/${trial.offeringId}`;
  const course = (role: string) =>
    `${origin}/zhiban/${role}/courses/${trial.courseId}?space=${tenant}&offering=${trial.offeringId}`;
  const capture = async (page: Page, filename: string, fullPage = false) => {
    const output = process.env.ZHIBAN_COURSE_SCREENSHOTS;
    if (!output) return;
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: join(output, filename), fullPage, animations: 'disabled' });
  };
  const login = async (page: Page, actor: Input['actors'][number]) => {
    await page.goto(origin + '/zhiban');
    await page.getByLabel('账号', { exact: true }).fill(actor.uid);
    await page.getByLabel('密码', { exact: true }).fill(actor.password);
    const logged = page.waitForResponse((r) => r.url().endsWith('/identity/login'));
    await page.getByRole('button', { name: '登录', exact: true }).click();
    assert.equal((await logged).status(), 200);
    await expect(page.getByRole('link', { name: '试用课程：机电入门', exact: true })).toBeVisible();
  };
  const tc = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const mc = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const dc = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const title = '值班交接：比较两次巡检记录';
  const secondTitle = '下一班交接前的检查要点';
  const goal = '从巡检记录中找出变化，说明下一班需复核的事项。';
  const draft = '上午登记指示灯正常，下午记录为间歇闪烁。';
  const work = draft + '\n交接建议：标注发生时间与设备编号，下班交接时请接班人核对记录并签收。';
  try {
    const tp = await tc.newPage();
    await login(tp, teacher);
    await expect(tp.getByText('责任教师', { exact: true })).toBeVisible();
    await capture(tp, 'teacher-courses.png');
    await tp.getByRole('link', { name: '编辑课程结构', exact: true }).click();
    await tp.getByLabel('新增章节名称', { exact: true }).fill(title);
    await tp.getByRole('button', { name: /新增章节$/ }).click();
    const chapter = tp
      .locator('.outline-chapter')
      .filter({ has: tp.getByText(title, { exact: true }) });
    await chapter.getByText('学习安排', { exact: true }).click();
    await chapter.getByLabel('学习目标').fill(goal);
    await chapter.getByLabel('提交要求').fill('一份文字交接报告');
    await chapter.getByLabel('评价标准').fill('指出记录差异，提出可执行的复核事项');
    await chapter.getByLabel('预计用时').fill('15');
    await expect(chapter.getByLabel('学习设备')).toHaveCount(0);
    await chapter.getByLabel('活动类型').selectOption('existing');
    await chapter
      .getByLabel('章节 1 添加内容')
      .selectOption({ label: '学习活动 · ' + trial.activityTitles[0] });
    await chapter.getByRole('button', { name: /添加活动$/ }).click();
    await tp.getByLabel('新增章节名称', { exact: true }).fill(secondTitle);
    await tp.getByRole('button', { name: /新增章节$/ }).click();
    await capture(tp, 'teacher-chapters-editor.png');
    await tp.setViewportSize({ width: 390, height: 844 });
    assert(await tp.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await expect(tp.getByRole('button', { name: '保存目录草稿', exact: true })).toBeVisible();
    await capture(tp, 'teacher-chapters-editor-mobile.png');
    await tp.setViewportSize({ width: 1440, height: 900 });
    await tp.getByRole('button', { name: '保存目录草稿', exact: true }).click();
    await expect(tp.getByRole('status').filter({ hasText: '目录已保存' })).toBeVisible();
    const read = async (actor: Input['actors'][number]) => {
      const result = await http(base + '/outline', actor);
      assert.equal(result.status, 200);
      return result.json as {
        chapters: {
          title: string;
          studyPlan?: { objective: string };
          units: { target: string }[];
        }[];
        activities: { id: string; attemptStatus?: string | null }[];
      };
    };
    assert.equal((await read(student)).chapters.length, 0);
    tp.once('dialog', (dialog) => dialog.accept());
    await tp.getByRole('button', { name: '发布已保存目录', exact: true }).click();
    await expect(tp.getByRole('status').filter({ hasText: '当前发布版本 1' })).toBeVisible();
    const published = (await read(student)).chapters[0];
    assert.equal(published.studyPlan?.objective, goal);
    const target = published.units[0].target;
    await tp.goto(course('teacher'));
    await expect(tp.getByRole('link', { name: '跳到主要内容', exact: true })).toBeAttached();
    await tp.locator('.course-view-options > summary').click();
    await expect(tp.getByRole('navigation', { name: '教学跟进入口' })).toBeVisible();
    await expect(tp.getByRole('button', { name: '学生视角预览', exact: true })).toBeVisible();
    await tp.locator('.course-view-options > summary').click();
    const disclosures = tp.locator('details.outline-chapter');
    await expect(disclosures.filter({ hasText: secondTitle })).not.toHaveAttribute('open', '');
    await expect(
      tp.locator('.course-overview-stats strong').getByText('…', { exact: true }),
    ).toHaveCount(0);
    assert(await tp.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await capture(tp, 'teacher-chapters.png');
    await tp.getByLabel('内容类型').selectOption('LECTURE');
    await expect(tp.getByText('没有符合筛选条件的内容。')).toBeVisible();
    await tp.getByLabel('内容类型').selectOption('ALL');
    const expand = tp.getByRole('button', { name: '全部展开／收起' });
    await expand.click();
    await expect(tp.locator('details.outline-chapter[open]')).toHaveCount(2);
    await expand.click();
    await expect(tp.getByText(goal, { exact: true })).toBeHidden();
    await expand.click();
    await tp.locator('.chapter-study-plan > summary').first().click();
    await expect(tp.getByText(goal, { exact: true })).toBeVisible();
    await tp.locator('.course-view-options > summary').click();
    await tp.getByRole('button', { name: '学生视角预览', exact: true }).click();
    await tp.locator('.chapter-study-plan > summary').first().click();
    await expect(tp.getByText(goal, { exact: true })).toBeVisible();
    await expect(tp.getByRole('link', { name: trial.activityTitles[0], exact: true })).toHaveCount(
      0,
    );
    await tp.locator('.course-view-options > summary').click();
    await tp.getByRole('button', { name: '返回教师工作区', exact: true }).click();
    const mp = await mc.newPage();
    await login(mp, student);
    await mp.goto(course('student'));
    if ((await mp.locator('details.outline-chapter').first().getAttribute('open')) === null)
      await mp.locator('summary.outline-chapter-title').first().click();
    await mp.locator('.chapter-study-plan > summary').first().click();
    await expect(mp.getByText(goal, { exact: true })).toBeVisible();
    assert(await mp.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await capture(mp, 'student-chapters-mobile.png');
    const menu = mp.getByRole('button', { name: '打开或关闭课程菜单' });
    const navigation = mp.getByRole('navigation', { name: '课程内导航' });
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await menu.click();
    await expect(navigation).toBeVisible();
    await expect(navigation.getByRole('link', { name: '学习活动', exact: true })).toBeVisible();
    assert(
      await navigation.evaluate((nav) => {
        const panel = nav.parentElement?.querySelector('.course-panel');
        return !!panel && nav.getBoundingClientRect().bottom <= panel.getBoundingClientRect().top;
      }),
    );
    await menu.click();
    await expect(navigation).toBeHidden();
    await mp.getByRole('link', { name: trial.activityTitles[0], exact: true }).click();
    await expect(mp.getByRole('button', { name: '全部活动', exact: true })).toBeVisible();
    await expect(mp.getByLabel('搜索活动', { exact: true })).toHaveCount(0);
    await mp.getByText('开始首次尝试', { exact: true }).click();
    await mp.getByRole('button', { name: '确认开始新尝试' }).click();
    const mobileAnswer = mp.getByLabel('尝试 1 作答');
    await mobileAnswer.fill(draft);
    await expect(mp.getByText('有未保存的修改', { exact: true })).toBeVisible();
    const skip = mp.getByRole('link', { name: '跳到主要内容', exact: true });
    await skip.focus();
    await skip.press('Enter');
    await expect(mp.getByRole('dialog', { name: '未保存作答离开确认' })).toHaveCount(0);
    await expect(mobileAnswer).toHaveValue(draft);
    await expect(mp.locator('.course-panel')).toBeFocused();
    const attemptId = await mobileAnswer.getAttribute('data-attempt');
    assert(attemptId);
    await mp.getByRole('button', { name: '保存作答草稿' }).click();
    const saved = mp.getByText(/^草稿已保存 · /);
    await expect(saved).toBeVisible();
    await expect(mobileAnswer).toBeEnabled();
    await expect(mobileAnswer).toHaveValue(draft);
    await mobileAnswer.fill(draft + '尚未保存');
    await expect(saved).toHaveCount(0);
    await expect(mp.getByText('有未保存的修改', { exact: true })).toBeVisible();
    await mp.getByRole('button', { name: '全部活动', exact: true }).click();
    await mp.getByRole('button', { name: '取消离开，继续作答' }).click();
    await expect(mobileAnswer).toHaveValue(draft + '尚未保存');
    await mobileAnswer.fill(draft);
    await expect(saved).toBeVisible();
    const attachments = mp.locator('details.learning-attachments');
    if (await attachments.count()) {
      await expect(attachments).not.toHaveAttribute('open');
      await attachments.getByText('添加附件（可选）', { exact: true }).click();
      await expect(attachments.locator('input[type=file]')).toBeVisible();
      await attachments.getByText('添加附件（可选）', { exact: true }).click();
    }
    assert(await mp.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await capture(mp, 'student-coursework-mobile.png', true);
    await mp.getByRole('button', { name: '全部活动', exact: true }).click();
    await expect(mp.getByLabel('搜索活动', { exact: true })).toBeVisible();
    await mc.close();
    const peer = (await read(actors[5])).activities.find((a) => a.id === target);
    assert(peer && peer.attemptStatus === null);
    const dp = await dc.newPage();
    await login(dp, student);
    const peerCatalog = await http('/api/zhiban/workspace/' + tenant + '/courses', actors[5]);
    assert.equal(peerCatalog.status, 200);
    assert(
      !(peerCatalog.json as { rows: { resume_activity_id?: string }[] }).rows.some(
        (row) => row.resume_activity_id === target,
      ),
    );
    await dp.getByRole('link', { name: '继续作答', exact: true }).click();
    const answer = dp.getByLabel('尝试 1 作答');
    await expect(answer).toHaveValue(draft);
    assert.equal(await answer.getAttribute('data-attempt'), attemptId);
    await capture(dp, 'student-coursework-desktop.png', true);
    await answer.fill(work);
    // The server saves successfully but its response is lost. Reconciliation must
    // keep the entered work and replay only the same idempotent command.
    await dp.route(
      origin + base,
      async (route) => {
        // Dedicated disposable host uses the harness-generated test CA.
        await dc.request.fetch(route.request(), { ignoreHTTPSErrors: true });
        await route.abort('failed');
      },
      { times: 1 },
    );
    await dp.getByRole('button', { name: '保存作答草稿', exact: true }).click();
    await expect(
      dp.getByText('操作结果待确认，当前作答已保留。请核对本次操作结果，期间暂停其他操作。', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(answer).toHaveValue(work);
    await dp.getByRole('button', { name: '核对本次操作结果', exact: true }).click();
    await expect(dp.getByText(/^草稿已保存 · /)).toBeVisible();
    await expect(answer).toHaveValue(work);
    await dp.getByRole('button', { name: '提交作业', exact: true }).click();
    await expect(dp.getByRole('status').filter({ hasText: /已提交第 1 版 · / })).toBeVisible();
    const versions = await admin.query(
      'SELECT s.id,s.answer,s.version,t.attempt_no FROM zhiban_learning.attempts t JOIN zhiban_learning.submissions s ON (s.tenant_id,s.attempt_id)=(t.tenant_id,t.id) WHERE t.tenant_id=$1 AND t.id=$2 AND t.membership_id=$3 AND t.offering_id=$4 AND t.activity_id=$5',
      [tenant, attemptId, student.member, trial.offeringId, target],
    );
    assert.equal(versions.rowCount, 1);
    assert.equal(versions.rows[0].answer, work);
    assert.equal(versions.rows[0].attempt_no, 1);
    // The teacher keeps the active tutoring assignment after relinquishing course ownership.
    const revision = (
      await admin.query(
        'SELECT revision::text FROM zhiban_academic.courses WHERE tenant_id=$1 AND id=$2',
        [tenant, trial.courseId],
      )
    ).rows[0].revision;
    const reassign = await http('/api/zhiban/management/' + tenant + '/commands', actors[4], {
      type: 'ASSIGN_COURSE_TEACHER',
      id: trial.courseId,
      revision,
      ownerMembershipId: null,
    });
    assert.equal(reassign.status, 200, JSON.stringify(reassign.json));
    await tp.getByRole('link', { name: '我的课程', exact: true }).click();
    await expect(tp.getByText('辅导教师', { exact: true })).toBeVisible();
    await expect(tp.getByRole('link', { name: '编辑课程结构', exact: true })).toHaveCount(0);
    await tp.getByRole('link', { name: '待批作业', exact: true }).click();
    await tp
      .locator('.grading-rows article')
      .filter({ hasText: trial.activityTitles[0] })
      .getByRole('button', { name: '打开评分' })
      .click();
    await expect(tp.getByText(work, { exact: true })).toBeVisible();
    const feedback = '已指出指示灯变化。请补上巡检时间和接班人复核步骤。';
    await tp.getByLabel('满分', { exact: true }).fill('100');
    await tp.getByLabel('得分', { exact: true }).fill('78');
    await tp.getByLabel('评分反馈', { exact: true }).fill(feedback);
    await tp.getByRole('button', { name: '保存评分草稿' }).click();
    await expect(tp.getByRole('button', { name: '发布成绩' })).toBeVisible();
    await dp.reload();
    await expect(dp.getByLabel('尝试 1 作答')).toBeVisible();
    await expect(dp.getByText(/查看教师反馈/)).toHaveCount(0);
    await tp.getByRole('button', { name: '发布成绩' }).click();
    await expect(tp.getByText(/成绩版本 1/).first()).toBeVisible();
    const peerActivities = await http(base + '/activities?q=' + target, actors[5]);
    assert.equal(peerActivities.status, 200);
    const [peerActivity] = (
      peerActivities.json as { rows: { id: string; published_feedback?: unknown }[] }
    ).rows;
    assert.equal(peerActivity.id, target);
    assert.equal(peerActivity.published_feedback, undefined);
    await dp.reload();
    const direct = dp.locator('.learning-feedback-shortcut');
    await direct.locator('summary').click();
    await expect(direct.getByText(feedback, { exact: true })).toBeVisible();
    await expect(direct.locator('summary')).toContainText('提交第 1 版');
    await direct.getByRole('button', { name: '前往作答区', exact: true }).click();
    await expect(answer).toBeFocused();
    const revised = work + '\n复核步骤：14:10 拍照记录，再由接班人核验指示灯。';
    await answer.fill(revised);
    await dp.getByRole('button', { name: '提交新版本' }).click();
    await expect(dp.getByRole('status').filter({ hasText: /已提交第 2 版 · / })).toBeVisible();
    await dp.reload();
    await expect(dp.getByText(/^已提交第 2 版 · /)).toBeVisible();
    await expect(dp.getByText('当前内容已提交', { exact: true })).toBeVisible();
    await expect(dp.getByText('尚未保存草稿', { exact: true })).toHaveCount(0);
    await dp.getByRole('button', { name: '查看本次提交', exact: true }).click();
    await expect(dp.locator('.learning-submission-history[open]')).toBeVisible();
    await direct.locator('summary').click();
    await expect(direct.getByText(feedback, { exact: true })).toBeVisible();
    await expect(direct.locator('summary')).toContainText('提交第 1 版');
    const history = await http(base + '/submissions?attempt=' + attemptId, student);
    assert.equal(history.status, 200);
    const submissions = (
      history.json as { rows: { version: number; answer: string; attempt_id: string }[] }
    ).rows;
    assert.deepEqual(
      submissions.map((s) => [s.version, s.answer, s.attempt_id]),
      [
        [2, revised, attemptId],
        [1, work, attemptId],
      ],
    );
    await tp.getByRole('button', { name: '返回待评分列表', exact: true }).click();
    const queueSearch = tp.getByLabel('搜索学生或活动');
    await queueSearch.fill(trial.activityTitles[0]);
    await tp.getByRole('button', { name: '查询评分', exact: true }).click();
    await tp
      .locator('.grading-rows article')
      .filter({ hasText: trial.activityTitles[0] })
      .getByRole('button', { name: '打开评分' })
      .click();
    const checked = tp.locator('#grading-editor');
    await expect(checked.getByText(revised, { exact: true })).toBeVisible();
    await expect(checked.locator('.grade-review-prior')).toContainText(feedback);
    await expect(checked.locator('.grade-review-prior')).toContainText('提交第 1 版');
    await expect(tp.locator('#grading-list')).toBeHidden();
    await capture(tp, 'teacher-resubmission-comparison.png');
    await tp.setViewportSize({ width: 390, height: 844 });
    assert(await tp.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await capture(tp, 'teacher-resubmission-mobile.png');
    await tp.goBack();
    await expect(queueSearch).toHaveValue(trial.activityTitles[0]);
    await expect(checked).toBeHidden();
    await tp.goForward();
    await expect(checked.locator('.grade-review-prior')).toContainText(feedback);
    await checked.getByRole('button', { name: '返回待评分列表' }).click();
    await expect(queueSearch).toHaveValue(trial.activityTitles[0]);
    const own = await http(
      `/api/zhiban/assessment/${tenant}/offerings/${trial.offeringId}/publications?submission=${versions.rows[0].id}`,
      student,
    );
    assert.equal(own.status, 200);
    assert.equal(Object.hasOwn(own.json as object, 'review'), false);
    const forbiddenQueue = await http(
      `/api/zhiban/assessment/${tenant}/offerings/${trial.offeringId}/queue`,
      student,
    );
    assert.equal(forbiddenQueue.status, 403);
    await capture(dp, 'student-feedback-receipt.png', true);
    const other = await http(
      `/api/zhiban/assessment/${tenant}/offerings/${trial.offeringId}/publications?submission=${versions.rows[0].id}`,
      actors[5],
    );
    assert.equal(other.status, 404);
    for (const [role, page] of [
      ['teacher', tp],
      ['student', dp],
    ] as const) {
      const selector = origin + '/zhiban/' + role + '/grades?space=' + tenant;
      await page.goto(selector);
      const search = page.getByLabel('搜索课程或教学班');
      await search.fill('机电');
      await page.getByRole('button', { name: '查询', exact: true }).click();
      await page
        .getByRole('link', {
          name: role === 'student' ? '查看本人课程成绩' : '进入课程成绩簿',
          exact: true,
        })
        .first()
        .click();
      if (role === 'student') {
        await expect(page.getByRole('button', { name: '保存评分草稿' })).toHaveCount(0);
        await expect(page.getByRole('navigation', { name: '我的成绩视图' })).toBeVisible();
      } else await expect(page.getByRole('navigation', { name: '成绩视图' })).toBeVisible();
      await page.getByRole('link', { name: '返回全局成绩入口', exact: true }).click();
      await expect(page).toHaveURL(selector);
      await expect(search).toHaveValue('机电');
    }
    await dp.goto(course('student'));
    await expect(dp.getByRole('link', { name: '查看提交', exact: true })).toBeVisible();
    await expect(dp.getByRole('link', { name: '继续作答', exact: true })).toHaveCount(0);
    console.log(
      JSON.stringify({
        course: '机电入门',
        chapter: title,
        chapterVersion: 1,
        offering: trial.offeringId,
        attempt: attemptId,
        submission: versions.rows[0].id,
        submissionVersions: [1, 2],
        feedbackForVersion: 1,
        mobileViewport: 390,
        desktopViewport: 1366,
        result: 'PASS',
      }),
    );
  } finally {
    await Promise.all([tc.close(), mc.close(), dc.close()]);
  }
}

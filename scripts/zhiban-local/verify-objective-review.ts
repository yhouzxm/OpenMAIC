import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import type { ObjectiveReviewPage } from '../../lib/zhiban/application/analytics/objective-review';
import type { prepareTrial } from './prepare-trial';

type Input = Parameters<typeof prepareTrial>[0] & {
  trial: Awaited<ReturnType<typeof prepareTrial>>;
};

export async function verifyObjectiveReview({
  browser,
  http,
  actors,
  origin,
  trial,
  tenant,
}: Input) {
  const [teacher, student, outsider, foreign, , peer] = actors;
  const endpoint = (domain: string) =>
    `/api/zhiban/${domain}/${tenant}/offerings/${trial.offeringId}`;
  const learning = endpoint('learning');
  const report = endpoint('analytics') + '/objective-review';
  type Result = { id: string; revision: string; submissionId: string };
  const send = async (path: string, actor: typeof teacher, command: object) => {
    const result = await http(path, actor, command);
    assert.equal(result.status, 200, JSON.stringify(result.json));
    return result.json as Result;
  };
  const read = async (suffix = '') => {
    const result = await http(report + suffix, teacher);
    assert.equal(result.status, 200, JSON.stringify(result.json));
    return result.json as ObjectiveReviewPage;
  };
  const create = async (title: string) => {
    const activity = await send(learning, teacher, {
      type: 'CREATE_ACTIVITY',
      title,
      prompt: '写明测量差异和复测步骤。',
      deadlineAt: null,
      allowResubmit: true,
      maxAttempts: 3,
    });
    return send(learning, teacher, {
      type: 'PUBLISH_ACTIVITY',
      id: activity.id,
      revision: activity.revision,
    });
  };
  const target = await create('异常复核报告');
  const quizPath = learning + '/quizzes';
  const quiz = await send(quizPath, teacher, {
    type: 'CREATE_QUIZ',
    title: '交接记录测验',
    mode: 'ASSESSED',
    content: {
      type: 'quiz',
      questions: [{ id: 'q1', type: 'short_answer', question: '如何核对交接记录？', points: 5 }],
    },
    deadlineAt: null,
    allowResubmit: true,
    maxAttempts: 2,
  });
  await send(quizPath, teacher, { type: 'PUBLISH_QUIZ', id: quiz.id, revision: quiz.revision });
  const objective = '能区分异常现象与待验证的原因';
  const chapter = randomUUID();
  const quizChapter = randomUUID();
  const outline = learning + '/outline';
  const saved = await send(outline, teacher, {
    type: 'SAVE_OUTLINE',
    revision: '1',
    chapters: [
      {
        id: chapter,
        title: '异常复核',
        studyPlan: { objective, criteria: '引用原始读数，并给出可复查的步骤。' },
        units: [
          {
            id: randomUUID(),
            kind: 'ACTIVITY',
            target: target.id,
            title: '异常复核报告',
            progress: {
              kind: 'PUBLISHED_GRADE',
              version: 1,
              required: false,
              thresholdBps: 7000,
              requires: [],
            },
          },
        ],
      },
      {
        id: quizChapter,
        title: '交接记录',
        studyPlan: { objective: '能核对交接记录来源' },
        units: [{ id: randomUUID(), kind: 'ACTIVITY', target: quiz.id, title: '交接记录测验' }],
      },
    ],
  });
  assert.equal((await read()).selected, null);
  await send(outline, teacher, { type: 'PUBLISH_OUTLINE', revision: saved.revision });
  const pending = await read();
  assert.equal(pending.targets.length, 2);
  assert.equal(pending.counts.enrolled, 2);
  assert.equal(pending.counts.needsReview, 0);
  assert.equal(pending.counts.submitted, 0);
  for (const actor of [student, outsider, foreign])
    assert.equal((await http(report, actor)).status, 403);
  assert.equal((await http(report, undefined)).status, 401);
  assert.equal((await http(report + '?version=1', teacher)).status, 400);

  const caseRecord = await send(endpoint('analytics') + '/followup-cases', teacher, {
    type: 'CREATE_CASE',
    activityId: target.id,
    version: 1,
    membershipId: student.member,
    body: '不应出现在复盘中的私有事项',
  });
  const plan = await send(endpoint('remediation'), teacher, {
    type: 'ASSIGN_PLAN',
    caseId: caseRecord.id,
    revision: caseRecord.revision,
    title: '复测证据',
    goal: '补充复测顺序与核验方法。',
    dueAt: null,
    tasks: [{ activityId: target.id, version: 1 }],
  });
  const attempt = await send(learning, student, { type: 'START_ATTEMPT', id: target.id });
  const first = await send(learning, student, {
    type: 'SUBMIT',
    id: attempt.id,
    revision: attempt.revision,
    answer: '首交样例正文',
  });
  const assess = endpoint('assessment');
  const score = (submission: Result, value: string, feedback: string) =>
    send(assess, teacher, {
      type: 'SAVE_GRADE',
      submissionId: submission.submissionId,
      revision: null,
      score: value,
      maxScore: '100',
      feedback,
    });
  const publish = (submission: Result, grade: Result) =>
    send(assess, teacher, {
      type: 'PUBLISH_GRADE',
      submissionId: submission.submissionId,
      revision: grade.revision,
    });
  const firstFeedback = '请补充复测顺序。';
  await publish(first, await score(first, '50', firstFeedback));
  assert.equal((await read()).counts.belowThreshold, 1);
  const retryAttempt = await send(learning, student, { type: 'START_ATTEMPT', id: target.id });
  const latest = await send(learning, student, {
    type: 'SUBMIT',
    id: retryAttempt.id,
    revision: retryAttempt.revision,
    answer: '再提交样例正文',
  });
  const latestGrade = await score(latest, '85', '读数与复测顺序已明确。');
  assert.equal((await read()).counts.graded, 0);
  await publish(latest, latestGrade);
  const review = await send(endpoint('remediation'), teacher, {
    type: 'REVIEW_PLAN',
    id: plan.id,
    revision: plan.revision,
    outcome: 'NEEDS_MORE',
    body: '仍需补充如何校对记录来源。',
  });
  const evidence = await read();
  const learner = evidence.students.find((row) => row.member === student.member)!;
  assert.equal(learner.first?.id, first.submissionId);
  assert.equal(learner.latest?.id, latest.submissionId);
  assert.equal(learner.first?.grade?.feedback, firstFeedback);
  assert.equal(learner.feedbackBeforeRetry, true);
  assert.equal(learner.scoreChange, 35);
  assert.equal(learner.belowThreshold, false);
  assert.equal(learner.remediation?.id, plan.id);
  assert.equal(learner.needsReview, true);
  assert.equal(evidence.counts.needsReview, 1);
  assert.equal(evidence.students.find((row) => row.member === peer.member)?.needsReview, false);
  assert.ok(!JSON.stringify(evidence).includes('样例正文'));
  assert.ok(!JSON.stringify(evidence).includes('私有事项'));

  const query = new URLSearchParams({
    chapter,
    activity: target.id,
    version: '1',
    publication: String(evidence.publication),
  });
  const filtered = await read('?' + query + '&review=1');
  assert.deepEqual(
    filtered.students.map((row) => row.member),
    [student.member],
  );
  assert.equal(filtered.counts.enrolled, 2);
  assert.equal((await http(report + '?' + query + '&review=1', student)).status, 403);
  assert.equal(
    (await http(report + '?' + query.toString().replace('version=1', 'version=99'), teacher))
      .status,
    409,
  );

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    await page.goto(origin + '/zhiban');
    await page.getByLabel('账号', { exact: true }).fill(teacher.uid);
    await page.getByLabel('密码', { exact: true }).fill(teacher.password);
    const response = page.waitForResponse((r) => r.url().endsWith('/identity/login'));
    await page.getByRole('button', { name: '登录', exact: true }).click();
    assert.equal((await response).status(), 200);
    await page.goto(
      `${origin}/zhiban/teacher/courses/${trial.courseId}/analytics?space=${tenant}&offering=${trial.offeringId}#objectives`,
    );
    await expect(page.getByRole('heading', { name: objective, exact: true })).toBeVisible();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const capture = async (name: string) => {
      const dir = process.env.ZHIBAN_TEACHER_AUDIT_SCREENSHOTS;
      if (!dir || process.env.ZHIBAN_TEACHER_PHASE_FOUR !== '1') return;
      for (const width of [320, 768, 375, 1366]) {
        await page.setViewportSize({ width, height: 812 });
        await page.evaluate(() => window.scrollTo(0, 0));
        assert(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          name + width,
        );
        if ([375, 1366].includes(width))
          await page.screenshot({
            path: join(dir, name + '-' + width + '.png'),
            animations: 'disabled',
          });
      }
      await page.setViewportSize({ width: 390, height: 844 });
    };
    await capture('活动复盘');
    const screenshotDir = process.env.ZHIBAN_ANALYTICS_SCREENSHOTS;
    if (screenshotDir) {
      await page.screenshot({ path: join(screenshotDir, 'objective-review-mobile.png') });
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.screenshot({ path: join(screenshotDir, 'objective-review.png') });
      await page.setViewportSize({ width: 390, height: 844 });
    }
    await page.getByText('查看首次提交正文', { exact: true }).click();
    await expect(page.getByText('首交样例正文', { exact: true })).toBeVisible();
    await page.getByText('查看最新提交正文', { exact: true }).click();
    await expect(page.getByText('再提交样例正文', { exact: true })).toBeVisible();
    await page.getByText('首次提交的已发布反馈', { exact: true }).click();
    await expect(page.getByText(firstFeedback, { exact: true })).toBeVisible();
    await expect(page.getByText('发布得分率变化 +35 个百分点')).toBeVisible();
    await page.getByRole('checkbox', { name: '只看建议复核补讲的学员' }).check();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    const link = page.getByRole('link', { name: '查看原补救记录' });
    assert.ok((await link.getAttribute('href'))?.endsWith('#plan-' + plan.id));
    await link.click();
    await expect(page.getByRole('heading', { name: '复测证据', exact: true })).toBeVisible();

    await capture('补学复核');
    const workspace = `${origin}/zhiban/teacher/courses/${trial.courseId}?space=${tenant}&offering=${trial.offeringId}`;
    await page.goto(workspace.replace('?', '/analytics?') + '#objectives');
    await page.getByRole('link', { name: '去章节编排补讲' }).click();
    await expect(
      page.getByText('复盘依据 · 在班 2 人，已提交 1 人，建议复核 1 人。'),
    ).toBeVisible();
    const chapterEditor = page.locator(`[data-chapter="${chapter}"]`);
    await expect(chapterEditor.getByLabel('补讲对应活动')).toHaveValue(target.id);
    const guidance = '先比较两种记录来源，再按复测步骤补充作品。';
    await chapterEditor.getByLabel('学生可见的补讲安排').fill(guidance);
    await page.getByRole('button', { name: '保存目录草稿', exact: true }).click();
    await expect(page.getByText(/目录已保存/)).toBeVisible();
    assert.equal((await read()).reteaching, null);
    assert.ok(!JSON.stringify((await http(outline, student)).json).includes(guidance));
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: '发布已保存目录', exact: true }).click();
    await expect.poll(async () => (await read()).reteaching?.guidance).toBe(guidance);

    const current = await read();
    const marker = current.reteaching;
    assert.ok(marker);
    assert.equal(marker.publication, current.publication);
    query.set('publication', String(current.publication));
    const comparison = () => '?' + query + '&comparison=1';
    let beforeAfter = await read(comparison());
    const works = () => beforeAfter.students.find((row) => row.member === student.member)!;
    assert.equal(works().first?.id, latest.submissionId);
    assert.equal(works().latest, null);
    assert.equal(beforeAfter.counts.baseline, 1);
    assert.equal(beforeAfter.counts.paired, 0);
    assert.equal((await http(report + comparison(), student)).status, 403);
    const studentOutline = await http(outline, student);
    assert.equal(studentOutline.status, 200);
    assert.ok(JSON.stringify(studentOutline.json).includes(guidance));
    assert.ok(!JSON.stringify(studentOutline.json).includes('needsReview'));
    const studentContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const studentPage = await studentContext.newPage();
      await studentPage.goto(origin + '/zhiban');
      await studentPage.getByLabel('账号', { exact: true }).fill(student.uid);
      await studentPage.getByLabel('密码', { exact: true }).fill(student.password);
      const logged = studentPage.waitForResponse((r) => r.url().endsWith('/identity/login'));
      await studentPage.getByRole('button', { name: '登录', exact: true }).click();
      assert.equal((await logged).status(), 200);
      await studentPage.goto(workspace.replace('/teacher/', '/student/'));
      if (
        !(await studentPage
          .locator('summary.outline-chapter-title')
          .first()
          .evaluate((n) => n.parentElement?.hasAttribute('open')))
      )
        await studentPage.locator('summary.outline-chapter-title').first().click();
      await expect(studentPage.getByText(guidance, { exact: true })).toBeVisible();
      await expect(studentPage.getByText('对照补讲前后作品')).toHaveCount(0);
    } finally {
      await studentContext.close();
    }

    const afterAttempt = await send(learning, student, { type: 'START_ATTEMPT', id: target.id });
    const after = await send(learning, student, {
      type: 'SUBMIT',
      id: afterAttempt.id,
      revision: afterAttempt.revision,
      answer: '补讲后样例正文',
    });
    await publish(after, await score(after, '90', '复测记录与来源均已写清。'));
    beforeAfter = await read(comparison());
    assert.equal(works().first?.id, latest.submissionId);
    assert.equal(works().latest?.id, after.submissionId);
    assert.equal(works().scoreChange, 5);
    assert.equal(beforeAfter.counts.paired, 1);
    assert.equal(beforeAfter.counts.ratedPairs, 1);

    await page.goto(workspace);
    if (
      !(await page
        .locator('summary.outline-chapter-title')
        .first()
        .evaluate((n) => n.parentElement?.hasAttribute('open')))
    )
      await page.locator('summary.outline-chapter-title').first().click();
    await page.getByRole('link', { name: '对照补讲前后作品' }).click();
    await expect(page.getByText(/缺少前后配对 1 人，已配对但缺双侧评分 0 人/)).toBeVisible();
    await page.getByText('查看补讲前作品正文', { exact: true }).click();
    await expect(page.getByText('再提交样例正文', { exact: true })).toBeVisible();
    await page.getByText('查看补讲后作品正文', { exact: true }).click();
    await expect(page.getByText('补讲后样例正文', { exact: true })).toBeVisible();
    await expect(page.getByText('发布得分率变化 +5 个百分点')).toBeVisible();
    await capture('作品对照');

    const teacherOutline = await http(outline, teacher);
    assert.equal(teacherOutline.status, 200);
    await send(outline, teacher, {
      type: 'PUBLISH_OUTLINE',
      revision: (teacherOutline.json as { revision: string }).revision,
    });
    query.set('publication', String((await read()).publication));
    assert.deepEqual((await read(comparison())).reteaching, marker);

    async function answerQuiz(answer: string) {
      const attempt = await send(quizPath, student, {
        type: 'START_QUIZ_ATTEMPT',
        activityId: quiz.id,
        expectedVersion: '1',
      });
      await send(quizPath, student, {
        type: 'SUBMIT_QUIZ',
        attemptId: attempt.id,
        revision: attempt.revision,
        answers: { q1: answer },
      });
    }
    await answerQuiz('补讲前答卷：检查签名');
    const quizOutline = await http(outline, teacher);
    assert.equal(quizOutline.status, 200);
    type Outline = { revision: string; chapters: { id: string; studyPlan: object }[] };
    const draft = quizOutline.json as Outline;
    const savedQuiz = await send(outline, teacher, {
      type: 'SAVE_OUTLINE',
      revision: draft.revision,
      chapters: draft.chapters.map((item) =>
        item.id === quizChapter
          ? {
              ...item,
              studyPlan: {
                ...item.studyPlan,
                reteaching: { activityId: quiz.id, version: 1, guidance: '核对签名与交接时间。' },
              },
            }
          : item,
      ),
    });
    await send(outline, teacher, { type: 'PUBLISH_OUTLINE', revision: savedQuiz.revision });
    await answerQuiz('补讲后答卷：对比签名与时间');
    const publication = (await read()).publication;
    query.set('publication', String(publication));
    const quizComparison = await read(
      '?' +
        new URLSearchParams({
          chapter: quizChapter,
          activity: quiz.id,
          publication: String(publication),
          version: '1',
          comparison: '1',
        }),
    );
    assert.equal(quizComparison.selected?.activityType, 'QUIZ');
    assert.equal(quizComparison.counts.paired, 1);
    await page.goto(workspace);
    const quizChapterRow = page.locator(`details[data-chapter="${quizChapter}"]`);
    if (!(await quizChapterRow.evaluate((n) => n.hasAttribute('open'))))
      await quizChapterRow.locator('summary.outline-chapter-title').click();
    await quizChapterRow.getByRole('link', { name: '对照补讲前后作品' }).click();
    await page.getByText('查看补讲前作品答卷', { exact: true }).click();
    await page.getByText('查看补讲后作品答卷', { exact: true }).click();
    await expect(page.getByText('补讲前答卷：检查签名', { exact: true })).toBeVisible();
    await expect(page.getByText('补讲后答卷：对比签名与时间', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /提交答案|发布成绩/ })).toHaveCount(0);
  } finally {
    await context.close();
  }
  await send(endpoint('remediation'), teacher, {
    type: 'REVIEW_PLAN',
    id: plan.id,
    revision: review.revision,
    outcome: 'ACHIEVED',
    body: '补充记录已核验。',
  });
  assert.equal((await read('?' + query + '&review=1')).students.length, 0);
  await send(learning, teacher, {
    type: 'PUBLISH_ACTIVITY',
    id: target.id,
    revision: target.revision,
  });
  assert.equal((await http(report + '?' + query, teacher)).status, 409);
  const newer = await read();
  assert.equal(newer.selected?.version, 2);
  assert.equal(newer.selected?.thresholdBps, null);
  assert.equal(newer.counts.submitted, 0);
  assert.equal(newer.counts.remediation, 0);
  assert.equal(newer.reteaching, null);
}

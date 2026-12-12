import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { verifyCourseReader } from './verify-course-reader';
import type { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';

export async function verifyStudentExperience(
  input: Awaited<ReturnType<typeof prepareProductionTeaching>>,
) {
  await verifyCourseReader(input);
  const { browser, origin, tenant, trial, actors, http } = input;
  const student = actors[1];
  const course = `${origin}/zhiban/student/courses/${trial.courseId}`;
  const query = `?space=${tenant}&offering=${trial.offeringId}`;
  const base = `/api/zhiban/learning/${tenant}/offerings/${trial.offeringId}`;
  const rows = (await http(base + '/activities', student)).json as {
    rows: { id: string; title: string; latest_attempt_no: number }[];
  };
  const activity = rows.rows.find((a) => a.latest_attempt_no > 0)!;
  assert(activity, 'submitted fixture required');
  const evidence = process.env.ZHIBAN_STUDENT_UX_SCREENSHOTS;
  if (evidence) await mkdir(evidence, { recursive: true });
  const errors: string[] = [];
  for (const width of [375, 1366]) {
    const context = await browser.newContext({ viewport: { width, height: 812 } });
    try {
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(origin + '/zhiban');
      await page.getByLabel('账号', { exact: true }).fill(student.uid);
      await page.getByLabel('密码', { exact: true }).fill(student.password);
      await page.getByRole('button', { name: '登录', exact: true }).click();
      const card = page.locator('.course-list-card').first();
      await expect(card).toBeVisible();
      if (width === 375) assert((await card.locator('h3').boundingBox())!.y < 650);
      if (evidence) await page.screenshot({ path: join(evidence, `catalog-${width}.png`) });
      await page.goto(course + '/learning-center' + query);
      await expect(page.locator('.outline-lecture-page')).toContainText('记录观察事实');
      await expect(page.locator('.learning-center > article')).not.toContainText(
        '@zhiban-lecture-v1',
      );
      if (evidence) await page.screenshot({ path: join(evidence, `reader-${width}.png`) });
      assert(
        await page
          .locator('.lecture-preview')
          .evaluate((el) => el.scrollHeight <= el.clientHeight + 2),
        'lecture text must not be clipped by slide sizing',
      );
      await page.goto(course + '/coursework' + query + '#activity-' + activity.id);
      await expect(page.locator('.learning-submission').first()).toBeVisible();
      await expect(page.locator('.student-classroom-disclosure')).not.toHaveAttribute('open');
      const editor = page.locator('.learning-answer-editor').first();
      await expect(editor).not.toHaveAttribute('open');
      const receipt = page.locator('.learning-activity').first();
      await expect.poll(async () => (await receipt.boundingBox())!.y).toBeLessThan(400);
      if (evidence) await page.screenshot({ path: join(evidence, `receipt-${width}.png`) });
      await editor.locator(':scope > summary').click();
      const answer = editor.locator('textarea');
      const draft =
        '交接记录：第一时段20件20脉冲，第二时段20件18脉冲，差2个脉冲。待下一班核对原始记录。';
      if (width === 375) {
        await answer.fill(draft);
        await editor.getByRole('button', { name: '保存作答草稿', exact: true }).click();
        await expect(page.getByText('草稿已保存', { exact: false }).first()).toBeVisible();
      } else {
        await expect(answer).toHaveValue(draft);
        const count = await page.locator('.learning-submission').count();
        await editor.getByRole('button', { name: '提交新版本', exact: true }).click();
        await expect(page.getByText(/^已提交第 \d+ 版/).first()).toBeVisible();
        await expect(page.locator('.learning-submission')).toHaveCount(count + 1);
      }
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
      );
    } finally {
      await context.close();
    }
  }
  assert.deepEqual(errors, []);
  input.record(
    'Student lecture decoding, receipt focus, mobile saved draft, desktop resume and immutable resubmission PASS',
  );
}

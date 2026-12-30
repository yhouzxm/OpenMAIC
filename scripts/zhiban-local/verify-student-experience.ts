import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { verifyCourseReader } from './verify-course-reader';
import type { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';

export async function verifyStudentExperience(
  input: Awaited<ReturnType<typeof prepareProductionTeaching>>,
  viaHub = false,
) {
  await verifyCourseReader(input, viaHub);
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
      const capture = async (name: string) => {
        if (!evidence) return;
        await page.screenshot({ path: join(evidence, name + '-' + width + '.png') });
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name);
      };
      await expect(page.locator('.desk-tabs')).toBeVisible();
      await capture('home');
      await page
        .getByRole('link', { name: /查看计划/ })
        .first()
        .click();
      await expect(page.locator('.desk-focused')).toBeVisible();
      assert.equal(new URL(page.url()).searchParams.get('view'), 'week');
      await capture('week');
      const selectedDay = page.locator('.hub-day').last();
      await selectedDay.click();
      await expect(selectedDay).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.desk-results-title')).toContainText('的安排');
      await page.getByRole('button', { name: '整周', exact: true }).click();
      await expect(page.locator('.desk-results-title')).toHaveText('本周任务');
      await page.goto(origin + '/zhiban?space=' + tenant + '&view=feedback');
      const feedback = page.locator('.desk-read-feedback').first();
      await expect(feedback).toBeVisible();
      await capture('feedback');
      const more = page
        .locator('.hub-row')
        .filter({ has: page.locator('.desk-read-feedback') })
        .first()
        .locator('summary')
        .first();
      await more.click();
      await expect(
        page
          .locator('.hub-row details[open]')
          .getByRole('link', { name: '课程资源', exact: true })
          .first(),
      ).toBeVisible();
      await more.click();
      await feedback.click();
      await expect(page).toHaveURL(/\/grades\?.+#feedback-/);
      await expect(
        page.locator('.personal-activity[tabindex="-1"] .published-feedback'),
      ).toBeVisible();
      // The home now presents a resume action and tasks first. Verify the course list on its own route.
      await page.goto(origin + '/zhiban?space=' + tenant + '&view=courses');
      await expect(card).toBeVisible();
      if (width === 375) assert((await card.locator('h3').boundingBox())!.y < 650);
      await capture('catalog');
      if (evidence) {
        await card.locator('.course-enter-link').click();
        await expect(page.locator('.course-outline .outline-chapter').first()).toBeVisible();
        await capture('chapters');
      }
      await page.goto(course + '/learning-center' + query);
      await expect(page.locator('.outline-lecture-page')).toContainText('记录观察事实');
      await expect(page.locator('.learning-center > article')).not.toContainText(
        '@zhiban-lecture-v1',
      );
      if (viaHub) {
        if (width === 375) {
          await page
            .locator('.outline-lecture-view')
            .getByRole('button', { name: '下一页', exact: true })
            .click();
          await expect(page.locator('.outline-lecture-page')).toContainText('原章末页复核完成');
          await page.getByRole('button', { name: '保存阅读位置' }).click();
          await expect(page.getByText(/已保存第 2 页/)).toBeVisible();
        } else {
          await page.getByRole('button', { name: '继续阅读第 2 页' }).click();
          await expect(page.locator('.outline-lecture-page')).toContainText('原章末页复核完成');
          await page
            .locator('.outline-lecture-view')
            .getByRole('button', { name: '上一页', exact: true })
            .click();
          console.log('PASS published last page mobile to desktop');
        }
      }
      if (width === 375) {
        const toggle = page.locator('.student-unit-toggle');
        await toggle.click();
        await expect(page.locator('.learning-unit-list [aria-current]')).toBeVisible();
        await toggle.click();
        await expect(page.locator('.learning-unit-list')).toBeHidden();
      }
      await capture('reader');
      assert(
        await page
          .locator('.lecture-preview')
          .evaluate((el) => el.scrollHeight <= el.clientHeight + 2),
        'lecture text must not be clipped by slide sizing',
      );
      if (viaHub && width === 375) {
        await page.getByRole('link', { name: '返回课程目录', exact: true }).click();
        await expect(page.locator('summary.outline-chapter-title').first()).toBeVisible();
        assert.equal(page.url().split('#')[0], course + query);
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.emulateNetworkConditions', {
          offline: false,
          latency: 120,
          downloadThroughput: 256000,
          uploadThroughput: 64000,
        });
        await page.goto(course + '/learning-center' + query + '&textOnly=1');
        await expect(page.getByText(/文字模式 · 图片/)).toBeVisible({ timeout: 30000 });
        assert(
          !(await page.evaluate(() =>
            performance
              .getEntriesByType('resource')
              .some((r) => r.name.endsWith('/content-client.js')),
          )),
        );
        await cdp.detach();
        console.log('PASS original chapter return and throttled text view');
        await expect(page.getByText(/文字模式 · 图片/)).toBeVisible();
        await expect(page.locator('.outline-lecture-page')).toContainText('记录观察事实');
        await page.getByText('查看图文原版', { exact: true }).click();
        await expect(page.locator('.lecture-preview')).toBeVisible({ timeout: 30000 });
        await expect(page.locator('.outline-lecture-page')).toContainText('记录观察事实');
        console.log('PASS text-only deep link and switch back to published body');
      }
      if (viaHub && width === 1366) {
        await page.goto(origin + '/zhiban?space=' + tenant);
        const hub = page.locator('.zb-task-hub');
        await hub.getByRole('button', { name: '全部任务' }).click();
        await hub.getByLabel('任务范围').selectOption('draft');
        await hub
          .locator('.hub-row')
          .filter({ hasText: activity.title })
          .getByRole('link', { name: '继续作答' })
          .click();
        assert.equal(new URL(page.url()).hash, '#activity-' + activity.id);
      } else await page.goto(course + '/coursework' + query + '#activity-' + activity.id);
      await expect(page.locator('.learning-submission').first()).toBeVisible();
      await expect(page.locator('.student-classroom-disclosure')).not.toHaveAttribute('open');
      const editor = page.locator('.learning-answer-editor').first();
      await expect(editor).not.toHaveAttribute('open');
      const receipt = page.locator('.learning-activity').first();
      await expect.poll(async () => (await receipt.boundingBox())!.y).toBeLessThan(400);
      await capture('receipt');
      await editor.locator(':scope > summary').click();
      const answer = editor.locator('textarea');
      if (evidence) {
        await editor.evaluate((e) => e.scrollIntoView({ block: 'center' }));
        await capture('editor');
      }
      const draft =
        '交接记录：第一时段20件20脉冲，第二时段20件18脉冲，差2个脉冲。待下一班核对原始记录。';
      if (width === 375) {
        await answer.fill(draft);
        if (viaHub) await context.setOffline(true);
        await editor.getByRole('button', { name: '保存作答草稿', exact: true }).click();
        if (viaHub) {
          const retry = page.getByRole('button', { name: '核对本次操作结果', exact: true });
          await expect(retry).toBeVisible();
          await expect(answer).toHaveValue(draft);
          await context.setOffline(false);
          await retry.click();
          console.log('PASS disconnected draft not reported as success, reconnect and retry');
        }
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

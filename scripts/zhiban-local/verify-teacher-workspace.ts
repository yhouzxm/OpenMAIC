import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import type { Pool } from 'pg';
import { verifyChapterPreparation } from './verify-chapter-preparation';
import type { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';

export async function verifyTeacherWorkspace(
  input: Awaited<ReturnType<typeof prepareProductionTeaching>>,
  authoringPool: Pool,
) {
  await verifyChapterPreparation(input, authoringPool);
  const { browser, origin, trial, tenant, actors } = input;
  const directory =
    process.env.ZHIBAN_TEACHER_WORKSPACE_SCREENSHOTS ?? '/tmp/zhiban-teacher-workspace-screens';
  await mkdir(directory, { recursive: true });
  const course = origin + `/zhiban/teacher/courses/${trial.courseId}`;
  const query = `?space=${tenant}&offering=${trial.offeringId}`;
  const context = await browser.newContext({ viewport: { width: 1366, height: 812 } });
  const errors: string[] = [];
  try {
    const page = await context.newPage();
    const capture = async (name: string, width: number) => {
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
        name + ' must keep horizontal scrolling inside its content area',
      );
      await page.screenshot({ path: join(directory, `${name}-${width}.png`) });
    };
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(origin + '/zhiban');
    await page.getByLabel('账号', { exact: true }).fill(actors[0].uid);
    await page.getByLabel('密码', { exact: true }).fill(actors[0].password);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await expect(page.getByRole('link', { name: '试用课程：机电入门', exact: true })).toBeVisible();
    for (const width of [375, 1366]) {
      await page.setViewportSize({ width, height: 812 });
      await page.goto(course + '/grades' + query);
      await expect(
        page.getByRole('button', { name: '打开评分', exact: true }).first(),
      ).toBeVisible();
      const filters = page.locator('.teacher-review-filters');
      await expect(filters).not.toHaveAttribute('open');
      assert(
        (await page.getByRole('button', { name: '打开评分', exact: true }).first().boundingBox())!
          .y +
          (await page.getByRole('button', { name: '打开评分', exact: true }).first().boundingBox())!
            .height <=
          812,
        'first review must be reachable on first screen',
      );
      await capture('queue', width);
      await filters.locator(':scope > summary').click();
      await expect(page.getByLabel('评分状态', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: '刷新评分名单', exact: true }).click();
      await expect(filters).toHaveAttribute('open');
      await filters.locator(':scope > summary').click();
      await page.getByRole('button', { name: '打开评分', exact: true }).first().click();
      await expect(page.getByLabel('得分', { exact: true })).toBeVisible();
      await capture('grade', width);
      await page.getByRole('button', { name: '返回待评分列表', exact: true }).click();
      await expect(
        page.getByRole('button', { name: '打开评分', exact: true }).first(),
      ).toBeVisible();
      await expect(filters).not.toHaveAttribute('open');
      await page.getByRole('button', { name: '课程成绩簿', exact: true }).click();
      await expect(
        page.getByRole('heading', { name: '单项成绩与提交状态', exact: true }),
      ).toBeVisible();
      await capture('gradebook', width);
      await page.goto(course + '/agents' + query);
      const manual = page.getByRole('button', { name: '手工编辑讲义', exact: true });
      await expect(manual).toBeVisible();
      await manual.click();
      await expect(page.locator('.lesson-library')).toHaveAttribute('open');
      await page.evaluate(() => window.scrollTo(0, 0));
      await capture('preparation', width);
      await page.goto(course + '/classrooms' + query);
      await expect(page.getByRole('button', { name: '新建课堂', exact: true })).toBeVisible();
      const sizes = await page
        .locator('.classroom-tools > button')
        .evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().height));
      assert(sizes.every((h) => h >= 44));
      if (sizes.length > 1) assert(Math.max(...sizes) - Math.min(...sizes) <= 2);
      await page.getByRole('button', { name: '新建课堂', exact: true }).click();
      await expect(page.locator('.classroom-create')).toBeVisible();
      await capture('classroom', width);
      await page.getByRole('button', { name: '收起表单', exact: true }).click();
      for (const view of ['statistics', 'followups', 'cases', 'objectives']) {
        await page.goto(course + '/analytics' + query + '#' + view);
        await page.reload();
        await expect(page.locator('#analytics')).not.toHaveAttribute('aria-busy', 'true');
        await expect(page.locator('#analytics [role="alert"]')).toHaveCount(0);
        await capture(view, width);
      }
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
      );
    }
    await page.goto(course + '/grades' + query);
    await page.getByRole('button', { name: '打开评分', exact: true }).first().click();
    await page.getByLabel('满分', { exact: true }).fill('100');
    await page.getByLabel('得分', { exact: true }).fill('82');
    await page
      .getByLabel('评分反馈', { exact: true })
      .fill('比较过程清楚，请补上原始记录的时间范围。');
    await page.getByRole('button', { name: '保存评分草稿', exact: true }).click();
    await expect(page.getByRole('button', { name: '发布成绩', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '发布成绩', exact: true }).click();
    await page.getByRole('button', { name: '返回待评分列表', exact: true }).click();
    await page.reload();
    await expect(page.locator('.grading-rows > article')).toHaveCount(0);
    await page.getByRole('button', { name: '课程成绩簿', exact: true }).click();
    await expect(page.locator('#grading-list')).toContainText('82.00');
    await page.goto(course + '/grades' + query + '#gradebook-entry');
    await page.reload();
    await expect(
      page.getByRole('heading', { name: '单项成绩与提交状态', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: '返回全局成绩入口', exact: true })).toBeVisible();
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
  input.record(
    'Teacher chapter preparation/adoption/publication, review return, explicit grade publication and responsive workspaces PASS',
  );
}

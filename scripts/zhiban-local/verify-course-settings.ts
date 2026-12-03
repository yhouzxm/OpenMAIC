import assert from 'node:assert/strict';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import type { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';

export async function verifyCourseSettings({
  browser,
  actors,
  origin,
  tenant,
  trial,
}: Awaited<ReturnType<typeof prepareProductionTeaching>>) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    const [teacher] = actors;
    await page.goto(origin + '/zhiban');
    await page.getByLabel('账号', { exact: true }).fill(teacher.uid);
    await page.getByLabel('密码', { exact: true }).fill(teacher.password);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('link', { name: '试用课程：机电入门', exact: true }).click();
    await page.getByRole('link', { name: '课程设置', exact: true }).click();
    const root = page.locator('#course-administration');
    await expect(root.getByRole('heading', { name: '课程设置', exact: true })).toBeVisible();
    await expect(root.getByRole('heading', { name: '教学班配置', exact: true })).toBeVisible();
    await expect(root.getByText('开放', { exact: true })).toBeVisible();
    await expect(root.locator('input, textarea, select')).toHaveCount(0);
    const base = `/zhiban/teacher/courses/${trial.courseId}`;
    const query = `?space=${tenant}&offering=${trial.offeringId}`;
    for (const [label, section] of [
      ['编辑讲义与图片', 'resources'],
      ['教师 AI 备课', 'agents'],
      ['设置课程 AI 辅导', 'tutor'],
      ['查看任教名单', 'teachers'],
    ]) {
      await expect(root.getByRole('link', { name: label, exact: true })).toHaveAttribute(
        'href',
        base + '/' + section + query,
      );
    }
    await root.getByRole('button', { name: '刷新课程配置', exact: true }).click();
    await expect(root.getByRole('heading', { name: '课程信息', exact: true })).toBeVisible();
    const screenshots = process.env.ZHIBAN_SETTINGS_SCREENSHOTS;
    if (screenshots) await page.screenshot({ path: join(screenshots, 'course-settings.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (screenshots)
      await page.screenshot({
        path: join(screenshots, 'course-settings-mobile.png'),
        fullPage: true,
      });
    await root.getByRole('link', { name: '进入目录编排', exact: true }).click();
    await expect(page.getByRole('button', { name: '保存目录草稿', exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
}

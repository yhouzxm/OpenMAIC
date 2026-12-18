import assert from 'node:assert/strict';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import type { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';

export async function verifyCourseSettings({
  browser,
  actors,
  admin,
  http,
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
    const prompt = root.getByLabel('教师学习提示（师生可见）');
    const endpoint = '/api/zhiban/tutor/' + tenant + '/offerings/' + trial.offeringId;
    const current = async () =>
      ((await http(endpoint + '?mode=TEACHER', teacher)).json as { policy: { revision: string } })
        .policy.revision;
    await expect(prompt).toBeEnabled();
    const old = await current();
    const text = '先观察，再说明依据。';
    await prompt.fill(text);
    await root.getByRole('button', { name: '保存教学设置' }).click();
    await expect(root.getByText('教学设置已保存。')).toBeVisible();
    const policy = (revision: string) => ({
      type: 'SET_POLICY',
      mode: 'TEACHER',
      enabled: true,
      guidance: '另一个修改',
      revision,
    });
    assert.equal((await http(endpoint, teacher, policy(old))).status, 409);
    const saved = await current();
    assert.equal((await http(endpoint, actors[1], policy(saved))).status, 403);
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
    await expect(prompt).toHaveValue(text);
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
    const revision = (
      await admin.query(
        'SELECT revision::text FROM zhiban_academic.courses WHERE tenant_id=$1 AND id=$2',
        [tenant, trial.courseId],
      )
    ).rows[0].revision;
    assert.equal(
      (
        await http('/api/zhiban/management/' + tenant + '/commands', actors[4], {
          type: 'ASSIGN_COURSE_TEACHER',
          id: trial.courseId,
          revision,
          ownerMembershipId: null,
        })
      ).status,
      200,
    );
    assert.equal((await http(endpoint, teacher, policy(saved))).status, 403);
    assert.equal(await current(), saved);
    console.log(
      'PASS teacher guidance saved and reloaded; stale, student and assigned tutor writes denied',
    );
  } finally {
    await context.close();
  }
}

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
    page.setDefaultTimeout(9000);
    const [teacher, student] = actors;
    const fifth = process.env.ZHIBAN_TEACHER_PHASE_FIVE === '1';
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const capture = async (name: string) => {
      if (!fifth) return;
      const dir = process.env.ZHIBAN_TEACHER_AUDIT_SCREENSHOTS;
      await expect(page.locator('.role-sidebar,.course-inner-nav')).toHaveCount(1);
      for (const width of [1366, 375, 768, 320]) {
        await page.setViewportSize({ width, height: 812 });
        await page.mouse.move(0, 0);
        await page.evaluate(() => window.scrollTo(0, 0));
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        );
        if (overflow > 0) errors.push(name + ' ' + width + ' overflow ' + overflow);
        if (dir && [1366, 375].includes(width))
          await page.screenshot({
            path: join(dir, name + '-' + width + '.png'),
            fullPage: name !== 'detail',
            animations: 'disabled',
          });
      }
      console.log('LAYOUT', name);
      await page.setViewportSize({ width: 1366, height: 812 });
    };
    await page.goto(origin + '/zhiban');
    await page.getByLabel('账号', { exact: true }).fill(teacher.uid);
    await page.getByLabel('密码', { exact: true }).fill(teacher.password);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('link', { name: '试用课程：机电入门', exact: true }).click();
    const navigation = page.locator('.course-inner-nav');
    await navigation.getByText('人员与设置', { exact: true }).click();
    await navigation.locator('a[data-destination="settings"]').click();
    const root = page.locator('#course-administration');
    await expect(root.getByRole('heading', { name: '教学设置', exact: true })).toBeVisible();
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
    for (const section of ['resources', 'agents', 'tutor', 'teachers']) {
      await expect(page.locator('a[data-destination="' + section + '"]').first()).toHaveAttribute(
        'href',
        base + '/' + section + query,
      );
    }
    await root.getByRole('button', { name: '刷新课程配置', exact: true }).click();
    await expect(root.getByRole('heading', { name: '课程信息', exact: true })).toBeVisible();
    await expect(root.getByText('教学设置已刷新。')).toBeVisible();
    await expect(prompt).toHaveValue(text);
    await capture('settings');
    const screenshots = process.env.ZHIBAN_SETTINGS_SCREENSHOTS;
    if (screenshots) await page.screenshot({ path: join(screenshots, 'course-settings.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (screenshots)
      await page.screenshot({
        path: join(screenshots, 'course-settings-mobile.png'),
        fullPage: true,
      });
    await page.setViewportSize({ width: 1366, height: 812 });
    await root.getByRole('link', { name: '进入目录编排', exact: true }).click();
    await expect(page.getByRole('button', { name: '保存目录草稿', exact: true })).toBeVisible();
    if (fifth) {
      const open = async (part: string) => {
        await page.goto(origin + base + '/' + part + query);
      };
      await open('teachers');
      await expect(root.locator('.course-teacher-name').first()).toBeVisible();
      await expect(root.locator('.pagination-jump')).toHaveCount(0);
      await capture('staff');
      await root.getByLabel('搜索任教姓名').fill('周');
      await root.getByLabel('查询任教名单').click();
      await root.locator('.course-teacher-name').first().click();
      await expect(root.getByRole('dialog')).toContainText('责任教师');
      await capture('detail');
      await page.keyboard.press('Escape');
      await open('students');
      const roster = page.locator('.course-student-list');
      await expect(roster.getByText('陈同学')).toBeVisible();
      await expect(roster).not.toContainText(student.member);
      await capture('roster');
      await page.setViewportSize({ width: 375, height: 812 });
      await roster.getByText('核对身份').click();
      await expect(roster.getByText('成员尾号', { exact: false })).toBeVisible();
      const filter = roster.getByPlaceholder('学生姓名');
      await filter.fill('无此姓名');
      await filter.press('Enter');
      await expect(roster.locator('.course-roster-empty')).toBeVisible();
      await filter.fill('陈');
      await filter.press('Enter');
      await expect(roster.locator('tbody tr')).toHaveCount(1);
      await roster.locator('nav select').selectOption('10');
      await expect(roster.locator('nav select')).toHaveValue('10');
      const file = page.waitForEvent('download');
      await roster.getByText('导出当前页').click();
      const csv = await readFile(await (await file).path(), 'utf8');
      assert(
        csv.includes('陈同学') && !csv.includes(student.member) && csv.split('\r\n').length === 2,
      );
      await roster.locator('.people-link').click();
      await expect(page).toHaveURL(/learning-profile.*#student-/);
      await expect(page.locator('body')).toContainText('陈同学');
      await open('attainment');
      const cert = page.locator('#attainment');
      await expect(cert.getByText('陈同学')).toBeVisible();
      await capture('cert');
      await cert.getByText('陈同学').click();
      await expect(cert.locator('#total-preview')).toContainText('尚无已发布总评');
      const totals =
        '/api/zhiban/assessment/' + tenant + '/offerings/' + trial.offeringId + '/finalgrades';
      const tasks = (await http('/api/zhiban/workspace/' + tenant + '/tasks', student)).json as {
        rows: Array<{ id: string; version: number; feedback: boolean }>;
      };
      const graded = tasks.rows.find((a) => a.feedback)!;
      assert(graded);
      const send = async (data: object) => {
        const result = await http(totals, teacher, data);
        assert.equal(result.status, 200, JSON.stringify(result.json));
        return result.json as { revision: string };
      };
      const weights = await send({
        type: 'SAVE_WEIGHTS',
        revision: '1',
        items: [{ activityId: graded.id, version: graded.version, weightBps: 10000 }],
      });
      await send({ type: 'PUBLISH_WEIGHTS', revision: weights.revision });
      const total = (await http(totals + '?member=' + student.member, teacher)).json as {
        preview: { sourceDigest: string };
      };
      await send({
        type: 'PUBLISH_TOTAL',
        memberId: student.member,
        sourceDigest: total.preview.sourceDigest,
        previousId: null,
        reason: '隔离教学班验收总评',
      });
      await cert.locator('.cert-work summary').click();
      await cert.getByLabel('签发开关').selectOption('true');
      await cert.getByLabel('证书名称').fill('机电入门 · 校内学习证明');
      await capture('rule');
      await cert.getByText('保存证书规则').click();
      await expect(cert.locator('.cert-work summary')).toContainText('已启用');
      await cert.getByText('陈同学').click();
      await cert.getByRole('button', { name: '签发校内证书', exact: true }).click();
      await expect(cert.locator('.cert-state')).toHaveText('有效');
      await capture('issued');
      const grades = await admin.query(
        'SELECT submission_id, revision::text FROM zhiban_assessment.grades WHERE tenant_id=$1',
        [tenant],
      );
      assert.equal(grades.rows.length, 1);
      const correction = await http(
        '/api/zhiban/assessment/' + tenant + '/offerings/' + trial.offeringId,
        teacher,
        {
          type: 'CORRECT_GRADE',
          submissionId: grades.rows[0].submission_id,
          revision: grades.rows[0].revision,
          score: '90',
          maxScore: '100',
          feedback: '复核通过，步骤完整。',
          reason: '隔离验收核对原始记录。',
        },
      );
      assert.equal(correction.status, 200, JSON.stringify(correction.json));
      await page.reload();
      await expect(cert.locator('.cert-state')).toHaveText('依据需复核');
      await capture('changed');
      await page.setViewportSize({ width: 375, height: 812 });
      await cert.getByText('撤销此证书').click();
      await cert.getByLabel('撤销原因').fill('隔离教学班演练结束');
      page.once('dialog', (dialog) => dialog.accept());
      await cert.getByRole('button', { name: '撤销记录' }).click();
      await expect(cert.locator('.cert-state')).toHaveText('已撤销');
      await capture('revoked');
      await page.goto(origin + '/zhiban/teacher/profile?tenant=' + tenant);
      const profile = page.locator('#profile-root');
      await expect(profile.locator('.profile-person')).toBeVisible();
      await capture('profile');
      await page.setViewportSize({ width: 375, height: 812 });
      const bio = profile.locator('.profile-fields textarea');
      await bio.fill('课程辅导与学习支持');
      await profile.getByText('更换头像').click();
      await profile
        .locator('input[type=file]')
        .setInputFiles({ name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.alloc(12289) });
      await expect(profile).toContainText('12 KiB以内');
      await expect(bio).toHaveValue('课程辅导与学习支持');
      await profile.getByText('保存个人资料').click();
      await expect(profile).toContainText('已保存。');
      await page.reload();
      await expect(bio).toHaveValue('课程辅导与学习支持');
      await profile.locator('.profile-security summary').click();
      await expect(profile.locator('.profile-security input').first()).toBeVisible();
      await capture('security');
      const safety = profile.locator('.profile-security');
      let passwordWrites = 0;
      page.on('request', (req) => {
        if (req.method() === 'POST' && req.url().endsWith('/identity/password')) passwordWrites++;
      });
      await safety.getByLabel('当前密码').fill('cancel-only');
      await safety.getByLabel('新密码（至少 8 个字符）').fill('cancel-only-2');
      await safety.getByLabel('再次输入新密码').fill('cancel-only-2');
      let cancelled = false;
      page.once('dialog', async (dialog) => {
        cancelled = true;
        await dialog.dismiss();
      });
      await safety.getByText('修改密码并重新登录').click();
      assert(cancelled);
      assert.equal(passwordWrites, 0);
    }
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
    if (fifth) {
      await page.goto(origin + base + '/settings' + query);
      await expect(root.getByText('只读', { exact: false })).toBeVisible();
      await expect(root.locator('form')).toHaveCount(0);
      await capture('readonly');
      assert.deepEqual(errors, []);
    }
    console.log(
      'PASS teacher guidance saved and reloaded; stale, student and assigned tutor writes denied',
    );
  } catch (error) {
    const dir = process.env.ZHIBAN_TEACHER_AUDIT_SCREENSHOTS;
    if (dir)
      await context.pages()[0]?.screenshot({ path: join(dir, 'fifth-error.png'), fullPage: true });
    throw error;
  } finally {
    await context.close();
  }
}

import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import type { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';

export async function verifyTeacherInterfaces({
  browser,
  origin,
  tenant,
  trial,
  actors,
  http,
}: Awaited<ReturnType<typeof prepareProductionTeaching>>) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const evidence = process.env.ZHIBAN_TEACHER_AUDIT_SCREENSHOTS;
  try {
    if (evidence) await mkdir(evidence, { recursive: true });
    const page = await context.newPage();
    const [teacher] = actors;
    await page.goto(origin + '/zhiban');
    await page.getByRole('textbox', { name: '账号', exact: true }).fill(teacher.uid);
    await page.getByLabel('密码', { exact: true }).fill(teacher.password);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    const catalog = page.getByRole('link', { name: '试用课程：机电入门', exact: true });
    await expect(catalog).toBeVisible();
    const errors: string[] = [];
    const layoutIssues: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    async function inspect(label: string) {
      for (const width of [1440, 768, 390, 320]) {
        await page.setViewportSize({ width, height: 900 });
        const layout = await page.evaluate(() => ({
          available: document.documentElement.clientWidth,
          used: document.documentElement.scrollWidth,
        }));
        if (layout.used > layout.available)
          layoutIssues.push(`${label} overflows at ${width}px: ${JSON.stringify(layout)}`);
        if (evidence && [1440, 390].includes(width)) {
          await page.screenshot({
            path: join(evidence, `${label}-${width}.png`),
            animations: 'disabled',
          });
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      console.log('TEACHER_LAYOUT ' + label);
    }
    await inspect('我的课程');

    const spaceSearch = '?space=' + tenant;
    await page.goto(origin + '/zhiban/profile?tenant=' + tenant);
    await expect(page.getByRole('heading', { name: '基本信息', exact: true })).toBeVisible();
    await inspect('个人设置');
    for (const [path, title] of [
      ['/zhiban/teacher/grades', '学生成绩'],
      ['/zhiban/teacher/profiles', '学习分析'],
      ['/zhiban/teacher/agents', 'AI 备课'],
      ['/zhiban/teacher/risks', '风险预警'],
    ]) {
      await page.goto(origin + path + spaceSearch);
      const filters = page.locator('.teacher-course-picker');
      await expect(filters).toBeVisible();
      const geometry = await filters.locator('input,select,button').evaluateAll((controls) =>
        controls.map((control) => {
          const { height, bottom } = control.getBoundingClientRect();
          return { height, bottom };
        }),
      );
      assert.equal(geometry.length, 3);
      if (
        !geometry.every(
          ({ height, bottom }) => height >= 44 && Math.abs(bottom - geometry[0].bottom) < 1,
        )
      )
        layoutIssues.push(`${title} toolbar: ${JSON.stringify(geometry)}`);
      await inspect(title);
    }

    const base = '/zhiban/teacher/courses/' + trial.courseId;
    const search = spaceSearch + '&offering=' + trial.offeringId;
    await page.goto(origin + base + search);
    const navigation = page.getByRole('navigation', { name: '课程内导航', exact: true });
    await expect(navigation).toBeVisible();
    const links = await navigation.locator('a[href]').evaluateAll((anchors) =>
      anchors.map((anchor) => ({
        href: (anchor as HTMLAnchorElement).href,
        label: anchor.textContent?.trim() || '',
      })),
    );
    assert(links.length >= 20, 'Expected responsibility teacher course navigation');
    for (const { href, label } of links) {
      const response = await page.goto(href);
      assert(response?.ok(), label);
      await expect(
        page.locator(':is(main, [role="main"], .course-panel) :is(h1, h2):visible').first(),
        label,
      ).toBeVisible();
      await expect(
        page.getByText(/登录已失效|请返回工作台登录|课程不可访问|此教学班已不可访问/),
      ).toHaveCount(0);
      if (label === '教案与实验') {
        await expect(page.getByRole('button', { name: '重试同一操作', exact: true })).toHaveCount(
          0,
        );
        await expect(
          page.getByRole('button', { name: '刷新课堂与教案', exact: true }),
        ).toBeVisible();
      }
      if (label === 'PBL 项目') {
        await expect(page.getByRole('button', { name: '重试同一操作', exact: true })).toHaveCount(
          0,
        );
        await expect(page.getByRole('button', { name: '刷新当前页', exact: true })).toBeVisible();
      }
      if (label === '六维证据与 EMA') {
        await expect(page.getByRole('heading', { name: '选择学生', exact: true })).toBeVisible();
        await expect(page.getByRole('searchbox', { name: '搜索学生', exact: true })).toBeVisible();
      }
      await inspect(label);
      if (new URL(href).pathname.endsWith('/agents'))
        await expect(
          page.getByRole('main').getByRole('heading', { name: 'AI 备课', exact: true }),
        ).toBeVisible();
      if (new URL(href).pathname.endsWith('/analytics')) {
        const views = page.getByRole('navigation', { name: '学习分析视图', exact: true });
        for (const view of ['课程活动', '学习目标复盘', '待跟进名单', '跟进记录与结案']) {
          const control = views.getByRole('button', { name: view, exact: true });
          await control.click();
          await expect(control).toHaveAttribute('aria-current', 'true');
          await expect(page.getByRole('heading', { name: new RegExp(view) }).first()).toBeVisible();
          await inspect('学习分析 · ' + view);
        }
      }
      if (new URL(href).pathname.endsWith('/grades')) {
        await page.getByRole('button', { name: '待评分列表', exact: true }).click();
        await expect(page.getByRole('button', { name: '查询评分', exact: true })).toBeEnabled();
        await inspect('学生成绩 · 待评分列表');
        await page.getByRole('button', { name: '课程总评', exact: true }).click();
        await expect(page.getByRole('heading', { name: '课程总评与成绩申诉' })).toBeVisible();
        await inspect('学生成绩 · 课程总评');
      }
    }

    const discussions = `/api/zhiban/learning/${tenant}/offerings/${trial.offeringId}/discussions`;
    await page.goto(origin + base + '/discussions' + search);
    const makeTopic = page.getByRole('button', { name: '新建讨论主题', exact: true });
    await expect(makeTopic).toHaveAttribute('aria-expanded', 'false');
    await page.setViewportSize({ width: 390, height: 844 });
    await makeTopic.click();
    const title = page.getByRole('textbox', { name: '主题标题', exact: true });
    await expect(title).toBeFocused();
    await title.fill('下班前如何把巡检结果交代清楚？');
    await page.getByRole('button', { name: '收起表单', exact: true }).click();
    await expect(makeTopic).toBeFocused();
    await makeTopic.click();
    await expect(title).toHaveValue('下班前如何把巡检结果交代清楚？');
    await page.getByRole('button', { name: '保存主题草稿', exact: true }).click();
    await expect(page.getByRole('button', { name: '开放讨论', exact: true })).toBeEnabled();
    const result = await http(discussions, teacher);
    assert.equal(result.status, 200);
    assert.equal((result.json as { rows: { state: string }[] }).rows[0].state, 'DRAFT');
    assert.deepEqual(layoutIssues, []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

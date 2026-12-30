// Disposable production-install fixture only. No remote credentials or model calls.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import type { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';

export async function verifyR7Surfaces(
  { browser, origin, actors }: Awaited<ReturnType<typeof prepareProductionTeaching>>,
  platform?: { uid: string; password: string },
) {
  const directory = process.env.ZHIBAN_R7_SCREENSHOTS;
  if (directory) await mkdir(directory, { recursive: true, mode: 0o700 });
  for (const [name, actor] of [
    ['student', actors[1]],
    ['teacher', actors[0]],
    ['admin', actors[4]],
    ['platform', platform],
  ] as const) {
    assert(actor, 'isolated account required');
    const context = await browser.newContext();
    try {
      const p = await context.newPage();
      const errors: string[] = [];
      p.on('pageerror', (e) => errors.push(e.message));
      p.on('response', (r) => {
        if (r.url().endsWith('jiangnan.svg') && !r.ok()) errors.push('art ' + r.status());
      });
      p.setDefaultTimeout(10000);
      async function inspect(scene: string) {
        await p.evaluate(() => document.fonts.ready.then(() => true));
        for (const [width, height] of [
          [1920, 1080],
          [1366, 768],
          [768, 1024],
          [375, 812],
          [1440, 900],
        ] as const) {
          await p.setViewportSize({ width, height });
          if (scene.endsWith('-list'))
            await p
              .locator('.hub-controls')
              .evaluate((el) => el.scrollIntoView({ block: 'start' }));
          else await p.evaluate(() => window.scrollTo(0, 0));
          if (directory && [375, 1440].includes(width))
            await p.screenshot({
              path: join(directory, scene + '-' + width + '.png'),
              animations: 'disabled',
            });
          if (scene === 'student' || scene === 'teacher') {
            const layout = await p
              .locator('.desk-grid')
              .evaluate((el) =>
                Array.from(el.children, (c) => c.getBoundingClientRect()).map((r) => [r.x, r.y]),
              );
            if (width >= 1366)
              assert(layout[1][0] > layout[0][0] && Math.abs(layout[1][1] - layout[0][1]) < 2);
            if (width === 375) assert(layout[1][1] > layout[0][1]);
          }
          if (width === 375 && scene === 'student') {
            const first = await p.locator('.hub-resume').boundingBox();
            assert(first && first.y + first.height < 650);
          }
          if (width === 375 && scene === 'courses') {
            const box = await p.locator('.course-list-card h3').first().boundingBox();
            assert(box && box.y < 650, 'settled first mobile course at ' + box?.y);
          }
          if (scene === 'admin' || scene === 'classes') {
            const brand = p.locator('.topbar .brand');
            await expect(brand).toBeVisible();
            const size = await brand.evaluate((el) => [el.clientWidth, el.scrollWidth]);
            assert(
              size[1] <= size[0] + 1,
              'admin brand clipped at ' + width + 'px: ' + size.join('/'),
            );
          }
          if (scene === 'teachers' || scene === 'learners') {
            const overflow = await p
              .locator('.course-roster-scroll')
              .evaluate((el) => el.scrollWidth - el.clientWidth);
            assert(overflow <= 1, scene + ' roster scrolls horizontally at ' + width);
          }
          const used = await p.evaluate(() => document.documentElement.scrollWidth);
          assert(used <= width + 1, scene + ' ' + width + ' used ' + used);
        }
        console.log('R7_LAYOUT ' + scene);
      }
      await p.goto(origin + '/zhiban');
      await p.locator('#userId').waitFor();
      if (name === 'student') {
        await p.evaluate(async () => {
          const art = new Image();
          art.src = '/zhiban/jiangnan.svg';
          await art.decode();
        });
        await inspect('login');
      }
      await p.locator('#userId').fill(actor.uid);
      await p.locator('#password').fill(actor.password);
      await p.keyboard.press('Enter');
      if (name === 'platform') {
        await p.waitForURL((url) => url.pathname === '/zhiban/platform');
        await p.goto(origin + '/zhiban/platform#organizations');
        await p.getByRole('heading', { name: '机构管理', exact: true }).waitFor();
        await inspect('platform');
        await p.getByRole('link', { name: '用户管理', exact: true }).click();
        await p.getByLabel('机构', { exact: true }).waitFor();
        await inspect('permissions');
      } else if (name === 'admin') {
        await expect(p.getByRole('heading', { name: '教学班管理', exact: true })).toBeVisible();

        await p.locator('.admin-catalog-results .zb-empty').waitFor();
        await inspect('admin');
        await p
          .locator('.catalog-query')
          .getByRole('button', { name: '搜索', exact: true })
          .click();
        await p.locator('.offering-management-table tbody tr').first().waitFor();
        await inspect('classes');
      } else {
        const hub = p.locator('.zb-task-hub');
        await hub.locator('.hub-shortcuts').waitFor({ timeout: 20000 });
        const menu = p.locator('.topbar .nav-toggle[aria-controls="workspace-navigation"]');
        await p.setViewportSize({ width: 375, height: 812 });
        for (let turn = 0; turn < 3; turn++) {
          // Let the previous mount's serialized identity and course reads finish first.
          await p.waitForLoadState('networkidle', { timeout: 30000 });
          console.log('R7_NAV', name, turn);
          await expect(menu).toHaveCount(1);
          const previous = await menu.elementHandle();
          assert(previous);
          const loadingColor = await p.evaluate(async () => {
            window.dispatchEvent(new PopStateEvent('popstate'));
            await Promise.resolve();
            return getComputedStyle(document.querySelector('.topbar')!).backgroundColor;
          });
          assert.equal(loadingColor, 'rgb(255, 255, 255)');
          await expect.poll(() => previous.evaluate((el) => el.isConnected)).toBe(false);
          await previous.dispose();
          await expect(p.locator('#workspace-navigation')).toHaveCount(1, { timeout: 15000 });
          await expect(hub.locator('.desk-grid')).toBeVisible({ timeout: 15000 });
        }
        await expect(menu).toHaveCount(1);
        await menu.click();
        await expect(p.locator('#workspace-navigation .role-nav')).toBeVisible();
        await menu.click();
        await expect(p.locator('#workspace-navigation .role-nav')).toBeHidden();
        await p.setViewportSize({ width: 1440, height: 900 });
        if (name === 'teacher') {
          await expect(hub.locator('.hub-preparation a')).toBeVisible();
          const edit = await hub.locator('.hub-preparation a').getAttribute('href');
          const first = await hub
            .locator('.teacher-item a[href*="/courses/"]')
            .first()
            .getAttribute('href');
          assert(first && edit);
          assert.equal(new URL(edit, p.url()).href, new URL(first, p.url()).href + '#edit-outline');
        } else await expect(hub.locator('.hub-preparation')).toHaveCount(0);
        await inspect(name);
        if (name === 'student') {
          await hub.locator('.desk-tabs').getByText('已提交').click();
          await expect(hub.locator('.desk-rows a').first()).toBeVisible();
          await hub.locator('.desk-tabs').getByText('待完成').click();
          await expect(hub.locator('.desk-rows a').first()).toBeVisible();
          await expect(hub.locator('.hub-day')).toHaveCount(7);
          await hub.locator('.hub-day[aria-current]').click();
          await expect(hub.getByLabel('任务范围')).toHaveValue(/^day-/);
          await hub.locator('.hub-shortcuts').getByText('教师反馈', { exact: true }).click();
          await expect(hub.getByLabel('任务范围')).toHaveValue('feedback');
          await expect(hub.locator('.hub-row')).toHaveCount(1);
        } else {
          await hub.locator('.hub-shortcuts').getByText('逐份批改', { exact: true }).click();
          await expect(hub.getByLabel('任务范围')).toHaveValue('reviews');
          await hub.getByRole('link', { name: '打开评分' }).first().waitFor();
        }
        await inspect(name + '-list');
        if (name === 'teacher') {
          await hub.getByRole('link', { name: '打开评分' }).first().click();
          await expect(p.getByLabel('得分', { exact: true })).toBeVisible();
          await p.getByRole('link', { name: '返回跨班待办' }).click();
          await expect(hub.getByRole('heading', { name: '教学工作台', exact: true })).toBeVisible();
          await expect(hub.getByLabel('任务范围')).toHaveValue('reviews');
          await expect(hub.getByRole('link', { name: '打开评分' }).first()).toBeVisible();
        }
        await p
          .locator('.role-nav')
          .getByRole('link', { name: name === 'student' ? '学习计划' : '待批作业', exact: true })
          .click();
        await expect(hub.getByLabel('任务范围')).toHaveValue(
          name === 'student' ? 'week' : 'reviews',
        );
        await expect(hub.locator('.hub-panel')).toBeVisible();
        await inspect(name === 'student' ? 'week' : 'reviews');
        if (name === 'teacher') {
          await hub.getByRole('link', { name: '打开评分' }).first().click();
          await expect(p.getByLabel('得分', { exact: true })).toBeVisible();
          await p.getByRole('link', { name: '返回跨班待办' }).click();
          await expect(hub.getByRole('heading', { name: '待批作业', exact: true })).toBeVisible();
          await expect(hub.getByLabel('任务范围')).toHaveValue('reviews');
          await expect(hub.getByRole('link', { name: '打开评分' }).first()).toBeVisible();
        }
        if (name === 'student') {
          await p.locator('.role-nav').getByRole('link', { name: '教师反馈', exact: true }).click();
          await expect(hub.getByLabel('任务范围')).toHaveValue('feedback');
          await inspect('feedback');
        }
        await p.locator('.role-nav').getByRole('link', { name: '我的课程', exact: true }).click();
        await expect(p.locator('.course-list-card').first()).toBeVisible();
        await expect(hub).toHaveCount(0);
        if (name === 'student') await inspect('courses');
        if (name === 'teacher') {
          await p
            .locator('.role-nav')
            .getByRole('link', { name: '教学工作台', exact: true })
            .click();
          await hub.locator('.hub-preparation a').click();
          await expect(p.locator('.is-editing').first()).toBeVisible();
          await inspect('editor');
          const nav = p.getByRole('navigation', { name: '课程内导航', exact: true });
          const destinations = await nav
            .locator('a[href]')
            .evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).href));
          for (const path of ['teachers', 'students']) {
            const url = destinations.find((href) => new URL(href).pathname.endsWith('/' + path));
            assert(url);
            await p.goto(url);
            await p.locator('.course-roster-scroll tbody tr').first().waitFor();
            await inspect(path === 'teachers' ? 'teachers' : 'learners');
            if (path === 'teachers') {
              await p.locator('.course-teacher-name').first().click();
              const detail = p.getByRole('dialog', { name: '成员详情', exact: true });
              await expect(detail).toBeVisible();
              await inspect('member');
              await p.keyboard.press('Escape');
              await expect(detail).toBeHidden();
            }
          }
        }
      }
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }
}

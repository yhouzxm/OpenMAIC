/** Explicit local file; only the owned disposable installation is written. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import JSZip from 'jszip';
import { expect } from '@playwright/test';
import type { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';

export async function verifyRealPptxReader({
  browser,
  actors,
  origin,
  tenant,
  trial,
  http,
}: Awaited<ReturnType<typeof prepareProductionTeaching>>) {
  const file = process.env.ZHIBAN_READER_PPTX;
  assert(file, 'Explicit local PPTX path required');
  const zip = await JSZip.loadAsync(await readFile(file));
  const count = Object.keys(zip.files).filter((name) =>
    /^ppt\/slides\/slide\d+\.xml$/.test(name),
  ).length;
  assert(count > 0 && count <= 80);
  const title = basename(file).replace(/\.pptx$/i, '');
  const [teacher, student] = actors;
  const author = `/api/zhiban/authoring/${tenant}/offerings/${trial.offeringId}`;
  const content = `/api/zhiban/content/${tenant}/offerings/${trial.offeringId}`;
  const outline = `/api/zhiban/learning/${tenant}/offerings/${trial.offeringId}/outline`;
  const ok = async (path: string, body?: object) => {
    const r = await http(path, teacher, body);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json as {
      id: string;
      revision: string;
      sourceDigest: string;
      resources: { id: string; revision: string }[];
    };
  };
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const login = async (actor: typeof teacher) => {
    await context.clearCookies();
    await page.goto(origin + '/zhiban');
    await page.getByLabel('账号', { exact: true }).fill(actor.uid);
    await page.getByLabel('密码', { exact: true }).fill(actor.password);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('link', { name: '试用课程：机电入门', exact: true }).click();
    await expect(page.getByRole('heading', { name: '课程结构', exact: true })).toBeVisible();
  };
  const capture = async (name: string) => {
    if (process.env.ZHIBAN_READER_SCREENSHOTS)
      await page.screenshot({ path: join(process.env.ZHIBAN_READER_SCREENSHOTS, name + '.png') });
  };
  try {
    await login(teacher);
    await page.goto(
      origin + `/zhiban/native-archive?tenant=${tenant}&offering=${trial.offeringId}`,
    );
    await page.getByLabel('选择课件归档').setInputFiles(file);
    await page.getByRole('button', { name: '核对归档', exact: true }).click();
    const restore = page.getByRole('button', { name: '恢复为新编辑副本', exact: true });
    await expect(restore).toBeEnabled();
    await restore.click();
    const edit = page.getByRole('link', { name: '打开恢复课件 → 核对／采用／发布', exact: true });
    await expect(edit).toBeVisible({ timeout: 180000 });
    const stageId = new URL((await edit.getAttribute('href'))!, origin).searchParams.get('course');
    assert(stageId);
    const preview = await ok(author + '/snapshot', { type: 'PREVIEW', stageId });
    const adopted = await ok(author + '/snapshot', {
      type: 'ADOPT',
      stageId,
      sourceDigest: preview.sourceDigest,
    });
    const row = (await ok(content)).resources.find((r) => r.id === adopted.id)!;
    await ok(content, { type: 'PUBLISH_CONTENT', id: adopted.id, revision: row.revision });
    const saved = await ok(outline, {
      type: 'SAVE_OUTLINE',
      revision: (await ok(outline)).revision,
      chapters: [
        {
          id: randomUUID(),
          title: '真实课件显示核对',
          units: [{ id: randomUUID(), kind: 'LECTURE', title, target: adopted.id }],
        },
      ],
    });
    await ok(outline, { type: 'PUBLISH_OUTLINE', revision: saved.revision });
    for (const [actor, role] of [
      [teacher, 'teacher'],
      [student, 'student'],
    ] as const) {
      await login(actor);
      if (role === 'teacher') {
        await page.locator('.course-view-options > summary').click();
        await page.getByRole('button', { name: '学生视角预览', exact: true }).click();
      }
      if ((await page.locator('details.outline-chapter').first().getAttribute('open')) === null)
        await page.locator('summary.outline-chapter-title').first().click();
      await page.getByRole('button', { name: title, exact: true }).click();
      const reader = page.getByRole('region', { name: '知识点阅读' });
      const player = page.frameLocator('iframe.outline-native-player');
      await expect(player.getByTestId('counter')).toHaveText(`1 / ${count}`);
      await player.getByTestId('start-overlay').click({ position: { x: 8, y: 8 } });
      for (let i = 1; i <= count; i++) {
        await expect(player.getByTestId('counter')).toHaveText(`${i} / ${count}`);
        await expect(player.getByTestId('scene')).toBeVisible();
        await expect
          .poll(() =>
            player
              .locator('img')
              .evaluateAll(
                (images) =>
                  images.length > 0 &&
                  images.every(
                    (image) =>
                      (image as HTMLImageElement).complete &&
                      (image as HTMLImageElement).naturalWidth > 0,
                  ),
              ),
          )
          .toBe(true);
        if (role === 'teacher') await capture(`real-pptx-slide-${i}`);
        if (i < count) await player.getByTestId('next').click();
      }
      await page.reload();
      if ((await page.locator('details.outline-chapter').first().getAttribute('open')) === null)
        await page.locator('summary.outline-chapter-title').first().click();
      await page.getByRole('button', { name: title, exact: true }).click();
      await expect(player.getByTestId('counter')).toHaveText(`1 / ${count}`);
      await player.getByTestId('start-overlay').click({ position: { x: 8, y: 8 } });
      await page.setViewportSize({ width: 390, height: 844 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert(
        await page
          .locator('iframe.outline-native-player')
          .evaluate((frame) => frame.getBoundingClientRect().height < 400),
      );
      assert(
        await player.locator('footer').evaluate((footer) => {
          const previous = footer
            .querySelector('[data-testid="previous"]')!
            .getBoundingClientRect();
          const counter = footer.querySelector('[data-testid="counter"]')!.getBoundingClientRect();
          const next = footer.querySelector('[data-testid="next"]')!.getBoundingClientRect();
          return (
            previous.right <= counter.left && counter.right <= next.left && next.right <= innerWidth
          );
        }),
      );
      await capture(`real-pptx-${role}-mobile`);
      await reader.getByRole('button', { name: '返回课程', exact: true }).click();
      await expect(reader).toHaveCount(0);
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    assert.deepEqual(errors, []);
    console.log(
      `REAL_PPTX ${count} pages: scanned/imported, published, every image loaded, refresh and teacher/student reader PASS`,
    );
  } finally {
    await context.close();
  }
}

/** LOCAL only: existing providers remain unconfigured; no billed model calls. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { expect } from '@playwright/test';
import { makeDocument, makeSlideScene } from '../../tests/agent-runtime/_stage-fixtures';
import { verifyFlow } from './verify-flow';
import type { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';
export async function verifyPreparationClassroom(
  input: Awaited<ReturnType<typeof prepareProductionTeaching>>,
) {
  const directory =
    process.env.ZHIBAN_PREPARATION_SCREENSHOTS ?? '/tmp/zhiban-preparation-classroom';
  await mkdir(directory, { recursive: true });
  const { browser, origin, tenant, trial, actors, http } = input;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(origin + '/zhiban');
    await page.getByLabel('账号', { exact: true }).fill(actors[0].uid);
    await page.getByLabel('密码', { exact: true }).fill(actors[0].password);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('link', { name: '试用课程：机电入门', exact: true }).waitFor();
    await page.goto(
      `${origin}/zhiban/teacher/courses/${trial.courseId}/agents?space=${tenant}&offering=${trial.offeringId}`,
    );
    await expect(page.locator('.lesson-model-note')).not.toBeEmpty();
    await page.getByRole('button', { name: '新建备课任务', exact: true }).click();
    await expect(page.getByLabel('备课要求', { exact: true })).toBeVisible();
    await expect(page.locator('.lesson-destination')).toContainText('保存到课程资源');
    const capability = await http(
      `/api/zhiban/content/${tenant}/offerings/${trial.offeringId}/ai`,
      actors[0],
    );
    assert.equal(
      capability.status,
      200,
      `Preparation capability: ${JSON.stringify(capability.json)}`,
    );
    assert.equal((capability.json as { capability: { ready: boolean } }).capability.ready, false);
    await page.getByLabel('备课要求', { exact: true }).fill('比较两次巡检数据，生成交接学习任务。');
    // No provider configured: check the UI explains unavailability without clearing input.
    const generate = page.getByRole('button', { name: '生成讲义草稿', exact: true });
    if (await generate.isEnabled()) await generate.click();
    await expect(page.getByLabel('备课要求', { exact: true })).toHaveValue(
      '比较两次巡检数据，生成交接学习任务。',
    );
    await page.screenshot({ path: directory + '/preparation-desktop.png' });
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: directory + '/preparation-mobile.png', fullPage: true });
    await expect(page.getByRole('link', { name: /打开原生备课工作台/ })).toBeVisible();
    await expect(
      page.getByText('AI 生成暂不可用，可继续手工编辑。', { exact: true }),
    ).toBeVisible();
    // Manually authored fixture, never a claimed model-generated result.
    const base = `/api/zhiban/authoring/${tenant}/offerings/${trial.offeringId}`;
    const nativeCapabilities = base + '/native/api/generate-classroom/capabilities';
    const discovery = await http(nativeCapabilities, actors[0]);
    assert.equal(discovery.status, 200);
    assert('capabilities' in (discovery.json as Record<string, unknown>));
    assert.equal((await http(nativeCapabilities, actors[1])).status, 403);
    assert.equal((await http(nativeCapabilities, actors[3])).status, 403);
    const created = await http(base + '/native/api/stages', actors[0], { name: '本地教学课件' });
    assert(created.status >= 200 && created.status < 300);
    const stage = (created.json as { stage: { id: string } }).stage.id;
    const doc = makeDocument(stage, '本地教学课件', [
      makeSlideScene('teaching-slide', stage, 0, '交接学习任务'),
    ]);
    // The generic installation helper supports GET/POST; the native editor uses PUT.
    // Use this logged-in disposable browser context with the dedicated test CA.
    const csrfResponse = await context.request.get(origin + '/api/zhiban/identity/csrf', {
      ignoreHTTPSErrors: true,
      headers: { 'x-zhiban-request': 'identity-v1' },
    });
    assert.equal(csrfResponse.status(), 200);
    const csrf = (await csrfResponse.json()) as { csrfToken: string };
    const stored = await context.request.put(origin + base + '/native/api/stages/' + stage, {
      ignoreHTTPSErrors: true,
      data: doc,
      headers: { origin, 'x-zhiban-request': 'identity-v1', 'x-zhiban-csrf': csrf.csrfToken },
    });
    assert(stored.ok(), `Native document save returned ${stored.status()}`);
    await page.goto(
      `${origin}/zhiban/native-workbench?tenant=${tenant}&offering=${trial.offeringId}&course=${stage}`,
    );
    await page.getByRole('button', { name: '核对完整课件', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: '已核对' })).toBeVisible();
    await page.screenshot({ path: directory + '/native-adoption-mobile.png', fullPage: true });
    await page.getByRole('button', { name: '采用为课程草稿', exact: true }).click();
    const review = page.getByRole('link', { name: '审核并发布草稿 →', exact: true });
    await expect(review).toBeVisible();
    await review.click();
    await expect(
      page.getByRole('heading', { name: '完整原生课件审核与发布', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: '发布当前课程草稿', exact: true }).click();
    await expect(page.getByRole('link', { name: '打开固定发布版本 →', exact: true })).toBeVisible();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: directory + '/native-review-mobile.png', fullPage: true });
  } finally {
    await context.close();
  }
  await verifyFlow({ ...input, artifactDirectory: directory, verifyLegacyCatalog: false });
}

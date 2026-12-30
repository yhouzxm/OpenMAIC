/** Disposable teaching class. An explicit model file runs the provider; keyless mode uses a declared completed-result fixture. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { v7 } from 'uuid';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import type { Pool } from 'pg';
import type { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';
import { createOwnerBoundDocumentStore } from '@/lib/persistence/owner-bound-document-store';
import { validateAppScene, validateAppStage } from '@/lib/document-store/validators';
import { document, emptyDraft, hash } from '@/lib/zhiban/infrastructure/content/model';
import { generateRunId } from '@/lib/server/generation/run/store';
import { generationRunConfig } from '@/lib/server/generation/run/config';
import { STEP_DEADLINES_MS } from '@/lib/server/generation/run/deadline';
import { FIRST_SCENE_MAX_RETRIES } from '@/lib/server/generation/run/retry';

export async function verifyChapterPreparation(
  input: Awaited<ReturnType<typeof prepareProductionTeaching>>,
  fixturePool?: Pool,
) {
  const { tenant, trial, http, browser, origin, actors } = input;
  const [teacher, student] = actors;
  const scope = tenant + '/offerings/' + trial.offeringId;
  const outline = '/api/zhiban/learning/' + scope + '/outline',
    content = '/api/zhiban/content/' + scope,
    ai = content + '/ai';
  async function ok(path: string, body?: object, actor = teacher) {
    const r = await http(path, actor, body);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json as {
      id: string;
      revision: string;
      publicationNo: number;
      publicationId: string;
      chapters: { id: string; units: { id: string; target: string; title: string }[] }[];
      resources: { id: string; publication: { id: string; publication_no: number } }[];
      activities: { id: string; title: string; status: string }[];
      runs: {
        id: string;
        step?: string;
        state: string;
        chapterTitle: string;
        error?: { errorCode: string };
      }[];
    };
  }
  const initial = await ok(outline);
  const baseline = initial.activities
    .filter((activity) => activity.status === 'PUBLISHED')
    .slice(0, 2);
  assert.equal(baseline.length, 2);
  const [first, target] = baseline.map((activity, index) => ({
    id: randomUUID(),
    title: index === 0 ? '第一章 · 学习导引' : '第二章 · 信号核验',
    units: [{ id: randomUUID(), kind: 'ACTIVITY', target: activity.id, title: activity.title }],
  }));
  const chapters = [first, target];
  const draft = await ok(outline, { type: 'SAVE_OUTLINE', revision: initial.revision, chapters });
  await ok(outline, { type: 'PUBLISH_OUTLINE', revision: draft.revision });
  const teacherContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const learnerContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await teacherContext.newPage(),
    learner = await learnerContext.newPage();
  const errors: string[] = [];
  for (const active of [page, learner]) active.on('pageerror', (e) => errors.push(e.message));
  const course = (role: string) =>
    origin +
    '/zhiban/' +
    role +
    '/courses/' +
    trial.courseId +
    '?space=' +
    tenant +
    '&offering=' +
    trial.offeringId;
  const capture = async (p: Page, name: string) => {
    if (process.env.ZHIBAN_COURSE_SCREENSHOTS)
      await p.screenshot({ path: join(process.env.ZHIBAN_COURSE_SCREENSHOTS, name + '.png') });
  };
  const login = async (p: Page, actor: typeof teacher) => {
    await p.goto(origin + '/zhiban');
    await p.getByLabel('账号', { exact: true }).fill(actor.uid);
    await p.getByLabel('密码', { exact: true }).fill(actor.password);
    await p.getByRole('button', { name: '登录', exact: true }).click();
    await p.getByRole('link', { name: '试用课程：机电入门', exact: true }).waitFor();
  };
  try {
    await login(page, teacher);
    await login(learner, student);
    await page.goto(course('teacher') + '#edit-outline');
    await page
      .getByRole('link', { name: '为「' + target.title + '」AI 备课', exact: true })
      .click();
    await expect(
      page.getByText('目标章节 · ' + target.title, { exact: false }).first(),
    ).toBeVisible();
    assert.equal((await http(ai + '?chapter=' + target.id, student)).status, 403);
    assert.equal(
      (
        await http(ai, teacher, {
          type: 'START',
          chapterId: randomUUID(),
          requirement: '测试已移除的章节',
        })
      ).status,
      409,
    );
    assert.equal((await ok(ai + '?chapter=' + target.id)).runs.length, 0);
    if (fixturePool) {
      const owner = 'lesson:' + hash(tenant + ':' + trial.offeringId + ':' + teacher.member);
      const id = generateRunId(),
        stage = randomUUID();
      const fixture = emptyDraft('如何核对两次信号读数');
      fixture.slides[0].elements.push({
        id: v7(),
        text: '列出两次信号读数，比较差异并记录复核结果。',
        x: 20,
        y: 20,
        width: 900,
        height: 480,
      });
      const store = createOwnerBoundDocumentStore({
        pool: fixturePool,
        ownerId: owner,
        validateScene: validateAppScene,
        validateStage: validateAppStage,
      });
      await store.createDocument(document(fixture, stage, [randomUUID()], Date.now()));
      await fixturePool.query(
        "INSERT INTO generation_runs(id,owner_id,input,state,stage_id,scenes_total,scenes_completed,host_attributes) VALUES($1,$2,$3,'completed',$4,1,1,$5)",
        [
          id,
          owner,
          {
            requirement: '已完成原生结果测试样本',
            materialIds: [],
            interactive: false,
            taskEngine: false,
            agents: { mode: 'preset', agentIds: ['default-1'] },
            outlineReview: 'wait',
          },
          stage,
          { chapterId: target.id },
        ],
      );
      await fixturePool.query(
        'INSERT INTO zhiban_lesson_runs(owner_id,command_key,intent_digest,run_id,tenant_id,offering_id,member_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [owner, randomUUID(), hash('fixture'), id, tenant, trial.offeringId, teacher.member],
      );
      console.log('Chapter acceptance uses completed native result fixture without provider call.');
    } else {
      await page
        .getByLabel('备课要求')
        .fill(
          '请只设计一页纯文字中文讲义，主题是如何核对两次传感器读数。列出两次读数、差值和复核步骤。',
        );
      await page.getByRole('button', { name: '生成讲义草稿', exact: true }).click();
      const waitForRun = async (state: string) => {
        let reported = '';
        const timeout =
          state === 'completed'
            ? (generationRunConfig().sceneContentDeadlineMs + STEP_DEADLINES_MS.sceneActions) *
                (FIRST_SCENE_MAX_RETRIES + 1) +
              60_000
            : STEP_DEADLINES_MS.outline + 30_000;
        await expect
          .poll(
            async () => {
              const { runs } = await ok(ai + '?chapter=' + target.id);
              const run = runs[0];
              const progress = run ? run.state + '/' + run.step : 'waiting';
              if (progress !== reported) {
                console.log('Native preparation progress ' + progress);
                reported = progress;
              }
              if (run?.state === 'paused' || run?.state === 'ended')
                throw Error('原生生成终止：' + (run.error?.errorCode ?? run.state));
              return run?.state;
            },
            { intervals: [2000, 5000], timeout },
          )
          .toBe(state);
      };
      await waitForRun('awaiting_outline_confirmation');
      await page.getByRole('button', { name: '刷新生成任务' }).click();
      await page.getByRole('button', { name: '确认大纲并生成正文' }).click();
      await waitForRun('completed');
      console.log('Provider generation completed after teacher outline confirmation.');
    }
    assert.equal((await ok(ai + '?chapter=' + first.id)).runs.length, 0);
    assert.equal((await ok(ai)).runs[0].chapterTitle, target.title);
    const runId = (await ok(ai + '?chapter=' + target.id)).runs[0].id;
    assert.equal((await http(ai, student, { type: 'ADOPT', runId })).status, 403);
    await page.reload();
    await page.getByRole('button', { name: '审核生成讲义' }).click();
    await capture(page, 'teacher-chapter-preparation');
    await page.getByRole('button', { name: '采用为可编辑讲义草稿' }).click();
    await expect(page.getByText('采用草稿 · ' + target.title, { exact: false })).toBeVisible();
    const id = new URL(page.url()).hash.slice(-36);
    await expect(page.getByRole('link', { name: '加入原章草稿，核对发布' })).toBeVisible();
    assert.equal(
      (await http(content + '/resources/' + id + '/preview?source=published', student)).status,
      409,
    );
    const originalTitle = await page.getByLabel('内容标题', { exact: true }).inputValue();
    await page.getByLabel('内容标题', { exact: true }).fill(originalTitle + '（核对稿）');
    await expect(
      page.locator('a').filter({ hasText: '加入原章草稿，核对发布' }),
    ).not.toHaveAttribute('href');
    await page.getByRole('button', { name: '保存草稿', exact: true }).click();
    await expect(page.getByRole('link', { name: '加入原章草稿，核对发布' })).toHaveAttribute(
      'href',
      new RegExp(id),
    );
    await capture(page, 'teacher-resource-review');
    await page.getByRole('link', { name: '加入原章草稿，核对发布' }).click();
    const card = page.locator('[data-chapter="' + target.id + '"]');
    await expect(page).toHaveURL(new RegExp('#chapter-' + target.id + '$'));
    await card.getByRole('button', { name: '发布本章', exact: true }).click();
    if (process.env.ZHIBAN_COURSE_SCREENSHOTS) {
      const release = card
        .locator('.outline-release-panel')
        .filter({ hasText: '确认发布本章与目录' });
      for (const width of [1366, 375, 768, 320]) {
        await page.setViewportSize({ width, height: 812 });
        await release.scrollIntoViewIfNeeded();
        await expect(release).toContainText(target.title);
        assert(
          await page.evaluate(() => window.document.documentElement.scrollWidth <= innerWidth),
          'release overflow ' + width,
        );
        if (width === 1366 || width === 375) await capture(page, '发布清单-' + width);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    const before = await ok(outline, undefined, student);
    assert.equal(before.publicationNo, 1);
    assert.deepEqual(before.chapters[1].units, target.units);
    const saved = await ok(outline);
    assert.equal(saved.chapters[1].units.length, 2);
    assert.equal(saved.chapters[1].units[1].target, id);
    const repeated = await ok(ai, { type: 'ADOPT', runId });
    assert.equal(repeated.id, id);
    await page.goto(course('teacher') + '#adopt-' + target.id + '-LECTURE-' + id);
    await expect(page.getByRole('status').filter({ hasText: '没有重复添加' })).toBeVisible();
    assert.equal((await ok(outline)).chapters[1].units.length, 2);
    await card.getByRole('button', { name: '发布本章', exact: true }).click();
    assert.equal(
      (await http(outline, teacher, { type: 'PUBLISH_OUTLINE', revision: draft.revision })).status,
      409,
    );
    const title = saved.chapters[1].units[1].title;
    await learner.goto(course('student'));
    await expect(learner.locator('[data-chapter="' + target.id + '"]')).toBeVisible();
    await expect(learner.getByRole('link', { name: /AI 备课/ })).toHaveCount(0);
    await expect(learner.getByRole('button', { name: title, exact: true })).toHaveCount(0);
    page.once('dialog', (dialog) => dialog.accept());
    await card.getByRole('button', { name: '确认发布本章与目录' }).click();
    await expect(page.getByRole('status').filter({ hasText: '学生可见课程目录 v2' })).toBeVisible({
      timeout: 90000,
    });
    await expect(page).toHaveURL(new RegExp('#published-chapter-' + target.id + '$'));
    await expect(card).toHaveAttribute('open', '');
    await capture(page, 'teacher-published-chapter');
    await page.reload();
    await expect(card).toHaveAttribute('open', '');
    const visible = await ok(outline, undefined, student);
    assert.equal(visible.publicationNo, 2);
    assert.equal(visible.chapters[1].units[1].target, id);
    const publication = visible.resources.find((r) => r.id === id)?.publication;
    assert(publication);
    assert.equal(publication.publication_no, 1);
    await learner.reload();
    const studentCard = learner.locator('[data-chapter="' + target.id + '"]');
    await studentCard.locator('summary').first().click();
    await studentCard.getByRole('button', { name: title, exact: true }).click();
    await expect(learner.getByText(/讲义 v1 · 目录 v2/)).toBeVisible();
    await expect(learner.locator('.outline-lecture-reading:visible')).toContainText(/读数|信号/);
    assert.equal(
      (await ok(content + '/resources/' + id + '/preview?source=published', undefined, student))
        .publicationId,
      publication.id,
    );
    await capture(learner, 'student-published-lecture');
    assert.deepEqual(errors, []);
    console.log(
      'Chapter handoff PASS: directory v1 excluded draft, directory v2 opened published handout v1, exact chapter survived refresh.',
    );
  } catch (error) {
    console.log('Chapter browser errors', JSON.stringify(errors));
    console.log(
      'Chapter browser state',
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-5200),
    );
    await page
      .screenshot({ path: '/tmp/zhiban-teacher-chapter-failure.png', fullPage: true })
      .catch(() => {});
    throw error;
  } finally {
    await teacherContext.close();
    await learnerContext.close();
  }
}

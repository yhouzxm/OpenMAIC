import { makeDocument, makeSlideScene } from '../../tests/agent-runtime/_stage-fixtures';
import { lecturePng } from './verify-trial-content';
import { encodeLecture, lectureFromText } from '../../lib/zhiban/domain/content/lecture';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { v7 } from 'uuid';
import type { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';

export async function verifyAssetTemplates(
  input: Awaited<ReturnType<typeof prepareProductionTeaching>>,
) {
  const { admin, actors, tenant, browser, origin, trial } = input;

  // Read only synthetic fixtures inside the disposable installer.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type View = Record<string, any>;
  const http = async (...args: Parameters<typeof input.http>) => {
    const r = await input.http(...args);
    return { ...r, json: r.json as View };
  };
  const [teacher, student, outsider, foreign, manager, peer] = actors;
  const offering = trial.offeringId;
  const path = (part: string, id = offering) =>
    '/api/zhiban/' + part + '/' + tenant + '/offerings/' + id;
  const base = path('learning'),
    content = path('content'),
    materials = path('materials'),
    api = '/api/zhiban/workspace/' + tenant + '/assets';
  const send = async (p: string, actor: typeof student, cmd?: object) => {
    const r = await http(p, actor, cmd);
    assert.equal(
      r.status,
      p.endsWith('/native/api/stages') && cmd ? 201 : 200,
      JSON.stringify([p.split('/').at(-1), (cmd as View)?.type ?? (cmd as View)?.action, r.json]),
    );
    return r.json;
  };
  const manage = (cmd: object) =>
    send('/api/zhiban/management/' + tenant + '/commands', manager, cmd);
  const asset = (cmd: object) => send(api, teacher, cmd);
  const book = async (title: string, body: string) => {
    const handout = await send(content, teacher, { type: 'CREATE_CONTENT', title });
    const material = async () =>
      (
        (await http(content, teacher)).json as unknown as {
          resources: {
            id: string;
            revision: string;
            draft: { slides: { elements: unknown[] }[] };
          }[];
        }
      ).resources.find((r) => r.id === handout.id)!;
    const source = await material();
    source.draft.slides[0].elements = [
      {
        id: v7(),
        text: body,
        x: 30,
        y: 30,
        width: 800,
        height: 100,
      },
    ];
    await send(content, teacher, {
      type: 'SAVE_CONTENT',
      id: handout.id,
      revision: source.revision,
      ...source.draft,
    });
    await send(content, teacher, {
      type: 'PUBLISH_CONTENT',
      id: handout.id,
      revision: (await material()).revision,
    });

    return handout.id as string;
  };
  const designTest = process.env.ZHIBAN_VERIFY_DESIGN === '1';
  const guide = await book(
    '交接记录方法',
    encodeLecture(
      lectureFromText(
        designTest
          ? '先核对读数，再写下观察事实。传感器读数来自信号转换。传感器原理与故障诊断：模拟输送线计数信号，两次采样分别为18和22。先算差值，再复核采样周期与接线记录，不能只凭差值推断设备故障。'
          : '先核对读数，再写下观察事实。',
      ),
    ),
  );
  const deck = await book('示范课件', '读数 18 和 22 的差值是多少？');
  const file = await send(materials, teacher, {
    type: 'UPLOAD_MATERIAL',
    id: null,
    revision: null,
    title: '交接记录表',
    file: {
      name: 'record.md',
      mime: 'text/markdown',
      base64: Buffer.from('# 核对时间和仪表编号').toString('base64'),
    },
  });
  await send(materials, teacher, {
    type: 'PUBLISH_MATERIAL',
    id: file.id,
    revision: file.revision,
  });
  console.log('PASS Native publications and scanned attachment');
  const quiz = await send(base + '/quizzes', teacher, {
    type: 'CREATE_QUIZ',
    title: '读数练习测验',
    mode: process.argv.includes('--assessed-template') ? 'ASSESSED' : 'PRACTICE',
    content: {
      type: 'quiz',
      questions: [
        {
          id: 'check',
          type: 'single',
          question: '两次读数为18和22，差值为多少？',
          options: [
            { value: 'A', label: '4' },
            { value: 'B', label: '2' },
          ],
          answer: ['A'],
          points: 2,
        },
      ],
    },
    deadlineAt: null,
    allowResubmit: true,
    maxAttempts: 2,
  });
  await send(base + '/quizzes', teacher, {
    type: 'PUBLISH_QUIZ',
    id: quiz.id,
    revision: quiz.revision,
  });
  const errors: string[] = [];
  const login = async (actor: typeof student, width: number) => {
    const ctx = await browser.newContext({ viewport: { width, height: 812 } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('response', (res) => {
      if (res.status() >= 400 && /\/workspace\/|\/tutor\/|\/csrf$/.test(res.url()))
        console.log('HTTP', res.status(), new URL(res.url()).pathname.split('/').at(-1));
    });
    await p.goto(origin + '/zhiban');
    await p.getByLabel('账号', { exact: true }).fill(actor.uid);
    await p.getByLabel('密码', { exact: true }).fill(actor.password);
    await p.getByRole('button', { name: '登录', exact: true }).click();
    await expect(p.locator('.zb-task-hub').first()).toBeVisible();
    return p;
  };

  const exercise = await send(base, teacher, {
    type: 'CREATE_ACTIVITY',
    title: '岗位观察作业',
    prompt: '写出两次读数和差异。',
    deadlineAt: Date.now() + 7200000,
    allowResubmit: true,
    maxAttempts: 4,
  });
  await send(base, teacher, {
    type: 'PUBLISH_ACTIVITY',
    id: exercise.id,
    revision: exercise.revision,
  });
  // Create a genuine private workbench snapshot with a local binary, not a
  // hand-written marker. Exercise native owner isolation and target replay.
  const n = path('authoring') + '/native/api';
  const fullStage = (await send(n + '/stages', teacher, { name: '实训图示' })).stage.id;
  const cxt = await browser.newContext();
  await cxt.addCookies([
    {
      name: teacher.cookie!.split('=')[0],
      value: teacher.cookie!.split('=').slice(1).join('='),
      url: origin,
      httpOnly: true,
      secure: true,
      sameSite: 'Strict',
    },
  ]);
  try {
    const tab = await cxt.newPage();
    await tab.goto(origin + '/zhiban');
    const image = await tab.evaluate(
      async ({ n, csrf, png }) => {
        const body = new FormData();
        body.set('meta', new Blob(['{}'], { type: 'application/json' }), 'meta.json');
        body.set(
          'bytes',
          new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: 'image/png' }),
          'asset',
        );
        const r = await fetch(n + '/persistence/assets', {
          method: 'POST',
          headers: { 'x-zhiban-request': 'identity-v1', 'x-zhiban-csrf': csrf },
          body,
        });
        if (!r.ok) throw new Error('Native image upload ' + r.status);
        return (await r.json()).id;
      },
      { n, csrf: teacher.csrf!, png: lecturePng().toString('base64') },
    );
    const first = makeSlideScene('meter', fullStage, 0, '识别仪表');
    (first.content as View).canvas.elements = [
      {
        id: 'meter-image',
        type: 'image',
        left: 50,
        top: 60,
        width: 320,
        height: 180,
        rotate: 0,
        fixedRatio: true,
        src: image,
      },
    ];
    const doc = makeDocument(fullStage, '实训图示', [
      first,
      makeSlideScene('compare', fullStage, 1, '比较信号'),
    ]);
    const status = await tab.evaluate(
      async ({ url, csrf, doc }) =>
        (
          await fetch(url, {
            method: 'PUT',
            headers: {
              'x-zhiban-request': 'identity-v1',
              'x-zhiban-csrf': csrf,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(doc),
          })
        ).status,
      { url: n + '/stages/' + fullStage, csrf: teacher.csrf!, doc },
    );
    assert.equal(status, 200);
  } finally {
    await cxt.close();
  }
  const from = await send(path('authoring') + '/snapshot', teacher, {
    type: 'PREVIEW',
    stageId: fullStage,
  });
  assert.equal(from.assets.length, 1);
  const whole = await send(path('authoring') + '/snapshot', teacher, {
    type: 'ADOPT',
    stageId: fullStage,
    sourceDigest: from.sourceDigest,
  });
  await send(path('authoring') + '/review', teacher, {
    type: 'PUBLISH_CONTENT',
    id: whole.id,
    revision: '1',
  });
  console.log('PASS native workbench snapshot adopted with image');
  const entries = [
    ['LECTURE', guide, '交接记录方法'],
    ['LECTURE', deck, '示范课件'],
    ['MATERIAL', file.id, '交接记录表'],
    ['ACTIVITY', exercise.id, '岗位观察作业'],
    ['ACTIVITY', quiz.id, '读数练习测验'],
    ['LECTURE', whole.id, '实训图示'],
  ];
  const chapter = {
    id: v7(),
    title: '现场记录与核对',
    studyPlan: {
      objective: '分清观察事实与判断',
      minutes: 20,
      device: 'EITHER',
      criteria: '注明差值和单位',
      deliverable: '一份交接记录',
    },
    units: entries.map(([kind, target, title]) => ({ kind, target, title, id: v7() })),
  };
  const outline = base + '/outline';
  let designRun = '';
  if (designTest) {
    const first = await send(outline, teacher, {
      type: 'SAVE_OUTLINE',
      revision: (await send(outline, teacher)).revision,
      chapters: [{ ...chapter, units: [chapter.units[0]] }],
    });
    await send(outline, teacher, { type: 'PUBLISH_OUTLINE', revision: first.revision });
    const ai = content + '/ai';
    const page = await login(teacher, 1440);
    try {
      page.on('dialog', (d) => d.accept());
      page.on('response', (r) => {
        if (r.url().endsWith('/ai')) console.log('AI HTTP', r.status());
      });
      await page.goto(
        origin +
          '/zhiban/teacher/courses/' +
          trial.courseId +
          '/agents?space=' +
          tenant +
          '&offering=' +
          offering +
          '&chapter=' +
          chapter.id,
      );
      await page
        .getByLabel('备课要求', { exact: true })
        .fill('传感器原理与故障诊断，只生成一页中文纯文字讲义，说明模拟读数核对方法。');
      await page.getByText('引用本班知识', { exact: true }).click();
      await page.getByLabel('备课知识点').fill('传感器读数');
      await page.getByRole('button', { name: /检索备课/ }).click();
      await page.getByRole('button', { name: '加入备课要求' }).first().click();
      const studio = page.locator('.lesson-design');
      await studio.locator('summary').first().click();
      await studio.getByLabel('设计模式').selectOption({ label: '完整教学设计' });
      await studio.getByText('学情与教学条件（选填）').click();
      await studio.getByLabel('可用分钟数').fill('20');
      await studio.getByLabel('终端与实践设备').fill('手机，无设备');
      await studio.getByRole('button', { name: '起草教学设计' }).click();
      await expect(studio.getByRole('button', { name: '采用候选设计' })).toBeVisible({
        timeout: 85000,
      });
      console.log('PASS real course design', await studio.locator('h4').first().textContent());
      await studio.getByRole('button', { name: '采用候选设计' }).click();
      const objective = '比较两组传感器读数并写出复核依据';
      await studio.getByLabel('教学目标', { exact: true }).fill(objective);
      await expect(studio.getByText(/已修改目标/)).toBeVisible();
      await studio.getByLabel('起草范围').selectOption('support');
      await studio.getByRole('button', { name: '起草教学设计' }).click();
      const replace = studio.getByRole('button', { name: '仅替换学习支架' });
      await expect(replace).toBeVisible({ timeout: 85000 });
      await replace.click();
      await expect(studio.getByLabel('教学目标', { exact: true })).toHaveValue(objective);
      console.log('PASS partial regeneration preserved teacher goal');
      await studio.getByRole('button', { name: '检查并确认设计' }).click();
      await expect(studio.getByText(/已确认。请选择讲义/)).toBeVisible();
      await studio.scrollIntoViewIfNeeded();
      if (process.env.ZHIBAN_STUDENT_UX_SCREENSHOTS)
        await page.screenshot({
          path: join(process.env.ZHIBAN_STUDENT_UX_SCREENSHOTS, 'design.png'),
          fullPage: false,
        });
      await page.getByRole('button', { name: '生成讲义草稿', exact: true }).click();
      const latest = async () => (await send(ai + '?chapter=' + chapter.id, teacher)).runs[0];
      const wait = async (state: string) => {
        await expect
          .poll(
            async () => {
              const r = await latest();
              if (r?.state === 'paused' || r?.state === 'ended')
                throw Error('native ' + r.state + ' ' + r.error?.errorCode);
              return r?.state;
            },
            { timeout: 240000, intervals: [2000, 5000] },
          )
          .toBe(state);
        console.log('PASS native', state);
      };
      await wait('awaiting_outline_confirmation');
      const run = await latest();
      assert.equal(run.design.objective, objective);
      assert.equal(run.courseSources[0].id, guide);
      designRun = run.id;
      const activity = { type: 'DESIGN_ACTIVITY', runId: run.id };
      for (const actor of [student, foreign])
        assert.equal((await http(ai, actor, activity)).status, 403);
      await page.reload();
      await page.getByRole('button', { name: '确认大纲并生成正文' }).click();
      await expect(page.getByText('已确认大纲，请稍后刷新。')).toBeVisible({ timeout: 15000 });
      await page.getByText('已确认的教学设计', { exact: true }).click();
      await page.getByRole('button', { name: '创建文字作业草稿' }).click();
      await expect(page.getByText('编辑作业并核对发布')).toBeVisible({ timeout: 15000 });
      const work = await send(ai, teacher, activity);
      assert.equal((await send(ai, teacher, activity)).id, work.id);
      exercise.id = work.id;
      await send(base, teacher, { type: 'PUBLISH_ACTIVITY', id: work.id, revision: work.revision });
      chapter.units[3].target = work.id;
      entries[3][1] = work.id;
      chapter.studyPlan.objective = objective;
      await wait('completed');
      const preview = await send(ai, teacher, { type: 'PREVIEW', runId: run.id });
      assert.match(JSON.stringify(preview.draft), /读数|传感器/);
      const adopted = await send(ai, teacher, { type: 'ADOPT', runId: run.id });
      const resource = (await send(content, teacher)).resources.find(
        (r: View) => r.id === adopted.id,
      );
      assert.equal(
        (await http(content + '/resources/' + resource.id + '/preview?source=published', student))
          .status,
        409,
      );
      await send(content, teacher, {
        type: 'PUBLISH_CONTENT',
        id: resource.id,
        revision: resource.revision,
      });
      assert.equal(
        (await http(content + '/resources/' + resource.id + '/preview?source=published', student))
          .status,
        200,
      );
      entries[1][1] = resource.id;
      chapter.units[1].target = resource.id;
      chapter.units[1].title = '传感器原理与故障诊断';
      await page.goto(
        origin +
          '/zhiban/teacher/courses/' +
          trial.courseId +
          '?space=' +
          tenant +
          '&offering=' +
          offering +
          '#chapter-' +
          chapter.id,
      );
      const planBox = page
        .locator('[data-chapter="' + chapter.id + '"] .chapter-study-plan')
        .first();
      await planBox.evaluate((el) => {
        (el as HTMLDetailsElement).open = true;
      });
      await planBox.getByRole('button', { name: '引用本章教学设计' }).click();
      await planBox.getByText(objective, { exact: true }).first().click();
      await planBox.getByRole('button', { name: '核对依据并填入' }).click();
      await expect(planBox.locator('[data-field="objective"] textarea')).toHaveValue(objective);
      assert.equal(
        (await send(outline, student)).chapters[0].studyPlan.objective,
        '分清观察事实与判断',
      );
      console.log('PASS teacher-only design import leaves student publication intact');

      console.log(
        'PASS teacher edit, durable design, authorized source, assignment replay, lecture review, student access',
      );
    } catch (e) {
      console.log(
        'Design status',
        (await page.locator('.lesson-panel [role=status]').allTextContents()).map((x) =>
          x.slice(0, 70),
        ),
      );
      throw e;
    } finally {
      await page.context().close();
    }
  }
  const saved = await send(outline, teacher, {
    type: 'SAVE_OUTLINE',
    revision: (await send(outline, teacher)).revision,
    chapters: [chapter],
  });
  const published = await send(outline, teacher, {
    type: 'PUBLISH_OUTLINE',
    revision: saved.revision,
  });
  const archive = async () =>
    (
      await admin.query(
        `SELECT s.*,p.score_points,p.feedback FROM zhiban_learning.submissions s JOIN zhiban_learning.attempts t ON t.tenant_id=s.tenant_id AND t.id=s.attempt_id LEFT JOIN zhiban_assessment.publications p ON p.tenant_id=s.tenant_id AND p.submission_id=s.id WHERE t.tenant_id=$1 AND t.offering_id=$2 ORDER BY s.id,p.version`,
        [tenant, offering],
      )
    ).rows;
  const before = await archive();
  assert(before.some((r) => r.score_points !== null));
  const original = (await send(outline, student)).chapters;
  const selection = {
    target: offering,
    source: offering,
    publication: published.publicationNo,
    scope: 'CHAPTER',
    selection: chapter.id,
  };
  const create = async (scope: string, id: string) => {
    const args = { ...selection, scope, selection: id };
    const preview = await asset({ ...args, action: 'INSPECT' });
    assert.deepEqual(preview.blocked, []);
    assert(!JSON.stringify(preview).includes('answer'));
    return asset({ ...args, action: 'SAVE', fingerprint: preview.fingerprint });
  };
  const template = (await create('CHAPTER', chapter.id)).id;
  assert.equal((await create('CHAPTER', chapter.id)).id, template);
  console.log('PASS chapter template saved from fixed versions, duplicate save deduplicated');
  const initial = (
    await admin.query(
      'SELECT term_id,class_id FROM zhiban_academic.offerings WHERE tenant_id=$1 AND id=$2',
      [tenant, offering],
    )
  ).rows[0];
  await manage({
    type: 'CREATE_COURSE',
    code: 'NEWCOURSE',
    name: '机电一体化 · 晚班',
    description: '隔离',
    ownerMembershipId: teacher.member,
  });
  const course = (
    await admin.query(
      "SELECT id,revision::text FROM zhiban_academic.courses WHERE tenant_id=$1 AND code='NEWCOURSE'",
      [tenant],
    )
  ).rows[0];
  await manage({ type: 'PUBLISH_COURSE', ...course });
  await manage({
    type: 'CREATE_OFFERING',
    code: 'NEWCLASS',
    name: '机电一体化 · 晚班',
    courseId: course.id,
    termId: initial.term_id,
    classId: initial.class_id,
    capacity: 20,
  });
  const last = (
    await admin.query(
      "SELECT id FROM zhiban_academic.offerings WHERE tenant_id=$1 AND code='NEWCLASS'",
      [tenant],
    )
  ).rows[0].id;
  await manage({ type: 'ENROLL', offeringId: last, membershipId: peer.member, revision: null });

  const target = last,
    dest = path('learning', target),
    dto = dest + '/outline',
    dc = path('content', target),
    dm = path('materials', target);
  const preview = { action: 'PREVIEW', template, target };
  for (const actor of [student, manager, outsider, foreign]) {
    assert([401, 403].includes((await http(api, actor, preview)).status));
  }
  const plan = await asset(preview);
  assert.deepEqual(plan.blocked, []);
  assert.equal(plan.chapters[0].items.length, 6);
  const apply = {
    action: 'IMPORT',
    target,
    template,
    fingerprint: plan.fingerprint,
    key: v7(),
    revision: plan.revision,
    destination: null,
  };
  // Trigger a late database failure after the bridge transaction has staged content.
  await admin.query(`CREATE FUNCTION public.test_asset_refusal() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'injected refusal' USING ERRCODE='23514';END$$;
   CREATE TRIGGER test_refusal BEFORE INSERT ON zhiban_curriculum.template_releases FOR EACH ROW EXECUTE FUNCTION public.test_asset_refusal()`);
  try {
    assert((await http(api, teacher, apply)).status >= 400);
  } finally {
    await admin.query(
      'DROP TRIGGER test_refusal ON zhiban_curriculum.template_releases; DROP FUNCTION public.test_asset_refusal()',
    );
  }
  assert.equal((await send(dto, teacher)).chapters.length, 0);
  assert.equal((await send(dc, teacher)).resources.length, 0);
  assert.equal((await send(dm, teacher)).rows.length, 0);
  assert.equal((await asset({ action: 'RECEIPTS', target })).rows.length, 0);
  const staged = (
    await admin.query(
      'SELECT resource_id FROM zhiban_curriculum.template_stages WHERE tenant_id=$1',
      [tenant],
    )
  ).rows;
  assert.equal(staged.length, 3);
  assert.equal(
    (await http(dc, teacher, { type: 'PUBLISH_CONTENT', id: staged[0].resource_id, revision: '1' }))
      .status,
    403,
  );
  console.log(
    'PASS late release refusal: no visible drafts, orphan publication denied, no import receipt',
  );
  const results = await Promise.all([asset(apply), asset(apply)]);
  assert.deepEqual(results[0], results[1]);
  assert.equal((await http(api, teacher, { ...apply, key: v7() })).status, 409);
  assert.equal((await http(api, teacher, { ...apply, revision: '2' })).status, 409);
  const list = await asset({ target, action: 'RECEIPTS' });
  assert.equal(list.rows.length, 1);
  console.log('PASS duplicate request, conflicting intent and stale target revision');
  const destOutline = await send(dto, teacher);
  const [copy] = destOutline.chapters;
  assert.deepEqual(copy.studyPlan, chapter.studyPlan);
  assert.notEqual(copy.id, chapter.id);
  assert.equal(destOutline.publicationNo, 0);
  assert.equal((await send(dto, peer)).chapters.length, 0);
  assert.equal(
    (await http(dto, teacher, { type: 'PUBLISH_OUTLINE', revision: destOutline.revision })).status,
    409,
  );
  const ids: string[] = copy.units.map((u: View) => u.target);
  assert.equal(new Set(ids).size, 6);
  for (const id of ids) assert(!entries.some((row) => row.includes(id)));
  const drafts = await send(dc, teacher);
  assert.equal(drafts.resources.length, 3);
  const [, second, fileId, exerciseId, quizId] = ids;
  assert(staged.every((s) => ids.includes(s.resource_id)));
  const targetNative = path('authoring', target);
  const info = await send(targetNative + '/draft/' + ids[5], teacher);
  assert.equal(info.stageId, null);
  assert.equal(info.scenes.length, 2);
  assert.equal(info.assets.length, 1);
  assert.equal((await http(targetNative + '/native/api/stages/' + fullStage, teacher)).status, 404);
  const slide = drafts.resources.find((r: View) => r.id === second);
  if (!designTest) slide.draft.slides[0].elements[0].text = '晚班课件修改后';
  else {
    assert.match(JSON.stringify(slide.draft), /读数|传感器/);
    slide.draft.title = '晚班传感器讲义';
  }
  await send(dc, teacher, {
    type: 'SAVE_CONTENT',
    id: slide.id,
    revision: slide.revision,
    ...slide.draft,
  });
  for (const r of (await send(dc, teacher)).resources)
    await send(r.id === ids[5] ? targetNative + '/review' : dc, teacher, {
      type: 'PUBLISH_CONTENT',
      id: r.id,
      revision: r.revision,
    });
  const fixed = (
    await admin.query(
      'SELECT bytes,payload_id FROM zhiban_material.versions WHERE tenant_id=$1 AND resource_id=$2',
      [tenant, fileId],
    )
  ).rows[0];
  assert(!fixed.bytes && fixed.payload_id === file.id);
  await send(dm, teacher, { type: 'PUBLISH_MATERIAL', id: fileId, revision: '1' });
  assert.match((await send(dm + '/' + fileId, peer)).text, /仪表编号/);
  const exerciseDraft = destOutline.activities.find((r: View) => r.id === exerciseId);
  assert.equal(exerciseDraft.status, 'DRAFT');
  const row = (
    await admin.query('SELECT * FROM zhiban_learning.activities WHERE tenant_id=$1 AND id=$2', [
      tenant,
      exerciseId,
    ])
  ).rows[0];
  assert(!row.deadline_at && !row.max_attempts && !row.allow_resubmit);
  const adjusted = await send(dest, teacher, {
    type: 'EDIT_ACTIVITY',
    id: exerciseId,
    revision: exerciseDraft.revision,
    title: row.title,
    prompt: designTest ? row.prompt + '\n晚班另附复核意见。' : '晚班另附复核意见。',
    deadlineAt: null,
    allowResubmit: false,
    maxAttempts: 1,
  });
  await send(dest, teacher, {
    type: 'PUBLISH_ACTIVITY',
    id: exerciseId,
    revision: adjusted.revision,
  });
  await send(dest + '/quizzes', teacher, { type: 'PUBLISH_QUIZ', id: quizId, revision: '1' });
  copy.studyPlan.minutes = 35;
  const revision = (
    await send(dto, teacher, {
      type: 'SAVE_OUTLINE',
      revision: destOutline.revision,
      chapters: [copy],
    })
  ).revision;
  await send(dto, teacher, { type: 'PUBLISH_OUTLINE', revision });
  assert.equal((await send(dto, peer)).chapters[0].studyPlan.minutes, 35);
  const nativeView = await send(dc + '/resources/' + ids[5] + '/preview?source=published', peer);
  const nativeRead =
    targetNative + '/published/' + ids[5] + '?publication=' + nativeView.publicationId;
  const nativeDoc = await send(nativeRead, peer);
  assert.equal(nativeDoc.manifest.scenes.length, 2);
  const imageUrl = new URL(nativeDoc.manifest.scenes[0].content.canvas.elements[0].src);
  assert(imageUrl.pathname.startsWith(targetNative + '/published/'));
  assert.equal((await http(imageUrl.pathname + imageUrl.search, peer)).status, 200);
  assert.equal((await http(nativeRead, student)).status, 403);
  console.log(
    'PASS destination native publication and media, no access to source workspace or cross-class replay',
  );
  const quizView = await send(dest + '/quizzes?activity=' + quizId, peer);
  assert(!quizView.content);
  if (process.argv.includes('--assessed-template')) {
    assert(quizView.questions.every((q: View) => !Object.hasOwn(q, 'answer')));
    console.log('PASS assessed quiz copy hides answer key');
  }
  const qid = quizView.questions[0].id;
  assert.notEqual(qid, 'check');
  const qa = await send(dest + '/quizzes', peer, {
    type: 'START_QUIZ_ATTEMPT',
    activityId: quizId,
    expectedVersion: '1',
  });
  await send(dest + '/quizzes', peer, {
    type: 'SUBMIT_QUIZ',
    attemptId: qa.id,
    revision: qa.revision,
    answers: { [qid]: 'A' },
  });
  const attempt = await send(dest, peer, { type: 'START_ATTEMPT', id: exerciseId });
  await send(dest, peer, {
    type: 'SUBMIT',
    id: attempt.id,
    revision: attempt.revision,
    answer: '差值为 4。',
  });
  assert.deepEqual((await send(outline, student)).chapters, original);
  assert.deepEqual(before, await archive());
  assert(!JSON.stringify((await send(content, teacher)).resources).includes('晚班课件修改后'));
  console.log(
    'PASS target-only editing, file payload reference, publishing and student quiz + assignment; source publications and grades preserved',
  );
  const teacherPage = await login(teacher, 1366);
  const read = await login(peer, 375);
  try {
    const go = (role: string, id: string, o: string) =>
      origin + '/zhiban/' + role + '/courses/' + id + '?space=' + tenant + '&offering=' + o;
    const shot = async (page: typeof read, name: string) => {
      if (process.env.ZHIBAN_STUDENT_UX_SCREENSHOTS)
        await page.screenshot({
          path: join(process.env.ZHIBAN_STUDENT_UX_SCREENSHOTS, name + '.png'),
        });
    };
    await read.goto(go('student', course.id, target));
    await expect(read.locator('details.outline-chapter[open]').first()).toBeVisible({
      timeout: 12000,
    });
    await read.getByRole('button', { name: '交接记录方法', exact: true }).click();
    await expect(read.locator('.outline-lecture-reading:visible')).toContainText('核对读数');
    await expect(read.getByRole('button', { name: '教学模板库' })).toHaveCount(0);
    await shot(read, 'mobile-study');
    // N3 starts from the receiving class's published edition. Never rely on a
    // template ID for access and do not call a model or create a private turn.
    const tutor = path('tutor', target);
    const available = await send(tutor + '?mode=STUDENT', peer);
    const reference = available.resources.find((r: View) => r.id === ids[0]);
    assert(reference && !available.resources.some((r: View) => r.id === guide));
    const find = {
      type: 'FIND_SOURCE',
      mode: 'STUDENT',
      resourceId: reference.id,
      publicationId: reference.publicationId,
      query: '核对读数',
    };
    const found = await send(tutor, peer, find);
    assert.equal(found.matches[0].page, 1);
    assert.match(found.matches[0].text, /观察事实/);
    assert.equal((await http(tutor, peer, { ...find, publicationId: v7() })).status, 409);
    assert.equal((await http(tutor, peer, { ...find, role: 'admin' })).status, 400);
    assert.equal((await http(tutor, student, find)).status, 403);
    assert([403, 404].includes((await http(tutor, peer, { ...find, resourceId: guide })).status));
    assert.deepEqual((await send(tutor + '?mode=STUDENT', peer)).rows, available.rows);
    console.log('PASS fixed course source search, role and edition guards, no private sessions');
    await read.goto(
      origin +
        '/zhiban/tutor?' +
        new URLSearchParams({ tenant, offering: target, course: course.id, role: 'student' }),
    );
    await read.getByLabel('引用已发布讲义').selectOption(ids[0], { timeout: 12000 });
    const keyword = read.getByLabel('检索所选讲义');
    await keyword.fill('核对读数');
    await keyword.press('Enter');
    const link = read.getByRole('link', { name: '查看原文 · 第 1 页' });
    await expect(link).toBeVisible({ timeout: 10000 });
    const address = await link.getAttribute('href');
    assert(address?.endsWith('#lecture-' + reference.id + '-' + reference.publicationId + '-p1'));
    await link.scrollIntoViewIfNeeded();
    await shot(read, 'source-search');
    const [reader] = await Promise.all([read.context().waitForEvent('page'), link.click()]);
    await expect(reader.locator('body')).toContainText('观察事实', { timeout: 12000 });
    await reader.close();
    await expect(keyword).toHaveValue('核对读数');
    console.log('PASS browser lookup and return to target publication');

    await teacherPage.goto(go('teacher', course.id, target) + '#edit-outline');
    await teacherPage.getByRole('button', { name: '教学模板库' }).click({ timeout: 12000 });
    const dialog = teacherPage.locator('dialog.zb-assets');
    await dialog.getByRole('button', { name: '预览复用' }).first().click({ timeout: 10000 });
    await expect(dialog).toContainText('确认创建独立草稿', { timeout: 10000 });
    const offsets = await dialog
      .locator('footer button')
      .evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().top));
    assert.equal(offsets.length, 2);
    assert(Math.abs(offsets[0] - offsets[1]) <= 1);
    await shot(teacherPage, 'preview');
    await teacherPage.setViewportSize({ width: 375, height: 812 });
    assert(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
    await shot(teacherPage, 'mobile-preview');
    await dialog.getByRole('button', { name: '复用记录' }).click();
    await expect(dialog).toContainText('已建草稿');
    assert.deepEqual(errors, []);
  } finally {
    await teacherPage.context().close();
    await read.context().close();
  }
  console.log('PASS Playwright teacher library, receipt and mobile student reading');
  const assign = async (id: string, ownerMembershipId: string | null) => {
    const info = await admin.query(
      'SELECT revision::text FROM zhiban_academic.courses WHERE tenant_id=$1 AND id=$2',
      [tenant, id],
    );
    await manage({
      type: 'ASSIGN_COURSE_TEACHER',
      id,
      revision: info.rows[0].revision,
      ownerMembershipId,
    });
  };
  await assign(course.id, null);
  assert.equal((await http(api, teacher, apply)).status, 403);
  assert.equal((await http(api, teacher, preview)).status, 403);
  await assign(course.id, teacher.member);
  await assign(trial.courseId, null);
  if (designTest)
    assert.equal(
      (await http(content + '/ai', teacher, { type: 'DESIGN_ACTIVITY', runId: designRun })).status,
      403,
    );
  assert.equal((await http(api, teacher, apply)).status, 403);
  assert.equal((await http(api, teacher, preview)).status, 403);
  assert.equal((await asset({ action: 'LIBRARY', target, q: '', after: null })).rows.length, 0);
  assert.equal((await send(dto, peer)).chapters[0].studyPlan.minutes, 35);
  await assign(trial.courseId, teacher.member);
  await send(base, teacher, { type: 'PUBLISH_ACTIVITY', id: exercise.id, revision: '2' });
  assert.equal((await http(api, teacher, preview)).status, 409);
  assert.deepEqual(before, await archive());
  assert.match((await send(dm + '/' + fileId, peer)).text, /仪表编号/);
  console.log(
    'PASS dual course owner removal including retries, changed publication refused, target independent',
  );
  // Expand only after the chapter flow. A course is the published teaching
  // outline for one offering, never a copy of a term, class or gradebook.
  const additional = {
    id: v7(),
    title: '记录自查',
    units: [{ id: v7(), kind: 'LECTURE', target: guide, title: '再次阅读核对方法' }],
  };
  const update = await send(outline, teacher, {
    type: 'SAVE_OUTLINE',
    revision: published.revision,
    chapters: [chapter, additional],
  });
  const current = await send(outline, teacher, {
    type: 'PUBLISH_OUTLINE',
    revision: update.revision,
  });
  assert.equal((await http(api, teacher, preview)).status, 409);
  selection.publication = current.publicationNo;
  await manage({
    type: 'CREATE_TERM',
    code: 'NEWTERM',
    name: '下一学期',
    startsOn: '2027-02-01',
    endsOn: '2027-07-01',
  });
  const term = (
    await admin.query(
      "SELECT id FROM zhiban_academic.terms WHERE tenant_id=$1 AND code='NEWTERM'",
      [tenant],
    )
  ).rows[0].id;
  await manage({
    type: 'CREATE_OFFERING',
    code: 'SPRING',
    name: '机电一体化 · 春季班',
    courseId: course.id,
    termId: term,
    classId: initial.class_id,
    capacity: 20,
  });
  const spring = (
    await admin.query(
      "SELECT id FROM zhiban_academic.offerings WHERE tenant_id=$1 AND code='SPRING'",
      [tenant],
    )
  ).rows[0].id;
  const full = await create('COURSE', '');
  const blocked = await asset({ target, template: full.id, action: 'PREVIEW' });
  assert(blocked.blocked.length);
  const pre = await asset({ target: spring, template: full.id, action: 'PREVIEW' });
  assert.deepEqual(pre.blocked, []);
  const compete = {
    target: spring,
    template: full.id,
    action: 'IMPORT',
    revision: pre.revision,
    destination: null,
    fingerprint: pre.fingerprint,
  };
  const race = await Promise.all([
    http(api, teacher, { ...compete, key: v7() }),
    http(api, teacher, { ...compete, key: v7() }),
  ]);
  assert.deepEqual(race.map((x) => x.status).sort(), [200, 409]);
  const newClass = await send(path('learning', spring) + '/outline', teacher);
  assert.equal(newClass.chapters.length, 2);
  assert.equal(newClass.publicationNo, 0);
  assert.equal(newClass.chapters[0].units[0].target, newClass.chapters[1].units[0].target);
  assert.notEqual(newClass.chapters[0].units[0].target, guide);
  assert.equal((await send(path('content', spring), teacher)).resources.length, 3);
  assert.equal((await http(path('learning', spring) + '/outline', peer)).status, 403);
  assert.deepEqual(before, await archive());
  console.log(
    'PASS whole published outline across terms, shared dependency mapped once, nonempty target blocked, two keys one winner, enrollment not copied',
  );
  const ui = await login(teacher, 1366);
  try {
    const edit = (c: string, o: string) =>
      origin +
      '/zhiban/teacher/courses/' +
      c +
      '?space=' +
      tenant +
      '&offering=' +
      o +
      '#edit-outline';
    await ui.goto(edit(trial.courseId, offering));
    const open = async () => {
      await ui.getByRole('button', { name: '教学模板库' }).click({ timeout: 13000 });
      return ui.locator('dialog.zb-assets');
    };
    const dialog = await open();
    const click = async (name: string) =>
      dialog.getByRole('button', { name, exact: true }).click({ timeout: 14000 });
    await click('保存为模板');
    await dialog.getByLabel('保存范围').selectOption('UNIT/' + chapter.units[2].id);
    await click('预览保存范围');
    await click('存入我的模板');
    await expect(dialog).toContainText('已保存 交接记录表');
    await ui.goto(edit(course.id, spring));
    await open();
    await expect(dialog.getByRole('searchbox')).toBeEditable();
    await expect(dialog.locator('.asset-line')).toHaveCount(3);
    await dialog.getByRole('searchbox').fill('交接记录表');
    await expect(dialog.getByRole('searchbox')).toHaveValue('交接记录表');
    const query = ui.waitForResponse(
      (r) => r.url().endsWith('/assets') && r.request().postDataJSON()?.q === '交接记录表',
      { timeout: 9000 },
    );
    await click('搜索');
    assert.equal((await query).status(), 200);
    await expect(dialog.locator('.asset-line')).toHaveCount(1);
    await click('预览复用');
    await dialog.getByLabel('目标章节').selectOption(newClass.chapters[1].id);
    await click('确认创建独立草稿');
    await expect(dialog).toContainText('已创建独立草稿');
    await click('进入目标章节');
    await expect(ui.locator('dialog.zb-assets')).toHaveCount(0);
    const edited = await send(path('learning', spring) + '/outline', teacher);
    assert.equal(edited.chapters[1].units.length, 2);
    assert.equal(edited.chapters[1].units[1].kind, 'MATERIAL');
    assert.deepEqual(errors, []);
  } finally {
    await ui.context().close();
  }
  if (designTest) {
    const g = async () =>
      (await send(content, teacher)).resources.find((r: View) => r.id === guide);
    const r = await g();
    r.draft.slides[0].elements[0].text = encodeLecture(lectureFromText('传感器读数需要重新校核。'));
    await send(content, teacher, {
      type: 'SAVE_CONTENT',
      id: guide,
      revision: r.revision,
      ...r.draft,
    });
    await send(content, teacher, {
      type: 'PUBLISH_CONTENT',
      id: guide,
      revision: (await g()).revision,
    });
    for (const type of ['CHECK_DESIGN', 'DESIGN_ACTIVITY', 'ADOPT'])
      assert.equal((await http(content + '/ai', teacher, { type, runId: designRun })).status, 409);
    console.log('PASS changed source rejected for plan, activity and adoption');
  }
  console.log(
    'PASS browser save, search, preview, single attachment to selected chapter, confirmed draft and return',
  );
}

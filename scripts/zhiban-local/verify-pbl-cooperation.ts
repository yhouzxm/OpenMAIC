import assert from 'node:assert/strict';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { v7 } from 'uuid';
import { encodeLecture, lectureFromText } from '../../lib/zhiban/domain/content/lecture';
import type { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';
export async function verifyCooperation(
  input: Awaited<ReturnType<typeof prepareProductionTeaching>>,
) {
  const recoveryOnly = process.argv.includes('--r5-recovery');
  if (recoveryOnly)
    assert(
      !process.argv.includes('--pbl-cooperation') &&
        !process.argv.includes('--r4-route') &&
        !process.env.ZHIBAN_R4_CLOSEOUT,
    );
  const sample = process.argv.includes('--r4-route');
  const closeout = sample || process.env.ZHIBAN_R4_CLOSEOUT === '1';
  const { admin, browser, actors, origin, trial, tenant, http } = input;
  const [teacher, student, outsider, foreign, manager, peer] = actors;
  const o = trial.offeringId;
  const path = (part: string, offer = o) =>
    '/api/zhiban/' + part + '/' + tenant + '/offerings/' + offer;
  const base = path('pbl'),
    tutor = path('tutor'),
    content = path('content');
  const send = async (url: string, who: typeof student, cmd?: object, key = v7()) => {
    const r = await http(url, who, cmd, cmd ? 'POST' : 'GET', { 'x-zhiban-command': key });
    assert.equal(
      r.status,
      200,
      JSON.stringify([
        url.split('/')[3],
        cmd && 'type' in cmd && cmd.type,
        r.status,
        r.status >= 400 ? r.json : null,
      ]),
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return r.json as Record<string, any>;
  };
  const manage = (c: object) => send('/api/zhiban/management/' + tenant + '/commands', manager, c);
  const resource = await send(content, teacher, {
    type: 'CREATE_CONTENT',
    title: '传感器读数核对说明',
  });
  const book = async () =>
    (await send(content, teacher)).resources.find((r: { id: string }) => r.id === resource.id);
  const publish = async (body: string) => {
    const b = await book();
    b.draft.slides[0].elements = [
      {
        id: v7(),
        text: encodeLecture(lectureFromText(body)),
        x: 30,
        y: 30,
        width: 800,
        height: 100,
      },
    ];
    await send(content, teacher, {
      type: 'SAVE_CONTENT',
      id: b.id,
      revision: b.revision,
      ...b.draft,
    });
    await send(content, teacher, {
      type: 'PUBLISH_CONTENT',
      id: b.id,
      revision: (await book()).revision,
    });
  };
  await publish(
    '传感器读数用青藤核对法：先核对时间和仪表编号，再比较同一编号的两次读数。模拟数据 18、22、18 中若中间一条来自不同仪表，不能直接判为传感器故障。应复核同一编号的记录，将观察事实和推测分栏。' +
      (closeout
        ? '传感器读数交接：成员分时核对，留言时保留一个反例和待核问题。接班者独立查原记录，如编号不同则不能按同一仪表比较。时间或编号缺失时先标注缺项，异步核对后仍有疑问就请教师核实来源。'
        : ''),
  );
  const outline = path('learning') + '/outline';
  const chapter = {
    id: v7(),
    title: '传感器原理与故障诊断',
    units: [{ id: v7(), kind: 'LECTURE', target: resource.id, title: '操作说明' }],
    studyPlan: {
      objective: '传感器读数',
      minutes: 20,
      device: 'EITHER',
      criteria: '记录依据',
      deliverable: '模拟诊断报告',
    },
  };
  const draft = await send(outline, teacher, {
    type: 'SAVE_OUTLINE',
    revision: (await send(outline, teacher)).revision,
    chapters: [chapter],
  });
  await send(outline, teacher, { type: 'PUBLISH_OUTLINE', revision: draft.revision });
  const pin = (
    await send(tutor, teacher, {
      type: 'KNOWLEDGE',
      mode: 'TEACHER',
      action: 'CATALOG',
      query: '',
      style: '基础讲解',
    })
  ).documents.find((d: { id: string }) => d.id === resource.id).pin;
  const contexts: Awaited<ReturnType<typeof browser.newContext>>[] = [];
  const errors: string[] = [];
  const page = async (actor: typeof student, group = '') => {
    const ctx = await browser.newContext({
      viewport: { width: actor === teacher ? 1440 : 375, height: 850 },
    });
    contexts.push(ctx);
    const [name, ...rest] = actor.cookie!.split('=');
    await ctx.addCookies([
      {
        name,
        value: rest.join('='),
        url: origin,
        secure: true,
        httpOnly: true,
        sameSite: 'Strict',
      },
    ]);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('dialog', (d) => void d.accept());
    p.on('response', (r) => {
      if (r.status() >= 400)
        console.log(
          'browser error',
          r.status(),
          r.request().method(),
          new URL(r.url()).pathname.split('/').slice(3, 5).join('/'),
        );
    });
    p.setDefaultTimeout(13000);
    await p.goto(
      origin +
        '/zhiban/' +
        (actor === teacher ? 'teacher' : 'student') +
        '/courses/' +
        trial.courseId +
        '/pbl?space=' +
        tenant +
        '&offering=' +
        o +
        (group ? '#group-' + group : ''),
    );
    await expect(p.locator('#pbl')).toHaveAttribute('aria-busy', 'false', { timeout: 14000 });
    return p;
  };
  const shots = process.env.ZHIBAN_R4_SCREENSHOTS;
  try {
    const tp = await page(teacher);
    await tp.locator('.project-editor > summary').click();
    await tp.getByText('情境、评价与指导设置', { exact: true }).click();
    await tp.getByText('载入传感器模拟案例', { exact: true }).click();
    await tp.getByText('读取本班发布资料', { exact: true }).click();
    await tp.getByLabel('固定课程依据').selectOption(pin);
    await tp.getByLabel('单次指导上限').selectOption('2');
    await tp.getByRole('button', { name: '创建项目', exact: true }).click();
    await tp.getByText('发布项目版本', { exact: true }).click();
    await expect(tp.getByText('建立小组', { exact: true })).toBeVisible({ timeout: 15000 });
    const project = (await send(base, teacher)).rows[0];
    const create = await send(base, teacher, {
      type: 'CREATE_GROUP',
      projectId: project.id,
      name: '轮班核对组',
      members: [student.member, peer.member],
    });
    const id = create.id;
    const details = () => send(base + '?group=' + id, student);
    const log = (actor = student) => send(base + '?group=' + id + '&kind=HANDOFF', actor);
    const rev = async () => (await details()).group.revision;
    const task = 'task-1';
    const step = async (action: string, extra = {}) => ({
      type: 'PROJECT_STEP',
      task,
      id,
      action,
      note: '模拟记录交接',
      revision: await rev(),
      ...extra,
    });
    const guide = async (count = 2) => ({
      type: 'PBL_GUIDE',
      id,
      task,
      count,
      route: 'CONCEPT',
      level: '分步指导',
      revision: await rev(),
    });
    const off = await send(tutor, student, await guide());
    assert.equal(off.steps.length, 1);
    assert.equal(off.steps[0].status, 'SEARCH_ONLY');
    if (closeout) {
      for (const route of ['DIRECTION', 'CONCEPT', 'VERIFY', 'QUALITY', 'TIME', 'TEAM', 'HELP']) {
        const fallback = await send(tutor, student, { ...(await guide()), route });
        assert.equal(fallback.steps[0].status, 'SEARCH_ONLY');
      }
      console.log('PASS disabled role fallback on all routes');
    }
    const policy = await send(tutor + '?mode=TEACHER', teacher);
    await send(tutor, teacher, {
      type: 'SET_POLICY',
      mode: 'TEACHER',
      enabled: !recoveryOnly,
      ...(closeout ? { peerEnabled: true } : {}),
      revision: policy.policy.revision,
      guidance:
        '用青藤核对法说明一次编号核查，保留方法名。只写两句中文，不加标题、书名号、引文或编号，不代写报告。',
    });
    console.log(
      'PASS teacher browser design + publication, fixed source, model off and human fallback',
    );
    type GuidanceStep = {
      role: string;
      status: string;
      model: string | null;
      calls: number | null;
      continued: boolean;
      elapsed: number | null;
      failure: string | null;
      filterReason?: string;
      sources: { pin: string }[];
      explanation: string | null;
    };
    const failures: string[] = [];
    const auditRoute = (route: string, result: { steps: GuidanceStep[] }, names: string[]) => {
      const answers = new Set<string>();
      console.log(
        'ROUTE',
        route,
        JSON.stringify(
          result.steps.map((s: GuidanceStep) => [
            s.role,
            s.status,
            s.model,
            s.elapsed,
            s.calls,
            s.continued,
            s.failure,
            s.filterReason,
          ]),
        ),
      );
      const ok =
        result.steps.length === 2 &&
        result.steps.every((s: GuidanceStep, i: number) => {
          if (
            s.status !== 'AI' ||
            s.model !== 'glm-5.3' ||
            s.calls !== 1 ||
            s.role !== names[i] ||
            s.continued !== (i === 1) ||
            s.sources[0]?.pin !== pin ||
            !s.explanation ||
            /私人疑问不应导出|实际贡献是核对两组模拟读数|脱敏读数案例/.test(s.explanation)
          )
            return false;
          answers.add(s.explanation);
          console.log('SYNTHETIC', route, s.role, JSON.stringify(s.explanation));
          return true;
        });
      if (!ok || answers.size !== 2) failures.push(route);
    };
    if (sample) {
      const route = process.env.ZHIBAN_R4_ROUTE;
      if (route === 'HELP_FIRST') {
        const result = await send(tutor, peer, { ...(await guide(1)), route: 'HELP' });
        const [s] = result.steps;
        console.log('HELP_FIRST', s.role, s.status, s.model, s.calls, s.filterReason);
        assert.equal(result.steps.length, 1);
        assert(
          s.role === 'SUPPORT' &&
            s.status === 'AI' &&
            s.model === 'glm-5.3' &&
            s.calls === 1 &&
            s.continued === false &&
            s.sources[0]?.pin === pin,
        );
        assert.match(s.explanation, /编号|读数|仪表/);
        console.log('SYNTHETIC HELP_FIRST', JSON.stringify(s.explanation));
        assert.deepEqual(errors, []);
        return;
      }
      const choices = {
        VERIFY: ['COACH', 'REVIEW'],
        TEAM: ['PEER', 'SUPPORT'],
        HELP: ['SUPPORT', 'PROJECT'],
        CONCEPT: ['SUBJECT', 'COACH'],
      };
      assert(
        route === 'VERIFY' ||
          route === 'TEAM' ||
          route === 'HELP' ||
          route === 'CONCEPT' ||
          route === 'HELP_AND_CONCEPT',
      );
      const pairs =
        route === 'HELP_AND_CONCEPT' ? (['HELP', 'CONCEPT'] as const) : ([route] as const);
      for (const name of pairs) {
        const result = await send(tutor, name === 'CONCEPT' ? student : peer, {
          ...(await guide()),
          route: name,
        });
        auditRoute(name, { steps: result.steps }, choices[name]);
      }
      assert.deepEqual(errors, []);
      assert.deepEqual(failures, []);
      return;
    }
    const claim = await step('CLAIM');
    const race = await Promise.all([student, peer].map((w) => http(base, w, claim)));
    assert.deepEqual(race.map((x) => x.status).sort(), [200, 409]);
    const [first, second] = race[0].status === 200 ? [student, peer] : [peer, student];
    const release = await step('RELIEF', {
      parent: (await log()).rows[0].id,
      note: '轮班临时缺席，开放重新认领',
    });
    assert.equal((await http(base, second, release)).status, 403);
    await send(base, teacher, release);
    await send(base, second, await step('CLAIM'));
    assert.equal((await http(base, teacher, { ...release, revision: await rev() })).status, 409);
    await send(base, second, await step('RELEASE'));
    await send(base, first, await step('CLAIM'));
    assert.equal((await details()).confirmations.length, 0);
    console.log(
      'PASS absence relief, denied peer, stale reference refused, voluntary replacement without confirmation',
    );
    const save = async (actor: typeof student, version: number) =>
      send(base, actor, {
        type: 'SAVE_WORK',
        id,
        revision: await rev(),
        work: {
          answers: {
            'task-1': '记录 18、22、18，核对编号。',
            'task-2': '仪表切换或偶发变化',
            'task-3': version === 1 ? '待核对' : '按相同编号复核前后记录，区分事实与假设。',
          },
          reflection: '比较同一来源，版本' + version,
        },
      });
    await save(first, 1);
    const hand = await step('HANDOFF', {
      basis: '青藤核对法',
      issues: '中间编号未复核',
      next: '按编号分组',
      contribution: '录入模拟读数',
      level: '独立尝试',
    });
    const key = v7();
    const receipt = await send(base, first, hand, key);
    assert.deepEqual(await send(base, first, hand, key), receipt);
    const parent = (await log()).rows[0].id;
    assert.equal((await http(base, first, await step('ACCEPT', { parent }))).status, 403);
    await send(base, second, await step('OBJECT', { parent }));
    await send(base, first, await step('ADD', { parent }));
    await send(base, first, await step('WINDOW', { note: '下班后核对，缺席时请先保留编号' }));
    assert.equal((await http(base, second, await step('AMEND', { parent }))).status, 403);
    await send(base, first, await step('AMEND', { parent, note: '实际贡献是核对两组模拟读数' }));
    await send(
      base,
      first,
      await step('SHARE', { conditions: '同一测点', consent: true, note: '脱敏读数案例' }),
    );
    const shared = (await log()).rows[0].id;
    await send(
      base,
      second,
      await step('COMPARE', { parent: shared, conditions: '相同班次', note: '同伴比较内容' }),
    );
    await send(base, teacher, await step('FEATURE', { parent: shared, note: '关注测点条件' }));
    const sp = await page(second, id);
    const box = sp.locator('.pbl-exchange');
    await box.locator('summary').first().click();
    await expect(box).toContainText('实际贡献是核对两组模拟读数', { timeout: 12000 });
    await expect(box).toContainText('脱敏读数案例');
    await expect(box).toContainText('对应原作 v' + receipt.workRevision);
    await box.getByLabel('查看贡献记录').selectOption('mine');
    await expect(box.getByText('脱敏读数案例', { exact: true })).toBeHidden();
    await expect(box.getByText('同伴比较内容', { exact: true })).toBeVisible();
    await box.getByLabel('查看贡献记录').selectOption('');
    await expect(box.getByText('比较与互评', { exact: true })).toBeVisible();
    const accepted = sp.waitForResponse(
      (r) => r.url().endsWith(base) && r.request().method() === 'POST',
    );
    await box.getByText('接受交接', { exact: true }).click();
    assert.equal((await accepted).status(), 200);
    await expect(sp.locator('#pbl')).toHaveAttribute('aria-busy', 'false');
    await expect(box).toContainText('录入模拟读数', { timeout: 12000 });
    assert.equal((await log()).rows[0].facts.action, 'ACCEPT');
    assert.equal((await details()).confirmations.length, 0);
    console.log(
      'PASS concurrent claim, replay, objection, supplement, mobile handover, no proxy confirmation',
    );
    await send(base, first, await step('WITHDRAW', { parent: shared }));
    for (const who of [second, teacher])
      assert(!/脱敏读数案例|同伴比较内容|关注测点条件/.test(JSON.stringify(await log(who))));
    await sp.reload();
    await sp.locator('.pbl-exchange summary').first().click();
    await expect(box).toContainText('录入模拟读数', { timeout: 12000 });
    await expect(box).not.toContainText('脱敏读数案例');
    console.log(
      'PASS mobile schedule, evidence amendment, comparison, teacher selection and withdrawn thread',
    );
    if (recoveryOnly) {
      const moment = sp.locator('.pbl-now');
      await moment.getByRole('button', { name: '开始即时自评' }).click();
      for (const name of ['对下一步的把握 2', '此刻的心情 3', '当前任务难度 5'])
        await moment.getByRole('radio', { name, exact: true }).check();
      await moment.getByRole('button', { name: '记录此刻' }).click();
      await expect(moment).toContainText('本阶段今天已记录');
      await moment.getByText('我的学习韧性热力图', { exact: true }).click();
      await moment.locator('.pbl-heat button').first().click();
      await expect(moment.locator('output')).toContainText('心情 3');
      const url = base + '?group=' + id;
      assert.equal((await send(url, second)).moments.rows.length, 1);
      assert.equal((await send(url, first)).moments.rows.length, 0);
      assert.equal((await send(url, teacher)).moments, undefined);
      if (process.env.ZHIBAN_R71_EVIDENCE)
        await moment
          .locator('.pbl-heat')
          .screenshot({ path: join(process.env.ZHIBAN_R71_EVIDENCE, 'private.png') });
      await expect(moment.locator('[data-level="5"]').first()).toHaveCSS(
        'background-color',
        'rgb(7, 78, 73)',
      );
      assert(await moment.evaluate((n) => n.scrollWidth <= n.clientWidth + 1));
      console.log(
        'PASS installed HTTP: optional private EMA before study, mobile heatmap, teacher and peer excluded',
      );
    }
    const studyUrl = base + '?group=' + id + '&kind=STUDY';
    const studyView = (who = teacher) => send(studyUrl, who);
    const openStudy = async (revision: string) => {
      const created = await send(base, teacher, {
        type: 'CREATE_STUDY',
        id,
        revision,
        title: '合成研究' + revision,
        purpose: '观察学习恢复过程',
        invitation: '仅合成样本，退出后排除',
        instrument: '合成练习题',
        items: [{ id: 'q1', prompt: '现在能否继续', reverse: false }],
        plan: {
          version: 'v' + revision,
          approved: true,
          dimensions: ['GOAL', 'RESUME', 'STRATEGY', 'TRANSFER', 'ATTEMPT'],
          condition: 'SEQUENCE',
          scope: '固定模拟小组',
          retention: '验收后销毁',
          limits: '仅描述，不做推论',
        },
      });
      await send(base, teacher, {
        type: 'SET_STUDY_ARM',
        id,
        study: created.study,
        revision: '1',
        arm: 'SUPPORT',
      });
      return created.study;
    };
    const study = await openStudy('0');
    const phase = async (phase: string) =>
      send(base, teacher, {
        type: 'SET_STUDY_PHASE',
        id,
        study,
        phase,
        revision: (await studyView()).study.revision,
      });
    const consent = { id, study, revision: '1', armRevision: '1' };
    await send(base, first, { ...consent, type: 'STUDY_DECLINE' });
    assert.equal((await http(base, first, { ...consent, type: 'STUDY_CONSENT' })).status, 409);
    await send(base, second, { ...consent, type: 'STUDY_CONSENT' });
    const survey = {
      type: 'STUDY_SURVEY',
      id,
      study,
      revision: '1',
      stage: 'PRE',
      answers: { q1: 2 },
    };
    await send(base, second, survey);
    await phase('ACTIVE');
    const { id: request } = await send(base, second, {
      type: 'REQUEST_SUPPORT',
      id,
      milestone: 'stage-1',
      moment: 'START',
      difficulty: '私人疑问不应导出',
      category: 'TIME',
      confidence: 'UNSURE',
      preference: 'TUTOR',
    });
    const supportUrl = base + '?group=' + id + '&kind=SUPPORT&request=' + request;
    const support = async () => (await send(supportUrl, second)).rows[0];
    assert.equal((await support()).recovery.suggested, 'PLAN');
    const change = async (move: string, extra = {}) => ({
      type: 'RECOVERY_STEP',
      id,
      request,
      move,
      message: '本次调整',
      revision: (await support()).revision,
      ...extra,
    });
    const correct = await change('CORRECT', { category: 'KNOWLEDGE' });
    assert.equal((await http(base, first, correct)).status, 403);
    const results = await Promise.all([http(base, second, correct), http(base, second, correct)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await support()).recovery.suggested, 'RECALL');
    const offer = await change('OFFER', {
      strategy: 'RECALL',
      intensity: '分步指导',
      message: '按来源比较模拟记录',
    });
    assert.equal((await http(base, second, offer)).status, 403);
    const coach = await page(teacher, id);
    if (recoveryOnly) {
      const heat = coach.locator('.pbl-heat');
      await expect(heat).toContainText('班级韧性热力图');
      await heat.locator('button').first().click();
      await expect(heat.locator('output')).toContainText('主动求助 1 次');
      if (process.env.ZHIBAN_R71_EVIDENCE)
        await heat.screenshot({ path: join(process.env.ZHIBAN_R71_EVIDENCE, 'teacher.png') });
      await expect(heat.locator('[data-level="1"]').first()).toHaveCSS(
        'background-color',
        'rgb(210, 239, 233)',
      );
      console.log('PASS installed HTTP: teacher support heatmap reads actual class events');
    }
    await coach.getByText('选择支持策略', { exact: true }).click();
    await expect(coach.getByLabel('支持策略', { exact: true })).toHaveValue('RECALL');
    await coach.getByLabel('指导强度', { exact: true }).selectOption('分步指导');
    await coach.getByLabel('具体下一步', { exact: true }).fill('按来源比较模拟记录');
    await coach.getByText('发送本次建议', { exact: true }).click();
    await expect(coach.getByText('按来源比较模拟记录', { exact: true }).first()).toBeVisible({
      timeout: 15000,
    });
    const active = (await support()).recovery.proposal;
    assert.equal(active.code, 'RECALL');
    const linked = async (count: number) => ({
      ...(await guide(count)),
      support: request,
      offer: active.version,
    });
    await send(base, second, await change('SKIP'));
    assert.equal((await http(tutor, second, await linked(1))).status, 409);
    await sp.reload();
    await sp.getByText('采用建议', { exact: true }).click();
    await expect(sp.getByText('按建议打开指导', { exact: true })).toBeVisible({ timeout: 15000 });
    await sp.getByText('按建议打开指导', { exact: true }).click();
    await expect(box).toContainText('按教师建议');
    await expect(box).toContainText('专业导师 → 实践教练');
    console.log(
      'PASS independent study, refusal, concurrent correction, teacher suggestion, decline and mobile adoption',
    );
    let verified = false;
    if (!recoveryOnly) {
      let single = await send(tutor, second, await linked(1));
      assert.equal(single.steps.length, 1);
      console.log(
        'Single',
        single.steps[0].status,
        single.steps[0].failure,
        single.steps[0].elapsed,
      );
      if (!closeout && single.steps[0].status === 'UNAVAILABLE') {
        single = await send(tutor, second, await linked(1));
        console.log(
          'Single retry',
          single.steps[0].status,
          single.steps[0].failure,
          single.steps[0].elapsed,
        );
      }
      await expect(box.getByLabel('支架强度')).toHaveValue('分步指导');
      const pair = async () => {
        const pending = sp.waitForResponse(
          (r) => r.url().endsWith(tutor) && r.request().method() === 'POST',
          { timeout: 120000 },
        );
        await box.getByText('两步协同指导', { exact: true }).click();
        const response = await pending;
        assert.equal(response.status(), 200);
        const data = await response.json();
        console.log(
          'Guidance attempt',
          data.steps.map(
            (r: { role: string; status: string; failure: string | null; elapsed: number }) =>
              [r.role, r.status, r.failure, r.elapsed].join(':'),
          ),
        );
        await expect(box.getByText('两步协同指导', { exact: true })).toBeEnabled();
        return data;
      };
      await new Promise((resolve) => setTimeout(resolve, 8000));
      let paired = await pair();
      for (
        let retry = 0;
        !closeout && retry < 2 && paired.steps.at(-1)?.status === 'UNAVAILABLE';
        retry++
      ) {
        await new Promise((resolve) => setTimeout(resolve, 8000));
        paired = await pair();
      }
      verified =
        single.steps[0].status === 'AI' &&
        paired.steps.length === 2 &&
        paired.steps[1].status === 'AI';
      if (verified) {
        for (const s of [...single.steps, ...paired.steps]) {
          console.log('Guidance', s.role, s.status, s.model, s.elapsed, s.calls, s.continued);
          assert.equal(s.status, 'AI');
          assert.equal(s.sources[0].pin, pin);
        }
        assert.deepEqual(
          paired.steps.map((s: { role: string }) => s.role),
          ['SUBJECT', 'COACH'],
        );
        assert(paired.steps[1].continued);
        assert.match(paired.steps[0].explanation + paired.steps[1].explanation, /青藤/);
        await expect(box).toContainText('实践教练 · 接续上一步');
        if (shots)
          await box
            .locator('aside')
            .first()
            .screenshot({ path: join(shots, 'pbl-roles.png') });
      }
      await box.getByText('撤去提示', { exact: true }).click();
      assert.equal(await box.getByLabel('支架强度').inputValue(), '独立尝试');
      if (closeout) {
        // Two ordinary participants, no account or budget reset. Never retry a paid turn.
        auditRoute('CONCEPT', { steps: paired.steps }, ['SUBJECT', 'COACH']);
        for (const [route, actor, names] of [
          ['DIRECTION', first, ['PROJECT', 'SUBJECT']],
          ['VERIFY', first, ['COACH', 'REVIEW']],
          ['QUALITY', first, ['REVIEW', 'COACH']],
          ['TIME', first, ['PLANNER', 'PROJECT']],
          ['TEAM', second, ['PEER', 'SUPPORT']],
          ['HELP', second, ['SUPPORT', 'PROJECT']],
        ] as const) {
          auditRoute(
            route,
            { steps: (await send(tutor, actor, { ...(await guide()), route })).steps },
            [...names],
          );
        }
        if (!failures.some((x) => ['DIRECTION', 'VERIFY', 'QUALITY', 'TIME'].includes(x))) {
          const limit = await send(tutor, first, await guide(1));
          console.log('BUDGET', limit.steps[0].status);
          if (limit.steps[0].status !== 'LIMIT') failures.push('budget');
        }
        const cancelKey = v7();
        const turn = send(tutor, second, await guide(1), cancelKey);
        await new Promise((resolve) => setTimeout(resolve, 850));
        await send(tutor, second, { type: 'PBL_CANCEL' }, cancelKey);
        const stopped = await turn;
        console.log('CANCEL', stopped.cancelled, stopped.steps.length);
        if (!stopped.cancelled || stopped.steps.length) failures.push('cancel');
      }
    }
    for (const actor of [foreign, outsider, actors[6]]) {
      assert([403, 404].includes((await http(tutor, actor, await guide())).status));
      assert(
        [403, 404].includes((await http(base + '?group=' + id + '&kind=HANDOFF', actor)).status),
      );
    }
    await send(
      base,
      teacher,
      await step('COORDINATE', { note: '轮班成员可异步补充记录，等待各人核对。' }),
    );
    const help = await send(base, first, {
      type: 'REQUEST_SUPPORT',
      id,
      milestone: 'stage-1',
      moment: 'START',
      difficulty: '如何核对来源',
      confidence: 'UNSURE',
      preference: 'TEACHER',
    });
    const req = (await send(base + '?group=' + id + '&kind=SUPPORT', teacher)).rows[0];
    assert.equal((await send(base + '?group=' + id + '&kind=SUPPORT', second)).rows.length, 1);
    assert.equal(req.facts.taskRef.task, task);
    assert.equal(req.facts.taskRef.action, 'ADD');
    assert(!('note' in req.facts.taskRef));
    await send(base, teacher, {
      type: 'REPLY_SUPPORT',
      id,
      request: help.id,
      revision: req.revision,
      message: '请将编号拆列比较。',
    });
    const metrics = (await support()).guides;
    if (recoveryOnly) assert.equal(metrics?.length ?? 0, 0);
    else assert(metrics.length >= 2 && !JSON.stringify(metrics).includes('青藤'));
    await send(base, teacher, {
      type: 'REPLY_SUPPORT',
      id,
      request,
      revision: (await support()).revision,
      message: '核实记录再修改',
    });
    await send(base, second, await change('PAUSE'));
    const plan = await change('PLAN', { message: '晚班后十分钟按编号分列' }),
      once = v7();
    const planned = await send(base, second, plan, once);
    assert.deepEqual(await send(base, second, plan, once), planned);
    await send(base, second, await change('TRY'));
    await send(base, second, {
      type: 'CHECK_SUPPORT',
      id,
      request,
      revision: (await support()).revision,
      outcome: 'RESUMED',
      message: '可以继续',
    });
    const review = {
      type: 'REVIEW_SUPPORT',
      id,
      request,
      revision: (await support()).revision,
      outcome: 'CONFIRMED',
      message: '已核对修订',
      minutes: 3,
    };
    assert.equal((await http(base, teacher, review)).status, 409);
    await save(second, 2);
    const submit = async () => ({ id, revision: await rev(), type: 'SUBMIT_GROUP' });
    const confirm = async (w: typeof student) =>
      send(base, w, { id, revision: await rev(), type: 'CONFIRM_WORK' });
    await confirm(first);
    assert.equal((await http(base, first, await submit())).status, 409);
    await confirm(second);
    const evaluation = async () => {
      const s = await send(base, first, await submit());
      await send(base, teacher, {
        type: 'PUBLISH_EVALUATION',
        id: s.id,
        revision: '0',
        score: 78,
        feedback: '补充模拟反例并注明来源。',
        reason: '',
      });
      return s.id;
    };
    const reviewed = await evaluation();
    assert.equal((await support()).comparison.changed, true);
    await send(base, teacher, { ...review, submission: reviewed });
    assert.equal((await support()).recovery.reviewed, true);
    assert.equal((await http(tutor, second, await linked(1))).status, 409);
    await save(second, 3);
    await confirm(first);
    await confirm(second);
    await evaluation();
    const transfer = await step('TRANSFER', {
      note: '只向教师说明的独立温度记录推断',
      basis: '对照同一测点的读数',
      level: '独立尝试',
    });
    await send(base, second, transfer);
    assert.equal((await log(teacher)).rows[0].facts.note, transfer.note);
    assert(!JSON.stringify(await log(first)).includes(transfer.note));
    const revisit = await step('REVISIT', {
      parent: (await log(second)).rows[0].id,
      note: '反向对照',
      basis: '对照相同编号',
      level: '独立尝试',
    });
    assert.equal((await http(base, first, revisit)).status, 403);
    assert.equal((await http(base, second, revisit)).status, 409);
    console.log('PASS delayed transfer owner and early access denial');
    assert.equal((await details()).rows.length, 2);
    const revs = await send(base + '?group=' + id + '&kind=REVISIONS', teacher);
    assert.notEqual(revs.rows[0].work.reflection, revs.rows[1].work.reflection);
    console.log(
      'PASS teacher support, two confirmations, evaluation and resubmission, revision contrast, private transfer',
    );
    assert.equal((await support()).transfer.level, '独立尝试');
    await phase('POST');
    await send(base, second, { ...survey, revision: '2', stage: 'POST', answers: { q1: 4 } });
    await phase('CLOSED');
    const research = await studyView();
    assert.equal(research.declined, 1);
    assert.equal(research.rows.length, 1);
    const evidence = research.rows[0].observations;
    assert.equal(evidence.STRATEGY, 'RECALL@r5.1');
    assert.equal(evidence.TRANSFER, 1);
    assert.equal(evidence.GOAL, 1);
    if (verified) {
      assert(evidence.guide_single >= 1);
      assert(evidence.guide_paired >= 1);
    }
    assert.equal(evidence.teacher_reviews, 1);
    const data = {
      id,
      study,
      datasetDigest: research.datasetDigest,
      revision: research.study.revision,
    };
    assert.equal((await http(base, teacher, { ...data, type: 'EXPORT_STUDY' })).status, 409);
    await send(base, teacher, {
      ...data,
      type: 'REVIEW_STUDY',
      message: '描述性统计，不能判断因果',
    });
    const exportKey = v7();
    const exp = { ...data, type: 'EXPORT_STUDY', revision: (await studyView()).study.revision };
    const csv = (await send(base, teacher, exp, exportKey)).download.text;
    assert(csv.includes('RECALL@r5.1') && csv.includes('TRANSFER'));
    for (const forbidden of [
      second.member,
      first.member,
      request,
      active.version,
      '私人疑问',
      '晚班后',
      '核实记录',
      study,
      id,
    ])
      assert(!csv.includes(forbidden));
    const nextStudy = await openStudy('1');
    assert.notEqual(nextStudy, study);
    assert.equal((await studyView(second)).participant.consented, false);
    assert.equal((await studyView()).rows.length, 0);
    assert.equal((await http(base, second, { ...survey, study: nextStudy })).status, 409);
    await send(base, second, { type: 'STUDY_WITHDRAW', study, id, revision: '3' });
    const prior = await send(studyUrl + '&study=' + study, teacher);
    assert.equal(prior.rows.length, 0);
    assert(prior.review.stale);
    assert.equal(
      (await http(base, teacher, exp, 'POST', { 'x-zhiban-command': exportKey })).status,
      409,
    );
    assert.equal((await support()).recovery.reviewed, true);
    await send(base, second, await change('PLAN', { message: '撤回后正常学习' }));
    console.log(
      'PASS prior and subsequent work, review, independent observation, consent isolation, CSV, withdrawal and rejected replay',
    );
    if (recoveryOnly) {
      const trend = (await send(supportUrl, teacher)).classTrend;
      assert(trend.rows.some((r: { requests: number }) => r.requests > 0));
      assert(trend.rows.every((r: { late: number }) => r.late === 0));
      assert.equal((await send(supportUrl, second)).classTrend, null);
      const priorRounds = (await support()).rounds;
      assert.equal(priorRounds.at(-1).review.submission, reviewed);
      assert.equal(priorRounds.at(-1).report, 'RESUMED');
      assert.equal(priorRounds.at(-1).submission.version, '2');
      assert.equal(
        priorRounds.find((r: { choice: string }) => r.choice === 'ADOPT').offer.code,
        'RECALL',
      );
      await send(base, second, await change('PAUSE'));
      const paused = await support();
      assert(
        !paused.recovery.reviewed && !paused.recovery.proposal && !paused.rounds.at(-1).submission,
      );
      assert.equal(
        (
          await http(base, teacher, {
            ...review,
            submission: paused.subsequent.id,
            revision: paused.revision,
          })
        ).status,
        409,
      );
      await send(base, second, await change('PLAN', { message: '下班后先读一条记录' }));
      await send(base, second, await change('PLAN', { message: '改到周末先读一条记录' }));
      await send(base, teacher, await change('OFFER', { strategy: 'RESUME', intensity: '轻提示' }));
      await send(base, second, await change('ADOPT'));
      await send(base, second, {
        type: 'CHECK_SUPPORT',
        id,
        request,
        revision: (await support()).revision,
        outcome: 'STUCK',
        message: '需要进一步澄清',
      });
      const stuck = await support();
      assert.equal(stuck.recovery.suggested, 'HUMAN');
      assert.equal(stuck.recovery.proposal.code, 'RESUME');
      await send(base, teacher, await change('OFFER', { strategy: 'HUMAN', intensity: '轻提示' }));
      const adjusted = await support();
      assert.equal(adjusted.recovery.decision, null);
      assert.equal(adjusted.rounds.at(-2).report, 'STUCK');
      assert.equal(adjusted.rounds.at(-1).report, null);
      assert.equal(adjusted.rounds.at(-1).submission, null);
      assert.equal((await http(supportUrl, first)).status, 404);
      for (const p of [sp, coach]) {
        await p.reload();
        const record = p
          .locator('.pbl-support-record')
          .filter({ hasText: '私人疑问不应导出' })
          .first();
        await record.getByText('支持前后对照', { exact: true }).click({ timeout: 15000 });
        await expect(record.locator('.pbl-evidence-round').first()).toContainText('教师接手');
        await expect(record.locator('.pbl-evidence-round').nth(1)).toContainText(
          '本人表示仍有困难',
        );
        await expect(record).toContainText('改到周末先读一条记录');
        await expect(record).toContainText('已核对修订');
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      console.log(
        'PASS R5 mobile + desktop: prior review, pause invalidation, revised plan, persistent difficulty, teacher approved change, missing report and submission, peer denied',
      );
    }
    const initial = (
      await admin.query(
        'SELECT term_id,class_id FROM zhiban_academic.offerings WHERE tenant_id=$1 AND id=$2',
        [tenant, o],
      )
    ).rows[0];
    await manage({
      type: 'CREATE_OFFERING',
      code: 'COPY_R4',
      name: '独立教学班',
      courseId: trial.courseId,
      termId: initial.term_id,
      classId: initial.class_id,
      capacity: 20,
    });
    const other = (
      await admin.query(
        "SELECT id FROM zhiban_academic.offerings WHERE tenant_id=$1 AND code='COPY_R4'",
        [tenant],
      )
    ).rows[0].id;
    const target = path('pbl', other);
    const copy = {
      type: 'COPY_PROJECT',
      source: o,
      project: project.id,
      version: project.published_version,
    };
    assert.equal((await http(target, student, copy)).status, 403);
    const dest = await send(target, teacher, copy);
    const copied = await send(target + '?project=' + dest.id, teacher);
    assert.equal(copied.project.state, 'DRAFT');
    assert.equal(copied.project.design.pathway.pin, null);
    assert.equal(copied.project.design.pathway.limit, 0);
    assert.equal(copied.rows.length, 0);
    assert.equal(copied.project.deadline_at, null);
    assert.equal((await http(target + '?group=' + id + '&kind=HANDOFF', teacher)).status, 404);
    const changed = (await send(base + '?project=' + project.id, teacher)).project;
    const updated = await send(base, teacher, {
      type: 'SAVE_PROJECT',
      id: project.id,
      revision: changed.revision,
      design: { ...changed.design, title: '第二版' },
      allowResubmit: false,
      deadlineAt: null,
    });
    await send(base, teacher, {
      type: 'PUBLISH_PROJECT',
      id: project.id,
      revision: updated.revision,
    });
    assert.equal(String((await details()).version.version), String(copy.version));
    assert.equal((await http(target, teacher, copy)).status, 409);
    await publish('新版传感器读数记录。');
    assert.equal((await http(tutor, student, await guide())).status, 409);
    const enroll = (
      await admin.query(
        'SELECT id,revision::text FROM zhiban_academic.enrollments WHERE tenant_id=$1 AND offering_id=$2 AND membership_id=$3',
        [tenant, o, first.member],
      )
    ).rows[0];
    await manage({ type: 'WITHDRAW', ...enroll });
    assert.equal((await http(base + '?group=' + id + '&kind=HANDOFF', first)).status, 403);
    const course = (
      await admin.query(
        'SELECT revision::text FROM zhiban_academic.courses WHERE tenant_id=$1 AND id=$2',
        [tenant, trial.courseId],
      )
    ).rows[0];
    await manage({
      type: 'ASSIGN_COURSE_TEACHER',
      id: trial.courseId,
      revision: course.revision,
      ownerMembershipId: null,
    });
    assert.equal((await http(target, teacher, copy)).status, 403);
    assert.deepEqual(errors, []);
    if (!recoveryOnly) assert(verified, 'Real guided role sequence incomplete');
    if (closeout) assert.deepEqual(failures, []);
    console.log(
      'PASS independent design draft, pinned group, source change, teacher revocation, enrollment withdrawal, class and tenant isolation',
    );
  } finally {
    for (const ctx of contexts) await ctx.close();
  }
}

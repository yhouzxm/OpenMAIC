import { makeSlideScene, makeDocument } from '../../tests/agent-runtime/_stage-fixtures';
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import type { prepareProductionTeaching } from '../zhiban-deploy/verify-production-teaching';

export async function verifyTeacherSessionReads({
  http,
  actors,
  trial,
  tenant,
}: Awaited<ReturnType<typeof prepareProductionTeaching>>) {
  // Only the disposable install's synthetic teacher is logged out here.
  const teacher = actors[0];
  const identity = '/api/zhiban/identity/';
  const spaces = identity + 'spaces?limit=50';
  const results = '/api/zhiban/course-results/' + tenant + '/offerings/' + trial.offeringId;
  const profile = '/api/zhiban/profile/' + tenant + '/me';
  let failed = 0;
  for (const [label, paths] of [
    ['identity', [spaces, identity + 'me', identity + 'csrf', spaces]],
    ['course', [results, spaces, profile, identity + 'me']],
  ] as const) {
    const counts: Record<number, number> = {};
    for (let i = 0; i < 8; i++) {
      const rows = await Promise.all(paths.map((path) => http(path, teacher)));
      for (const { status } of rows) {
        counts[status] = (counts[status] ?? 0) + 1;
        if (status !== 200) failed++;
      }
    }
    console.log('Session probe', label, counts);
  }
  assert.equal((await http(spaces)).status, 401);
  assert.equal((await http(identity + 'logout', teacher, {})).status, 204);
  assert.equal((await http(spaces, teacher)).status, 401);
  assert.equal(failed, 0);
  console.log('PASS concurrent reads, anonymous denial and revocation');
}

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
  const phaseOne = process.env.ZHIBAN_TEACHER_PHASE_ONE === '1';
  try {
    if (evidence) await mkdir(evidence, { recursive: true });
    const page = await context.newPage();
    const [teacher, student] = actors;
    const api = '/api/zhiban/workspace/' + tenant + '/';
    const tasks = await http(api + 'tasks', student);
    assert.equal(tasks.status, 200);
    const task = (
      tasks.json as {
        rows: {
          id: string;
          version: number;
          title: string;
          submitted: number;
          feedback: boolean;
        }[];
      }
    ).rows.find((r) => r.submitted && !r.feedback);
    assert(task);
    const target = { offering: trial.offeringId, activity: task.id, version: task.version };
    const prep = await http(api + 'support', student, { ...target, action: 'CONTEXT' });
    assert.equal(prep.status, 200);
    const created = await http(api + 'support', student, {
      ...target,
      action: 'SEND',
      token: (prep.json as { token: string }).token,
      confirmed: true,
      difficulty: null,
      message: '怎样记录两次测量的差异？',
    });
    assert.equal(created.status, 200);
    await page.goto(origin + '/zhiban');
    await page.getByRole('textbox', { name: '账号', exact: true }).fill(teacher.uid);
    await page.getByLabel('密码', { exact: true }).fill(teacher.password);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    const catalog = page.getByRole('link', { name: '试用课程：机电入门', exact: true });
    await expect(catalog).toBeVisible();
    const errors: string[] = [];
    const layoutIssues: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const third = process.env.ZHIBAN_TEACHER_PHASE_THREE === '1';
    const fourth = process.env.ZHIBAN_TEACHER_PHASE_FOUR === '1';
    if (fourth || third || process.env.ZHIBAN_TEACHER_PHASE_TWO === '1') {
      const base = origin + '/zhiban/teacher/courses/' + trial.courseId;
      const query = '?space=' + tenant + '&offering=' + trial.offeringId;
      const capture = async (name: string) => {
        for (const width of [1366, 375, 768, 320]) {
          await page.setViewportSize({ width, height: 812 });
          if (fourth) await page.mouse.move(0, 0);
          await page.evaluate(() => window.scrollTo(0, 0));
          const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          if (third && name === '空章节') {
            const rects = await page
              .locator('.outline-browse-actions button')
              .evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect().toJSON()));
            if (rects.length === 2) {
              const [a, b] = rects;
              assert(
                a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
                'chapter actions overlap',
              );
            }
          }
          if (over > 0) layoutIssues.push(name + width + ' overflow ' + over);
          if (evidence && [1366, 375].includes(width))
            await page.screenshot({
              path: join(evidence, name + '-' + width + '.png'),
              animations: 'disabled',
            });
        }
        console.log('LAYOUT', name);
      };
      if (fourth) {
        const open = async (part: string, name: string, selector: string, hash = '') => {
          if (hash) {
            const tab = page.locator('.analytics-tabs [data-view="' + hash.slice(1) + '"]');
            await tab.click();
            await expect(tab).toHaveAttribute('aria-current', 'true');
            await expect(page.locator('#analytics')).toHaveAttribute('data-view', hash.slice(1));
          } else await page.goto(base + '/' + part + query);
          await expect(page.locator(selector).first()).toBeVisible({ timeout: 12000 });
          await expect(page.locator('main').first()).not.toHaveAttribute('aria-busy', 'true');
          await capture(name);
        };
        await open('analytics', '参与总览', '.analysis-totals');
        await open('analytics', '目标复盘', '.analysis-check, .analytics-tools', '#objectives');
        await open('analytics', '跟进历史', '#analytics .analytics-tools', '#cases');
        await open('risk', '核实线索', '#risk .zb-record-query');
        await page.getByRole('button', { name: '规则设置', exact: true }).click();
        await expect(page.locator('#risk input[type=checkbox]').first()).toBeVisible();
        await capture('规则设置');
        await open('remediation', '补学计划', '#remediation > section');
        await open('learning-profile', '观察名单', '.observation-person');
        await page
          .locator('.observation-person')
          .filter({ hasText: '陈同学' })
          .getByRole('button', { name: '查看证据画像', exact: true })
          .click();
        await expect(page.getByText('查看来源证据', { exact: true })).toBeVisible();
        const studentHash = new URL(page.url()).hash;
        assert.match(studentHash, /^#student-/);
        await capture('个人证据');
        await page.locator('.observation-tabs a').nth(1).click();
        await expect(page.locator('#ema .dimension-grid section')).toHaveCount(6);
        assert.equal(new URL(page.url()).hash, studentHash);
        await expect(page.locator('#ema h2').first()).toHaveText('陈同学');
        await capture('六维证据');
        await page.getByRole('button', { name: 'EMA 分析作业', exact: true }).click();
        await expect(page.locator('#ema')).toHaveAttribute('aria-busy', 'false');
        await capture('分析作业');
        await page.locator('.observation-tabs a').first().click();
        await expect(page.getByText('查看来源证据', { exact: true })).toBeVisible();
        assert.equal(new URL(page.url()).hash, studentHash);
        await open('evidence-profile', '证据名单', '.ema-roster-student');
        await page.locator('.ema-roster-student').first().click();
        await expect(page.locator('.dimension-grid')).toBeVisible();
        await page.locator('.observation-tabs a').last().click();
        await expect(page.getByLabel('跟进原因', { exact: true })).toBeVisible();
        assert.deepEqual(errors, []);
        assert.deepEqual(layoutIssues, []);
        console.log(
          'PASS phase 4 teacher observation, EMA, support, review and responsive layouts',
        );
        return;
      }
      const path = (domain: string) =>
        '/api/zhiban/' + domain + '/' + tenant + '/offerings/' + trial.offeringId;
      const call = async (domain: string, body?: object) => {
        const response = await http(path(domain), teacher, body);
        assert.equal(response.status, 200, domain + ' ' + response.status);
        return response.json as {
          id: string;
          resources: Array<{ id: string; revision: string }>;
          choices: Array<{ resourceId: string; publicationId: string }>;
        };
      };
      const author = path('authoring');
      const stageResponse = await http(author + '/native/api/stages', teacher, {
        name: '交接记录复核',
      });
      assert.equal(stageResponse.status, 201);
      const stageId = (stageResponse.json as { stage: { id: string } }).stage.id;
      const doc = makeDocument(stageId, '交接记录复核', [
        makeSlideScene('shift-report', stageId, 0, '读数与时间'),
      ]);
      const saved = await page.evaluate(
        async ({ url, doc }) => {
          const headers = { 'x-zhiban-request': 'identity-v1' };
          const { csrfToken } = await (
            await fetch('/api/zhiban/identity/csrf', { headers })
          ).json();
          return (
            await fetch(url, {
              method: 'PUT',
              headers: {
                ...headers,
                'x-zhiban-csrf': csrfToken,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(doc),
            })
          ).status;
        },
        { url: author + '/native/api/stages/' + stageId, doc },
      );
      assert.equal(saved, 200);
      const snapshot = await http(author + '/snapshot', teacher, { type: 'PREVIEW', stageId });
      assert.equal(snapshot.status, 200);
      const adopted = await http(author + '/snapshot', teacher, {
        type: 'ADOPT',
        stageId,
        sourceDigest: (snapshot.json as { sourceDigest: string }).sourceDigest,
      });
      assert.equal(adopted.status, 200);
      const resource = adopted.json as { id: string };
      const published = await http(author + '/review', teacher, {
        type: 'PUBLISH_CONTENT',
        id: resource.id,
        revision: '1',
      });
      assert.equal(published.status, 200);
      if (third) {
        const open = async (part: string) => {
          await page.setViewportSize({ width: 1366, height: 812 });
          await page.goto(base + part + query);
          if (!part) await expect(page.locator('.outline-overview-meta')).not.toBeEmpty();
        };
        const click = async (name: string) =>
          page.getByRole('button', { name, exact: true }).first().click({ timeout: 5000 });
        const title = '读数与交接';
        await open('');
        await expect(page.getByLabel('内容类型', { exact: true })).toHaveCount(0);
        await expect(page.getByText('新建章节', { exact: true })).toBeVisible();
        await capture('空章节');
        const chapter = crypto.randomUUID();
        const outline = path('learning') + '/outline';
        const current = (await http(outline, teacher)).json as { revision: string };
        const savedOutline = await http(outline, teacher, {
          type: 'SAVE_OUTLINE',
          revision: current.revision,
          chapters: [
            {
              id: chapter,
              title,
              units: [
                {
                  id: crypto.randomUUID(),
                  title: '交接记录复核',
                  kind: 'LECTURE',
                  target: resource.id,
                },
                { id: crypto.randomUUID(), title: task.title, kind: 'ACTIVITY', target: task.id },
              ],
            },
          ],
        });
        assert.equal(savedOutline.status, 200, JSON.stringify(savedOutline.json));
        await open('');
        await capture('待发布');
        await click('编辑课程结构');
        await capture('编排');
        page.once('dialog', (d) => d.accept());
        await click('发布已保存目录');
        await expect(page.locator('.outline-overview-meta')).toContainText('学生当前可见');
        await open('');
        if (!(await page.locator('details.outline-chapter[open]').count()))
          await click('全部展开／收起');
        await capture('章节');
        await click('学生视角预览');
        await expect(page.locator('.is-preview')).toBeVisible();
        await capture('学生视角');
        await open('/learning-center');
        await expect(page.locator('.published-view')).toContainText('只读预览');
        await capture('发布预览');
        await open('/resources');
        await expect(page.locator('.resource-row').first()).toBeVisible();
        await capture('课程资源');
        await click('资料文件');
        await capture('资料文件');
        await open('/agents');
        await expect(page.locator('.lesson-model-note')).not.toBeEmpty();
        await capture('AI备课');
        await click('手工编辑讲义');
        await expect(page.locator('.lesson-library')).toHaveAttribute('open');
        await page.goto(base + '/agents' + query + '&chapter=' + chapter);
        await expect(page.locator('.lesson-destination')).toContainText(title);
        await capture('章节备课');
        await page.getByText('← 返回原章', { exact: true }).click();
        await expect(page.locator('.is-editing')).toBeVisible();
        await open('/classrooms');
        await click('新建课堂');
        await capture('新建课堂');
        await click('取消');
        await expect(page.locator('.classroom-create')).toBeHidden();
        await click('新建课堂');
        await page.getByLabel('新课堂标题', { exact: true }).fill(title);
        await click('创建课堂草稿');
        const card = page.locator('[data-classroom]').filter({ hasText: title }).first();
        await expect(card).toBeVisible();
        await card.getByText('发布课堂', { exact: true }).click();
        const choice = card.getByLabel('课堂 ' + title + ' 派发目标');
        const lecture = choice
          .locator('option')
          .filter({ hasText: /^讲义 · .* · v1$/ })
          .first();
        await choice.selectOption(await lecture.getAttribute('value', { timeout: 5000 }));
        page.once('dialog', (d) => d.accept());
        await card.getByText('派发所选任务', { exact: true }).click();
        await expect(card).toContainText('当前任务');
        await expect(page.locator('#course-classroom-dispatch')).toHaveAttribute(
          'aria-busy',
          'false',
        );
        await capture('课堂活动');
        await open('/classroom-plan');
        await expect(page.locator('#flow')).toHaveAttribute('aria-busy', 'false');
        await click('实验报告');
        await capture('实验报告入口');
        await click('课堂教案');
        await page.getByLabel('选择课堂', { exact: true }).selectOption({ label: title });
        await expect(page.locator('#flow .flow-panel').first()).toBeVisible();
        await page.getByLabel('环节类型', { exact: true }).selectOption('LAB');
        await expect(page.getByLabel('实验数据来源', { exact: true })).toHaveValue('MANUAL');
        await expect(page.getByLabel('环节目标', { exact: true })).not.toHaveValue('');
        await capture('教案与实验');
        await open('/pbl');
        await page.locator('.project-editor > summary').click();
        await page.getByText('情境、评价与指导设置', { exact: true }).click();
        await page.getByText('载入传感器模拟案例', { exact: true }).click();
        await click('创建项目');
        await click('发布项目版本');
        await page.locator('.group-editor > summary').click({ timeout: 5000 });
        await page.getByLabel('小组名称', { exact: true }).fill('交接一组');
        await page.getByLabel('陈同学', { exact: true }).check();
        await page.getByLabel('已核对小组名单及共享成果交接范围', { exact: true }).check();
        await click('建立小组');
        await click('返回项目');
        await expect(page.locator('.practice-row').first()).toContainText('当前成果确认 0/1');
        await capture('项目小组');
        await click('全部项目');
        await expect(page.getByText('打开项目', { exact: true }).first()).toBeVisible();
        await capture('PBL项目');
        assert.deepEqual(errors, []);
        assert.deepEqual(layoutIssues, []);
        console.log('PASS phase three');
        return;
      }
      const choice = (await call('course-results')).choices.find(
        (c) => c.resourceId === resource.id,
      );
      assert(choice, 'published course resource');
      const enable = await http(
        path('classroom-ai') +
          '/resources/' +
          resource.id +
          '/publications/' +
          choice.publicationId +
          '/policy',
        teacher,
        { enabled: true, revision: '0' },
      );
      assert.equal(enable.status, 200, JSON.stringify(enable.json));
      const activity = (await call('learning', {
        type: 'CREATE_ACTIVITY',
        title: '交接记录反思',
        prompt: '说明读数变化以及需要复核的环节。',
        deadlineAt: null,
        allowResubmit: true,
        maxAttempts: 3,
      })) as unknown as { id: string; revision: string };
      await call('learning', {
        type: 'PUBLISH_ACTIVITY',
        id: activity.id,
        revision: activity.revision,
      });
      await page.goto(base + query);
      const nav = page.getByRole('navigation', { name: '课程内导航' });
      const resultLink = nav.getByRole('link', {
        name: '课堂结果',
        exact: true,
        includeHidden: true,
      });
      await expect(resultLink).toHaveCount(1);
      await page.goto(new URL((await resultLink.getAttribute('href'))!, origin).href);
      await expect(nav.locator('a[aria-current="page"]')).toContainText('课堂结果');
      await expect(page.getByText('尚无正式成果提交。')).toBeVisible();
      await expect(nav.locator('.teacher-group')).toHaveCount(5);
      await capture('课堂结果');
      await page.getByText('配置成果任务', { exact: true }).click();
      await page.getByLabel('成果活动', { exact: true }).selectOption(activity.id);
      await page.getByLabel('成果课件', { exact: true }).selectOption(resource.id);
      await page.getByLabel('成果场景', { exact: true }).selectOption({ index: 1 });
      await expect(page.getByText(/只影响新尝试/)).toBeVisible();
      await capture('成果配置');
      page.once('dialog', (d) => d.accept());
      await page.getByRole('button', { name: '发布成果要求', exact: true }).click();
      await expect(page.getByRole('button', { name: '停止新尝试要求' })).toBeVisible();
      const sc = await browser.newContext({ viewport: { width: 375, height: 812 } });
      try {
        const sp = await sc.newPage();
        await sp.goto(origin + '/zhiban');
        await sp.getByLabel('账号', { exact: true }).fill(student.uid);
        await sp.getByLabel('密码', { exact: true }).fill(student.password);
        await sp.getByRole('button', { name: '登录', exact: true }).click();
        await expect(sp.getByRole('link', { name: '进入学习', exact: true }).first()).toBeVisible();
        await sp.goto(page.url());
        await sp.getByRole('button', { name: '开始／续接成果尝试' }).click();
        await sp
          .getByLabel('本人反思', { exact: true })
          .fill('先记录读数，再核对时间与差值，重复测量验证结果。');
        await sp.getByRole('button', { name: '从服务端核验并保存成果' }).click();
        await sp.getByLabel('我已核对成果及本人反思，确认提交到正式活动').check();
        await sp.getByRole('button', { name: '确认提交成果' }).click();
        await expect(sp.getByText('成绩尚未发布', { exact: true }).first()).toBeVisible();
        await expect(sp.getByText('配置成果任务')).toHaveCount(0);
      } finally {
        await sc.close();
      }
      await page.reload();
      await expect(page.getByRole('link', { name: '去批改' })).toBeVisible();
      await capture('正式成果');
      await page.getByRole('link', { name: '去批改' }).click();
      await expect(page.getByLabel('得分', { exact: true })).toBeVisible();
      await page.getByRole('link', { name: '返回课堂结果', exact: true }).click();
      await expect(page.getByRole('link', { name: '去批改' })).toBeVisible();
      console.log('PASS teacher configuration, mobile submission, review and return');

      for (const name of ['实验报告', '课堂小结']) {
        await page.getByRole('button', { name, exact: true }).click();
        await expect(page.getByText('配置成果任务', { exact: true })).toBeHidden();
        await expect(page.getByRole('region', { name, exact: true })).toBeVisible();
        await capture(name);
      }
      await page.getByText('发布课堂小结', { exact: true }).click();
      await page.getByLabel('共享课件').selectOption(resource.id);
      await page.getByLabel('教师课堂小结').fill('交接记录需注明时间和读数。');
      await page.getByRole('button', { name: '发布全班共享小结' }).click();
      await expect(page.getByRole('button', { name: '撤回此共享小结' })).toBeVisible();
      await page.getByText('发布课堂小结', { exact: true }).click();
      await capture('课堂小结');
      await page.getByRole('button', { name: '撤回此共享小结' }).click();
      await expect(page.getByText('暂无已发布的课堂小结。')).toBeVisible();
      await page.goto(base + '/grades' + query + '#book');
      const rows = page.locator('.gradebook-scroll tbody tr');
      await expect(rows.nth(1)).toBeVisible();
      await capture('成绩簿');
      await page.setViewportSize({ width: 1366, height: 812 });
      const bottom = await rows.nth(1).evaluate((node) => node.getBoundingClientRect().bottom);
      console.log('BOOK SECOND ROW', bottom);
      if (bottom > 812) layoutIssues.push('book second row ' + bottom);
      await page.getByLabel('当前页成绩状态').selectOption('AWAITING_GRADE');
      await expect(rows.first().locator('..').locator('tr:visible').first()).toBeVisible();
      await page.getByText('导出成绩', { exact: true }).click();
      await capture('导出范围');
      for (const name of ['导出当前页 CSV', '按查询条件跨页导出 CSV']) {
        const downloaded = page.waitForEvent('download');
        await page.getByRole('button', { name, exact: true }).click();
        const file = await downloaded;
        assert.equal(await file.failure(), null);
        const csv = await readFile(await file.path(), 'utf8');
        assert(csv.includes('陈同学') && csv.includes('交接记录反思'));
        assert(!csv.includes('重复测量验证结果'));
      }
      await page.getByLabel('搜索成绩簿学生', { exact: true }).fill('陈同学');
      await page.getByRole('button', { name: '查询成绩簿', exact: true }).click();
      await expect(rows).toHaveCount(1);
      await page.getByRole('button', { name: '课程总评', exact: true }).click();
      const total = page.locator('#final-grades');
      await expect(total.getByText('权重未发布')).toBeVisible();
      await capture('课程总评');
      await total.getByText('教学班总评权重', { exact: true }).click();
      await total.getByRole('button', { name: '添加总评活动' }).click();
      await capture('权重');
      await total.getByRole('button', { name: '保存总评权重草稿' }).click();
      await expect(total.locator('[role=status]')).toContainText(/确认|保存/);
      page.once('dialog', (d) => d.dismiss());
      await total.getByRole('button', { name: '发布总评权重' }).click();
      await expect(total.getByText('权重未发布')).toBeVisible();
      await total.locator('.total-students button').first().click();
      await expect(total.getByText('总评待齐，不能发布')).toBeVisible();
      await expect(total.getByRole('button', { name: '发布该学生总评' })).toBeDisabled();
      await total.getByRole('button', { name: '查看成绩申诉' }).click();
      await expect(total.getByText('教学班成绩申诉')).toBeVisible();
      await page.goto(base + '/auto-grading' + query);
      await expect(page.locator('.policy-list section').first()).toBeVisible();
      await expect(page.getByText('待人工处理 0 份').first()).toBeVisible();
      const spPolicies = await http(path('autograde') + '?mode=STUDENT&view=POLICIES', student);
      assert.equal(spPolicies.status, 200);
      assert(!JSON.stringify(spPolicies.json).includes('manual_count'));
      await capture('AI评分');
      await page.locator('.policy-list summary').first().click();
      await expect(page.locator('.policy-list details[open]')).toHaveCount(1);
      await page.getByRole('button', { name: '服务任务' }).click();
      await expect(page.getByText(/失败待核对/)).toBeVisible();
      await page.getByRole('button', { name: '申诉记录' }).click();
      await expect(page.getByRole('button', { name: '申诉记录' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await page.getByRole('link', { name: '前往人工评分' }).click();
      await expect(page.getByRole('button', { name: '待评分列表' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      assert.deepEqual(errors, []);
      assert.deepEqual(layoutIssues, []);
      console.log('PASS phase two');
      return;
    }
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
    const hub = page.locator('.zb-task-hub[data-center="work"]');
    await expect(hub.locator('.desk-rows a').first()).toBeVisible();
    await expect(hub.getByText('今日教学')).toHaveCount(0);
    await expect(hub.locator('.help-preview')).toContainText(task.title);
    await inspect('教学工作台');
    await hub.locator('.desk-rows a').first().click();
    await expect(page.locator('#grading-editor')).toBeVisible();
    await page.getByRole('link', { name: '返回教学工作台', exact: true }).click();
    await expect(hub.locator('.help-preview')).toContainText(task.title);
    for (const width of [1440, 375]) {
      await page.setViewportSize({ width, height: 812 });
      const navigate = async (name: string) => {
        const a = page.locator('.role-nav').getByRole('link', { name, exact: true });
        if (width === 375 && !(await a.isVisible()))
          await page.locator('.topbar .nav-toggle[aria-controls="workspace-navigation"]').click();
        await a.click();
      };
      await navigate('待批作业');
      const classes = hub.getByLabel('待批教学班');
      const gradeLink = hub.getByRole('link', { name: '打开评分' }).first();
      await expect(gradeLink).toBeVisible();
      if (width === 375) {
        await expect(classes).toHaveValue(trial.offeringId);
        await classes.selectOption('');
        await expect(gradeLink).toBeVisible();
      }
      await classes.selectOption(trial.offeringId);
      await expect(gradeLink).toBeVisible();
      console.log('Selected class before refresh', width);
      const refreshed = page.waitForResponse(
        (r) => r.url().includes('/reviews?') && r.url().includes(trial.offeringId) && r.ok(),
      );
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await refreshed;
      console.log('Reauthorized class after refresh', width);
      await expect(classes).toHaveValue(trial.offeringId);
      const open = hub.getByRole('link', { name: '打开评分' }).first();
      await expect(open).toBeVisible();
      if (evidence)
        await page.screenshot({
          path: join(evidence, '跨班待批-' + width + '.png'),
          animations: 'disabled',
        });
      await open.click();
      await expect(page.getByLabel('得分', { exact: true })).toBeVisible();
      const grade = page.locator('#grading-editor');
      if (width === 1440) {
        await grade.getByLabel('满分', { exact: true }).fill('100');
        await grade.getByLabel('得分', { exact: true }).fill('85');
        await grade.getByLabel('评分反馈', { exact: true }).fill('请标注测量时间。');
      } else await expect(grade.getByLabel('得分', { exact: true })).toHaveValue('85.00');
      await grade.getByText('预览学生可见内容').click();
      await expect(grade.locator('.teacher-preview')).toContainText('请标注测量时间。');
      if (evidence)
        await page.screenshot({
          path: join(evidence, '批改预览-' + width + '.png'),
          animations: 'disabled',
        });
      if (width === 1440) {
        await grade.getByRole('button', { name: '保存评分草稿' }).click();
        await expect(grade.getByRole('button', { name: '发布成绩', exact: true })).toBeVisible();
      }
      await page.getByRole('link', { name: '返回跨班待办' }).click();
      await expect(classes).toHaveValue(trial.offeringId);
      await expect(open).toBeVisible();
      await navigate('学生求助');
      await expect(hub.locator('.hub-support')).toHaveAttribute('open');
      await expect(hub.getByLabel('热力图教学班')).toBeVisible();
      await hub.getByLabel('求助状态').selectOption('PENDING');
      await expect(hub.locator('.hub-support summary')).toContainText('待教师回应');
      const updated = page.waitForResponse(
        (r) => r.url().includes('/inbox?') && r.url().includes('PENDING') && r.ok(),
      );
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await updated;
      await expect(hub.getByLabel('求助状态')).toHaveValue('PENDING');
      await expect(hub.locator('.hub-support')).toHaveAttribute('open');
      if (evidence)
        await page.screenshot({
          path: join(evidence, '求助列表-' + width + '.png'),
          animations: 'disabled',
        });
      await hub.getByRole('button', { name: '查看与处理' }).first().click();
      const dialog = page.getByRole('dialog', { name: '学习支持', exact: true });
      await dialog.getByLabel('给学生的回应').fill('先列出两次原始记录。');
      await dialog.getByLabel('下一步学习建议').fill('补上时间与差值。');
      await dialog.getByText('预览回复').click();
      await expect(dialog.locator('.teacher-preview')).toContainText('补上时间与差值。');
      if (phaseOne && width === 1440) {
        await page.waitForResponse(
          (r) => r.url().includes('/inbox?') && r.url().includes('PENDING') && r.ok(),
          { timeout: 75000 },
        );
        await expect(dialog.getByLabel('给学生的回应')).toHaveValue('先列出两次原始记录。');
        await expect(hub.getByLabel('求助状态')).toHaveValue('PENDING');
        console.log('PASS live inbox timer preserves open reply and filter');
      }
      await dialog
        .locator('.teacher-preview')
        .evaluate((node) => node.scrollIntoView({ block: 'center' }));
      if (evidence) await page.screenshot({ path: join(evidence, '回应预览-' + width + '.png') });
      if (width === 375) {
        await dialog.getByRole('button', { name: '发送回应' }).click();
        await expect(dialog).toContainText('待学生反馈');
      }
      if (width === 1440) {
        await dialog.getByRole('link', { name: '查看这份作品' }).click();
        await page.getByRole('link', { name: '返回学生求助', exact: true }).click();
        await expect(hub.getByLabel('求助状态')).toHaveValue('PENDING');
      } else await dialog.getByRole('button', { name: '关闭', exact: true }).click();
      await navigate('我的课程');
      await expect(page.locator('.course-list-card').first()).toBeVisible();
      await page.goBack();
      await expect(hub.getByLabel('求助状态')).toHaveValue('PENDING');
      await expect(hub.locator('.hub-support')).toHaveAttribute('open');
      await navigate('我的课程');
      await expect(page.locator('.course-list-card').first()).toBeVisible();
      console.log('PASS teacher menu, class filter, grading return, support and catalog', width);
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
    await expect(navigation.locator('.teacher-group')).toHaveCount(5);
    await expect(navigation.locator('.teacher-group a')).toHaveCount(22);
    assert(links.length >= 20, 'Expected responsibility teacher course navigation');
    for (const { href, label } of links) {
      if (phaseOne && ![base, base + '/grades'].includes(new URL(href).pathname)) continue;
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
      if (!phaseOne) await page.waitForLoadState('networkidle');
      if (new URL(href).pathname === base)
        await expect(page.getByLabel('内容类型', { exact: true }).first()).toBeVisible();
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
        const filters = page.locator('details.teacher-review-filters');
        await expect(filters).toBeVisible();
        if (!(await filters.evaluate((node) => (node as HTMLDetailsElement).open)))
          await filters.locator(':scope > summary').click();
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

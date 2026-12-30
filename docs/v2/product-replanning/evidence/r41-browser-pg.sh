#!/usr/bin/env bash
# Run at repository root. Reuse isolated minimal identity/academic fixture and PBL schema.
set -euo pipefail
src=docs/v2/product-replanning/evidence/cooperation-pg16.sh
{
sed '/^const project=await send/,$d' "$src" | sed 's|export MAJOR=16; bin=/usr/lib/postgresql/16/bin|export MAJOR=${MAJOR:-16}; bin=${PGBIN:-/usr/lib/postgresql/$MAJOR/bin}|'
cat <<'TS'
const { chromium, expect } = await import('@playwright/test');
const browser = await chromium.launch();
const errors = [];
const answer = process.env.R41_ANSWER
  ? JSON.parse(readFileSync(process.env.R41_ANSWER, 'utf8'))
  : null;
const open = async (who, width, hash = '') => {
  const page = await browser.newPage({ viewport: { width, height: 820 } });
  page.setDefaultTimeout(5000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (req.isNavigationRequest())
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset="utf-8"><main id="pbl"></main>',
      });
    const q = Object.fromEntries(url.searchParams);
    try {
      let json;
      if (url.pathname.endsWith('/csrf')) json = { csrfToken: 'fixture' };
      else if (url.pathname.includes('/tutor/')) {
        assert.equal(who, prof);
        const command = req.postDataJSON();
        if (command.type === 'KNOWLEDGE')
          json = {
            documents: [{ title: '传感器读数核对', version: 1, pin: answer.sources[0].pin }],
          };
        else {
          assert.equal(command.type, 'PBL_DRAFT');
          assert.equal(command.pin, answer.sources[0].pin);
          json = answer;
        }
      } else if (req.method() === 'POST')
        json = await send(who, req.postDataJSON(), source, req.headers()['x-zhiban-command']);
      else
        json = await db.read(who, source, {
          project: null,
          group: null,
          submission: null,
          kind: 'DETAIL',
          after: null,
          ...q,
        });
      await route.fulfill({ json });
    } catch (e) {
      errors.push(e.message);
      await route.fulfill({ status: 409, json: {} });
    }
  });
  await page.goto(
    'https://fixture.invalid/?role=' +
      (who === prof ? 'teacher' : 'student') +
      '&tenant=' +
      tenantId +
      '&offering=' +
      source +
      hash,
  );
  for (const sheet of ['style', 'workspace', 'pbl', 'design-system']) await page.addStyleTag({ path: 'app/zhiban/local/' + sheet + '.css' });
  await page.addScriptTag({ path: 'app/zhiban/local/pbl-study.js' });
  await page.addScriptTag({ path: 'app/zhiban/local/pbl.js' });
  return page;
};
const click = async (p, name) => p.getByRole('button', { name, exact: true }).click();
try {
  const tp = await open(prof, 1440);
  await tp.getByText('情境、评价与指导设置', { exact: true }).click();
  if (answer) {
    await click(tp, '读取本班发布资料');
    await tp.getByLabel('固定课程依据').selectOption({ index: 1 });
    await click(tp, 'AI 起草项目');
    await click(tp, '核对后填入项目表单');
    assert.equal((await c.query('SELECT * FROM zhiban_pbl.projects')).rowCount, 0);
  } else await click(tp, '载入传感器模拟案例');
  await click(tp, '创建项目');
  await click(tp, '发布项目版本');
  await expect(tp.locator('#pbl')).toContainText('当前发布版本 1');
  await tp.close();
  const [project] = (await c.query('SELECT * FROM zhiban_pbl.projects')).rows;
  assert.equal(project.design.milestones.length, 3);
  const copy = await send(
    prof,
    { type: 'COPY_PROJECT', source, project: project.id, version: '1' },
    target,
  );
  const draft = (await c.query('SELECT * FROM zhiban_pbl.projects WHERE id=$1', [copy.id])).rows[0];
  assert.equal(draft.state, 'DRAFT');
  assert.equal(draft.design.pathway.pin, null);
  const g = await send(prof, {
    type: 'CREATE_GROUP',
    name: '轮班组',
    projectId: project.id,
    members: [learner, peer],
  });
  console.log(
    'PASS teacher review, publication, independent copy, cleared pin',
    answer ? 'recorded output' : 'manual',
  );
  const hash = '#group-' + g.id;
  const p = await open(a, 375, hash);
  const board = p.locator('.pbl-board');
  await expect(board.getByText('选择情境与挑战')).toBeVisible();
  await click(board, '下一步 · 制订方案');
  await board.getByText('安排分工', { exact: true }).first().click();
  await click(p, '认领任务');
  await expect(p.locator('#pbl')).toHaveAttribute('aria-busy', 'false');
  assert.equal(
    (await db.read(a, source, { kind: 'HANDOFF', group: g.id, after: null })).rows[0].facts.action,
    'CLAIM',
  );
  await click(board, '3 · 实践与验证');
  await click(board, '按当前版本核对');
  await expect(board).toContainText('尚缺');
  await board.getByLabel('预计差值').fill('4');
  await click(board, '运行模拟');
  await expect(board.locator('output')).toContainText('与预期一致');
  await board.getByLabel('记录来源').selectOption('B');
  await expect(board.locator('output')).toContainText('重新验证');
  await click(board, '运行模拟');
  await expect(board.locator('output')).toContainText('不能据此');
  await click(board, '追加模拟记录');
  await expect(p.locator('[data-pbl-task]').last()).toHaveValue(/编号不同/);
  await expect(board.getByText('追加模拟记录')).toBeDisabled();
  await board.getByLabel('首次读数').fill('15');
  await expect(board.getByText('追加模拟记录')).toBeDisabled();
  await click(board, '按当前版本核对');
  await expect(board).toContainText('尚未保存');

  assert(await board.evaluate((n) => n.scrollWidth <= n.clientWidth + 1));
  const fields = p.locator('[data-pbl-task]');
  for (let i = 0; i < 3; i++)
    await fields.nth(i).fill(['核对读数', '按编号复核', '不同设备不能直接比较'][i]);
  await p.getByLabel('小组共同反思').fill('先确认来源');
  await click(p, '保存共享成果');
  await expect(board).toContainText('已填写 3 / 3');
  await p.close();
  const desktop = await open(a, 1440, hash);
  await expect(desktop.locator('[aria-current=step]')).toContainText('总结与迁移');
  await expect(desktop.locator('[data-pbl-task]').last()).toHaveValue('不同设备不能直接比较');
  await desktop.getByLabel('我已核对当前已保存成果').check();
  await click(desktop, '确认当前成果');
  await expect(desktop.locator('#pbl')).toContainText('已确认当前成果');
  await desktop.close();
  const detail = () => db.read(b, source, { kind: 'DETAIL', group: g.id, after: null });
  const before = await detail();
  await assert.rejects(() =>
    send(b, { type: 'SUBMIT_GROUP', id: g.id, revision: before.group.revision }),
  );
  await send(b, {
    type: 'SAVE_WORK',
    id: g.id,
    revision: before.group.revision,
    work: { ...before.group.work, reflection: '核对单位与来源' },
  });
  const after = await detail();
  assert.notEqual(before.group.work_revision, after.group.work_revision);
  assert(
    !after.confirmations.some((x) => x.confirmed && x.work_revision === after.group.work_revision),
  );
  for (const who of [a, b])
    await send(who, { type: 'CONFIRM_WORK', id: g.id, revision: (await detail()).group.revision });
  const submitted = await send(b, {
    type: 'SUBMIT_GROUP',
    id: g.id,
    revision: (await detail()).group.revision,
  });
  await send(prof, {
    type: 'PUBLISH_EVALUATION',
    id: submitted.id,
    revision: '0',
    score: 80,
    feedback: '请补充核对单位的方法',
    reason: '',
  });
  const reviewed = await open(a, 375, hash);
  await click(reviewed, '进入个人迁移');
  await reviewed.getByLabel('交接、留言或个人解释').fill('新场景先核对记录时间和对象');
  await reviewed.getByLabel('依据与验证方法').fill('使用另一组记录核对');
  await reviewed.getByLabel('本次实际使用的帮助').selectOption('独立尝试');
  await expect(reviewed.getByLabel('交接、留言或个人解释')).toHaveValue(
    '新场景先核对记录时间和对象',
  );
  await click(reviewed, '独立迁移');
  await expect(reviewed.locator('#pbl')).toHaveAttribute('aria-busy', 'false');
  const privateRows = async (who) =>
    (await db.read(who, source, { kind: 'HANDOFF', group: g.id, after: null })).rows;
  assert.equal((await privateRows(a))[0].facts.action, 'TRANSFER');
  assert(!(await privateRows(b)).some((r) => r.facts.action === 'TRANSFER'));
  await reviewed.close();
  assert.equal((await detail()).rows.length, 1);
  assert.deepEqual(errors, []);
  console.log(
    'PASS PG' +
      process.env.MAJOR +
      ' mobile 375 → desktop 1440, claim, simulation, save, resume, revision invalidation, confirmation and submit',
  );
} finally {
  console.log('browser errors', errors);
  await browser.close();
}
}finally{await c.end()}
})();
TS
echo TS
} | bash -eo pipefail

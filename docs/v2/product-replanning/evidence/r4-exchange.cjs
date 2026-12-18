// Synthetic browser fixture only. PG18 verifies actual authority and real model separately.
const { chromium, expect } = require(process.cwd() + '/node_modules/@playwright/test');
const id = '00000000-0000-0000-0000-000000000001';
(async () => {
  const browser = await chromium.launch();
  try {
    for (const width of [375, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 850 } });
      page.setDefaultTimeout(7000);
      const errors = [],
        sent = [];
      let approved = false,
        release;
      const routes = {
        DIRECTION: ['PROJECT', 'SUBJECT'],
        CONCEPT: ['SUBJECT', 'COACH'],
        VERIFY: ['COACH', 'REVIEW'],
        QUALITY: ['REVIEW', 'COACH'],
        TIME: ['PLANNER', 'PROJECT'],
        TEAM: ['PEER', 'SUPPORT'],
        HELP: ['SUPPORT', 'PROJECT'],
      };
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('dialog', (d) => (approved ? d.accept() : d.dismiss()));
      await page.route('**/*', async (r) => {
        const req = r.request();
        if (req.isNavigationRequest())
          return r.fulfill({ contentType: 'text/html', body: '<main id="pbl"></main>' });
        const u = new URL(req.url()),
          kind = u.searchParams.get('kind');
        if (req.method() === 'POST') {
          const command = req.postDataJSON();
          sent.push(command);
          if (command.type === 'PBL_GUIDE') {
            await new Promise((resolve) => {
              release = resolve;
            });
            return r.fulfill({ json: { cancelled: true, steps: [] } });
          }
          if (command.type === 'PBL_CANCEL') release();
          return r.fulfill({ json: { id } });
        }
        const json = u.pathname.endsWith('csrf')
          ? { csrfToken: 'fixture' }
          : kind
            ? { rows: [], revision: '3' }
            : {
                canEdit: true,
                guideRoutes: routes,
                group: {
                  id,
                  name: '轮班组',
                  work_revision: '2',
                  revision: '3',
                  membership_revision: '1',
                  work: { answers: { a: '核对' }, reflection: '' },
                },
                project: { state: 'OPEN' },
                members: [],
                confirmations: [],
                rows: [],
                version: {
                  version: 1,
                  design: {
                    title: '异步交接',
                    description: '合成数据',
                    pathway: { limit: 2, cases: '对照示例', rubric: '说明依据' },
                    milestones: [
                      { id: 'm', title: '初检', microtasks: [{ id: 'a', title: '读数' }] },
                    ],
                  },
                },
              };
        return r.fulfill({ json });
      });
      await page.goto(
        'https://fixture.invalid/?role=student&tenant=' + id + '&offering=' + id + '#group-' + id,
      );
      await page.evaluate(() => {
        window.zhibanPblStudy = () => {};
      });
      await page.addStyleTag({ path: 'app/zhiban/local/pbl.css' });
      await page.addScriptTag({ path: 'app/zhiban/local/pbl.js' });
      const box = page.locator('.pbl-exchange');
      await box.locator('summary').first().click();
      await expect(box).toContainText('项目导师 → 专业导师');
      await box.getByLabel('需要哪方面的帮助').selectOption('VERIFY');
      await expect(box).toContainText('实践教练 → 评价专家');
      for (const example of ['基础', '挑战', '另选']) {
        await box.getByLabel('我选择的情境与挑战').selectOption(example);
        await expect(page.locator('#pbl')).toContainText('核对依据 · 说明依据');
      }
      for (const intensity of ['相似示例', '轻提示', '独立尝试']) {
        await box.getByLabel('支架强度').selectOption(intensity);
      }
      await box.getByText('单角色提示', { exact: true }).click();
      await expect(box).toContainText('当前不请求提示');
      expect(sent).toEqual([]);
      console.log(
        'PASS voluntary case selection, common criteria, independent attempt without calls',
        width,
      );
      await box.getByLabel('交接、留言或个人解释').fill('合成对照');
      await box.getByLabel('案例适用条件').fill('同一时刻');
      const share = box.getByRole('button', { name: '分享脱敏案例' });
      await share.click();
      await expect(page.getByRole('alert')).toContainText('确认已脱敏');
      await box.getByRole('checkbox').check();
      await share.click();
      await expect(page.locator('#pbl')).toHaveAttribute('aria-busy', 'false');
      expect(sent).toEqual([]);
      approved = true;
      await share.click();
      await expect(page.locator('#pbl')).toHaveAttribute('aria-busy', 'false');
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({
        action: 'SHARE',
        consent: true,
        conditions: '同一时刻',
        note: '合成对照',
      });
      expect(errors).toEqual([]);
      console.log(
        'PASS route preview, unchecked and dismissed share, explicit consent only',
        width,
      );
      for (const count of [1, 2])
        for (const route of Object.keys(routes)) {
          if (!(await box.getByLabel('支架强度').isVisible()))
            await box.locator('summary').first().click();
          await box.getByLabel('支架强度').selectOption('轻提示');
          await box.getByLabel('需要哪方面的帮助').selectOption(route);
          const before = sent.length;
          await box.getByText(count === 1 ? '单角色提示' : '两步协同指导', { exact: true }).click();
          await expect.poll(() => sent.length).toBe(before + 1);
          expect(sent[before]).toMatchObject({ type: 'PBL_GUIDE', route, count });
          await box.getByText('取消指导', { exact: true }).click();
          await expect(box).toContainText('已停止等待');
          await expect.poll(() => sent.length).toBe(before + 2);
          await page.locator('textarea[data-pbl-task="a"]').fill('手工核对 ' + route + count);
          await page.getByRole('button', { name: '保存共享成果' }).click();
          await expect.poll(() => sent.length).toBe(before + 3);
          expect(sent[before + 2]).toMatchObject({
            type: 'SAVE_WORK',
            work: { answers: { a: '手工核对 ' + route + count } },
          });
          await expect(page.locator('#pbl')).toHaveAttribute('aria-busy', 'false');
        }
      expect(errors).toEqual([]);
      console.log(
        'PASS UI only: seven single-role and seven two-step cancellations followed by manual SAVE_WORK',
        width,
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

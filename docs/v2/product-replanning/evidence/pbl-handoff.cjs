const { chromium, expect } = require(process.cwd() + '/node_modules/@playwright/test');
const id = '00000000-0000-0000-0000-000000000001';
(async () => {
  const b = await chromium.launch();
  try {
    const page = await b.newPage({ viewport: { width: 375, height: 812 } });
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    const rev = (n, a, member = '1') => ({
      work_revision: String(n),
      membership_revision: member,
      author_name: '练习成员',
      created_at: String(100000 * n),
      work: { answers: { a }, reflection: '核对' },
    });
    const group = { id, name: '合成交接组', ...rev(3, '<标记>模拟信号') };
    const rows = [group, rev(2, '原记录'), rev(1, '另一名单', '0')];
    const version = {
      version: 1,
      design: {
        title: '异步交接',
        description: '模拟数据',
        milestones: [
          {
            id: 'm',
            title: '初检',
            microtasks: [
              { title: '读数', id: 'a' },
              { title: '校对', id: 'b' },
            ],
          },
        ],
      },
    };
    let deny = false;
    await page.route('**/*', (r) => {
      const u = new URL(r.request().url()),
        kind = u.searchParams.get('kind');
      if (r.request().resourceType() === 'document')
        return r.fulfill({ contentType: 'text/html', body: '<main id="pbl"></main>' });
      if (deny) return r.fulfill({ status: 403, json: {} });
      return r.fulfill({
        json:
          kind === 'REVISIONS'
            ? u.searchParams.has('after')
              ? { rows: rows.slice(1) }
              : { rows: [rows[0]], next: '3' }
            : kind === 'SUPPORT'
              ? { rows: [] }
              : {
                  group,
                  version,
                  members: [],
                  confirmations: [],
                  rows: [],
                  project: { state: 'OPEN' },
                },
      });
    });
    await page.goto(
      'https://practice.invalid/?role=student&tenant=' + id + '&offering=' + id + '#group-' + id,
    );
    await page.evaluate(() => {
      window.zhibanPblStudy = () => {};
    });
    await page.addStyleTag({ path: 'app/zhiban/local/pbl.css' });
    await page.addScriptTag({ path: 'app/zhiban/local/pbl.js' });
    const click = (s) => page.getByText(s, { exact: true }).first().click({ timeout: 4000 });
    await click('协作修订历史');
    await click('加载修订记录');
    const p = page.locator('.pbl-handoff');
    await expect(p).toContainText('尚未填写：初检 · 校对');
    await click('读取更早修订');
    await expect(p).toContainText('原记录');
    await expect(p).toContainText('<标记>模拟信号');
    await expect(p).toContainText('名单或版本有变化');
    await expect(p).toHaveCount(1);
    await expect(p.locator('标记')).toHaveCount(0);
    deny = true;
    await click('加载修订记录');
    await expect(p).toHaveCount(0);
    expect(errors).toEqual([]);
    console.log(
      'PASS PBL browser presentation fixture only: pagination, pending task, literal content, version change, denial',
    );
  } finally {
    await b.close();
  }
})();

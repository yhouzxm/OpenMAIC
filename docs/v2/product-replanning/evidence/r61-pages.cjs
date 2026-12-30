// Browser adapter test with synthetic HTTP responses. No model, account or live host.
const { chromium, expect } = require('@playwright/test');
const { build } = require('esbuild');
const { readFileSync } = require('node:fs');
const id = '00000000-0000-4000-8000-000000000001';
const src = {
  id,
  publication: id,
  kind: 'NATIVE',
  title: '传感器',
  version: 2,
  chapter: '采集',
  location: '课件第 2 页',
  page: 2,
  text: '核对读数',
  pin: 'test',
};
(async () => {
  const bundle = await build({
    entryPoints: ['app/zhiban/local/native-published.tsx'],
    bundle: true,
    write: false,
    platform: 'browser',
    define: { 'process.env.NODE_ENV': '"production"' },
    loader: { '.css': 'empty' },
    outfile: 'out.js',
  });
  const browser = await chromium.launch();
  try {
    for (const width of [375, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 820 } });
      page.setDefaultTimeout(4000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.route('**/*', (r) => {
        const req = r.request(),
          url = new URL(req.url());
        if (req.isNavigationRequest())
          return r.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><body data-course-surface="content"><main id="root"></main><div id="tutor"></div><a id="native-ai"></a><a id="native-return"></a><a id="native-archive"></a><div id="openmaic-player"></div><p id="player-status"></p>',
          });
        const manage =
          url.searchParams.has('manage') ||
          new URL(page.url()).searchParams.get('role') === 'teacher';
        const data = url.pathname.includes('/published/')
          ? {
              manifest: {
                scenes: ['one', 'two'].map((id, i) => ({
                  id,
                  title: '场景' + id,
                  type: 'slide',
                  order: i,
                  content: {
                    type: 'slide',
                    canvas: { id, viewportSize: 960, viewportRatio: 0.5625, elements: [] },
                  },
                })),
              },
              mediaTable: {},
            }
          : url.pathname.endsWith('csrf')
            ? { csrfToken: 'test' }
            : req.method() === 'POST'
              ? {
                  sources: [src],
                  manage,
                  skipped: 0,
                  total: 1,
                  status: 'AI',
                  answer: '合成讲解',
                  calls: 1,
                  elapsed: 500,
                  observation: { steps: 1, tools: 0, remaining: 7 },
                }
              : {
                  runs: [],
                  policy: { enabled: true, guidance: '' },
                  capability: { ready: true },
                  rows: [],
                  resources: [],
                };
        if (req.method() === 'POST' && req.postDataJSON().query === '额度')
          return r.fulfill({
            json: {
              sources: [src],
              manage,
              skipped: 0,
              total: 1,
              status: 'LIMIT',
              retryMinutes: 23,
            },
          });
        return r.fulfill({ json: data });
      });
      const open = async (role, file) => {
        await page.goto(
          'http://localhost/zhiban/' +
            file +
            '?tenant=' +
            id +
            '&offering=' +
            id +
            '&course=' +
            id +
            '&role=' +
            role,
        );
        await page.evaluate(() => {
          window.zhibanCoursePage = {
            ready: true,
            query: location.search,
            authoringEntry: true,
            setDirty() {},
            href() {
              return '/';
            },
          };
        });
        await page.addScriptTag({
          content: readFileSync('app/zhiban/local/' + file + '.js', 'utf8'),
        });
      };
      await open('teacher', 'lesson');
      await page.getByText('引用本班知识', { exact: true }).click();
      await page.getByLabel('备课知识点').fill('读数');
      await page.getByText('检索备课资料', { exact: true }).click();
      await expect(page.getByText('核对第 2 页')).toHaveAttribute('href', /#scene-2$/);
      await page.getByText('加入备课要求', { exact: true }).click();
      await expect(page.getByText('移除引用')).toHaveCount(1);
      for (const role of ['student', 'teacher']) {
        await open(role, 'tutor');
        await page.getByPlaceholder('查找知识点，或输入具体问题').fill('读数');
        await page.getByRole('button', { name: 'AI 讲解', exact: true }).click();
        await expect(page.locator('a[href$="#scene-2"]')).toHaveCount(1);
        await expect(page.getByText('查看本次调用')).toHaveCount(role === 'teacher' ? 1 : 0);
        await page.getByPlaceholder('查找知识点，或输入具体问题').fill('额度');
        await page.getByRole('button', { name: 'AI 讲解', exact: true }).click();
        await expect(page.getByText(/23 分钟后可重试/)).toHaveCount(1);
        await expect(page.locator('a[href$="#scene-2"]')).toHaveCount(1);
      }
      await page.goto(
        'http://localhost/zhiban/native-published?tenant=' +
          id +
          '&offering=' +
          id +
          '&resource=' +
          id +
          '&publication=' +
          id +
          '#scene-2',
      );
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const link = page.locator('#native-ai');
      await expect(link).toHaveAttribute('href', /&scene=two$/);
      await page.evaluate(() => history.replaceState(null, '', '#scene-1'));
      await link.dispatchEvent('pointerdown');
      await expect(link).toHaveAttribute('href', /&scene=one$/);
      await page.evaluate(() => history.replaceState(null, '', '#scene-99'));
      await link.dispatchEvent('pointerdown');
      await expect(link).not.toHaveAttribute('href', /&scene=/);
      expect(errors).toEqual([]);
      console.log(
        'PASS',
        width,
        'teacher citation adoption, tutor role visibility, current native scene handoff and invalid page',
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

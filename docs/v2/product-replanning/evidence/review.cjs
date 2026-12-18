// Browser contract fixture only. No production sessions, model calls or writes.
const { chromium, expect } = require(process.cwd() + '/node_modules/@playwright/test');
const { readFileSync } = require('node:fs');
const id = '00000000-0000-0000-0000-000000000001';
const sample = (id, title, wrong, cause, paused) => ({
  id,
  chapter: '阅读',
  title,
  objective: '找出关键信息',
  question: paused ? null : { text: 'Delayed review', options: ['Morning', 'Night'] },
  evidence: {
    steps: [
      { at: 1234, correct: !wrong },
      { at: 2345, correct: true },
      { at: 3456, correct: true },
    ],
    paused,
    reviewAt: 99999,
    cause,
  },
  history: [
    { text: 'Which shift starts first?', choice: 'Night' },
    { text: 'Example', choice: 'Morning' },
    { text: 'Example', choice: 'Morning' },
  ],
  summary: { status: '模拟自测' },
});
(async () => {
  const b = await chromium.launch();
  try {
    const page = await b.newPage({ viewport: { width: 375, height: 812 } }),
      errors = [];
    let deny = false;
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (route) => {
      const req = route.request();
      if (req.isNavigationRequest())
        return route.fulfill({
          contentType: 'text/html',
          body: '<meta name="viewport" content="width=device-width,initial-scale=1"><main id="tutor"></main>',
        });
      if (req.url().includes('csrf')) return route.fulfill({ json: { csrfToken: 'fixture' } });
      if (req.method() === 'POST') {
        const q = req.postDataJSON();
        if (q.type !== 'PRACTICE_PATH' || q.mode !== 'STUDENT' || q.action !== 'LIST') {
          errors.push('unexpected command');
          return route.abort();
        }
        if (deny) return route.fulfill({ status: 403, json: {} });
        return route.fulfill({
          json: {
            paths: [
              sample('a', '排班', true, '概念', false),
              sample('b', '通知', true, null, true),
              sample('c', '合同', false, null, false),
            ],
            causes: ['概念', '暂不判断'],
            phases: ['初次', '巩固', '迁移', '延迟'],
          },
        });
      }
      return route.fulfill({
        json: { rows: [], policy: { enabled: false }, capability: {} },
      });
    });
    await page.goto(
      'https://localhost/zhiban/tutor?role=student&course=' +
        id +
        '&tenant=' +
        id +
        '&offering=' +
        id +
        '#practice-a',
    );
    await page.addStyleTag({
      content: readFileSync('app/zhiban/local/tutor.css', 'utf8'),
    });
    await page.addScriptTag({
      content: readFileSync('app/zhiban/local/tutor.js', 'utf8'),
    });
    const review = page.locator('.kb-review');
    await review.getByText('本课错题回看 · 2 题').click();
    await review.getByLabel('复习范围').selectOption({ label: '已到复习时间' });
    await expect(review).toContainText('共 1 题');
    await expect(review).not.toContainText('通知');
    await review.getByLabel('本人记录').selectOption({ label: '尚未记录' });
    await expect(review).toContainText('暂无错题');
    await review.getByLabel('复习范围').selectOption({ label: '已暂停' });
    await review.getByText('阅读 · 通知 · 初次').click();
    await expect(review.getByText(/Night/)).not.toBeVisible();
    await review.getByText('核对我的原选择').click();
    await expect(review.getByText(/Night/)).toBeVisible();
    for (const [type, text] of [
      ['通用英语', '动词'],
      ['学位英语', '限定词'],
    ]) {
      await review.getByLabel('复盘方法').selectOption({ label: type });
      await review.getByText('阅读 · 通知 · 初次').click();
      await expect(review.getByText(new RegExp(text))).toBeVisible();
    }
    await review.getByText('回到这项练习').click();
    await expect(page.getByLabel('选择练习')).toHaveValue('b');
    deny = true;
    await page.getByText('刷新练习').click();
    await expect(review).toHaveCount(0);
    expect(errors).toEqual([]);
    console.log(
      'PASS 375px review fixture, current mistakes, due, pause, optional cause, reveal, English prompts, return and denied refresh',
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

const { chromium } = require('@playwright/test'),
  assert = require('assert').strict;
(async () => {
  const b = await chromium.launch();
  try {
    const p = await b.newPage({ offline: true });
    p.setDefaultTimeout(3000);
    let errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const url = require('url').pathToFileURL(__dirname + '/index.html').href;
    await p.goto(url);
    const ids = await p.evaluate(() => pages.map((x) => x.id));
    assert.equal(ids.length, 39);
    for (const w of [1440, 1366, 768, 390, 375]) {
      await p.setViewportSize({ width: w, height: w > 800 ? 900 : 812 });
      for (const k of [
        'home',
        'courses',
        'queue',
        'queue-1',
        'chapter',
        'prep',
        'grade-0',
        'results',
        'support',
        'analysis',
        'observe',
        'notes',
        'audit-home',
        'audit-result',
        ...(w === 1440 || w === 375 ? ids.map((i) => 'audit-' + i) : []),
      ]) {
        await p.goto(url + '#' + k);
        await p.waitForFunction((k) => location.hash === '#' + k, k);
        await p.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
        );
        let result = await p.evaluate(async () => {
          await Promise.all([...document.images].map((im) => im.decode()));
          return [document.body.scrollWidth, innerWidth, document.querySelector('h1')?.innerText];
        });
        if (result[0] > w || !result[2]) errors.push([k, w, result]);
        if ((w === 1440 || w === 375) && k === 'home' && process.env.REVIEW_CAPTURE === 'yes')
          await p.screenshot({ path: __dirname + '/preview-' + w + '.png', fullPage: true });
      }
      console.log(w, errors.length);
    }
    await p.goto(url + '#audit-result');
    await p.getByText('下一项 →').click();
    await p.locator('.catalog a[href="#audit-pbl"][aria-current]').waitFor();
    await p.getByText('← 上一项').click();
    await p.locator('.catalog a[href="#audit-result"][aria-current]').waitFor();
    await p.goto(url + '#home');
    await p.locator('#menu a[href="#home"][aria-current]').waitFor({ state: 'attached' });

    await p.getByLabel('切换导航').click();
    await p.locator('#menu a[href="#queue"]').click();
    await p.locator('.tabs a[href="#queue-1"]').click();
    await p.locator('.tabs a[href="#queue-1"][aria-current]').waitFor();
    await p.getByText('打开评分', { exact: false }).click();
    await p.locator('#score').fill('85');
    await p.locator('#comment').fill('测试反馈');
    await p.locator('#save').click();
    await p.locator('#preview').click();
    assert.match(await p.locator('#notice').innerText(), /85 \/ 100/);
    await p.getByText('← 返回待批').click();
    await p.waitForURL('**/index.html#queue-1');
    await p.locator('.tabs a[href="#queue-1"][aria-current]').waitFor();
    await p.getByText('打开评分', { exact: false }).click();
    assert.equal(await p.locator('#score').inputValue(), '85');
    console.log('filter grade draft preview return PASS', JSON.stringify(errors).slice(0, 500));
    assert.equal(errors.length, 0);
  } finally {
    await b.close();
  }
})();

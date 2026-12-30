// 本地离线原型专用，不请求任何业务服务。运行 node docs/v2/ui-ux/r7-review/verify.cjs
const { chromium } = require('@playwright/test'),
  assert = require('node:assert/strict'),
  { pathToFileURL } = require('node:url');
(async () => {
  const browser = await chromium.launch(),
    errors = [];
  try {
    const p = await browser.newPage({ offline: true });
    p.setDefaultTimeout(2500);
    p.on('pageerror', (e) => errors.push(e.message));
    const url = pathToFileURL(__dirname + '/index.html').href;
    const click = (cmd) =>
      p
        .locator('[data-do="' + cmd + '"]:visible')
        .first()
        .click();
    const to = async (scene) => {
      await p.evaluate((s) => (location.hash = s), scene);
      await p.waitForFunction((k) => id === k, scene);
    };
    const shot = async (n) =>
      p.screenshot({ path: __dirname + '/shots/' + n + '.png', fullPage: true });
    let count = 0;
    for (const [width, height] of [
      [1440, 900],
      [375, 812],
      [768, 1024],
      [1366, 768],
      [1920, 1080],
    ]) {
      await p.setViewportSize({ width, height });
      await p.goto(url);
      const keys = await p.evaluate(() => Object.keys(routes));
      for (const theme of ['jade', 'ink', 'tea']) {
        await p.evaluate((t) => {
          style = t;
        }, theme);
        for (const key of keys) {
          await p.evaluate((k) => {
            history.replaceState(null, '', '#' + k);
            render();
          }, key);
          const issue = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          if (issue > 0) errors.push([key, width, theme, issue]);
          count++;
          if (
            [375, 1440].includes(width) &&
            ((theme === 'jade' &&
              ['student', 'teacher', 'read', 'grade', 'prep', 'work', 'project', 'admin'].includes(
                key,
              )) ||
              (key === 'student' && theme !== 'jade' && width === 1440))
          ) {
            if (key === 'admin') await p.locator('#find button').click();
            await shot(key + '-' + width + (theme === 'jade' ? '' : '-' + theme));
          }
        }
      }
      console.log('viewport', width, 'checked', keys.length * 3);
    }
    for (const width of [375, 1440]) {
      await p.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      await p.goto(url + '?flow=0&width=' + width + '#student');
      await shot('wire-' + width);
      await click('high');
      if (width === 375) {
        await click('menu');
        assert(await p.locator('aside').isVisible());
        await p.keyboard.press('Escape');
        assert(!(await p.locator('aside').isVisible()));
      }
      await p.locator('.hero a').click();
      await click('ask');
      await click('hint');
      await p.keyboard.press('Escape');
      await p.getByText('返回原活动').click();
      await click('lesson:2');
      await click('work');
      await p.fill('#draft', '08:30 的读数来自 B02，不能直接比较。');
      await click('send');
      await click('submit');
      assert(await p.getByText('已提交版本 v2').isVisible());
      await to('teacher');
      await p.getByText('待批作业').last().click();
      await p.selectOption('#filter', { index: 1 });
      await click('grade');
      await p.waitForFunction(() => id === 'grade');
      assert(await p.getByText('对照 v1').isVisible());
      await p.fill('#comment', '请说明编号核查依据');
      await click('reviewComment');
      await click('commentOk');
      await p.locator('#filter').waitFor();
      assert.equal(await p.locator('#filter').inputValue(), '机电一体化系统 · 01 班');
      await to('feedback');
      await click('work');
      await p.waitForFunction(() => id === 'work');
      assert(await p.locator('main').getByText('请说明编号核查依据').isVisible());
      await to('prep');
      await click('generate');
      await click('publish');
      await click('publishOk');
      assert(await p.getByText('学生可见 v3').isVisible());
      await to('chapter');
      assert(await p.locator('main').getByText(/章节 v3/).isVisible());
      await to('assistant');
      assert.equal(await p.locator('a[href="#prep"]').count(), 0);
      await to('admin');
      await p.fill('#find input', '01 班');
      await p.locator('#find button').click();
      assert.equal(await p.locator('tbody tr').count(), 1);
      await to('project');
      await click('partner');
      await click('close');
      await p.fill('#text', '先核查仪表编号');
      await click('handoff');
      await click('handoffOk');
      await click('review');
      await click('style:tea');
      await click('review');
      await click('flow:1');
      await p.locator('.guide').waitFor();
      assert(await p.locator('.guide').isVisible());
      console.log('journeys', width, 'pass');
    }
    await p.goto(pathToFileURL(__dirname + '/start.html').href);
    assert.equal(await p.locator('#pages a').count(), 24);
    assert.equal(await p.locator('#flows a').count(), 5);
    await p.setViewportSize({ width: 375, height: 812 });
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= 375));
    console.log('total', count, 'errors', errors);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})();

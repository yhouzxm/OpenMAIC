// LOCAL layout-only check: real shared shell/CSS, explicit API and body fixtures.
// Does not verify Identity, business reads or an installed host.
const { chromium } = require(process.cwd() + '/node_modules/@playwright/test');
const fs = require('fs'),
  assert = require('assert/strict');
(async () => {
  const browser = await chromium.launch({ headless: true });
  const results = [];
  try {
    for (const role of ['TEACHER', 'STUDENT'])
      for (const id of [
        'profile-root',
        'global-grades',
        'global-support',
        'global-authoring',
        'global-tools',
        'attainment',
      ]) {
        const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
        await page.route('http://portal.test/**', async (r) => {
          const u = new URL(r.request().url());
          let body;
          if (u.pathname.startsWith('/api/'))
            body = JSON.stringify(
              u.pathname.includes('/courses')
                ? { mode: 'MEMBER', roles: [role], courses: [] }
                : u.pathname.includes('/spaces')
                  ? { spaces: [] }
                  : { displayName: '布局样例', formalName: '布局样例' },
            );
          else if (u.pathname.endsWith('.css'))
            return r.fulfill({
              contentType: 'text/css',
              body: fs.readFileSync('app/zhiban/local/' + u.pathname.split('/').at(-1), 'utf8'),
            });
          else if (u.pathname.endsWith('.js'))
            return r.fulfill({
              contentType: 'application/javascript',
              body: fs.readFileSync('app/zhiban/local/admin-shell.js', 'utf8'),
            });
          else
            body = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/zhiban/style.css"><link rel="stylesheet" href="/zhiban/workspace.css"><body class="portal"><header class="topbar"><a class="brand">智伴·创学</a></header><main id="${id}"><h1>布局核对样例</h1></main><script src="/zhiban/admin-shell.js"></script>`;
          return r.fulfill({
            contentType: u.pathname.startsWith('/api/') ? 'application/json' : 'text/html',
            body,
          });
        });
        await page.goto(
          'http://portal.test/zhiban/profile?tenant=01a18fca-2d57-75d3-9ade-6e33e9635a65',
        );
        await page.locator('.role-sidebar').waitFor();
        const toggle = page.locator('.topbar .nav-toggle');
        assert.equal(await page.locator('.sidebar-avatar').count(), 1);
        for (const width of [1920, 1280, 768, 390, 320]) {
          await page.setViewportSize({ width, height: 900 });
          await page.waitForTimeout(50);
          assert(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
            `${role}/${id}/${width}: overflow`,
          );
          if (width <= 800) {
            assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
            await toggle.click();
            const geometry = await page.evaluate(() => {
              const n = document.querySelector('.role-sidebar'),
                m = document.querySelector('main');
              return {
                pos: getComputedStyle(n).position,
                bottom: n.getBoundingClientRect().bottom,
                top: m.getBoundingClientRect().top,
                avatar: getComputedStyle(document.querySelector('.sidebar-profile')).display,
              };
            });
            assert.equal(geometry.pos, 'static');
            assert.equal(geometry.avatar, 'none');
            assert(geometry.top >= geometry.bottom, JSON.stringify(geometry));
            await page.keyboard.press('Escape');
            assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
            assert(await toggle.evaluate((e) => e === document.activeElement));
          }
        }
        await toggle.click();
        await page.setViewportSize({ width: 1920, height: 900 });
        await page.setViewportSize({ width: 390, height: 900 });
        await page.waitForTimeout(100);
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
        await toggle.click();
        await page
          .locator('.role-nav a')
          .first()
          .evaluate((e) => {
            e.href = '#layout';
            e.click();
          });
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
        results.push({ role, id, status: 'PASS' });
        await page.close();
      }
    fs.writeFileSync(
      require('node:path').join(require('node:os').tmpdir(), 'zhiban-portal-layout-result.json'),
      JSON.stringify(
        {
          evidenceOrigin: 'LOCAL',
          scope: 'REAL_SHARED_SHELL_AND_CSS_WITH_EXPLICIT_API_LAYOUT_FIXTURES_NOT_AUTHENTICATION',
          results,
        },
        null,
        2,
      ),
    );
    console.log('PASS', results.length, 'role/page combinations × 5 widths');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

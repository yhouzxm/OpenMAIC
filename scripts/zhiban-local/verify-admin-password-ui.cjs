/* Browser-only deterministic fixture. Real authorization/rotation are checked by verify-admin-password.mts. */
const fs = require('node:fs/promises'),
  assert = require('node:assert/strict');
const { chromium, expect } = require('@playwright/test');
(async () => {
  const tenant = '018f0000-0000-7000-8000-000000000001';
  const user = {
    memberId: tenant,
    userId: tenant,
    name: '密码重置验证',
    login: 'S001',
    accountStatus: 'ACTIVE',
    membershipStatus: 'ACTIVE',
    roles: ['STUDENT'],
    eligible: false,
    deletable: false,
  };
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    let mode = 'success',
      writes = [];
    await page.route('http://127.0.0.1:9999/**', async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname;
      if (path.startsWith('/api/zhiban/admin-password/')) {
        if (request.method() === 'GET')
          return route.fulfill({ status: mode === 'denied' ? 403 : 200, json: { revision: '7' } });
        writes.push(request.postDataJSON());
        return route.fulfill({ status: mode === 'stale' ? 409 : 200, json: { revision: '8' } });
      }
      if (path === '/api/zhiban/identity/csrf')
        return route.fulfill({ json: { csrfToken: 'synthetic-only' } });
      if (path === '/api/zhiban/platform')
        return route.fulfill({
          json: { userId: tenant, platformAdmin: true, organizationLifecycleEnabled: true },
        });
      if (path === '/api/zhiban/platform/account-tenants')
        return route.fulfill({ json: { rows: [{ id: tenant, name: '验证机构' }] } });
      if (path.startsWith('/api/zhiban/'))
        return route.fulfill({
          json: { rows: path.includes('/account-opening/') ? [user] : [], next: null },
        });
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body class="portal admin-portal platform-portal"><header class="topbar"></header><main id="platform-root"></main></body></html>',
      });
    });
    await page.goto('http://127.0.0.1:9999/zhiban/platform#users');
    await page.evaluate(() => {
      window.zhibanMemberPresentation = {
        read: (...args) => fetch(...args),
        icon: () => document.createElement('span'),
      };
    });
    const shell = await fs.readFile('app/zhiban/local/admin-shell.js', 'utf8');
    await page.addScriptTag({ content: shell.slice(0, shell.indexOf('})();') + 5) });
    for (const name of ['style.css', 'workspace.css', 'management.css'])
      await page.addStyleTag({ path: 'app/zhiban/local/' + name });
    for (const name of ['account-opening.js', 'platform.js'])
      await page.addScriptTag({ path: 'app/zhiban/local/' + name });
    await page.getByLabel('机构', { exact: true }).selectOption(tenant);
    await page.getByRole('button', { name: '搜索', exact: true }).click();
    const reset = page.getByRole('button', { name: '重置密码：密码重置验证' });
    await reset.click();
    const dialog = page.getByRole('dialog', { name: '重置密码', exact: true });
    const save = dialog.getByRole('button', { name: '确认重置', exact: true });
    await expect(save).toBeEnabled();
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 820 });
      assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      await expect(save).toBeInViewport();
      await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeInViewport();
    }
    await dialog.getByLabel('新密码', { exact: true }).fill('Synthetic-new-password!');
    await dialog.getByLabel('确认新密码').fill('Different-password!');
    await save.click();
    assert.equal(writes.length, 0);
    await dialog.getByLabel('新密码', { exact: true }).fill('Different-password!');
    await expect(dialog.getByLabel('确认新密码')).toHaveJSProperty('validationMessage', '');
    await dialog.getByLabel('新密码', { exact: true }).fill('Synthetic-new-password!');
    await dialog.getByLabel('确认新密码').fill('Synthetic-new-password!');
    await dialog.getByRole('button', { name: '显示密码' }).click();
    await expect(dialog.getByLabel('新密码', { exact: true })).toHaveAttribute('type', 'text');
    await save.click();
    await expect(dialog).toHaveCount(0);
    assert.deepEqual(writes, [{ revision: '7', password: 'Synthetic-new-password!' }]);
    await expect(page.getByText('密码已重置，旧会话已失效。', { exact: true })).toBeVisible();
    mode = 'stale';
    await reset.click();
    await expect(save).toBeEnabled();
    await dialog.getByLabel('新密码', { exact: true }).fill('Synthetic-another-password!');
    await dialog.getByLabel('确认新密码').fill('Synthetic-another-password!');
    await save.click();
    await expect(dialog.getByText(/密码已被其他操作修改/)).toBeVisible();
    await expect(save).toBeDisabled();
    await expect(dialog.getByLabel('新密码', { exact: true })).toHaveValue('');
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    mode = 'denied';
    await reset.click();
    await expect(dialog.getByText(/当前管理员无权重置/)).toBeVisible();
    await expect(save).toBeDisabled();
    assert.equal(writes.length, 2);
    console.log(
      JSON.stringify({
        status: 'PASS',
        scope: 'BROWSER_UI_FIXTURE_ONLY',
        desktopAndMobile: true,
        confirmationValidation: true,
        exactRevisionSubmission: true,
        clearOnCloseOrFailure: true,
        staleAndForbiddenBlocked: true,
        noAutomaticRetry: true,
      }),
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

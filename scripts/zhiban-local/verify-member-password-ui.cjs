/* UI fixture only. Real Identity/role/rotation checks run in verify-admin-password.mts. */
const fs = require('node:fs/promises'),
  assert = require('node:assert/strict');
const { chromium, expect } = require('@playwright/test');
(async () => {
  const id = '018f0000-0000-7000-8000-000000000001';
  const member = {
    userId: id,
    membershipId: id,
    roles: ['STUDENT'],
    status: 'ACTIVE',
    globalStatus: 'ACTIVE',
    revision: '1',
    formalName: '重置密码验证',
    studentNo: 'S001',
  };
  let mode = 'success',
    writes = [],
    directoryWrites = 0;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route('http://127.0.0.1:9999/**', async (route) => {
      const request = route.request(),
        path = new URL(request.url()).pathname;
      if (path.startsWith('/api/zhiban/admin-password/')) {
        if (request.method() === 'GET')
          return route.fulfill({ status: mode === 'denied' ? 403 : 200, json: { revision: '7' } });
        assert.equal(request.headers()['x-zhiban-csrf'], 'synthetic-csrf');
        writes.push(request.postDataJSON());
        return route.fulfill({
          status: mode === 'stale' ? 409 : mode === 'revoked' ? 403 : 200,
          json: mode === 'stale' ? { error: { code: 'STALE_CREDENTIAL' } } : { revision: '8' },
        });
      }
      if (path === '/api/zhiban/identity/csrf')
        return route.fulfill({ json: { csrfToken: 'synthetic-csrf' } });
      if (path.startsWith('/api/zhiban/profile/')) {
        if (request.method() === 'POST') directoryWrites++;
        return route.fulfill({ json: { rows: [member], next: null } });
      }
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body class="portal admin-portal profile-page"><main id="profile-root"></main></body></html>',
      });
    });
    await page.goto('http://127.0.0.1:9999/zhiban/admin/accounts?tenant=' + id);
    const shell = await fs.readFile('app/zhiban/local/admin-shell.js', 'utf8');
    await page.addScriptTag({ content: shell.slice(0, shell.indexOf('})();') + 5) });
    for (const name of ['style.css', 'workspace.css', 'management.css'])
      await page.addStyleTag({ path: 'app/zhiban/local/' + name });
    await page.addScriptTag({ path: 'app/zhiban/local/account-opening.js' });
    await page.addScriptTag({ path: 'app/zhiban/local/profile.js' });
    await page.getByRole('button', { name: '修改', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '修改', exact: true });
    await dialog.getByLabel('姓名', { exact: true }).fill('未保存的姓名草稿');
    await dialog.getByRole('tab', { name: '凭证信息', exact: true }).click();
    const pane = dialog.getByRole('tabpanel', { name: '凭证信息', exact: true });
    const reset = dialog.getByRole('button', { name: '重置密码', exact: true });
    await expect(reset).toBeEnabled();
    await expect(pane.getByLabel('新密码', { exact: true })).toBeVisible();
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 820 });
      assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      assert(await pane.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
      await expect(reset).toBeInViewport();
      await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeInViewport();
    }
    await pane.getByLabel('新密码', { exact: true }).fill('short');
    await pane.getByLabel('确认密码', { exact: true }).fill('short');
    await reset.click();
    assert.equal(writes.length, 0);
    await pane.getByLabel('新密码', { exact: true }).fill('Synthetic-new-password!');
    await pane.getByLabel('确认密码', { exact: true }).fill('Different-password!');
    await reset.click();
    assert.equal(writes.length, 0);
    await pane.getByLabel('新密码', { exact: true }).fill('Different-password!');
    await pane.getByRole('button', { name: '显示新密码', exact: true }).click();
    await expect(pane.getByLabel('新密码', { exact: true })).toHaveAttribute('type', 'text');
    await reset.click();
    await expect(pane.getByText('密码已重置，旧会话已失效。', { exact: true })).toBeVisible();
    assert.deepEqual(writes, [{ revision: '7', password: 'Different-password!' }]);
    assert.equal(directoryWrites, 0);
    await expect(pane.getByLabel('新密码', { exact: true })).toHaveValue('');
    await expect(pane.getByLabel('新密码', { exact: true })).toHaveAttribute('type', 'password');
    await dialog.getByRole('tab', { name: '基本信息', exact: true }).click();
    await expect(dialog.getByLabel('姓名', { exact: true })).toHaveValue('未保存的姓名草稿');
    await expect(dialog.getByRole('button', { name: '保存修改', exact: true })).toBeEnabled();
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    for (mode of ['stale', 'revoked', 'denied']) {
      await page.getByRole('button', { name: '修改', exact: true }).click();
      await dialog.getByRole('tab', { name: '凭证信息', exact: true }).click();
      if (mode !== 'denied') {
        await expect(reset).toBeEnabled();
        await pane.getByLabel('新密码', { exact: true }).fill('Synthetic-other-password!');
        await pane.getByLabel('确认密码', { exact: true }).fill('Synthetic-other-password!');
        await reset.click();
        await expect(pane.getByText(/请关闭窗口后重新核对；不会自动重试/)).toBeVisible();
        await expect(pane.getByLabel('新密码', { exact: true })).toHaveValue('');
      } else await expect(pane.getByText(/当前无权重置此账户密码/)).toBeVisible();
      await expect(reset).toBeDisabled();
      await dialog.getByRole('button', { name: '取消', exact: true }).click();
    }
    assert.equal(writes.length, 3);
    assert.equal(directoryWrites, 0);
    console.log(
      JSON.stringify({
        status: 'PASS',
        scope: 'MEMBER_CREDENTIAL_TAB_UI_FIXTURE_ONLY',
        desktopAndMobile: true,
        shortAndMismatchDenied: true,
        exactRevisionAndCsrf: true,
        passwordVisibility: true,
        clearAfterResultOrClose: true,
        directoryDraftPreserved: true,
        noDirectoryMutation: true,
        staleAndRevokedAndForbiddenBlocked: true,
        noAutomaticReplay: true,
      }),
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

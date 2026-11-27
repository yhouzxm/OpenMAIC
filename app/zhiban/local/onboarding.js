(async () => {
  if (window.zhibanAdminShell && !(await window.zhibanAdminShell.ready)) return;
  const root = document.getElementById('onboarding'),
    tenant = new URLSearchParams(location.search).get('tenant');
  const el = (tag, text, cls) => {
      const n = document.createElement(tag);
      if (text !== undefined) n.textContent = text;
      if (cls) n.className = cls;
      return n;
    },
    button = (text, fn) => {
      const b = el('button', text);
      b.type = 'button';
      b.onclick = fn;
      return b;
    },
    label = (text, input) => {
      const l = el('label', text);
      l.append(input);
      return l;
    };
  if (!/^[0-9a-f-]{36}$/.test(tenant ?? '')) {
    root.textContent = '请从管理员工作台进入账户开通。';
    return;
  }
  const base = `/api/zhiban/onboarding/${tenant}/requests`,
    keys = new Map();
  let cursor = null,
    cursors = [null],
    page = 0,
    busy = false,
    blocked = false;
  root.append(
    el('h1', '普通账户开通'),
    el(
      'p',
      '提交申请后，由独立平台操作人核验并批准全局开户，再向本人交付一次性密码设置凭证。本页不创建密码、不代本人同意，也不自动赋予空间角色或课程权限。',
      'account-notice',
    ),
  );
  const importLink = el('a', '批量导入用户数据', 'button');
  importLink.href = `/zhiban/admin/import?tenant=${tenant}&kind=users`;
  root.append(importLink);
  const alert = el('p');
  alert.setAttribute('role', 'alert');
  root.append(alert);
  const legacy = new URLSearchParams(location.search).get('legacy') === '1';
  let access;
  if (!legacy) {
    try { access = await window.zhibanAccountOpening.request(tenant); }
    catch (error) {
      if (error.status !== 503) {
        alert.textContent = error.message;
        root.setAttribute('aria-busy', 'false');
        return;
      }
    }
  }
  if (access) {
    root.querySelector('.account-notice').textContent = access.mode === 'DIRECT'
      ? '当前机构已开放直接开户。' : '提交后由系统管理员审批。';
    const history = el('a', '查看旧开户申请', 'button');
    history.href = '/zhiban/admin/onboarding?tenant=' + encodeURIComponent(tenant) + '&legacy=1';
    root.append(history);
    window.zhibanAccountOpening.panel(root, tenant, access);
    root.setAttribute('aria-busy', 'false');
    return;
  }
  const form = el('section', undefined, 'account-card'),
    name = el('input'),
    ref = el('input'),
    role = el('select');
  name.maxLength = 80;
  ref.maxLength = 120;
  name.setAttribute('aria-label', '新账户姓名');
  ref.setAttribute('aria-label', '受控名册引用');
  role.setAttribute('aria-label', '拟加入身份');
  role.append(
    new Option('学生（后续单独审批）', 'STUDENT'),
    new Option('教师（后续单独审批）', 'TEACHER'),
  );
  const create = button('提交开户申请', () =>
    act(async () => {
      await request({
        type: 'REQUEST_ACCOUNT',
        name: name.value,
        subjectReference: ref.value,
        requestedRole: role.value,
      });
      name.value = '';
      ref.value = '';
      await refresh();
    }),
  );
  form.append(
    el('h2', '新开户申请'),
    label('姓名', name),
    label('机构受控名册引用（不要填写身份证号或密码）', ref),
    label('拟加入身份', role),
    create,
  );
  if (!legacy) root.append(form);
  else { root.querySelector('.account-notice').textContent = ''; importLink.remove(); }
  const list = el('section'),
    pager = el('div'),
    prev = button('上一页', async () => {
      if (page) {
        cursor = cursors[--page];
        await act(refresh);
      }
    }),
    next = button('下一页', async () => {
      cursor = cursors[++page];
      await act(refresh);
    }),
    reload = button('刷新申请状态', () => act(refresh));
  pager.append(prev, next, reload);
  const exportSelection = button('下载本页所选平台核验清单', () => {
    const requestIds = [...list.querySelectorAll('input[data-platform-selection]:checked')]
      .map((item) => item.value);
    if (!requestIds.length) return;
    const blob = new Blob([JSON.stringify({
      kind: 'ZHIBAN_ACCOUNT_IMPORT_SELECTION_V1', tenantId: tenant, requestIds,
    }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = el('a');
    link.href = url;
    link.download = '开户申请平台核验.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  exportSelection.hidden = true;
  exportSelection.disabled = true;
  root.append(exportSelection, list, pager);
  async function request(payload = null) {
    const headers = { 'x-zhiban-request': 'identity-v1' },
      signal = AbortSignal.timeout(12000);
    let intent, key;
    if (payload) {
      intent = JSON.stringify(payload);
      key = keys.get(intent) ?? crypto.randomUUID();
      keys.set(intent, key);
      const r = await fetch('/api/zhiban/identity/csrf', { headers, cache: 'no-store', signal });
      if (!r.ok) throw Object.assign(Error('登录已失效。'), { blocked: true });
      headers['x-zhiban-csrf'] = (await r.json()).csrfToken;
      headers['content-type'] = 'application/json';
      headers['x-zhiban-command'] = key;
    }
    const r = await fetch(base + (cursor && !payload ? '?cursor=' + cursor : ''), {
        method: payload ? 'POST' : 'GET',
        headers,
        cache: 'no-store',
        signal,
        ...(payload ? { body: JSON.stringify(payload) } : {}),
      }),
      data = await r.json();
    if (!r.ok) {
      if (r.status < 500 && intent) keys.delete(intent);
      throw Object.assign(
        Error(
          r.status === 409
            ? '申请已被撤回或平台已受理，请刷新后核对。'
            : r.status === 401 || r.status === 403
              ? '当前账户或管理员权限已失效。'
              : r.status === 400
                ? '请填写姓名、受控名册引用和拟加入身份。'
                : '请求结果不确定，请刷新核对或按原内容重试；不会重复批准开户。',
        ),
        { blocked: r.status === 401 || r.status === 403 },
      );
    }
    if (intent) keys.delete(intent);
    return data;
  }
  async function act(fn) {
    if (busy || blocked) return;
    busy = true;
    create.disabled = true;
    alert.textContent = '';
    try {
      await fn();
    } catch (e) {
      alert.textContent = e.message;
      if (e.blocked) {
        blocked = true;
        list.replaceChildren();
        exportSelection.hidden = true;
        form.hidden = true;
      }
    } finally {
      busy = false;
      create.disabled = blocked;
    }
  }
  async function refresh() {
    const data = await request();
    list.replaceChildren();
    exportSelection.hidden = true;
    exportSelection.disabled = true;
    const states = {
      REQUESTED: '等待平台独立核验',
      WITHDRAWN: '申请已撤回',
      APPROVED: '平台已批准，开户／交付准备中',
      READY: '密码设置凭证已签发，等待本人设置',
      CLAIMED: '密码已设置，可使用原登录入口',
      REVOKED: '未使用的密码设置凭证已撤销',
      EXPIRED: '密码设置凭证已过期，需平台重新授权交付',
    };
    for (const r of data.rows) {
      const item = el('article', undefined, 'account-card');
      if (r.subject_reference.startsWith('EXCEL_LOGIN:') &&
          ['REQUESTED', 'APPROVED', 'READY'].includes(r.state)) {
        const pick = el('input');
        pick.type = 'checkbox';
        pick.value = r.id;
        pick.dataset.platformSelection = '';
        pick.onchange = () => {
          exportSelection.disabled = !list.querySelector('input[data-platform-selection]:checked');
        };
        item.append(el('label', undefined, 'account-platform-selection'));
        item.lastElementChild.append(pick, document.createTextNode('纳入平台核验清单'));
        exportSelection.hidden = false;
      }
      item.append(
        el('h2', r.name),
        el('p', states[r.state] ?? r.state, 'account-status'),
        el(
          'p',
          `拟加入：${r.requested_role === 'TEACHER' ? '教师' : '学生'} · 名册引用：${r.subject_reference}`,
        ),
        el('p', `申请编号 ${r.id} · 版本 ${r.revision}`, 'account-meta'),
      );
      if (r.planned_user_id) item.append(el('p', '账户 ID：' + r.planned_user_id, 'account-meta'));
      if (r.expires_at)
        item.append(
          el(
            'p',
            '密码设置凭证期限：' + new Date(Number(r.expires_at)).toLocaleString('zh-CN'),
            'account-meta',
          ),
        );
      if (r.state === 'REQUESTED')
        item.append(
          button('撤回此申请', () =>
            act(async () => {
              await request({ type: 'WITHDRAW_REQUEST', id: r.id, revision: r.revision });
              await refresh();
            }),
          ),
        );
      if (r.state === 'CLAIMED') {
        const a = el('a', '继续已有账户的空间邀请与角色审批');
        a.href = `/zhiban/admin/members?tenant=${tenant}`;
        item.append(
          a,
          el(
            'p',
            '加入空间仍需核对入驻信息、本人同意及管理员激活；学生还需选课记录，教师还需相应权限及任教安排。',
            'account-meta',
          ),
        );
      }
      list.append(item);
    }
    if (!data.rows.length) list.append(el('p', '当前没有开户申请。'));
    cursors[page + 1] = data.next;
    prev.disabled = page === 0;
    next.disabled = !data.next;
  }
  await act(refresh);
  root.setAttribute('aria-busy', 'false');
})();

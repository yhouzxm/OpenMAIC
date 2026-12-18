/* Platform operations use the server's existing Identity and account-opening rules. */
(async () => {
  const root = document.getElementById('platform-root');
  const top = document.querySelector('.topbar');
  const { icon, read } = window.zhibanMemberPresentation;
  const openingTitle = '用户开户与审批';
  const usersTitle = '用户管理';
  const commandTitle = '机构管理';
  const el = (t, text) => {
    const n = document.createElement(t);
    if (text !== undefined) n.textContent = text;
    return n;
  };
  async function call(path, value) {
    const h = { 'x-zhiban-request': 'identity-v1' };
    if (value) {
      h['Content-Type'] = 'application/json';
      h['x-zhiban-csrf'] = (await call('/api/zhiban/identity/csrf')).csrfToken;
    }
    const r = await read(path, {
      method: value ? 'POST' : 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: h,
      body: value ? JSON.stringify(value) : undefined,
    });
    if (!r.ok) {
      if (path.startsWith('/api/zhiban/admin-password/')) {
        const error = Error(
          r.status === 409
            ? '密码已被其他操作修改，本次未重置。'
            : r.status === 403
              ? '当前管理员无权重置此用户密码，请核对用户所属机构及当前权限。'
              : r.status === 400
                ? '新密码未通过校验，请使用至少 8 个字符且非常见的密码。'
                : r.status === 401
                  ? '登录已失效，请重新登录。'
                  : '无法确认重置结果。',
        );
        throw error;
      }
      if (r.status === 409) {
        const code = (await r.json().catch(() => null))?.error?.code;
        if (code === 'DUPLICATE_CODE') throw Error('机构编码已使用，请更换编码。');
        if (code === 'RESTORE_NOT_ALLOWED')
          throw Error('此机构没有有效的机构管理员，暂时无法恢复。');
        throw Error('机构状态已变化。请关闭窗口，重新查询后再操作。');
      }
      throw Error(
        r.status === 400
          ? value?.action === 'TENANT_CREATE'
            ? '机构未创建：请检查机构编码（1 至 7 位数字）和机构名称（最多 128 个字符）。'
            : '本次数据未被接受，请检查必填项和字段格式后重试。'
          : r.status === 404
            ? '找不到当前机构，请重新查询。'
            : r.status === 401
              ? '请先登录本人账户。'
              : path === '/api/zhiban/identity/password'
                ? '无法确认密码修改。请核对当前密码和新密码要求，或重新登录后再试。'
                : r.status === 403
                  ? '当前账户没有管理权限，或机构状态不允许此操作。'
                  : '当前操作未完成，请稍后重试。',
      );
    }
    return r.status === 204 ? null : r.json();
  }
  const link = (text, href, kind) => {
    const a = el('a');
    a.href = href;
    if (kind) a.append(icon(kind, 'portal-nav-icon platform-nav-icon'));
    a.append(el('span', text));
    return a;
  };

  // The tenant selector supplies IDs and names only. Add a unique suffix
  // only where names collide, without substituting a different tenant ID.
  function appendInstitutions(select, rows) {
    const names = new Map();
    for (const row of rows) {
      const key = row.name.trim();
      if (!names.has(key)) names.set(key, new Set());
      names.get(key).add(row.id);
    }
    for (const { name, id } of rows) {
      const group = names.get(name.trim());
      const suffix = id.slice(-8);
      const unique =
        group.size > 1 && [...group].filter((other) => other.endsWith(suffix)).length === 1;
      const option = new Option(
        group.size === 1 ? name : name + ' · ' + (unique ? suffix : id),
        id,
      );
      select.append(option);
    }
  }
  function screen(title, description) {
    const section = el('section');
    const heading = el('h1', title);
    heading.tabIndex = -1;
    const lead = el('p', description);
    lead.className = 'platform-lead';
    const card = el('div');
    card.className = 'management-card platform-card';
    section.append(heading);
    if (description) section.append(lead);
    else card.classList.add('platform-card-without-lead');
    section.append(card);
    return { section, heading, card };
  }

  function mountAccount(card, userId) {
    const heading = el('h2', '基本信息');
    const profile = el('dl');
    profile.className = 'platform-account-info';
    profile.append(
      el('dt', '账户 ID'),
      el('dd', userId),
      el('dt', '平台角色'),
      el('dd', '系统管理员'),
    );
    const passwordHeading = el('h2', '修改密码');
    const hint = el('p', '新密码至少 8 个字符。修改后需使用新密码重新登录。');
    hint.className = 'platform-lead';
    const form = el('form');
    form.className = 'platform-password-form';
    const field = (name, autocomplete) => {
      const label = el('label', name);
      const input = el('input');
      input.type = 'password';
      input.required = true;
      input.maxLength = 1024;
      input.autocomplete = autocomplete;
      label.append(input);
      form.append(label);
      return input;
    };
    const current = field('当前密码', 'current-password');
    const fresh = field('新密码', 'new-password');
    const confirmation = field('确认新密码', 'new-password');
    const notice = el('p');
    notice.className = 'platform-status';
    notice.setAttribute('role', 'status');
    const submit = el('button', '修改并重新登录');
    submit.type = 'submit';
    submit.className = 'button primary';
    form.append(notice, submit);
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      if ([...fresh.value].length < 8 || fresh.value !== confirmation.value) {
        notice.textContent = '新密码至少 8 个字符，两次输入须一致。';
        (fresh.value === confirmation.value ? fresh : confirmation).focus();
        return;
      }
      const password = current.value,
        newPassword = fresh.value;
      form.reset();
      submit.disabled = true;
      notice.textContent = '正在修改密码…';
      try {
        const { credentialRevision } = await call('/api/zhiban/identity/password');
        await call('/api/zhiban/identity/password', {
          password,
          newPassword,
          expectedCredentialRevision: credentialRevision,
        });
        if (typeof BroadcastChannel === 'function') {
          const channel = new BroadcastChannel('zhiban-session');
          channel.postMessage('session-changed');
          channel.close();
        }
        location.assign('/zhiban');
      } catch (e) {
        notice.textContent = window.zhibanAdminForms?.message(e) || e.message;
      } finally {
        submit.disabled = false;
      }
    };
    card.append(heading, profile, passwordHeading, hint, form);
    return form;
  }

  function mountUsers(card) {
    const { request, label } = window.zhibanAccountOpening;
    const button = (name, primary = false) => {
      const item = el('button', name);
      item.type = 'button';
      item.className = primary ? 'button primary' : 'button secondary';
      return item;
    };
    const filters = el('form');
    filters.className = 'platform-user-filters';
    const institution = el('select');
    institution.setAttribute('aria-label', '机构');
    const search = el('input');
    search.type = 'search';
    search.maxLength = 120;
    search.placeholder = '姓名或登录账号';
    const submit = button('搜索', true);
    submit.type = 'submit';
    filters.append(label('机构', institution), label('用户', search), submit);
    const status = el('p');
    status.setAttribute('role', 'status');
    const results = el('div');
    results.className = 'platform-user-results';
    const pagination = el('nav');
    pagination.className = 'platform-user-pagination';
    pagination.setAttribute('aria-label', '用户列表分页');
    const paginationUI = window.zhibanPagination.create();
    const previous = button('上一页'),
      next = button('下一页'),
      pageNumber = el('span');
    pagination.append(previous, pageNumber, next);
    pagination.hidden = true;
    card.append(filters, status, results, pagination);
    let generation = 0,
      query = '',
      cursors = [null],
      page = 0,
      following = null;

    async function loadTenants() {
      ++generation;
      results.replaceChildren();
      pagination.hidden = true;
      institution.replaceChildren(new Option('选择机构', ''));
      institution.disabled = search.disabled = submit.disabled = true;
      status.textContent = '正在加载机构…';
      try {
        const { rows } = await call('/api/zhiban/platform/account-tenants');
        appendInstitutions(institution, rows);
        institution.disabled = !rows.length;
        status.textContent = rows.length ? '请选择机构。' : '暂无机构。';
      } catch (error) {
        status.textContent = window.zhibanAdminForms?.message(error) || error.message;
        const retry = button('重新加载机构');
        retry.onclick = loadTenants;
        results.append(retry);
      }
    }

    function permissionDialog(tenant, user) {
      const dialog = el('dialog');
      dialog.className = 'admin-operation-dialog platform-permission-dialog';
      dialog.setAttribute('aria-labelledby', 'platform-permission-title');
      const title = el('h2', '设置权限');
      title.id = 'platform-permission-title';
      const subject = el('p', user.name || user.userId);
      const form = el('form');
      const permission = el('select');
      permission.setAttribute('aria-label', '开户权限');
      permission.append(new Option('需要系统管理员审批', 'off'), new Option('可以直接开户', 'on'));
      const notice = el('p', '正在读取权限…');
      notice.setAttribute('role', 'status');
      const cancel = button('取消'),
        save = button('保存权限', true);
      save.type = 'submit';
      const actions = el('div');
      actions.className = 'platform-user-pagination';
      actions.append(cancel, save);
      form.append(label('开户权限', permission), notice, actions);
      dialog.append(title, subject, form);
      card.append(dialog);
      let current,
        busy = false;
      const refresh = async () => {
        permission.disabled = save.disabled = true;
        try {
          current = await request(tenant, { type: 'PERMISSION', memberId: user.memberId });
          permission.value = current.enabled ? 'on' : 'off';
          if (!current.eligible) {
            notice.textContent = '该成员当前没有机构管理员资格。';
            return;
          }
          permission.disabled = false;
          notice.textContent = '';
        } catch (error) {
          notice.textContent = window.zhibanAdminForms?.message(error) || error.message;
        }
      };
      permission.onchange = () => {
        save.disabled = (permission.value === 'on') === current.enabled;
      };
      cancel.onclick = () => dialog.close();
      dialog.addEventListener('cancel', (event) => {
        if (busy) event.preventDefault();
      });
      dialog.addEventListener(
        'close',
        () => {
          form.reset();
          dialog.remove();
        },
        { once: true },
      );
      form.onsubmit = async (event) => {
        event.preventDefault();
        const enabled = permission.value === 'on';
        if (busy || !current?.eligible || enabled === current.enabled) return;
        busy = save.disabled = cancel.disabled = permission.disabled = true;
        try {
          await request(tenant, {
            type: 'SET_PERMISSION',
            memberId: user.memberId,
            enabled,
            revision: current.revision,
            expectedRoleGrantId: current.roleGrantId,
          });
          dialog.close();
          await load(page, enabled ? '已授予直接开户权限。' : '已撤销直接开户权限。');
        } catch (error) {
          await refresh();
          notice.textContent = window.zhibanAdminForms?.message(error) || error.message;
        } finally {
          busy = cancel.disabled = false;
        }
      };
      dialog.showModal();
      void refresh();
    }

    function passwordDialog(tenant, user) {
      const dialog = el('dialog');
      dialog.className = 'admin-operation-dialog platform-password-dialog';
      dialog.setAttribute('aria-labelledby', 'platform-password-title');
      const title = el('h2', '重置密码');
      title.id = 'platform-password-title';
      const subject = el('p', (user.name || '未设置姓名') + ' · ' + (user.login || ''));
      const form = el('form');
      const secret = el('input'),
        confirm = el('input');
      for (const input of [secret, confirm]) {
        input.type = 'password';
        input.required = true;
        input.minLength = 8;
        input.maxLength = 1024;
        input.autocomplete = 'new-password';
      }
      secret.setAttribute('aria-label', '新密码');
      confirm.setAttribute('aria-label', '确认新密码');
      const show = button('显示密码');
      show.setAttribute('aria-pressed', 'false');
      show.onclick = () => {
        const visible = secret.type === 'password';
        secret.type = confirm.type = visible ? 'text' : 'password';
        show.textContent = visible ? '隐藏密码' : '显示密码';
        show.setAttribute('aria-pressed', String(visible));
      };
      const notice = el('p', '正在核验账户权限…');
      notice.setAttribute('role', 'status');
      const hint = el('p', '至少 8 个字符。重置后，该用户的旧会话将立即失效。');
      const cancel = button('取消'),
        save = button('确认重置', true);
      save.type = 'submit';
      save.disabled = true;
      const actions = el('div');
      actions.className = 'platform-user-pagination';
      actions.append(cancel, save);
      form.append(
        label('新密码', secret),
        label('确认新密码', confirm),
        show,
        hint,
        notice,
        actions,
      );
      dialog.append(title, subject, form);
      card.append(dialog);
      const path =
        '/api/zhiban/admin-password/' +
        encodeURIComponent(tenant) +
        '/' +
        encodeURIComponent(user.memberId);
      let revision = null,
        busy = false;
      cancel.onclick = () => dialog.close();
      dialog.addEventListener('cancel', (event) => {
        if (busy) event.preventDefault();
      });
      dialog.addEventListener(
        'close',
        () => {
          form.reset();
          dialog.remove();
        },
        { once: true },
      );
      form.onsubmit = async (event) => {
        event.preventDefault();
        confirm.setCustomValidity('');
        if (secret.value !== confirm.value) confirm.setCustomValidity('两次输入的密码不一致。');
        if (busy || !revision || !form.reportValidity()) return;
        busy = true;
        save.disabled = cancel.disabled = show.disabled = secret.disabled = confirm.disabled = true;
        notice.textContent = '正在重置密码…';
        try {
          await call(path, { revision, password: secret.value });
          dialog.close();
          status.textContent = '密码已重置，旧会话已失效。';
        } catch (error) {
          // Do not automatically retry a credential write after an uncertain network result.
          revision = null;
          secret.value = confirm.value = '';
          notice.textContent = error.message + ' 请关闭窗口，重新核对后操作。';
        } finally {
          busy = false;
          cancel.disabled = false;
        }
      };
      secret.oninput = confirm.oninput = () => confirm.setCustomValidity('');
      dialog.showModal();
      call(path)
        .then((result) => {
          if (!dialog.isConnected) return;
          revision = result.revision;
          save.disabled = false;
          notice.textContent = '';
          secret.focus();
        })
        .catch((error) => {
          if (dialog.isConnected) notice.textContent = error.message;
        });
    }

    function render(rows, tenant) {
      const table = el('table');
      table.setAttribute('aria-label', '机构用户');
      const head = table.createTHead().insertRow();
      for (const name of ['用户', '账户状态', '机构成员状态', '机构角色', '开户权限', '操作']) {
        const th = el('th', name);
        th.scope = 'col';
        head.append(th);
      }
      const roles = { TENANT_ADMIN: '机构管理员', TEACHER: '教师', STUDENT: '学生' };
      const states = { ACTIVE: '正常', DISABLED: '已停用', PENDING: '待加入', LEFT: '已离开' };
      const body = table.createTBody();
      for (const user of rows) {
        const row = body.insertRow(),
          identity = row.insertCell();
        identity.append(
          el('strong', user.name || '未设置姓名'),
          el('small', user.login || '未登记登录名'),
        );
        row.insertCell().textContent = states[user.accountStatus];
        row.insertCell().textContent = states[user.membershipStatus] || '未加入';
        row.insertCell().textContent = user.roles.map((name) => roles[name]).join('、') || '—';
        row.insertCell().textContent = user.eligible
          ? user.enabled
            ? '可直接开户'
            : '需审批'
          : '—';
        const action = row.insertCell();
        if (user.eligible) {
          const edit = button('设置权限');
          edit.setAttribute('aria-label', '设置权限：' + (user.name || user.userId));
          edit.onclick = () => permissionDialog(tenant, user);
          action.append(edit);
        }
        if (
          user.accountStatus === 'ACTIVE' &&
          user.membershipStatus === 'ACTIVE' &&
          user.roles.some((role) => role === 'TEACHER' || role === 'STUDENT') &&
          !user.roles.includes('TENANT_ADMIN')
        ) {
          const reset = button('重置密码');
          reset.setAttribute('aria-label', '重置密码：' + (user.name || user.login));
          reset.onclick = () => passwordDialog(tenant, user);
          action.append(reset);
        }
        if (user.deletable) {
          const remove = button('删除用户');
          remove.classList.add('admin-control-danger');
          remove.onclick = async () => {
            if (
              !window.confirm(
                '永久删除 ' +
                  (user.login || user.name || '此用户') +
                  '？账号和凭证将从数据库移除，无法恢复。',
              )
            )
              return;
            remove.disabled = true;
            try {
              await request(tenant, { type: 'DELETE_USER', userId: user.userId });
              if (institution.value === tenant) await load(page, '用户已永久删除。');
            } catch (error) {
              status.textContent =
                error.status === 409 ? '该账号仍有关联业务记录，无法永久删除。' : error.message;
            } finally {
              remove.disabled = false;
            }
          };
          action.append(remove);
        }
        if (!action.children.length) action.textContent = '—';
        window.zhibanDesign?.labelRow(row);
      }
      results.replaceChildren(table);
    }

    async function load(index, message) {
      const tenant = institution.value;
      const sequence = ++generation;
      previous.disabled = next.disabled = true;
      results.replaceChildren();
      if (!tenant) {
        status.textContent = '请选择机构。';
        pagination.hidden = true;
        return;
      }
      status.textContent = '正在读取用户…';
      try {
        const { rows, next: cursor } = await request(tenant, {
          type: 'PLATFORM_MEMBERS',
          query,
          after: cursors[index],
        });
        if (sequence !== generation) return;
        page = index;
        following = cursor;
        if (rows.length) render(rows, tenant);
        status.textContent = message || (rows.length ? '' : '未找到符合条件的用户。');
        pageNumber.textContent = '第 ' + (page + 1) + ' 页';
        paginationUI.render(pagination, {
          key: JSON.stringify([institution.value, query]),
          page: page + 1,
          knownPages: cursors.length,
          hasNext: !!following,
          move: (target) => {
            if (target > page + 1 && !cursors[target - 1]) cursors[target - 1] = following;
            return load(target - 1);
          },
        });
        pagination.hidden = !page && !following;
        previous.disabled = !page;
        next.disabled = !following;
      } catch (error) {
        if (sequence !== generation) return;
        status.textContent = message ? message + ' 用户列表刷新失败。' : error.message;
        pagination.hidden = true;
      }
    }

    function start() {
      query = search.value.trim();
      cursors = [null];
      void load(0);
    }
    institution.onchange = () => {
      search.disabled = submit.disabled = !institution.value;
      ++generation;
      pagination.hidden = true;
      results.replaceChildren();
      status.textContent = institution.value ? '可直接搜索以查看本机构用户。' : '请选择机构。';
    };
    filters.onsubmit = (event) => {
      event.preventDefault();
      start();
    };
    previous.onclick = () => load(page - 1);
    next.onclick = () => {
      cursors[page + 1] = following;
      void load(page + 1);
    };
    void loadTenants();
    return loadTenants;
  }

  function mountOpening(card, controlsEnabled) {
    const label = el('label', '开户机构');
    label.className = 'platform-tenant-picker';
    const selector = el('select');
    selector.append(new Option('选择机构', ''));
    selector.disabled = true;
    label.append(selector);
    const panel = el('div');
    panel.className = 'platform-opening-content';
    card.append(label, panel);

    function empty(title, description, action) {
      const box = el('div');
      box.className = 'platform-empty';
      const symbol = el('div');
      symbol.className = 'platform-emblem';
      symbol.append(icon('grid', 'platform-empty-icon'));
      box.append(symbol, el('h2', title), el('p', description));
      if (action) box.append(action);
      panel.replaceChildren(box);
    }

    async function loadTenants() {
      selector.disabled = true;
      const loading = el('p', '正在加载机构…');
      loading.setAttribute('role', 'status');
      panel.replaceChildren(loading);
      try {
        const { rows } = await call('/api/zhiban/platform/account-tenants');
        selector.options.length = 1;
        appendInstitutions(selector, rows);
        selector.disabled = !rows.length;
        if (rows.length) {
          empty('请选择开户机构', '选择后可开通账户或批量导入用户。');
        } else {
          const action = controlsEnabled ? link('前往机构管理', '#organizations') : null;
          if (action) {
            action.className = 'button primary';
          }
          empty(
            '暂无可开户机构',
            controlsEnabled ? '请先在机构管理中创建机构。' : '请联系部署负责人更新机构管理功能。',
            action,
          );
        }
      } catch (error) {
        const retry = el('button', '重新加载');
        retry.type = 'button';
        retry.onclick = loadTenants;
        empty('机构列表加载失败', error.message, retry);
      }
    }

    selector.onchange = async () => {
      const tenant = selector.value;
      if (!tenant) {
        empty('请选择开户机构', '选择后可开通账户或批量导入用户。');
        return;
      }
      panel.replaceChildren(el('p', '正在加载机构权限…'));
      try {
        const access = await window.zhibanAccountOpening.request(tenant);
        if (selector.value !== tenant) return;
        const imports = link(
          '批量导入本机构用户',
          '/zhiban/admin/import?tenant=' + encodeURIComponent(tenant) + '&kind=users&platform=1',
        );
        imports.className = 'button secondary';
        panel.replaceChildren();
        window.zhibanAccountOpening.panel(panel, tenant, access, {
          showPermissions: false,
          importLink: imports,
        });
      } catch (error) {
        if (selector.value === tenant) panel.replaceChildren(el('p', error.message));
      }
    };
    void loadTenants();
    return loadTenants;
  }

  function mountOrganizations(card, lifecycleEnabled, onChange) {
    const { label } = window.zhibanAccountOpening;
    function button(name, primary = false) {
      const b = el('button', name);
      b.type = 'button';
      b.className = primary ? 'button primary' : 'button secondary';
      return b;
    }
    const toolbar = el('form');
    toolbar.className = 'platform-organization-tools';
    const query = el('input');
    query.type = 'search';
    query.maxLength = 120;
    query.placeholder = '机构名称或编码';
    const search = button('查询');
    search.type = 'submit';
    const create = button('新建机构', true);
    create.disabled = !lifecycleEnabled;
    create.onclick = () => edit('TENANT_CREATE');
    toolbar.append(label('机构名称或编码', query), search, create);
    const status = el('p');
    status.setAttribute('role', 'status');
    const results = el('div');
    results.className = 'platform-user-results';
    const pagination = el('nav');
    pagination.className = 'platform-user-pagination';
    pagination.setAttribute('aria-label', '机构列表分页');
    const paginationUI = window.zhibanPagination.create();
    const prev = button('上一页'),
      next = button('下一页');
    pagination.append(prev, next);
    pagination.hidden = true;
    card.append(toolbar);
    if (!lifecycleEnabled) card.append(el('p', '升级安装后可新建、停用、恢复和删除机构。'));
    card.append(status, results, pagination);
    let filter = '',
      cursors = [null],
      currentPage = 0,
      generation = 0;
    const titles = {
      TENANT_CREATE: '新建机构',
      RENAME: '修改名称',
      TENANT_DISABLE: '停用机构',
      TENANT_RESTORE: '恢复机构',
      TENANT_ARCHIVE: '删除机构',
    };
    function edit(action, row) {
      const renaming = action === 'RENAME',
        creating = action === 'TENANT_CREATE';
      const dialog = el('dialog');
      dialog.className = 'admin-operation-dialog platform-permission-dialog';
      const title = el('h2', titles[action]);
      title.id = 'platform-organization-dialog';
      dialog.setAttribute('aria-labelledby', title.id);
      const form = el('form');
      const name = el('input'),
        code = el('input');
      name.required = code.required = true;
      name.maxLength = 128;
      name.value = row?.name ?? '';
      code.inputMode = 'numeric';
      code.maxLength = 7;
      code.pattern = '[0-9]{1,7}';
      code.title = '请输入 1 至 7 位数字';
      if (row) dialog.append(title, el('p', row.name + '（' + row.code + '）'));
      else dialog.append(title);
      if (creating) form.append(label('机构编码', code));
      if (creating || renaming) form.append(label('机构名称', name));
      if (action === 'TENANT_DISABLE')
        form.append(el('p', '停用后机构不可使用，课程、成员和历史记录会保留。'));
      if (action === 'TENANT_ARCHIVE')
        form.append(
          el(
            'p',
            '删除后机构将从管理列表移除，无法在后台恢复。课程、成员、历史记录和机构编码将保留。',
          ),
        );
      const feedback = el('p');
      feedback.setAttribute('role', 'status');
      const actions = el('div');
      actions.className = 'platform-user-pagination';
      const cancel = button('取消'),
        save = button(creating || renaming ? '保存' : titles[action], true);
      save.type = 'submit';
      actions.append(cancel, save);
      form.append(feedback, actions);
      dialog.append(form);
      card.append(dialog);
      let saving = false;
      cancel.onclick = () => dialog.close();
      dialog.addEventListener('cancel', (event) => {
        if (saving) event.preventDefault();
      });
      dialog.addEventListener(
        'close',
        () => {
          form.reset();
          dialog.remove();
        },
        { once: true },
      );
      form.onsubmit = async (event) => {
        event.preventDefault();
        if (saving) return;
        saving = save.disabled = cancel.disabled = true;
        try {
          if (renaming) {
            await call('/api/zhiban/platform/tenants/rename', {
              tenantId: row.id,
              revision: row.revision,
              name: name.value.trim(),
            });
          } else {
            await call('/api/zhiban/platform/tenants/lifecycle', {
              action,
              tenantId: row?.id ?? null,
              revision: row?.revision ?? null,
              code: creating ? code.value.trim() : null,
              name: creating ? name.value.trim() : null,
            });
          }
          dialog.close();
          onChange();
          await load(
            creating || action === 'TENANT_ARCHIVE' ? 0 : currentPage,
            titles[action] + '已完成。',
          );
        } catch (error) {
          feedback.textContent = window.zhibanAdminForms?.message(error) || error.message;
        } finally {
          saving = save.disabled = cancel.disabled = false;
        }
      };
      dialog.showModal();
    }
    function render(rows) {
      const table = el('table');
      table.setAttribute('aria-label', '机构列表');
      const header = table.createTHead().insertRow();
      for (const title of ['机构名称', '机构编码', '状态', '操作']) {
        const th = el('th', title);
        th.scope = 'col';
        header.append(th);
      }
      const body = table.createTBody();
      const states = { ACTIVE: '正常', DISABLED: '已停用', ARCHIVED: '已归档' };
      for (const row of rows) {
        const tr = body.insertRow();
        tr.insertCell().textContent = row.name;
        tr.insertCell().textContent = row.code;
        const state = tr.insertCell();
        const badge = el('span', states[row.status]);
        badge.className = row.status === 'ACTIVE' ? 'admin-status is-active' : 'admin-status';
        state.append(badge);
        const cell = tr.insertCell();
        for (const action of row.status === 'ACTIVE'
          ? ['RENAME', 'TENANT_DISABLE', 'TENANT_ARCHIVE']
          : row.status === 'DISABLED'
            ? ['TENANT_RESTORE', 'TENANT_ARCHIVE']
            : []) {
          const item = button(titles[action]);
          item.disabled = action !== 'RENAME' && !lifecycleEnabled;
          item.onclick = () => edit(action, row);
          cell.append(item);
        }
        window.zhibanDesign?.labelRow(tr);
      }
      results.replaceChildren(table);
    }
    async function load(index = 0, message) {
      const seq = ++generation;
      const params = new URLSearchParams({ q: filter });
      if (cursors[index]) params.set('after', cursors[index]);
      status.textContent = '正在查询机构…';
      prev.disabled = next.disabled = true;
      results.replaceChildren();
      try {
        const data = await call('/api/zhiban/platform/tenants?' + params);
        if (seq !== generation) return;
        currentPage = index;
        cursors[index + 1] = data.next;
        if (data.rows.length) render(data.rows);
        status.textContent = message || (data.rows.length ? '' : '未找到机构。');
        pagination.hidden = !index && !data.next;
        prev.disabled = index === 0;
        next.disabled = !data.next;
        paginationUI.render(pagination, {
          key: filter,
          page: index + 1,
          knownPages: cursors.length,
          hasNext: !!data.next,
          move: (target) => {
            if (target > index + 1 && !cursors[target - 1]) cursors[target - 1] = data.next;
            return load(target - 1);
          },
        });
      } catch (error) {
        if (seq !== generation) return;
        status.textContent = message ? message + '机构列表刷新失败。' : error.message;
        pagination.hidden = true;
      }
    }
    toolbar.onsubmit = (event) => {
      event.preventDefault();
      filter = query.value.trim();
      cursors = [null];
      void load();
    };
    prev.onclick = () => load(currentPage - 1);
    next.onclick = () => load(currentPage + 1);
    void load();
    return load;
  }

  function mount() {
    const frame = el('div');
    frame.className = 'role-shell admin-frame platform-frame';
    const side = el('aside');
    side.id = 'platform-navigation';
    side.className = 'role-sidebar';
    const identity = el('div');
    identity.className = 'platform-identity';
    const emblem = el('div');
    emblem.className = 'platform-emblem';
    emblem.append(icon('cap', 'platform-identity-icon'));
    identity.append(emblem, el('strong', '系统管理员'));
    const nav = el('nav');
    nav.className = 'role-nav';
    nav.setAttribute('aria-label', '系统管理员导航');
    const openings = link(openingTitle, '#opening', 'account');
    const users = link(usersTitle, '#users', 'search');
    const commands = link(commandTitle, '#organizations', 'grid');
    const profile = link('账户资料与密码', '#account', 'folder');
    for (const a of [openings, users, commands, profile]) a.className = 'role-nav-item';
    const group = (name) => {
      const heading = el('p', name);
      heading.className = 'zb-nav-group';
      return heading;
    };
    nav.append(group('机构与成员'), commands, users, openings, group('个人设置'), profile);
    side.append(identity, nav);

    const content = el('div');
    content.className = 'admin-main';
    root.replaceWith(frame);
    root.classList.add('admin-surface');
    frame.append(side, content);
    content.append(root);

    const actions = el('div');
    actions.className = 'topbar-actions platform-topbar-actions';
    const role = el('span', '系统管理员');
    role.className = 'platform-topbar-role';
    const logout = el('button', '退出');
    logout.type = 'button';
    logout.className = 'button secondary';
    const toggle = el('button');
    toggle.type = 'button';
    toggle.className = 'button secondary platform-nav-toggle';
    toggle.setAttribute('aria-label', '打开或关闭导航菜单');
    toggle.setAttribute('aria-controls', side.id);
    toggle.setAttribute('aria-expanded', 'false');
    const bars = el('span');
    bars.setAttribute('aria-hidden', 'true');
    toggle.append(bars);
    function menu(open) {
      frame.classList.toggle('nav-open', open);
      toggle.setAttribute('aria-expanded', String(open));
    }
    toggle.onclick = () => menu(!frame.classList.contains('nav-open'));
    nav.addEventListener('click', () => menu(false));
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && frame.classList.contains('nav-open')) {
        menu(false);
        toggle.focus();
      }
    });
    const mobile = matchMedia('(max-width: 800px)');
    mobile.addEventListener('change', () => menu(false));
    const status = el('p');
    status.className = 'platform-status';
    status.setAttribute('role', 'status');
    logout.onclick = async () => {
      logout.disabled = true;
      status.textContent = '';
      try {
        await call('/api/zhiban/identity/logout', {});
        if (typeof BroadcastChannel === 'function') {
          const channel = new BroadcastChannel('zhiban-session');
          channel.postMessage('logout');
          channel.close();
        }
        location.assign('/zhiban');
      } catch (error) {
        status.textContent = window.zhibanAdminForms?.message(error) || error.message;
        logout.disabled = false;
      }
    };
    actions.append(role, logout, toggle);
    top.append(actions);
    root.replaceChildren(status);
    return { openings, users, commands, profile };
  }

  try {
    const state = await call('/api/zhiban/platform');
    const { openings, users, commands, profile } = mount();
    const opening = screen(openingTitle, '按机构开通用户账户。');
    const directory = screen(usersTitle, '管理机构用户、开户权限及教师与学生密码。');
    const operations = screen(commandTitle);
    const account = screen('账户资料与密码');
    const accountForm = mountAccount(account.card, state.userId);
    const pages = [
      [openings, opening],
      [users, directory],
      [commands, operations],
      [profile, account],
    ];
    root.append(...pages.map(([, page]) => page.section));
    function show(focus = false) {
      const active =
        pages.find(
          ([a]) => a.hash === (location.hash === '#commands' ? '#organizations' : location.hash),
        ) ?? pages[0];
      for (const entry of pages) {
        const [a, page] = entry;
        page.section.hidden = entry !== active;
        if (entry === active) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      }
      if (active[1] !== account) accountForm.reset();
      document.title = active[1].heading.textContent + ' · 智伴·创学';
      if (focus) active[1].heading.focus();
    }
    window.addEventListener('hashchange', () => show(true));
    show();
    const reloadTenants = mountOpening(opening.card, state.organizationLifecycleEnabled);
    const reloadUserTenants = mountUsers(directory.card);
    mountOrganizations(operations.card, state.organizationLifecycleEnabled, () => {
      void reloadTenants();
      void reloadUserTenants();
    });
  } catch (e) {
    root.replaceChildren(el('h1', '平台管理'), el('p', e.message));
    const a = link('返回登录', '/zhiban');
    a.className = 'button primary';
    root.append(a);
  }
})();

(() => {
  const el = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  async function request(tenant, value) {
    const headers = { 'x-zhiban-request': 'identity-v1' };
    if (value) {
      const csrf = await fetch('/api/zhiban/identity/csrf', { headers, cache: 'no-store' });
      if (!csrf.ok) throw Error('请重新登录。');
      headers['x-zhiban-csrf'] = (await csrf.json()).csrfToken;
      headers['content-type'] = 'application/json';
    }
    const response = await fetch('/api/zhiban/account-opening/' + encodeURIComponent(tenant), {
      method: value ? 'POST' : 'GET',
      cache: 'no-store',
      headers,
      body: value ? JSON.stringify(value) : undefined,
    });
    if (!response.ok) {
      const directImport = value?.type === 'IMPORT_USERS';
      const requestId = directImport ? response.headers.get('x-request-id') : '';
      const reference = requestId && /^[a-zA-Z0-9-]{1,64}$/.test(requestId)
        ? `（请求编号：${requestId}）` : '';
      throw Object.assign(
        Error(
          ({
            400: directImport ? '服务端未接受开户数据，未返回具体字段。' : '请核对输入。',
            401: '请重新登录。',
            403: '当前账号没有执行此操作的权限。',
            404: '该机构内未找到对应记录。',
            409: directImport
              ? '账号可能已被占用，或已有开户记录的姓名、身份或状态与本次导入冲突。请在成员账户目录和开户申请中核对。'
              : '权限、申请状态或账号资料已变化，请刷新后重新核对。',
            413: '本次请求的数据量超过服务端限制。',
            503:
              value?.type === 'PLATFORM_MEMBERS'
                ? '用户目录暂不可用，请联系管理员检查安装版本。'
                : '直接开户服务当前不可用。',
          }[response.status] ?? '操作未完成。') + reference,
        ),
        { status: response.status },
      );
    }
    return response.json();
  }
  function label(text, control) {
    const wrapper = el('label', text);
    wrapper.append(control);
    return wrapper;
  }
  function button(text, fn) {
    const item = el('button', text);
    item.type = 'button';
    item.className = 'button';
    item.onclick = fn;
    return item;
  }
  function delivery(parent, rows) {
    const tickets = rows.filter((row) => row.ticket);
    if (!tickets.length) return;
    parent.append(el('p', '请逐人通过受控渠道交付设密凭证，凭证 30 分钟内有效。'));
    for (const row of tickets) {
      const line = el('p', [row.name, row.login?.replace(/^@/, '')].filter(Boolean).join(' · ') + ' ');
      const link = el('a', '下载本人设密凭证');
      link.href = '/zhiban/activate-account';
      link.onclick = (event) => {
        event.preventDefault();
        const url = URL.createObjectURL(
          new Blob(
            [
              JSON.stringify(
                {
                  userId: row.userId,
                  login: row.login?.replace(/^@/, ''),
                  ticket: row.ticket,
                  expiresAt: row.expiresAt,
                  setupUrl: location.origin + '/zhiban/activate-account',
                },
                null,
                2,
              ),
            ],
            { type: 'application/json' },
          ),
        );
        const a = el('a');
        a.href = url;
        a.download = '智伴首密凭证-' + (row.login?.replace(/^@/, '') || '账户') + '.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      };
      line.append(link);
      parent.append(line);
    }
  }
  function institutionAdminForm(root, tenant) {
    const form = el('form');
    form.className = 'account-card';
    const name = el('input');
    name.required = true;
    name.maxLength = 80;
    name.autocomplete = 'name';
    const login = el('input');
    login.required = true;
    login.maxLength = 32;
    login.autocomplete = 'off';
    login.pattern = '[A-Za-z0-9][A-Za-z0-9._\\-]{0,31}';
    const password = el('input');
    password.type = 'password';
    password.required = true;
    password.minLength = 8;
    password.maxLength = 1024;
    password.autocomplete = 'new-password';
    const save = button('创建机构管理员');
    save.type = 'submit';
    const notice = el('p');
    notice.setAttribute('role', 'status');
    form.append(
      el('h2', '新建机构管理员'),
      label('姓名', name),
      label('账号（登录名）', login),
      label('初始密码', password),
      el('p', '账号可用字母、数字、点、下划线和短横线，最长 32 位。初始密码至少 8 个字符。'),
      save,
      notice,
    );
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (save.disabled) return;
      save.disabled = true;
      try {
        const result = await request(tenant, {
          type: 'CREATE_INSTITUTION_ADMIN',
          name: name.value.trim(),
          login: login.value,
          password: password.value,
        });
        form.reset();
        notice.textContent = '机构管理员已创建，可使用账号 ' + result.login + ' 登录。';
      } catch (error) {
        notice.textContent = error.status === 409 ? '该登录名已被使用。' : error.message;
      } finally {
        password.value = '';
        save.disabled = false;
      }
    };
    root.append(form);
  }

  function panel(root, tenant, access, { showPermissions = true } = {}) {
    if (access.platform) institutionAdminForm(root, tenant);
    const notice = el('p');
    notice.setAttribute('role', 'status');
    const results = el('section');
    const form = el('form');
    form.className = 'account-card';
    const name = el('input'),
      login = el('input'),
      role = el('select');
    name.required = login.required = true;
    name.maxLength = 80;
    login.maxLength = 64;
    login.pattern = '@?[A-Za-z0-9][A-Za-z0-9._\\-]{0,62}';
    role.append(new Option('学生', '学生'), new Option('教师', '教师'));
    const submit = el('button', access.mode === 'DIRECT' ? '确认开户' : '提交系统管理员审批');
    submit.type = 'submit';
    submit.className = 'button primary';
    form.append(
      el('h2', '新建普通用户'),
      label('姓名', name),
      label('登录名（名册引用）', login),
      label('拟加入身份', role),
      submit,
    );
    root.append(form, notice, results);
    let busy = false;
    async function work(run) {
      if (busy) return;
      busy = true;
      try {
        await run();
      } catch (error) {
        notice.textContent = error.message;
      } finally {
        busy = false;
      }
    }
    form.onsubmit = (event) => {
      event.preventDefault();
      void work(async () => {
        submit.disabled = true;
        try {
          const result = await request(tenant, {
            type: 'SUBMIT',
            mode: access.mode,
            revision: access.revision,
            rows: [
              {
                organization: access.organization,
                name: name.value.trim(),
                loginName: login.value.trim(),
                role: role.value,
                status: '正常',
              },
            ],
          });
          results.replaceChildren();
          delivery(
            results,
            result.rows.map((row) => ({ ...row, name: name.value })),
          );
          notice.textContent =
            result.rows[0].state === 'PENDING' ? '已提交，等待系统管理员审批。' : '账户已开通。';
        } finally {
          submit.disabled = false;
        }
      });
    };

    const list = el('section');
    let pending = access.platform;
    const heading = el('h2', pending ? '待审批开户申请' : '我的开户申请');
    root.append(heading);
    if (access.platform) {
      root.append(
        button('待审批', () =>
          work(async () => {
            pending = true;
            heading.textContent = '待审批开户申请';
            await load(null);
          }),
        ),
        button('我签发的开户记录', () =>
          work(async () => {
            pending = false;
            heading.textContent = '我签发的开户记录';
            await load(null);
          }),
        ),
      );
    }
    root.append(list);
    const reload = button('刷新申请列表', () => work(() => load(null)));
    root.append(reload);
    async function load(after) {
      const data = await request(tenant, { type: pending ? 'PENDING' : 'MINE', after });
      list.replaceChildren();
      const selected = new Map();
      if (pending && data.rows.length) {
        const approve = button('批准选中申请', () =>
          work(async () => {
            const entries = [...selected.values()];
            const result = await request(tenant, {
              type: 'APPROVE_BATCH',
              items: entries.map(({ id, revision }) => ({ requestId: id, revision })),
            });
            results.replaceChildren();
            delivery(
              results,
              result.rows.map((row, index) => ({ ...row, name: entries[index].name })),
            );
            notice.textContent = '已批准 ' + result.rows.length + ' 条申请。';
            await load(null);
          }),
        );
        approve.disabled = true;
        list.append(approve);
        for (const item of data.rows) {
          const row = el('div'),
            checkbox = el('input');
          row.className = 'account-card';
          checkbox.type = 'checkbox';
          checkbox.onchange = () => {
            if (checkbox.checked) selected.set(item.id, item);
            else selected.delete(item.id);
            approve.disabled = selected.size === 0;
          };
          row.append(
            label(
              item.name +
                ' · ' +
                item.loginName +
                ' · ' +
                (item.role === 'TEACHER' ? '教师' : '学生'),
              checkbox,
            ),
          );
          list.append(row);
        }
      }
      for (const item of pending ? [] : data.rows) {
        const row = el('div');
        row.className = 'account-card';
        row.append(
          el(
            'p',
            item.name +
              ' · ' +
              item.loginName +
              ' · ' +
              { PENDING: '待审批', READY: '已开户', CLAIMED: '已设密', WITHDRAWN: '已撤回' }[
                item.state
              ],
          ),
        );
        const action =
          item.state === 'PENDING'
            ? 'WITHDRAW'
            : item.state === 'READY' && access.mode === 'DIRECT'
              ? 'REISSUE'
              : null;
        if (action) {
          row.append(
            button(action === 'WITHDRAW' ? '撤回申请' : '重新签发设密凭证', () =>
              work(async () => {
                const response = await request(tenant, {
                  type: action,
                  requestId: item.id,
                  revision: item.revision,
                });
                results.replaceChildren();
                delivery(results, [{ ...response, name: item.name }]);
                notice.textContent =
                  action === 'WITHDRAW' ? '申请已撤回。' : '已重新签发设密凭证。';
                await load(null);
              }),
            ),
          );
        }
        list.append(row);
      }
      if (!data.rows.length) list.append(el('p', '当前没有申请。'));
      if (after) list.append(button('回到首批', () => work(() => load(null))));
      if (data.next) list.append(button('下一批申请', () => work(() => load(data.next))));
    }
    void work(() => load(null));
    if (access.platform && showPermissions) {
      const permissions = el('section');
      permissions.className = 'account-card';
      const member = el('input'),
        status = el('p');
      member.maxLength = 36;
      let selected;
      const grant = button('授予直接开户', () => change(true));
      const revoke = button('撤销直接开户', () => change(false));
      const set = (value) => {
        selected = value;
        grant.disabled = !value?.eligible || value.enabled;
        revoke.disabled = !value?.enabled;
        status.textContent = value ? (value.enabled ? '已授权' : '未授权') : '';
      };
      const change = (enabled) =>
        work(async () => {
          if (!selected) return;
          set(
            await request(tenant, {
              type: 'SET_PERMISSION',
              memberId: member.value.trim(),
              enabled,
              revision: selected.revision,
              expectedRoleGrantId: selected.roleGrantId,
            }),
          );
        });
      member.oninput = () => set(null);
      set(null);
      permissions.append(
        el('h2', '机构管理员开户权限'),
        label('机构管理员成员 ID', member),
        button('查询权限', () =>
          work(async () =>
            set(
              await request(tenant, {
                type: 'PERMISSION',
                memberId: member.value.trim(),
              }),
            ),
          ),
        ),
        status,
        grant,
        revoke,
      );
      root.append(permissions);
    }
  }
  window.zhibanAccountOpening = { request, panel, delivery, label };
})();

(() => {
  const documentOptions = [
    ['', '未登记'],
    ...[
      '身份证',
      '护照',
      '港澳居民来往内地通行证',
      '台湾居民来往大陆通行证',
      '港澳台居民居住证',
      '其他',
    ].map((type) => [type, type]),
  ];
  const el = (tag, text) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  async function request(tenant, value) {
    const headers = { 'x-zhiban-request': 'identity-v1' };
    if (value) {
      if (window.zhibanAdminForms)
        headers['x-zhiban-csrf'] = await window.zhibanAdminForms.csrfToken();
      else {
        const csrf = await fetch('/api/zhiban/identity/csrf', { headers, cache: 'no-store' });
        if (!csrf.ok)
          throw Error(
            csrf.status === 401
              ? '请重新登录。'
              : '安全校验服务暂不可用，请稍后重试。尚未提交本次操作。',
          );
        headers['x-zhiban-csrf'] = (await csrf.json()).csrfToken;
      }
      headers['content-type'] = 'application/json';
    }
    const read = value ? fetch : window.zhibanMemberPresentation?.read || fetch;
    const response = await read('/api/zhiban/account-opening/' + encodeURIComponent(tenant), {
      method: value ? 'POST' : 'GET',
      cache: 'no-store',
      headers,
      body: value ? JSON.stringify(value) : undefined,
    });
    if (!response.ok) {
      const directImport = ['IMPORT_USERS', 'CREATE_ORDINARY_USER'].includes(value?.type);
      const requestId = directImport ? response.headers.get('x-request-id') : '';
      const reference =
        requestId && /^[a-zA-Z0-9-]{1,64}$/.test(requestId) ? `（请求编号：${requestId}）` : '';
      throw Object.assign(
        Error(
          ({
            400: directImport
              ? '服务端未接受开户数据，请重新预览并检查各行标注的原因。'
              : value?.type === 'CREATE_INSTITUTION_ADMIN'
                ? '开户数据未被接受：请检查姓名、登录名（最长 32 位）和初始密码（至少 8 个字符）。'
                : '本次数据未被接受，请重新选择机构、成员和操作项后重试。',
            401: '请重新登录。',
            403: '当前账号没有执行此操作的权限。',
            404: '该机构内未找到对应记录。',
            409: directImport
              ? '账号可能已被占用，或已有开户记录的姓名、身份或状态与本次导入冲突。请在成员账户目录中核对。'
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
      const line = el(
        'p',
        [row.name, row.login?.replace(/^@/, '')].filter(Boolean).join(' · ') + ' ',
      );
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
        notice.textContent =
          error.status === 409
            ? '该登录名已被使用。'
            : window.zhibanAdminForms?.message(error) || error.message;
      } finally {
        password.value = '';
        save.disabled = false;
      }
    };
    root.append(form);
  }

  // Mirror the server's birthPassword checks for precise feedback before sending the batch.
  function identityCardProblem(type, number) {
    if (!type) return '证件类型不能为空，请填写“身份证”。';
    if (!['身份证', '居民身份证', '中华人民共和国居民身份证'].includes(type))
      return '证件类型须为“身份证”“居民身份证”或“中华人民共和国居民身份证”。';
    if (!number) return '证件号码不能为空。';
    if (!/^[1-9][0-9]{16}[0-9Xx]$/.test(number))
      return '身份证号码须为 18 位，前 17 位为数字，最后一位为数字或 X。';
    const birth = number.slice(6, 14);
    const iso = `${birth.slice(0, 4)}-${birth.slice(4, 6)}-${birth.slice(6)}`;
    const date = new Date(iso);
    if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== iso)
      return '身份证第 7 至 14 位不是有效的出生日期，请核对原证件。';
    if (+date > Date.now()) return '身份证中的出生日期不能晚于今天。';
    const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
    const sum = weights.reduce((total, weight, index) => total + Number(number[index]) * weight, 0);
    if (number[17].toUpperCase() !== '10X98765432'[sum % 11])
      return '身份证校验位不正确，请核对原证件。';
    return '';
  }

  function contactProblem(phone, email) {
    if (phone && !/^[+0-9][0-9 ()-]{2,31}$/.test(phone))
      return '手机号格式有误，请使用 3–32 位数字、加号、空格、括号或连字符。';
    if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))
      return '邮箱格式有误，请填写完整邮箱地址。';
    return '';
  }

  function panel(root, tenant, access, { showPermissions = true, importLink } = {}) {
    if (access.platform) institutionAdminForm(root, tenant);
    const notice = el('p');
    notice.className = 'ordinary-opening-status';
    notice.setAttribute('role', 'status');
    const results = el('div');
    results.className = 'ordinary-opening-results';
    const form = el('form');
    form.className = 'ordinary-opening';
    const name = el('input'),
      login = el('input'),
      role = el('select'),
      documentType = el('select'),
      identityNumber = el('input'),
      initialPassword = el('input'),
      phone = el('input'),
      email = el('input');
    phone.type = 'tel';
    phone.required = access.mode === 'DIRECT';
    phone.maxLength = 16;
    phone.pattern = '(?:1[3-9][0-9]{9}|\\+[1-9][0-9]{7,14})';
    phone.dataset.validationMessage =
      '请填写有效手机号。中国大陆手机号可直接填写，国际号码须带 + 和国家区号。';
    email.type = 'email';
    email.maxLength = 254;
    const direct = access.mode === 'DIRECT';
    for (const [value, name] of documentOptions)
      documentType.add(new Option(name, value, value === '身份证', value === '身份证'));
    initialPassword.type = 'password';
    initialPassword.autocomplete = 'new-password';
    initialPassword.minLength = 8;
    initialPassword.maxLength = 1024;
    const usesIdentityCard = () => documentType.value === '身份证';
    identityNumber.maxLength = 18;
    identityNumber.autocomplete = 'off';
    identityNumber.spellcheck = false;
    name.required = login.required = true;
    name.maxLength = 80;
    login.maxLength = 64;
    login.pattern = '@?[A-Za-z0-9][A-Za-z0-9._\\-]{0,62}';
    login.dataset.validationMessage =
      '请输入有效的学号或工号，可使用字母、数字、点、下划线或短横线。';
    login.autocapitalize = 'off';
    login.spellcheck = false;
    role.required = true;
    role.setAttribute('aria-label', '角色');
    role.append(
      new Option('请选择角色', '', true, true),
      new Option('学生', '学生'),
      new Option('教师', '教师'),
    );
    for (const input of [identityNumber, phone, email]) {
      input.addEventListener('input', () => input.setCustomValidity(''));
    }
    const submit = el('button', access.mode === 'DIRECT' ? '确认开户' : '提交系统管理员审批');
    submit.type = 'submit';
    submit.className = 'button primary';
    const header = el('div');
    header.className = 'ordinary-opening-header';
    header.append(el('h2', '新建普通用户'));
    if (importLink) header.append(importLink);
    const fields = el('fieldset');
    fields.className = 'ordinary-opening-fields';
    const credentials = el('div');
    credentials.className = 'ordinary-opening-grid';
    credentials.append(
      label('姓名', name),
      label('角色', role),
      label('账号（学号／工号）', login),
    );
    const numberField = label('身份证号码', identityNumber);
    const passwordField = label('初始密码', initialPassword);
    const hint = el('p');
    function syncDocument() {
      const isCard = usesIdentityCard();
      identityNumber.required = direct && isCard;
      initialPassword.required = direct && !isCard;
      identityNumber.disabled = !isCard;
      initialPassword.disabled = isCard;
      numberField.hidden = !isCard;
      passwordField.hidden = isCard;
      identityNumber.setCustomValidity('');
      if (isCard) initialPassword.value = '';
      else identityNumber.value = '';
      hint.textContent = isCard
        ? '初始密码为 Ouchn@ 加身份证中的 8 位出生日期。成员目录仅显示脱敏证件号。'
        : '请设置至少 8 个字符的初始密码，并单独交给用户。';
    }
    if (direct) {
      credentials.append(label('证件类型', documentType), numberField, passwordField);
      documentType.onchange = syncDocument;
      syncDocument();
    }
    fields.append(credentials);
    if (direct) {
      hint.className = 'ordinary-opening-hint';
      hint.id = 'ordinary-opening-password-hint';
      identityNumber.setAttribute('aria-describedby', hint.id);
      fields.append(hint, el('h3', '联系方式'));
      const contacts = el('div');
      contacts.className = 'ordinary-opening-grid';
      contacts.append(label('手机号（必填）', phone), label('邮箱（选填）', email));
      fields.append(contacts);
    } else {
      const hint = el('p', '提交后由系统管理员审批。');
      hint.className = 'ordinary-opening-hint';
      fields.append(hint);
    }
    const footer = el('div');
    footer.className = 'ordinary-opening-footer';
    footer.append(notice, submit);
    form.append(header, fields, footer, results);
    root.append(form);
    let busy = false;
    async function work(run) {
      if (busy) return;
      busy = true;
      try {
        await run();
      } catch (error) {
        notice.textContent = window.zhibanAdminForms?.message(error) || error.message;
      } finally {
        busy = false;
      }
    }
    form.onsubmit = (event) => {
      event.preventDefault();
      if (busy || !form.reportValidity()) return;
      notice.textContent = '';
      delete notice.dataset.state;
      if (direct) {
        for (const [input, problem] of [
          [
            identityNumber,
            usesIdentityCard()
              ? identityCardProblem(documentType.value, identityNumber.value.trim())
              : '',
          ],
          [email, contactProblem('', email.value.trim())],
        ]) {
          if (!problem) continue;
          input.setCustomValidity(problem);
          notice.dataset.state = 'error';
          notice.textContent = problem;
          input.reportValidity();
          return;
        }
      }
      void work(async () => {
        fields.disabled = true;
        submit.disabled = true;
        results.replaceChildren();
        const action = submit.textContent;
        submit.textContent = '正在提交…';
        notice.textContent = '正在提交开户信息。';
        try {
          const row = {
            organization: access.organization,
            name: name.value.trim(),
            loginName: login.value.trim(),
            role: role.value,
            status: '正常',
          };
          const authority = { mode: access.mode, revision: access.revision };
          const result = await request(
            tenant,
            direct
              ? {
                  type: 'CREATE_ORDINARY_USER',
                  ...authority,
                  row: {
                    ...row,
                    identityType: documentType.value,
                    ...(usesIdentityCard()
                      ? { identityNumber: identityNumber.value.trim() }
                      : { initialPassword: initialPassword.value }),
                    phone: phone.value.trim(),
                    email: email.value.trim(),
                  },
                }
              : { type: 'SUBMIT', ...authority, rows: [row] },
          );
          delivery(
            results,
            result.rows.map((row) => ({ ...row, name: name.value })),
          );
          const state = result.rows[0].state;
          notice.dataset.state = 'success';
          notice.textContent =
            state === 'PENDING'
              ? '已提交，等待系统管理员审批。'
              : direct
                ? '开户已完成。新账户首次登录后请修改密码。'
                : '账户已开通。';
          form.reset();
          if (direct) syncDocument();
        } catch (error) {
          notice.dataset.state = 'error';
          notice.textContent =
            error.status === 400
              ? '开户资料未通过校验，请核对姓名、学号或工号、角色与联系信息。'
              : window.zhibanAdminForms?.message(error) || error.message;
        } finally {
          fields.disabled = false;
          submit.disabled = false;
          submit.textContent = action;
        }
      });
    };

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
  window.zhibanAccountOpening = {
    documentOptions,
    request,
    panel,
    delivery,
    label,
    identityCardProblem,
    contactProblem,
  };
})();

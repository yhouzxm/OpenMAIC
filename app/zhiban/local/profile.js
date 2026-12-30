/* Business profile and directory UI; credentials stay in the frozen Identity endpoint. */
(() => {
  const params = new URLSearchParams(location.search);
  let tenant = params.get('tenant');
  const members = location.pathname === '/zhiban/admin/accounts';
  if (members) document.body.dataset.adminPage = 'accounts';
  const root = document.getElementById('profile-root');
  const paginationUI = window.zhibanPagination.create();
  let base = `/api/zhiban/profile/${tenant}`;
  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  let dead = false,
    busy = false,
    pending = null,
    current,
    page,
    cursor = [null],
    index = 0,
    q = '',
    state = 'ACTIVE',
    role = members && params.get('role') === 'STUDENT' ? 'STUDENT' : 'ALL',
    limit = '20';
  let ownDraft = null,
    unitName = '',
    baseline = '',
    edits = new Map(),
    editingMember = null,
    memberTab = 'basic';
  const notice = el('p');
  notice.setAttribute('role', 'status');
  notice.setAttribute('aria-live', 'polite');
  const controllers = new Set();
  const dirty = () =>
    (ownDraft && JSON.stringify(ownDraft) !== baseline) ||
    [...edits.values()].some((e) => JSON.stringify(e.draft) !== e.baseline);
  const leave = () => {
    if (busy || pending) {
      notice.textContent = '请先确认当前操作结果。';
      return false;
    }
    return !dirty() || confirm('有未保存的资料修改，确认放弃并离开？');
  };
  async function request(url, command, key) {
    const controller = new AbortController();
    controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const headers = { 'x-zhiban-request': 'identity-v1' };
      if (command) {
        const csrf = await (window.zhibanMemberPresentation?.read || fetch)(
          '/api/zhiban/identity/csrf',
          {
            credentials: 'same-origin',
            headers,
            signal: controller.signal,
          },
        );
        if (!csrf.ok)
          throw Object.assign(Error('登录或安全令牌不可用。'), {
            definitive: csrf.status >= 400 && csrf.status < 500,
          });
        headers['x-zhiban-csrf'] = (await csrf.json()).csrfToken;
        headers['Content-Type'] = 'application/json';
        if (key) headers['x-zhiban-command'] = key;
      }
      const response = await (window.zhibanMemberPresentation?.read || fetch)(url, {
        method: command ? 'POST' : 'GET',
        headers,
        body: command ? JSON.stringify(command) : undefined,
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      });
      const data = response.status === 204 ? null : await response.json();
      if (!response.ok && url.startsWith('/api/zhiban/admin-password/'))
        throw Object.assign(
          Error(
            response.status === 403
              ? '当前无权重置此账户密码，请核对机构归属和管理员权限。'
              : response.status === 409
                ? '密码已被其他操作修改，本次未重置。'
                : response.status === 400
                  ? '新密码未通过校验，请使用至少 8 个字符且非常见的密码。'
                  : response.status === 401
                    ? '登录已失效，请重新登录。'
                    : '无法确认密码重置结果。',
          ),
          { status: response.status },
        );
      if (!response.ok)
        throw Object.assign(
          Error(
            {
              UNAUTHENTICATED: '登录已失效，请返回工作台重新登录。',
              FORBIDDEN: '当前无权访问本空间资料或成员目录。',
              NOT_FOUND: '目标成员不属于当前空间。',
              CONFLICT: '资料已改变或业务编号重复；请核对后重试。',
              INVALID_INPUT: members
                ? '资料格式不正确。请核对证件号、手机号、邮箱和人员编号。'
                : '请检查资料；头像须为不超过96×96、12 KiB的完整PNG。',
              INVALID_REQUEST: '请求或密码不符合要求。',
              SERVICE_UNAVAILABLE: '资料服务暂不可用或尚未启用。',
            }[data?.error?.code] ?? '操作暂未完成。',
          ),
          { definitive: response.status >= 400 && response.status < 500, status: response.status },
        );
      return data;
    } finally {
      clearTimeout(timer);
      controllers.delete(controller);
    }
  }
  const ownValues = (v) =>
    Object.fromEntries(['displayName', 'email', 'qq', 'wechat', 'bio'].map((k) => [k, v[k]]));
  function avatarView(value, name) {
    const frame = el('span', undefined, 'profile-avatar');
    if (value?.png) {
      const image = el('img');
      image.src = 'data:image/png;base64,' + value.png;
      image.alt = name + '的头像';
      image.width = image.height = 72;
      frame.append(image);
    } else {
      const icon = window.zhibanMemberPresentation?.icon?.('user', 'portal-avatar-icon');
      if (icon) frame.append(icon);
      frame.append(el('span', '暂无头像'));
    }
    return frame;
  }
  async function load() {
    if (members)
      page = await request(
        base +
          '/members?' +
          new URLSearchParams({
            q,
            state,
            role,
            limit,
            ...(cursor[index] ? { cursor: cursor[index] } : {}),
          }),
      );
    else {
      current = await request(base + '/me');
      if (current.roles.some((role) => ['ADMIN', 'TENANT_ADMIN'].includes(role.roleCode))) {
        const account = await window.zhibanAdminShell?.adminIdentity(tenant);
        current.adminLogin = account?.login || '';
        if (!current.formalName && !current.displayName && account?.name)
          current.displayName = account.name;
      }
      unitName = (await window.zhibanMemberPresentation?.spaceName(tenant).catch(() => '')) || '';
      if (!ownDraft) {
        ownDraft = ownValues(current);
        baseline = JSON.stringify(ownDraft);
      }
    }
  }
  async function refresh() {
    if (busy || pending || dead) return;
    busy = true;
    lock();
    try {
      await load();
      if (!dead) {
        draw();
        notice.textContent = '';
      }
    } catch (e) {
      if (!dead) {
        if ([401, 403].includes(e.status)) {
          current = null;
          page = null;
          ownDraft = null;
          edits.clear();
          draw();
        }
        notice.textContent = e.message;
        if (![401, 403].includes(e.status)) notice.append(button('重试', refresh));
      }
    } finally {
      busy = false;
      lock();
    }
  }
  async function save(command, retry = false) {
    if (busy || dead || (pending && !retry)) return;
    pending ??= { command, key: crypto.randomUUID() };
    const work = pending;
    busy = true;
    lock();
    notice.textContent = '正在确认保存…';
    try {
      await request(base + (members ? '/members' : '/me'), work.command, work.key);
      pending = null;
      if (members) {
        edits.delete(work.command.membershipId);
        editingMember = null;
      } else if (work.command.type !== 'SAVE_AVATAR') ownDraft = null;
      await load();
      if (!dead) {
        draw();
        notice.textContent = '已保存。';
      }
    } catch (e) {
      if (dead) return;
      if (e.definitive) pending = null;
      draw();
      notice.textContent =
        e.message + (pending ? ' 结果未知，请按原命令重试；输入已保留。' : ' 输入已保留。');
      if (!pending && ![401, 403].includes(e.status)) notice.append(button('重新加载', refresh));
    } finally {
      busy = false;
      lock();
    }
  }
  const button = (text, fn, blocked = false) => {
    const b = el('button', text, 'button secondary');
    b.type = 'button';
    b.dataset.blocked = String(blocked);
    b.onclick = () => void fn();
    return b;
  };
  const field = (form, title, value, update, max = 120, multiline = false) => {
    const l = el('label', title),
      input = el(multiline ? 'textarea' : 'input');
    input.setAttribute('aria-label', title);
    input.value = value ?? '';
    input.maxLength = max;
    if (multiline) input.rows = 4;
    input.oninput = () => update(input.value);
    l.append(input);
    form.append(l);
    return input;
  };
  function lock() {
    root.querySelectorAll('button,input,textarea,select').forEach((n) => {
      n.disabled = busy || !!pending || n.dataset.blocked === 'true';
      if (n.dataset.retry) n.disabled = busy || !pending;
    });
  }
  function security(parent) {
    const panel = el('details', undefined, 'academic-form profile-security');
    panel.append(el('summary', '账户安全'));
    const form = el('form', undefined, 'profile-security-form'),
      password = field(form, '当前密码', '', () => {}, 1024),
      fresh = field(form, '新密码（至少 8 个字符）', '', () => {}, 1024),
      confirmation = field(form, '再次输入新密码', '', () => {}, 1024);
    password.type = fresh.type = confirmation.type = 'password';
    password.autocomplete = 'current-password';
    fresh.autocomplete = confirmation.autocomplete = 'new-password';
    password.required = fresh.required = confirmation.required = true;
    const submit = el('button', '修改密码并重新登录', 'button primary');
    submit.type = 'submit';
    const feedback = el('p', undefined, 'profile-security-feedback');
    feedback.setAttribute('role', 'status');
    const actions = el('div', undefined, 'profile-save-actions');
    actions.append(feedback, submit);
    form.append(actions);
    const done = () => {
      password.value = fresh.value = confirmation.value = '';
      channel?.postMessage('session-changed');
      location.assign('/zhiban');
    };
    const action = async () => {
      if (busy || pending) return;
      if (dirty()) {
        feedback.textContent = '请先保存或放弃资料修改，再操作账户安全。';
        return;
      }
      if (!password.value || fresh.value !== confirmation.value || [...fresh.value].length < 8) {
        feedback.textContent = '请填写当前密码；新密码须至少 8 个字符且两次输入一致。';
        return;
      }
      if (parent.classList.contains('teacher-personal') && !confirm('确认修改密码并重新登录？'))
        return;
      busy = true;
      feedback.textContent = '正在修改密码…';
      lock();
      try {
        const v = await request('/api/zhiban/identity/password');
        await request('/api/zhiban/identity/password', {
          password: password.value,
          newPassword: fresh.value,
          expectedCredentialRevision: v.credentialRevision,
        });
        done();
      } catch (e) {
        password.value = fresh.value = confirmation.value = '';
        feedback.textContent =
          e.message + ' 密码已从表单清空；结果不明时请重新登录核实，不自动重放。';
      } finally {
        busy = false;
        lock();
      }
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      if (form.reportValidity()) void action();
    };
    panel.append(form);
    parent.append(panel);
    void window.zhibanSmsRecovery?.mount(panel, true);
  }
  function reviewStudentLinks() {
    const dialog = el('dialog', undefined, 'member-edit-dialog');
    dialog.setAttribute('aria-label', '批量核验学号关联');
    const header = el('header', undefined, 'member-edit-header');
    const close = button('关闭', () => dialog.close());
    header.append(el('h2', '批量核验学号关联'), close);
    const content = el('div', undefined, 'member-edit-body');
    const evidence = field(content, '教务核验编号', '', () => {}, 80);
    const source = field(content, '主学号,关联学号（每行一组）', '', () => {}, 8192, true);
    source.placeholder = 'ST001,ST002\nST001,ST003';
    const status = el('p');
    status.setAttribute('role', 'status');
    const results = el('ul');
    const actions = el('div', undefined, 'member-edit-footer');
    let preview,
      working = false;
    function invalidate() {
      preview = null;
      confirm.disabled = true;
      results.replaceChildren();
      status.textContent = '';
    }
    function lockReview(value) {
      working =
        evidence.disabled =
        source.disabled =
        review.disabled =
        revoke.disabled =
        close.disabled =
          value;
      confirm.disabled = value || !preview;
    }
    function readReview(maxRows) {
      const evidenceRef = evidence.value.trim();
      const rows = source.value
        .split(/\r?\n/)
        .filter((line) => line.trim())
        .map((line) => line.split(/[,，]/).map((part) => part.trim()));
      if (
        !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(evidenceRef) ||
        !rows.length ||
        rows.length > maxRows ||
        rows.some(
          (row) =>
            row.length !== 2 || row.some((no) => !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(no)),
        )
      ) {
        status.textContent =
          maxRows === 1
            ? '请填写核验编号及一行要撤销的主学号、关联学号。'
            : '请填写核验编号及 1 至 50 行主学号、关联学号。';
        return null;
      }
      return { evidenceRef, rows: rows.map(([primary, linked]) => ({ primary, linked })) };
    }
    const review = button('核对学号', async () => {
      invalidate();
      const payload = readReview(50);
      if (!payload) return;
      lockReview(true);
      try {
        const result = await request(base + '/student-links', {
          type: 'PREVIEW_STUDENT_LINKS',
          ...payload,
        });
        for (const { primary, linked } of result.rows) {
          results.append(
            el(
              'li',
              `${primary.name}（${primary.studentNo}）← ${linked.name}（${linked.studentNo}）`,
            ),
          );
        }
        preview = { ...payload, preview: result.preview, key: crypto.randomUUID() };
        status.textContent = '请逐项确认主学号和关联学号均属于同一位学员。';
      } catch (error) {
        status.textContent =
          error.status === 404 ? '部分学号不在本机构有效学生目录内，请核对表单。' : error.message;
      } finally {
        lockReview(false);
      }
    });
    const revoke = button('撤销已登记关联', async () => {
      if (working) return;
      const payload = readReview(1);
      if (!payload) return;
      const [{ primary, linked }] = payload.rows;
      if (!window.confirm(`确认撤销 ${linked} 与主学号 ${primary} 的关联？`)) return;
      invalidate();
      lockReview(true);
      try {
        await request(base + '/student-links', {
          type: 'REVOKE_STUDENT_LINK',
          primary,
          target: linked,
          evidenceRef: payload.evidenceRef,
        });
        status.textContent = '关联已撤销。该学号的切换会话已失效。';
      } catch (error) {
        status.textContent =
          error.status === 404 ? '未找到这两个学号之间的已登记关联。' : error.message;
      } finally {
        lockReview(false);
      }
    });
    const confirm = button('记录已核验关联', async () => {
      if (!preview || working) return;
      const { key, ...payload } = preview;
      lockReview(true);
      try {
        const result = await request(
          base + '/student-links',
          { type: 'RECORD_STUDENT_LINKS', ...payload },
          key,
        );
        preview = null;
        status.textContent = `已记录 ${result.recorded} 条核验关联。`;
      } catch (error) {
        if (error.status === 409) invalidate();
        status.textContent =
          error.status === 409 ? '资料已变化，或学号已属于另一关联组。请重新核对。' : error.message;
      } finally {
        lockReview(false);
      }
    });
    confirm.disabled = true;
    evidence.oninput = source.oninput = invalidate;
    content.append(status, results);
    actions.append(revoke, review, confirm);
    dialog.append(header, content, actions);
    dialog.addEventListener('cancel', (event) => {
      if (working) event.preventDefault();
    });
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    root.append(dialog);
    dialog.showModal();
  }
  function memberEditor(row, panel, roleNames, memberStatus, retryControls) {
    const initial = {
      formalName: row.formalName || row.displayName || '',
      studentNo: row.studentNo || '',
      employeeNo: row.employeeNo || '',
      documentType: row.identityType || '',
      documentNumber: '',
      phone: row.phone || '',
      email: row.email || '',
    };
    if (!edits.has(row.membershipId))
      edits.set(row.membershipId, { draft: initial, baseline: JSON.stringify(initial) });
    const edit = edits.get(row.membershipId);
    const dialog = el('dialog', undefined, 'member-edit-dialog');
    dialog.setAttribute('aria-label', '修改');
    const close = () => {
      if (busy || pending) return;
      dialog.close();
      clearPasswords();
      dialog.remove();
      root.querySelector('h1')?.after(notice);
      edits.delete(row.membershipId);
      editingMember = null;
      panel.querySelector('[data-member-id="' + row.membershipId + '"] button')?.focus();
    };
    const closeIcon = button('', close);
    const closeSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    closeSvg.setAttribute('viewBox', '0 0 24 24');
    closeSvg.setAttribute('aria-hidden', 'true');
    const closePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    closePath.setAttribute('d', 'M6 6l12 12M18 6L6 18');
    closeSvg.append(closePath);
    closeIcon.append(closeSvg);
    closeIcon.setAttribute('aria-label', '关闭修改');
    const header = el('header', undefined, 'member-edit-header');
    const heading = el('div', undefined, 'member-edit-heading');
    heading.append(
      el('h2', '修改用户信息'),
      el(
        'p',
        [
          row.formalName || row.displayName,
          row.roles.includes('TEACHER') ? row.employeeNo : row.studentNo,
        ]
          .filter(Boolean)
          .join(' · '),
      ),
    );
    header.append(heading, closeIcon);
    const form = el('form');
    const tabs = el('div', undefined, 'member-edit-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', '用户信息类别');
    const panes = new Map();
    const controls = new Map();
    function activate(key) {
      memberTab = key;
      for (const [name, pane] of panes) {
        pane.hidden = name !== key;
        const tab = controls.get(name);
        tab.setAttribute('aria-selected', String(name === key));
        tab.tabIndex = name === key ? 0 : -1;
      }
      if (key !== 'credentials') clearPasswords();
      syncPasswordControls();
      if (key === 'credentials' && resetEligible && passwordRevision === null && !passwordBlocked)
        void loadCredential();
    }
    for (const [key, title] of [
      ['basic', '基本信息'],
      ['identity', '身份信息'],
      ['credentials', '凭证信息'],
    ]) {
      const control = button(title, () => activate(key));
      const pane = el('section', undefined, 'member-edit-pane');
      control.id = 'member-edit-tab-' + key;
      control.setAttribute('role', 'tab');
      pane.id = 'member-edit-panel-' + key;
      pane.setAttribute('role', 'tabpanel');
      pane.setAttribute('aria-labelledby', control.id);
      control.setAttribute('aria-controls', pane.id);
      controls.set(key, control);
      panes.set(key, pane);
      tabs.append(control);
    }

    tabs.onkeydown = (event) => {
      const keys = [...controls.keys()];
      const current = keys.indexOf(memberTab);
      const target = {
        ArrowLeft: (current + keys.length - 1) % keys.length,
        ArrowRight: (current + 1) % keys.length,
        Home: 0,
        End: keys.length - 1,
      }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      activate(keys[target]);
      controls.get(memberTab).focus();
    };

    const basic = panes.get('basic');
    const basics = el('div', undefined, 'member-edit-fields');
    const formalName = field(basics, '姓名', edit.draft.formalName, (v) => {
      edit.draft.formalName = v;
    });
    formalName.required = true;
    formalName.parentElement.classList.add('member-edit-required');
    const selectField = (title, options, value) => {
      const label = el('label', title);
      const select = el('select');
      select.setAttribute('aria-label', title);
      for (const [key, name] of options) select.add(new Option(name, key));
      select.value = value;
      label.append(select);
      basics.append(label);
      return select;
    };
    const memberPath = `/zhiban/admin/members?tenant=${tenant}&member=${row.membershipId}`;
    const roleChoice = selectField(
      '成员角色',
      [
        ['', row.roles.map((role) => roleNames[role] || role).join(' / ') || '无当前角色'],
        ['STUDENT', '授予学生角色'],
        ['TEACHER_CLASS', '授予教师角色（教学班）'],
        ['TEACHER_COURSE', '授予教师角色（课程）'],
      ],
      '',
    );
    const authorize = el('a', '继续办理角色授权', 'button secondary member-role-action');
    authorize.hidden = true;
    roleChoice.onchange = () => {
      authorize.hidden = !roleChoice.value;
      authorize.href = memberPath + '&grantRole=' + encodeURIComponent(roleChoice.value);
    };
    const documentType = selectField(
      '证件类型',
      window.zhibanAccountOpening.documentOptions,
      edit.draft.documentType,
    );
    const documentNumber = field(
      basics,
      '证件号',
      edit.draft.documentNumber,
      (v) => {
        edit.draft.documentNumber = v;
      },
      64,
    );
    documentNumber.autocomplete = 'off';
    documentNumber.spellcheck = false;
    function showDocumentHint() {
      const mask = edit.draft.documentType === row.identityType ? row.identityNumberMask : '';
      documentNumber.placeholder = mask || '请输入证件号';
      documentNumber.title = mask ? '当前号码已脱敏。填入新证件号可更新。' : '';
    }
    documentType.onchange = () => {
      edit.draft.documentType = documentType.value;
      showDocumentHint();
    };
    showDocumentHint();
    basics.append(authorize);
    const contacts = el('div', undefined, 'member-edit-fields');
    const phone = field(
      contacts,
      '手机号',
      edit.draft.phone,
      (v) => {
        edit.draft.phone = v;
      },
      32,
    );
    const email = field(
      contacts,
      '邮箱',
      edit.draft.email,
      (v) => {
        edit.draft.email = v;
      },
      254,
    );
    phone.type = 'tel';
    phone.placeholder = '请输入手机号';
    email.inputMode = 'email';
    email.placeholder = '请输入邮箱';
    const extended = el('div', undefined, 'member-edit-fields');
    const numberFields =
      row.roles.includes('TEACHER') && !row.roles.includes('STUDENT') && !edit.draft.studentNo
        ? [['employeeNo', '工号']]
        : row.roles.includes('STUDENT') && !row.roles.includes('TEACHER') && !edit.draft.employeeNo
          ? [['studentNo', '学号']]
          : [
              ['studentNo', '学号'],
              ['employeeNo', '工号'],
            ];
    for (const [key, title] of numberFields)
      field(
        extended,
        title,
        edit.draft[key],
        (v) => {
          edit.draft[key] = v;
        },
        64,
      );
    const group = (title, fields) => {
      const section = el('section', undefined, 'member-edit-group');
      section.append(el('h3', title), fields);
      return section;
    };
    basic.append(
      group('基本资料', basics),
      group('联系方式', contacts),
      group('学籍与任职', extended),
    );

    const identity = panes.get('identity');
    identity.classList.add('member-edit-identity');
    const details = el('dl', undefined, 'member-edit-identity-details');
    const addDetail = (title, content, className) => {
      const item = el('div', undefined, className);
      const value = el('dd');
      value.append(content);
      item.append(el('dt', title), value);
      details.append(item);
    };
    addDetail(
      '成员角色',
      el('span', row.roles.map((role) => roleNames[role] || role).join('、') || '无当前角色'),
    );
    const memberBadge =
      'admin-status' +
      (row.status === 'ACTIVE' ? ' is-active' : row.status === 'DISABLED' ? ' is-disabled' : '');
    addDetail('成员状态', el('span', memberStatus[row.status] || row.status, memberBadge));
    addDetail('用户ID', el('code', row.userId), 'member-edit-identity-id');

    const actions = el('div', undefined, 'member-edit-identity-actions');
    const manage = el('a', '管理空间成员', 'button secondary');
    manage.href = memberPath;
    actions.append(manage);
    identity.append(details, actions);

    const credentials = panes.get('credentials');
    credentials.classList.add('member-edit-credentials');
    const accountStatus = el('dl', undefined, 'member-edit-account-status');
    const state =
      row.globalStatus === 'ACTIVE'
        ? 'active'
        : row.globalStatus === 'DISABLED'
          ? 'disabled'
          : 'unknown';
    const value = el('dd');
    value.append(
      el(
        'span',
        { active: '有效', disabled: '已停用', unknown: '暂未读取' }[state],
        'admin-status is-' + state,
      ),
    );
    accountStatus.append(el('dt', '全局账户状态'), value);
    credentials.append(accountStatus);

    const resetEligible =
      row.status === 'ACTIVE' &&
      row.globalStatus !== 'DISABLED' &&
      row.roles.some((role) => role === 'TEACHER' || role === 'STUDENT') &&
      !row.roles.includes('TENANT_ADMIN');
    const passwordPath = `/api/zhiban/admin-password/${encodeURIComponent(tenant)}/${encodeURIComponent(row.membershipId)}`;
    let passwordRevision = null,
      passwordLoading = false,
      passwordBlocked = false;
    const passwordNotice = el('p', undefined, 'member-password-status');
    passwordNotice.setAttribute('role', 'status');
    const passwordFields = el('div', undefined, 'member-edit-fields member-password-fields');
    const fresh = field(passwordFields, '新密码', '', () => {}, 1024);
    const confirmation = field(passwordFields, '确认密码', '', () => {}, 1024);
    for (const [input, title] of [
      [fresh, '新密码'],
      [confirmation, '确认密码'],
    ]) {
      input.type = 'password';
      input.autocomplete = 'new-password';
      const wrapper = el('span', undefined, 'member-password-input');
      input.replaceWith(wrapper);
      const toggle = button('', () => {
        const visible = input.type === 'password';
        input.type = visible ? 'text' : 'password';
        toggle.setAttribute('aria-label', (visible ? '隐藏' : '显示') + title);
        toggle.setAttribute('aria-pressed', String(visible));
      });
      toggle.className = 'member-password-toggle';
      toggle.setAttribute('aria-label', '显示' + title);
      toggle.setAttribute('aria-pressed', 'false');
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute(
        'd',
        'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12m13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
      );
      svg.append(path);
      toggle.append(svg);
      wrapper.append(input, toggle);
      input.oninput = () => {
        fresh.setCustomValidity('');
        confirmation.setCustomValidity('');
      };
    }
    function clearPasswords() {
      fresh.value = confirmation.value = '';
      fresh.setCustomValidity('');
      confirmation.setCustomValidity('');
      for (const input of [fresh, confirmation]) {
        input.type = 'password';
        const toggle = input.nextElementSibling;
        toggle.setAttribute('aria-label', '显示' + input.getAttribute('aria-label'));
        toggle.setAttribute('aria-pressed', 'false');
      }
    }
    function syncPasswordControls() {
      const active = memberTab === 'credentials';
      fresh.required = confirmation.required = active && resetEligible;
      submit.textContent = active ? '重置密码' : '保存修改';
      submit.disabled =
        busy ||
        !!pending ||
        (active && (!resetEligible || passwordLoading || !passwordRevision || passwordBlocked));
      fresh.disabled = confirmation.disabled = !resetEligible || passwordBlocked || busy;
    }
    async function loadCredential() {
      if (passwordLoading || passwordBlocked) return;
      passwordLoading = true;
      passwordNotice.textContent = '正在核验重置权限…';
      syncPasswordControls();
      try {
        const result = await request(passwordPath);
        if (!dialog.isConnected) return;
        passwordRevision = result.revision;
        passwordNotice.textContent = '';
      } catch (error) {
        if (!dialog.isConnected) return;
        passwordBlocked = true;
        clearPasswords();
        passwordNotice.textContent = error.message + ' 请关闭窗口后重新核对。';
      } finally {
        passwordLoading = false;
        if (dialog.isConnected) syncPasswordControls();
      }
    }
    async function resetPassword() {
      if (busy || pending || !resetEligible || !passwordRevision || passwordBlocked) return;
      fresh.setCustomValidity([...fresh.value].length < 8 ? '新密码至少 8 个字符。' : '');
      confirmation.setCustomValidity(
        fresh.value !== confirmation.value ? '两次输入的密码不一致。' : '',
      );
      for (const input of [fresh, confirmation])
        if (!input.checkValidity()) {
          input.reportValidity();
          return;
        }
      busy = true;
      lock();
      syncPasswordControls();
      notice.textContent = '';
      passwordNotice.textContent = '正在重置密码…';
      try {
        const result = await request(passwordPath, {
          revision: passwordRevision,
          password: fresh.value,
        });
        passwordRevision = result.revision;
        passwordNotice.textContent = '密码已重置，旧会话已失效。';
      } catch (error) {
        passwordRevision = null;
        passwordBlocked = true;
        passwordNotice.textContent = error.message + ' 请关闭窗口后重新核对；不会自动重试。';
      } finally {
        clearPasswords();
        busy = false;
        lock();
        syncPasswordControls();
      }
    }
    if (resetEligible)
      credentials.append(
        group('重置账户密码', passwordFields),
        el(
          'p',
          '至少 8 个字符。重置后，该账户在所有设备和机构的旧会话立即失效。',
          'member-password-hint',
        ),
        passwordNotice,
      );
    else
      credentials.append(el('p', '仅可重置本机构普通教师和学生的密码。', 'member-password-hint'));

    const footer = el('div', undefined, 'member-edit-footer');
    footer.setAttribute('role', 'group');
    footer.setAttribute('aria-label', '修改操作');
    const submit = el('button', '保存修改', 'button primary');
    submit.type = 'submit';
    footer.append(button('取消', close), submit);
    notice.classList.add('member-edit-status');
    const body = el('div', undefined, 'member-edit-body');
    body.append(...panes.values(), notice);
    if (retryControls) body.append(retryControls);
    form.append(tabs, body);
    form.append(footer);
    form.onsubmit = (event) => {
      event.preventDefault();
      if (memberTab === 'credentials') {
        void resetPassword();
        return;
      }
      const {
        documentType,
        documentNumber: rawNumber,
        phone: draftPhone,
        email: draftEmail,
        ...fields
      } = edit.draft;
      const number = rawNumber.trim();
      const newPhone = draftPhone.trim();
      const newEmail = draftEmail.trim();
      const phoneChanged = newPhone !== (row.phone || '');
      const emailChanged = newEmail !== (row.email || '');
      let numberProblem = '';
      if (number) {
        if (!documentType) numberProblem = '请先选择证件类型。';
        else if (documentType === '身份证')
          numberProblem = window.zhibanAccountOpening.identityCardProblem(documentType, number);
        else if (!/^[A-Za-z0-9][A-Za-z0-9.-]{0,63}$/.test(number))
          numberProblem = '请填写有效证件号，可使用字母、数字、点和连字符。';
      }
      documentNumber.setCustomValidity(numberProblem);
      phone.setCustomValidity(
        phoneChanged ? window.zhibanAccountOpening.contactProblem(newPhone, '') : '',
      );
      email.setCustomValidity(
        emailChanged ? window.zhibanAccountOpening.contactProblem('', newEmail) : '',
      );
      const invalid = Array.from(form.elements).find(
        (input) => !input.validity?.valid && input.willValidate,
      );
      if (invalid) {
        activate('basic');
        invalid.reportValidity();
        return;
      }
      if (JSON.stringify(edit.draft) === edit.baseline) {
        close();
        return;
      }
      void save({
        type: 'SAVE_DIRECTORY',
        membershipId: row.membershipId,
        revision: row.revision,
        ...fields,
        ...(number || documentType !== (row.identityType || '') ? { documentType } : {}),
        ...(number ? { documentNumber: number } : {}),
        ...(phoneChanged ? { phone: newPhone } : {}),
        ...(emailChanged ? { email: newEmail } : {}),
      });
    };
    form.noValidate = true;
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      close();
    });
    dialog.append(header, form);
    panel.append(dialog);
    activate(memberTab);
    dialog.showModal();
    controls.get(memberTab).focus({ preventScroll: true });
  }
  function draw() {
    if (dead) return;
    root.classList.toggle('personal-settings', !members);
    root.replaceChildren(el('h1', members ? '成员账户目录' : '个人设置'), notice);
    const toolbar = el('div', undefined, 'profile-toolbar');
    if (pending) {
      const retry = button('按原命令重试', () => save(pending.command, true));
      retry.dataset.retry = 'true';
      toolbar.append(retry);
    } else if (members) toolbar.append(button('刷新目录', refresh));
    if (members && (pending || !page) && toolbar.childElementCount) {
      toolbar.classList.add('admin-page-actions');
      root.append(toolbar);
    }
    if (!members && current) {
      const teacher = current.roles.some((r) => r.roleCode === 'TEACHER');
      root.classList.toggle('teacher-personal', teacher);
      const overview = el('div', undefined, 'profile-overview');
      const identity = el('section', undefined, 'profile-identity');
      identity.append(el('h2', '基本信息'));
      const identityBody = el('div', undefined, 'profile-identity-body');
      const identityFields = el('dl', undefined, 'profile-basic-rows');
      const roleNames = {
        ADMIN: '机构管理员',
        TENANT_ADMIN: '机构管理员',
        TEACHER: '教师',
        STUDENT: '学生',
      };
      const basicRow = (title, value) => {
        const row = el('div', undefined, 'profile-basic-row');
        row.append(el('dt', title, 'profile-row-label'), el('dd', value, 'profile-row-value'));
        return row;
      };
      const nameRow = basicRow('姓名', current.formalName || current.displayName || '未登记');
      if (!teacher) identityFields.append(nameRow);
      const avatar = el('div', undefined, 'profile-avatar-panel');
      avatar.append(avatarView(current.avatar, current.formalName || current.displayName));
      const avatarLabel = el('label', '选择PNG头像'),
        avatarInput = el('input');
      avatarInput.type = 'file';
      avatarInput.accept = 'image/png';
      avatarLabel.append(avatarInput);
      avatarLabel.hidden = true;
      avatar.append(avatarLabel);
      const uploadAvatar = async () => {
        const file = avatarInput.files?.[0];
        if (!file || file.size > 12288 || file.type !== 'image/png') {
          notice.textContent = '请选择12 KiB以内的PNG；像素最大96×96。';
          return;
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (dead || busy || pending) return;
        await save({
          type: 'SAVE_AVATAR',
          revision: current.avatar?.revision ?? null,
          png: btoa(String.fromCharCode(...bytes)),
        });
      };
      avatarInput.addEventListener('change', () => void uploadAvatar());
      const uploadButton = button('上传头像', () => avatarInput.click());
      uploadButton.classList.add('primary');
      uploadButton.title = '支持 PNG，最大 96×96 像素、12 KiB。';
      const avatarActions = el('div', undefined, 'profile-avatar-actions');
      avatarActions.append(uploadButton);
      if (current.avatar?.png)
        avatarActions.append(
          button('移除本人头像', () =>
            save({ type: 'SAVE_AVATAR', revision: current.avatar.revision, png: null }),
          ),
        );
      if (teacher) {
        const person = el('div', undefined, 'profile-person');
        person.append(
          el('strong', current.formalName || current.displayName || '姓名未登记'),
          el('span', unitName || '机构未登记'),
        );
        const menu = el('details', undefined, 'avatar-options');
        menu.append(
          el('summary', '更换头像'),
          el('p', 'PNG · 最大 96 × 96 像素，12 KiB'),
          avatarActions,
        );
        avatar.append(person, menu);
      } else avatar.append(avatarActions, el('p', 'PNG，最大 96×96 像素、12 KiB'));
      identityBody.append(avatar, identityFields);
      identity.append(identityBody);
      for (const [title, value] of [
        [
          '平台角色',
          current.roles.map((r) => roleNames[r.roleCode] || r.roleCode).join(' / ') || '空间成员',
        ],
        [
          '人员编号',
          current.adminLogin ||
            [current.studentNo, current.employeeNo].filter(Boolean).join(' / ') ||
            '未登记',
        ],
        ...(teacher ? [] : [['所属单位', unitName || '未登记']]),
        ['手机号', current.phone || '未登记'],
      ])
        identityFields.append(basicRow(title, value));
      overview.append(identity);
      root.append(overview);
      const form = el('form', undefined, 'academic-form profile-editor');
      form.append(el('h2', '个人资料'));
      const fields = el('div', undefined, 'profile-fields');
      form.append(fields);
      for (const [key, title, max] of [
        ['displayName', '显示名', 120],
        ['email', '联系邮箱', 254],
        ['qq', 'QQ', 32],
        ['wechat', '微信', 100],
        ['bio', '个人简介', 2000],
      ])
        field(
          fields,
          title,
          ownDraft[key],
          (v) => {
            ownDraft[key] = v;
          },
          max,
          key === 'bio',
        ).required = key === 'displayName';
      const submit = el('button', '保存个人资料', 'button primary');
      submit.type = 'submit';
      const saveActions = el('div', undefined, 'profile-save-actions');
      saveActions.append(submit);
      form.append(saveActions);
      form.onsubmit = (e) => {
        e.preventDefault();
        if (form.reportValidity())
          void save({ type: 'SAVE_PROFILE', revision: current.revision, ...ownDraft });
      };
      root.append(form);
      security(root);
      if (toolbar.childNodes.length) notice.after(toolbar);
    }
    if (members && page) {
      const panel = el('section', undefined, 'admin-panel account-directory');
      const guidance = el('details', undefined, 'admin-guidance');
      guidance.append(
        el('summary', '目录与权限说明'),
        el('p', '本页维护正式档案。空间成员和任教授权另行审批。全局账户启停由独立平台处理。'),
        el(
          'p',
          page.globalStatusAsOf
            ? `全局状态更新于 ${new Date(page.globalStatusAsOf).toLocaleString('zh-CN')}。`
            : '全局状态尚未查证。',
        ),
      );
      const searchToolbar = el('div', undefined, 'academic-filter-toolbar');
      const filters = el(
        'form',
        undefined,
        'management-filters academic-filters account-directory-filters',
      );
      const search = field(filters, '搜索姓名、学号或工号', q, () => {});
      search.type = 'search';
      search.placeholder = '姓名、学号或工号';
      const select = (label, value, values) => {
        const l = el('label', label),
          n = el('select');
        n.setAttribute('aria-label', label);
        for (const [v, text] of values) {
          const o = el('option', text);
          o.value = v;
          n.append(o);
        }
        n.value = value;
        l.append(n);
        filters.append(l);
        return n;
      };
      const status = select('成员状态', state, [
        ['ACTIVE', '有效成员'],
        ['ALL', '全部状态'],
        ['PENDING', '待激活'],
        ['DISABLED', '已停用'],
        ['LEFT', '已离开'],
      ]);
      const kind = select('成员角色', role, [
        ['ALL', '全部角色'],
        ['STUDENT', '学生'],
        ['TEACHER', '教师'],
        ['TENANT_ADMIN', '管理员'],
        ['MEMBER', '无当前角色'],
      ]);
      const size = select('成员每页条数', limit, [
        ['10', '10'],
        ['20', '20'],
        ['50', '50'],
      ]);
      const query = el('button', '查询成员', 'button primary');
      query.type = 'submit';
      const actions = el('div', undefined, 'academic-filter-actions');
      actions.append(query, button('批量核验学号关联', reviewStudentLinks));
      filters.append(actions);
      filters.onsubmit = async (e) => {
        e.preventDefault();
        if (!leave()) return;
        edits.clear();
        q = search.value;
        state = status.value;
        role = kind.value;
        limit = size.value;
        cursor = [null];
        index = 0;
        await refresh();
      };
      searchToolbar.append(filters);
      panel.append(searchToolbar);
      const table = el('table', undefined, 'admin-data-table account-table');
      table.setAttribute('aria-label', '成员账户列表');
      const head = el('thead');
      const headers = el('tr');
      for (const name of ['成员', '学号／工号', '状态', '操作']) {
        const column = el('th', name);
        column.scope = 'col';
        headers.append(column);
      }
      head.append(headers);
      const list = el('tbody');
      table.append(head, list);
      const memberStatus = {
        ACTIVE: '有效',
        PENDING: '待激活',
        DISABLED: '已停用',
        LEFT: '已离开',
      };
      const roleNames = { STUDENT: '学生', TEACHER: '教师', TENANT_ADMIN: '管理员' };
      for (const row of page.rows) {
        const card = el('tr');
        card.dataset.memberId = row.membershipId;
        const name = el('th');
        name.scope = 'row';
        name.append(
          el('strong', row.formalName || row.displayName || '未填写姓名'),
          el('small', row.roles.map((role) => roleNames[role] || role).join(' / ') || '无当前角色'),
        );
        const info = el('td');
        info.append(
          el(
            'p',
            (row.roles.includes('TEACHER') ? row.employeeNo : row.studentNo) ||
              row.employeeNo ||
              row.studentNo ||
              '—',
          ),
        );
        const stateCell = el('td');
        stateCell.append(
          el(
            'span',
            memberStatus[row.status] || row.status,
            row.status === 'ACTIVE' ? 'admin-status is-active' : 'admin-status',
          ),
        );
        if (row.globalStatus === 'DISABLED') stateCell.append(el('small', '全局已停用'));
        const actions = el('td');
        actions.append(
          button('修改', () => {
            if (busy || pending) return;
            editingMember = row.membershipId;
            memberTab = 'basic';
            notice.textContent = '';
            memberEditor(row, panel, roleNames, memberStatus);
          }),
        );
        card.append(name, info, stateCell, actions);
        list.append(card);
      }
      if (!page.rows.length)
        panel.append(
          el('p', page.nextCursor ? '当前页没有匹配成员，请继续查看下一页。' : '没有匹配的成员。'),
        );
      if (page.rows.length) panel.append(table);
      const nav = el('nav', undefined, 'course-pagination');
      nav.setAttribute('aria-label', '成员账户分页');
      const move = async (n) => {
        if (!leave()) return;
        edits.clear();
        index = n;
        await refresh();
      };
      paginationUI.render(nav, {
        key: JSON.stringify([q, state, role, limit]),
        page: index + 1,
        knownPages: cursor.length,
        hasNext: !!page.nextCursor,
        size: limit,
        move: (target) => {
          if (target > index + 1 && !cursor[target - 1]) cursor[target - 1] = page.nextCursor;
          return move(target - 1);
        },
        resize: (value) => {
          if (!leave()) return;
          edits.clear();
          limit = value;
          cursor = [null];
          index = 0;
          return refresh();
        },
      });
      panel.append(nav, guidance);
      if (!pending) {
        toolbar.classList.add('admin-page-actions');
        panel.append(toolbar);
      }
      root.append(panel);
      const editing = page.rows.find((row) => row.membershipId === editingMember);
      if (editing) memberEditor(editing, panel, roleNames, memberStatus, pending ? toolbar : null);
    }
    lock();
  }
  const click = (e) => {
    const control = e.target.closest?.('a[href],button');
    if (!control || (root.contains(control) && control.tagName !== 'A') || (!dirty() && !pending))
      return;
    if (!leave()) {
      e.preventDefault();
      e.stopImmediatePropagation();
    } else {
      ownDraft = null;
      edits.clear();
    }
  };
  const unload = (e) => {
    if (dirty() || pending) {
      e.preventDefault();
      e.returnValue = '';
    }
  };
  function destroy() {
    if (dead) return;
    dead = true;
    controllers.forEach((c) => c.abort());
    channel?.close();
    document.removeEventListener('click', click, true);
    window.removeEventListener('beforeunload', unload);
    window.removeEventListener('pagehide', destroy);
    root.replaceChildren(el('p', '会话已变化，请返回工作台重新登录。'));
  }
  const channel =
    typeof BroadcastChannel === 'function' ? new BroadcastChannel('zhiban-session') : null;
  if (channel) channel.onmessage = destroy;
  document.addEventListener('click', click, true);
  window.addEventListener('beforeunload', unload);
  window.addEventListener('pagehide', destroy, { once: true });
  async function start() {
    const legacy = ['/zhiban/student/settings', '/zhiban/teacher/profile'].includes(
      location.pathname,
    );
    const names = [...params.keys()];
    const validId = (v) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v ?? '');
    const entryError = (message) => {
      const back = el('a', '返回工作台登录或选择空间', 'button secondary');
      back.href = '/zhiban' + (validId(tenant) ? '?space=' + tenant : '');
      root.replaceChildren(el('h1', '个人资料与账户'), el('p', message), back);
    };
    if (
      names.some(
        (k) =>
          !(legacy ? ['tenant', 'space'] : members ? ['tenant', 'role'] : ['tenant']).includes(k),
      ) ||
      (params.has('role') && params.get('role') !== 'STUDENT') ||
      new Set(names).size !== names.length ||
      (params.has('tenant') && params.has('space'))
    ) {
      entryError('空间地址无效，请从工作台进入。');
      return;
    }
    tenant = params.get('tenant') ?? (legacy ? params.get('space') : null);
    if (members && tenant === null) {
      entryError('空间地址无效，请从工作台进入。');
      return;
    }
    if (tenant !== null && !validId(tenant)) {
      entryError('空间地址无效，请从工作台进入。');
      return;
    }
    const enter = (id) => {
      if (dead) return;
      tenant = id;
      base = `/api/zhiban/profile/${tenant}`;
      if (legacy || !params.has('tenant'))
        history.replaceState(null, '', `/zhiban/profile?tenant=${tenant}`);
      draw();
      void refresh();
    };
    if (tenant !== null) {
      enter(tenant);
      return;
    }
    try {
      let after = null;
      const spaces = [];
      do {
        const page = await request(
          '/api/zhiban/identity/spaces?limit=50' + (after ? '&afterMembershipId=' + after : ''),
        );
        spaces.push(...page.spaces);
        after = page.nextCursor;
        if (spaces.length > 1000) throw Error('空间数量超过当前选择上限，请从工作台进入。');
      } while (after && !dead);
      if (dead) return;
      if (spaces.length === 1) {
        enter(spaces[0].tenantId);
        return;
      }
      entryError(
        spaces.length
          ? '请选择要修改本人资料的空间。'
          : '当前没有可用空间，请从工作台核对成员状态。',
      );
      for (const space of spaces) {
        if (validId(space.tenantId))
          root.append(
            button(space.displayName + ' · ' + space.tenantCode, () => enter(space.tenantId)),
          );
      }
    } catch (e) {
      if (!dead) entryError(e.message);
    }
  }
  void start();
})();

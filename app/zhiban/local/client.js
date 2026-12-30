/* Same-origin Identity client. Session stays exclusively in the HttpOnly cookie. */
(() => {
  const root = document.getElementById('app');
  let legacyLogin = location.pathname === '/zhiban/login';
  let loginDestination = null,
    loginSpace = null;
  if (legacyLogin) {
    const entry = new URLSearchParams(location.search),
      names = [...entry.keys()];
    loginSpace = entry.get('space') ?? entry.get('tenant');
    loginDestination = entry.get('destination');
    if (
      names.some((k) => !['space', 'tenant', 'destination'].includes(k)) ||
      new Set(names).size !== names.length ||
      (entry.has('space') && entry.has('tenant')) ||
      (loginSpace !== null &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
          loginSpace,
        )) ||
      (loginDestination !== null && !['admin', 'admin-users'].includes(loginDestination))
    ) {
      const back = node('a', '返回工作台');
      back.href = '/zhiban';
      root.replaceChildren(
        node('h1', '登录地址无效'),
        node('p', '请从工作台或管理员入口重新进入。'),
        back,
      );
      return;
    }
  }
  const lectureReturn = (() => {
    if (location.pathname !== '/zhiban') return null;
    const query = new URLSearchParams(location.search);
    if ([...query.keys()].sort().join(',') !== 'offering,space') return null;
    const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
    const identity = new RegExp('^' + uuid + '$');
    const tenant = query.get('space'),
      offering = query.get('offering');
    if (!identity.test(tenant ?? '') || !identity.test(offering ?? '')) return null;
    const target = new RegExp(
      '^#lecture-' + uuid + '-' + uuid + '-p([1-9][0-9]?)(?:-h([1-9][0-9]{0,3}))?$',
    ).exec(location.hash);
    if (!target || Number(target[1]) > 32 || Number(target[2]) > 2000) return null;
    return '/zhiban/content?' + new URLSearchParams({ tenant, offering }) + location.hash;
  })();
  let generation = 0;
  let renderedContext = null;
  const contextKey = (identity, spaces) =>
    JSON.stringify([
      identity.userId,
      spaces,
      location.pathname,
      new URL(location.href).searchParams.get('space'),
      new URL(location.href).searchParams.get('offering'),
    ]);
  let pending = false;
  const channel =
    typeof BroadcastChannel === 'function' ? new BroadcastChannel('zhiban-session') : null;
  function resetSupportSession() {
    document.querySelectorAll('dialog.zb-support[open]').forEach((dialog) => dialog.close());
    try {
      for (const key of Object.keys(sessionStorage))
        if (key.startsWith('zb-hub-support:')) sessionStorage.removeItem(key);
    } catch {
      // Browser storage is optional.
    }
  }
  class ApiError extends Error {
    constructor(status) {
      super('Identity request failed');
      this.status = status;
    }
  }
  async function api(route, body, csrf) {
    const headers = { 'x-zhiban-request': 'identity-v1' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (csrf) headers['x-zhiban-csrf'] = csrf;
    const aliasLogin =
      route === 'login' && typeof body?.userId === 'string' && body.userId.trim().startsWith('@');
    const payload = aliasLogin ? { identifier: body.userId, password: body.password } : body;
    const response = await (window.zhibanMemberPresentation?.read || fetch)(
      aliasLogin ? '/api/zhiban/login-identifiers/login' : `/api/zhiban/identity/${route}`,
      {
        method: body === undefined ? 'GET' : 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers,
        body: payload === undefined ? undefined : JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!response.ok) throw new ApiError(response.status);
    return response.status === 204 ? null : response.json();
  }
  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  }
  function button(text, action, className = 'button') {
    const element = node('button', text, className);
    element.type = 'button';
    element.onclick = action;
    return element;
  }
  function message(parent, text) {
    const element = node('p', text, 'notice');
    element.setAttribute('role', 'alert');
    parent.append(element);
    return element;
  }
  function remindInitialPassword() {
    const reminder = node('div', undefined, 'notice initial-password-reminder');
    reminder.setAttribute('role', 'status');
    const dialog = node('dialog', undefined, 'card initial-password-dialog');
    const title = node('h2', '修改初始密码');
    title.id = 'initial-password-title';
    dialog.setAttribute('aria-labelledby', title.id);
    const form = node('form');
    const field = (label, autocomplete) => {
      const wrapper = node('label', label);
      const input = node('input');
      input.type = 'password';
      input.required = true;
      input.maxLength = 1024;
      input.autocomplete = autocomplete;
      wrapper.append(input);
      form.append(wrapper);
      return input;
    };
    const old = field('当前密码', 'current-password');
    const fresh = field('新密码（至少 8 个字符）', 'new-password');
    const confirmation = field('确认新密码', 'new-password');
    const feedback = node('p');
    feedback.setAttribute('role', 'alert');
    const submit = node('button', '修改并重新登录', 'button primary');
    submit.type = 'submit';
    const cancel = button('取消', () => dialog.close(), 'button secondary');
    form.append(feedback, submit, cancel);
    dialog.append(title, form);
    dialog.addEventListener('close', () => {
      form.reset();
      feedback.textContent = '';
    });
    dialog.addEventListener('cancel', (event) => {
      if (submit.disabled) event.preventDefault();
    });
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      if ([...fresh.value].length < 8 || fresh.value !== confirmation.value) {
        feedback.textContent = '新密码至少 8 个字符，两次输入须一致。';
        return;
      }
      submit.disabled = cancel.disabled = true;
      try {
        const { credentialRevision } = await api('password');
        const { csrfToken } = await api('csrf');
        await api(
          'password',
          {
            password: old.value,
            newPassword: fresh.value,
            expectedCredentialRevision: credentialRevision,
          },
          csrfToken,
        );
        form.reset();
        channel?.postMessage('session-changed');
        location.assign('/zhiban');
      } catch {
        form.reset();
        feedback.textContent = '修改未确认。请核对当前密码和新密码要求，或重新登录确认。';
      } finally {
        submit.disabled = cancel.disabled = false;
      }
    };
    const dismiss = () => {
      reminder.remove();
      dialog.remove();
    };
    reminder.append(
      node('span', '你正在使用初始密码，建议尽快修改。'),
      button('现在修改', () => dialog.showModal(), 'button primary'),
      button('稍后', dismiss, 'button secondary'),
    );
    root.before(reminder, dialog);
  }
  async function isPlatformAdmin() {
    const response = await (window.zhibanMemberPresentation?.read || fetch)(
      '/api/zhiban/platform',
      {
        headers: { 'x-zhiban-request': 'identity-v1' },
        credentials: 'same-origin',
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      },
    );
    return response.ok && (await response.json()).platformAdmin === true;
  }
  function login(notice) {
    resetSupportSession();
    document.querySelector('.initial-password-reminder')?.remove();
    document.querySelector('.initial-password-dialog')?.remove();
    document
      .querySelectorAll('.topbar .header-account,.topbar .header-exit')
      .forEach((item) => item.remove());
    const top = document.querySelector('.topbar');
    if (top) {
      delete top.dataset.accountLoading;
      const brand = top.querySelector('.brand');
      brand.textContent = '智伴·创学';
      brand.href = '/zhiban';
    }
    document.querySelectorAll('.topbar .nav-toggle').forEach((toggle) => toggle.remove());
    document.querySelector('.topbar-actions')?.remove();
    document.querySelector('.header-account-menu')?.remove();
    document.querySelector('.header-account')?.remove();
    const topbar = document.querySelector('.topbar');
    if (topbar) delete topbar.dataset.accountLoading;
    document.body.classList.remove('admin-portal');
    document.body.dataset.screen = 'login';
    root.replaceChildren();
    const layout = node('section', undefined, 'login-layout');
    const card = node('section', undefined, 'card login-card');
    const icon = window.zhibanMemberPresentation?.icon;
    const emblem = node('div', undefined, 'login-emblem');
    const illustration = node('div', undefined, 'zb-login-art');
    illustration.setAttribute('aria-hidden', 'true');
    if (window.zhibanDesign) {
      illustration.classList.add('zb-jiangnan');
      emblem.append(window.zhibanDesign.mark(), node('span', '智伴·创学'));
    }
    illustration.prepend(emblem);
    card.append(node('h1', '登录智伴·创学'));
    if (notice) message(card, notice);
    const form = node('form');
    const idLabel = node('label', '账号');
    const id = node('input');
    id.name = 'userId';
    id.id = 'userId';
    id.type = 'text';
    id.required = true;
    id.autocomplete = 'username';
    id.placeholder =
      document.documentElement.dataset.directoryPhoneLogin === 'true'
        ? '学号、工号、手机号或管理员账号'
        : '学号、工号或管理员账号';
    idLabel.htmlFor = id.id;
    const accountField = node('div', undefined, 'login-account-field');
    if (icon) accountField.append(icon('account', 'login-account-icon'));
    accountField.append(id);
    const passwordLabel = node('label', '密码');
    const password = node('input');
    password.name = 'password';
    password.id = 'password';
    password.type = 'password';
    password.required = true;
    password.autocomplete = 'current-password';
    passwordLabel.htmlFor = password.id;
    const passwordField = node('div', undefined, 'password-field');
    const visibility = button(
      '',
      () => setPasswordVisible(password.type === 'password'),
      'password-toggle',
    );
    visibility.setAttribute('aria-controls', password.id);
    function setPasswordVisible(visible) {
      password.type = visible ? 'text' : 'password';
      const label = visible ? '隐藏密码' : '显示密码';
      visibility.setAttribute('aria-label', label);
      visibility.setAttribute('aria-pressed', String(visible));
      visibility.title = label;
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      for (const [key, value] of Object.entries({
        viewBox: '0 0 24 24',
        width: '20',
        height: '20',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '1.8',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      }))
        svg.setAttribute(key, value);
      const path = document.createElementNS(svg.namespaceURI, 'path');
      path.setAttribute(
        'd',
        'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0' +
          (visible ? ' M3 3l18 18' : ''),
      );
      svg.append(path);
      visibility.replaceChildren(svg);
    }
    setPasswordVisible(false);
    const lock = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    lock.setAttribute('class', 'password-lock');
    lock.setAttribute('viewBox', '0 0 24 24');
    lock.setAttribute('aria-hidden', 'true');
    lock.setAttribute('fill', 'none');
    lock.setAttribute('stroke', 'currentColor');
    lock.setAttribute('stroke-width', '1.8');
    const lockShape = document.createElementNS(lock.namespaceURI, 'path');
    lockShape.setAttribute(
      'd',
      'M8 10V7a4 4 0 0 1 8 0v3 M6 10h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Z M12 14v2',
    );
    lock.append(lockShape);
    passwordField.append(lock, password, visibility);
    const submit = node('button', '登录');
    submit.type = 'submit';
    submit.className = 'button primary';
    form.append(idLabel, accountField, passwordLabel, passwordField, submit);
    card.append(form);
    const hint = node('p', id.placeholder, 'muted zb-signin-help');
    hint.id = 'login-methods';
    id.setAttribute('aria-describedby', hint.id);
    id.placeholder = '请输入账号';
    password.placeholder = '请输入密码';
    card.querySelector('h1').after(hint);
    void window.zhibanSmsRecovery?.mount(card, false, () => {
      hint.textContent = '学号、工号、管理员账号或已验证手机号';
    });
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (pending) return;
      pending = true;
      submit.disabled = true;
      visibility.disabled = true;
      setPasswordVisible(false);
      submit.textContent = '正在登录…';
      card.querySelectorAll('.notice').forEach((element) => element.remove());
      try {
        const initialPassword = /^Ouchn@[0-9]{8}$/.test(password.value);
        await api('login', { userId: id.value.trim(), password: password.value });
        password.value = '';
        channel?.postMessage('session-changed');
        if (await isPlatformAdmin().catch(() => false)) {
          location.replace('/zhiban/platform');
          return;
        }
        await refresh();
        if (initialPassword && document.body.dataset.screen !== 'login') remindInitialPassword();
      } catch (error) {
        password.value = '';
        password.focus();
        message(
          card,
          error instanceof ApiError && error.status === 401
            ? '账号或密码不正确，请重试。'
            : error instanceof ApiError && error.status === 429
              ? '登录尝试较多，请稍后重试。'
              : '暂时无法登录，请稍后重试；如仍无法登录，请联系管理员。',
        );
      } finally {
        pending = false;
        submit.disabled = false;
        visibility.disabled = false;
        submit.textContent = '登录';
      }
    };
    layout.append(illustration, card);
    root.append(layout);
  }
  async function logout() {
    if (pending) return;
    pending = true;
    try {
      const { csrfToken } = await api('csrf');
      await api('logout', {}, csrfToken);
      generation++;
      history.replaceState(null, '', '/zhiban');
      channel?.postMessage('session-changed');
      login('已安全退出。');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        generation++;
        login('登录已失效，请重新登录。');
      } else message(root, '退出未完成，请重试。');
    } finally {
      pending = false;
    }
  }
  async function mountStudyIdentities(parent, tenant) {
    const url = '/api/zhiban/profile/' + encodeURIComponent(tenant) + '/study-identities';
    async function request(payload) {
      const headers = { 'x-zhiban-request': 'identity-v1' };
      if (payload) {
        headers['Content-Type'] = 'application/json';
        headers['x-zhiban-csrf'] = (await api('csrf')).csrfToken;
      }
      const response = await fetch(url, {
        method: payload ? 'POST' : 'GET',
        headers,
        credentials: 'same-origin',
        cache: 'no-store',
        ...(payload ? { body: JSON.stringify(payload) } : {}),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new ApiError(response.status);
      return response.json();
    }
    let data;
    try {
      data = await request();
    } catch {
      return;
    }
    if (!data.identities.length || !parent.isConnected) return;
    const switcher = button(
      '切换学号',
      async () => {
        switcher.disabled = true;
        try {
          data = await request();
        } catch {
          return message(root, '暂时无法读取可切换的学号，请重试。');
        } finally {
          switcher.disabled = false;
        }
        if (!parent.isConnected) return;
        if (!data.identities.length) {
          switcher.remove();
          return message(root, '当前没有可切换的关联学号。');
        }
        const dialog = node('dialog', undefined, 'admin-operation-dialog');
        dialog.setAttribute('aria-label', '学号课程与成绩');
        const head = node('header', undefined, 'admin-operation-header');
        head.append(
          node('h2', '学号课程与成绩'),
          button('关闭', () => dialog.close()),
        );
        const body = node('div', undefined, 'admin-operation-body');
        const choose = node('label', '学号');
        const selector = node('select');
        selector.setAttribute('aria-label', '学号');
        selector.append(new Option('选择学号', ''));
        for (const identity of data.identities)
          selector.append(
            new Option(
              identity.studentNo + (identity.primary ? '（主学号）' : ''),
              identity.membershipId,
            ),
          );
        choose.append(selector);
        const status = node('p');
        status.setAttribute('role', 'status');
        const results = node('div');
        const controls = node('div', undefined, 'management-actions');
        let lease,
          next,
          page = 0,
          cursors = [null];
        const refresh = button('刷新成绩', () => void load(false, page));
        const previous = button('上一页', () => void load(false, page - 1));
        const more = button('下一页', async () => {
          cursors[page + 1] = next;
          await load(false, page + 1);
        });
        function buttons() {
          refresh.disabled = !lease;
          previous.disabled = !lease || page === 0;
          more.disabled = !lease || !next;
        }
        async function load(switching, following) {
          const target = selector.value;
          if (switching) {
            lease = next = null;
            page = 0;
            cursors = [null];
          }
          results.replaceChildren();
          if (!target) {
            status.textContent = '';
            buttons();
            return;
          }
          status.textContent = '正在读取课程与成绩…';
          selector.disabled = refresh.disabled = previous.disabled = more.disabled = true;
          try {
            const value = await request(
              switching
                ? { type: 'SWITCH_STUDY_IDENTITY', target }
                : { type: 'READ_STUDY_IDENTITY', target, lease, after: cursors[following] },
            );
            if (!dialog.open) return;
            lease = value.lease;
            next = value.next;
            page = following;
            status.textContent = `当前查看学号 ${value.studentNo}`;
            if (!value.courses.length) results.append(node('p', '该学号暂无有效选课。'));
            for (const course of value.courses) {
              const row = node('article', undefined, 'management-card');
              row.append(
                node('h3', course.courseName),
                node('p', `${course.termName} · ${course.offeringName} · ${course.courseCode}`),
                node(
                  'p',
                  course.totalPoints === null
                    ? '总评待发布'
                    : `已发布总评 ${(course.totalPoints / 100).toFixed(2)} 分`,
                ),
              );
              results.append(row);
            }
          } catch (error) {
            lease = next = null;
            selector.value = '';
            if (dialog.open)
              status.textContent =
                error.status === 403
                  ? '学号关联已撤销或切换已过期。请重新选择学号。'
                  : '暂时无法读取，请重新选择学号。';
          } finally {
            selector.disabled = false;
            buttons();
          }
        }
        selector.onchange = () => void load(true, 0);
        buttons();
        controls.append(previous, more, refresh);
        body.append(choose, status, results, controls);
        dialog.append(head, body);
        dialog.addEventListener('close', () => dialog.remove(), { once: true });
        parent.append(dialog);
        dialog.showModal();
      },
      'button secondary',
    );
    switcher.classList.add('zb-identity');
    parent.append(switcher);
  }
  function workspace(identity, spaces) {
    document.body.classList.remove('admin-portal');
    document.body.dataset.screen = 'workspace';
    renderedContext = contextKey(identity, spaces);
    root.replaceChildren();
    const query = new URL(location.href).searchParams.get('space');
    const current = spaces.find((space) => space.tenantId === query);
    const header = node('div', undefined, 'workspace-header');
    const title = node('div');
    title.append(
      node('p', 'MY WORKSPACE', 'eyebrow'),
      node('h1', current ? '工作台' : '你的工作台'),
    );
    header.append(title);
    const top = document.querySelector('.topbar');
    // admin-shell moves this control outside root. Retire its old shell binding on remount.
    top.querySelectorAll('.nav-toggle[aria-controls="workspace-navigation"]').forEach((control) => {
      control.remove();
    });
    top.querySelector('.topbar-actions')?.remove();
    const topActions = node('div', undefined, 'topbar-actions');
    window.zhibanMemberPresentation?.bindSpaces?.(topActions, spaces);
    topActions.append(button('退出', logout, 'button secondary'));
    top.append(topActions);
    root.append(header);
    void isPlatformAdmin()
      .then((platformAdmin) => {
        if (platformAdmin && header.isConnected) {
          const a = node('a', '平台管理', 'button secondary');
          a.href = '/zhiban/platform';
          header.append(a);
        }
      })
      .catch(() => {});
    if (query && !current) message(root, '该空间当前不可访问。请选择你已加入的空间。');
    if (spaces.length === 0) {
      const empty = node('section', undefined, 'card empty');
      empty.append(
        node('span', '○', 'empty-icon'),
        node('h2', '你还没有加入空间'),
        node('p', '加入空间后，相关课程和学习活动会出现在这里。', 'muted'),
        button('刷新空间', refresh, 'button secondary'),
      );
      root.append(empty);
      return;
    }
    const switcher = node('section', undefined, 'spaces');
    switcher.setAttribute('aria-label', '选择空间');
    for (const space of spaces) {
      const item = button(
        '',
        async () => {
          history.pushState(null, '', `/zhiban?space=${encodeURIComponent(space.tenantId)}`);
          await refresh();
        },
        `space-card ${current?.tenantId === space.tenantId ? 'selected' : ''}`,
      );
      item.setAttribute('aria-pressed', String(current?.tenantId === space.tenantId));
      item.append(
        node('span', current ? '' : space.displayName, 'space-name'),
        node('span', space.tenantCode, 'space-code'),
      );
      switcher.append(item);
    }
    root.append(node('h2', '我的空间', 'section-title'), switcher);
    if (!current) {
      root.append(node('p', '选择一个空间，进入工作台。', 'muted selection-help'));
      return;
    }

    if (window.zhibanWorkspace?.courseRoute(location.pathname)) {
      document.body.dataset.screen = 'course';
      const mount = node('section', undefined, 'course-mount');
      root.replaceChildren(mount);
      void window.zhibanAcademic.render(current.tenantId, mount);
      return;
    }
    const academic = node('section');
    const shell = node('div', undefined, 'role-shell');
    const sidebar = node('aside', undefined, 'role-sidebar');
    sidebar.setAttribute('aria-label', '角色导航');
    sidebar.id = 'workspace-navigation';
    const pane = node('div', undefined, 'role-main');
    // Move space/account controls into the sidebar without changing session authority.
    const switcherHeading = root.querySelector('.section-title');
    if (switcherHeading) switcherHeading.remove();
    const profileLink = node('a', undefined, 'sidebar-profile');
    const avatar = node('span', undefined, 'sidebar-avatar');
    avatar.setAttribute('aria-hidden', 'true');
    const avatarIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    avatarIcon.setAttribute('viewBox', '0 0 24 24');
    avatarIcon.setAttribute('aria-hidden', 'true');
    const avatarPath = document.createElementNS(avatarIcon.namespaceURI, 'path');
    avatarPath.setAttribute('d', 'M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z');
    avatarIcon.append(avatarPath);
    avatar.append(avatarIcon);
    const profileName = node('span', '个人资料', 'sidebar-profile-name');
    profileLink.append(avatar, profileName);
    const unit = node('p', '', 'sidebar-unit');
    unit.hidden = true;
    sidebar.append(profileLink, unit);
    switcher.remove();
    const nav = node('nav', undefined, 'role-nav');
    nav.setAttribute('aria-label', '工作台导航');
    sidebar.insertBefore(node('p', '正在确认角色…', 'role-title'), unit);
    sidebar.append(nav);
    pane.append(academic);
    const toggle = button(
      '展开角色导航',
      () => {
        const open = shell.classList.toggle('nav-open');
        try {
          sessionStorage.setItem('zhiban-nav-open', String(open));
        } catch {}
        toggle.setAttribute('aria-expanded', String(open));
        toggle.textContent = open ? '收起角色导航' : '展开角色导航';
      },
      'button secondary nav-toggle',
    );
    toggle.setAttribute('aria-expanded', 'false');
    try {
      if (sessionStorage.getItem('zhiban-nav-open') === 'true') {
        shell.classList.add('nav-open');
        toggle.setAttribute('aria-expanded', 'true');
        toggle.textContent = '收起角色导航';
      }
    } catch {}
    toggle.setAttribute('aria-controls', sidebar.id);
    root.append(toggle, shell);
    shell.append(sidebar, pane);
    let studyIdentitiesLoaded = false;
    academic.addEventListener('workspace-context', (event) => {
      const roles = event.detail.roles || [];
      const role = roles.includes('ADMIN')
        ? 'ADMIN'
        : roles.includes('TEACHER')
          ? 'TEACHER'
          : roles.includes('STUDENT')
            ? 'STUDENT'
            : 'MEMBER';
      document.body.dataset.role = role;
      title.querySelector('h1').textContent = current.displayName;
      unit.hidden = role === 'ADMIN';
      unit.textContent = role === 'ADMIN' ? '' : current.displayName;
      switcher.querySelectorAll('.space-name').forEach((name, index) => {
        name.hidden = role === 'ADMIN';
        name.textContent = role === 'ADMIN' ? '' : spaces[index].displayName;
      });
      profileLink.href = `${role === 'STUDENT' ? '/zhiban/student/settings' : role === 'TEACHER' ? '/zhiban/teacher/profile' : '/zhiban/profile'}?tenant=${encodeURIComponent(current.tenantId)}`;
      void fetch(`/api/zhiban/profile/${encodeURIComponent(current.tenantId)}/me`, {
        headers: { 'x-zhiban-request': 'identity-v1' },
        credentials: 'same-origin',
        cache: 'no-store',
      })
        .then(async (response) => {
          if (!response.ok || !profileLink.isConnected) return;
          const profile = await response.json();
          if (role !== 'ADMIN' || profileName.textContent === '个人资料')
            profileName.textContent = profile.displayName || profile.formalName || '个人资料';
          if (role === 'STUDENT' && profileName.textContent !== '个人资料') {
            const personal = shell.querySelector('.desk-person');
            if (personal) personal.textContent = profileName.textContent + '，';
          }
          if (profile.avatar?.png) {
            const image = node('img');
            image.src = `data:image/png;base64,${profile.avatar.png}`;
            image.alt = '';
            avatar.replaceChildren(image);
          }
        })
        .catch(() => {});
      const names = { ADMIN: '机构管理员', TEACHER: '教师', STUDENT: '学生', MEMBER: '空间成员' };
      const roleTitle = sidebar.querySelector('.role-title');
      roleTitle.hidden = role === 'ADMIN';
      if (role === 'ADMIN') {
        unit.hidden = false;
        unit.textContent = current.displayName;
      }
      roleTitle.textContent = roles.length ? roles.map((r) => names[r]).join(' / ') : names.MEMBER;
      nav.replaceChildren();
      if (role === 'ADMIN' && window.zhibanAdminShell) {
        document.body.classList.add('admin-portal');
        void window.zhibanAdminShell.adminIdentity(current.tenantId).then(({ name }) => {
          if (name && profileLink.isConnected) profileName.textContent = name;
        });
        document.querySelector('.topbar .brand').textContent = '智伴·创学管理后台';
        window.zhibanAdminShell.navigation(nav, current.tenantId);
        academic.addEventListener('management-context', (e) =>
          window.zhibanAdminShell.navigation(nav, current.tenantId, e.detail.section),
        );
        return;
      }
      if (role === 'STUDENT' && !studyIdentitiesLoaded) {
        studyIdentitiesLoaded = true;
        void mountStudyIdentities(topActions, current.tenantId);
      }
      const entries =
        role === 'ADMIN'
          ? ['教务管理', '用户管理', '学籍管理', '权限管理']
          : role === 'TEACHER'
            ? ['我的课程', '学生成绩', '学习分析', 'AI 备课', '风险预警']
            : ['我的课程', '测评与成绩', '学习档案', '学习支持', 'AI 学习辅导'];
      entries.forEach((label, index) => {
        const item = node(
          'a',
          role === 'ADMIN' && label === '用户管理' ? '用户管理 · 学生目录' : label,
          'role-nav-item',
        );
        if (index === 0) {
          item.href = `/zhiban?space=${encodeURIComponent(current.tenantId)}`;
          item.setAttribute('aria-current', 'page');
        } else if (
          (role === 'TEACHER' && label === '学生成绩') ||
          (role === 'STUDENT' && label === '测评与成绩')
        ) {
          item.href = `/zhiban/${role.toLowerCase()}/grades?space=${current.tenantId}`;
        } else if (
          (role === 'TEACHER' && label === '学习分析') ||
          (role === 'STUDENT' && label === '学习档案')
        ) {
          item.href = `/zhiban/${role.toLowerCase()}/${role === 'TEACHER' ? 'profiles' : 'profile'}?space=${current.tenantId}`;
        } else if (
          (role === 'TEACHER' && label === '风险预警') ||
          (role === 'STUDENT' && label === '学习支持')
        ) {
          item.href = `/zhiban/${role.toLowerCase()}/risks?space=${current.tenantId}`;
        } else if (role === 'STUDENT' && label === 'AI 学习辅导') {
          item.href = `/zhiban/student/tools?space=${current.tenantId}`;
        } else if (role === 'TEACHER' && label === 'AI 备课') {
          item.href = `/zhiban/teacher/agents?space=${current.tenantId}`;
        } else if (role === 'ADMIN' && label === '用户管理') {
          item.href = `/zhiban/admin/accounts?tenant=${encodeURIComponent(current.tenantId)}`;
        } else {
          // Course tools remain on their authorized course rows until their global pages migrate.
          const hint = ['学生成绩', '学习分析', '测评与成绩', '学习档案', '学籍管理'].includes(
            label,
          )
            ? '从课程内进入'
            : '暂未开放';
          item.setAttribute('aria-disabled', 'true');
          item.append(node('small', hint));
        }
        if (index === 0 || index === 3)
          nav.append(
            node(
              'p',
              role === 'TEACHER'
                ? index === 0
                  ? '教学管理'
                  : '备课与支持'
                : index === 0
                  ? '课程与成绩'
                  : '学习支持服务',
              'zb-nav-group',
            ),
          );
        nav.append(item);
      });
      window.zhibanDesign?.taskNavigation?.(nav, role);
      if (role === 'STUDENT') {
        const a = node('a', '校内证书与学分', 'role-nav-item');
        a.href = '/zhiban/attainment?tenant=' + current.tenantId + '&mode=STUDENT';
        nav.insertBefore(a, nav.querySelectorAll('.zb-nav-group')[1]);
      }
    });
    void window.zhibanAcademic.render(current.tenantId, academic);
  }
  async function refresh(preserve = false) {
    const preserveLearning =
      preserve === true &&
      !!root.querySelector(
        '.learning-section[open], .management-root, .course-workspace, .hub-support[open]',
      );
    const version = ++generation;
    if (!preserveLearning) root.replaceChildren(node('div', '正在加载你的工作台…', 'loading'));
    try {
      const identity = await api('me');
      if (version !== generation) return;
      if (lectureReturn) {
        location.replace(lectureReturn);
        return;
      }
      const spaces = [];
      let cursor = null;
      do {
        const page = await api(`spaces?limit=50${cursor ? `&afterMembershipId=${cursor}` : ''}`);
        spaces.push(...page.spaces);
        cursor = page.nextCursor;
        if (spaces.length > 1000) throw new Error('Space discovery limit exceeded');
      } while (cursor);
      if (legacyLogin) {
        legacyLogin = false;
        const destination = loginDestination;
        loginDestination = null;
        const query = loginSpace ? '?space=' + loginSpace : '';
        if (destination) {
          location.replace(
            (destination === 'admin' ? '/zhiban/admin' : '/zhiban/admin/users') + query,
          );
          return;
        }
        history.replaceState(null, '', '/zhiban' + query);
      }

      // A saved preference is only a hint: current memberships always come from the server.
      if (spaces.length) {
        const url = new URL(location.href);
        const key = 'zhiban-space:' + identity.userId;
        let saved;
        try {
          saved = localStorage.getItem(key);
        } catch {}
        const requested = url.searchParams.get('space');
        const current =
          spaces.find((space) => space.tenantId === requested) ||
          spaces.find((space) => space.tenantId === saved) ||
          spaces[0];
        if (requested !== current.tenantId) {
          url.searchParams.set('space', current.tenantId);
          history.replaceState(null, '', url);
          const top = document.querySelector('.topbar');
          if (top) {
            delete top.dataset.accountLoading;
            top.querySelector('.header-account-menu')?.remove();
            top.querySelector('.header-account')?.remove();
          }
        }
        try {
          localStorage.setItem(key, current.tenantId);
        } catch {}
      }

      let unchanged = preserveLearning && contextKey(identity, spaces) === renderedContext;
      if (
        unchanged &&
        (root.querySelector('.management-root') || root.querySelector('.course-workspace'))
      ) {
        // Preserve an open form only while its current server-side course access still holds.
        const tenant = new URL(location.href).searchParams.get('space');
        const course = root.querySelector('.course-workspace');
        const query = course
          ? `?q=${encodeURIComponent(course.dataset.offering)}&limit=50`
          : '?limit=10';
        const response = await (window.zhibanMemberPresentation?.read || fetch)(
          `/api/zhiban/workspace/${tenant}/courses${query}`,
          {
            headers: { 'x-zhiban-request': 'identity-v1' },
            credentials: 'same-origin',
            cache: 'no-store',
            signal: AbortSignal.timeout(10000),
          },
        );
        if (!response.ok) throw new ApiError(response.status);
        const access = await response.json();
        unchanged = course
          ? access.mode === 'MEMBER' &&
            access.rows.some(
              (row) =>
                row.id === course.dataset.offering &&
                row.course_id === course.dataset.course &&
                row.mode === course.dataset.mode,
            )
          : access.mode === 'ADMIN';
      }
      if (version !== generation) return;
      if (!unchanged) {
        if (renderedContext && contextKey(identity, spaces) !== renderedContext)
          resetSupportSession();
        workspace(identity, spaces);
      } else {
        // Re-read the authorized inbox and catalog without tearing down active controls.
        for (const panel of root.querySelectorAll('.hub-support[open]'))
          panel.dispatchEvent(new Event('workspace-recheck'));
      }
    } catch (error) {
      if (version !== generation) return;
      if (error instanceof ApiError && error.status === 401) login();
      else {
        document.querySelectorAll('dialog.zb-support[open]').forEach((dialog) => dialog.close());
        root.replaceChildren(
          node(
            'section',
            '暂时无法连接工作台，请稍后重试；如仍无法访问，请联系管理员。',
            'card empty',
          ),
          button('重试', () => location.reload(), 'button primary'),
        );
      }
    }
  }
  if (channel)
    channel.onmessage = () => {
      resetSupportSession();
      void refresh();
    };
  // pagehide disposes the workspace even when the browser caches the document.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) void refresh();
  });
  window.addEventListener('popstate', () => {
    void refresh();
  });
  root.addEventListener('input', (event) => {
    if (
      event.target instanceof HTMLElement &&
      event.target.closest('.academic-form, .learning-attempt')
    )
      event.target.dataset.unsaved = 'true';
  });
  const hasUnsavedInput = () => root.querySelector('[data-unsaved]') !== null;
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !pending && !hasUnsavedInput()) void refresh(true);
  });
  // Recheck idle expiry and membership visibility without retaining authority in browser storage.
  setInterval(() => {
    if (!document.hidden && !pending && !hasUnsavedInput()) void refresh(true);
  }, 60000);
  void refresh();
})();

/* Teacher settings reuse the existing course-scoped policy command. */
(async () => {
  const shell = window.zhibanCoursePage;
  if (!shell || !(await shell.ready)) return;
  const root = document.getElementById('course-administration'),
    params = new URLSearchParams(shell.query),
    tenant = params.get('tenant'),
    offering = params.get('offering');
  const teachers = location.pathname.endsWith('/teachers'),
    info = shell.info;
  const paginationUI = window.zhibanPagination.create();
  const el = (tag, text, className) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (className) n.className = className;
    return n;
  };
  if (!teachers) {
    root.classList.add('teacher-course-settings');
    const title = el('header', undefined, 'course-settings-heading');
    title.append(el('h2', '课程设置'));
    root.append(title);
    if (!info.can_manage_content) {
      root.append(el('p', '课程内容和教学设置由责任教师管理。'));
      return;
    }
    const refresh = el('button', '刷新课程配置', 'button secondary');
    refresh.type = 'button';
    refresh.onclick = () => location.reload();
    title.append(refresh);

    function facts(title, rows, status) {
      const panel = el('section', undefined, 'course-settings-panel');
      const header = el('header');
      header.append(el('h3', title));
      if (status) header.append(status);
      const list = el('dl');
      for (const [name, value] of rows) {
        const row = el('div', undefined, 'course-settings-fact');
        row.append(el('dt', name), el('dd', String(value ?? '—')));
        list.append(row);
      }
      panel.append(header, list);
      return panel;
    }
    const open = info.status === 'OPEN';
    const courseStatus = el(
      'span',
      open ? '开放' : '关闭',
      'course-status' + (open ? ' is-open' : ''),
    );
    const overview = el('div', undefined, 'course-settings-overview');
    overview.append(
      facts('课程信息', [
        ['课程名称', info.course_name],
        ['课程说明', info.course_description || '未填写'],
        ['引用课程版本', info.course_version],
      ]),
      facts(
        '教学班配置',
        [
          ['教学班名称', info.name],
          ['教学班代码', info.code],
          ['所属学期', info.term_name],
          ['教学班容量', info.capacity],
          ['教学班配置版本', info.revision],
        ],
        courseStatus,
      ),
    );
    const policyPanel = el('section', undefined, 'course-settings-panel course-policy-editor');
    policyPanel.append(el('h3', 'AI 学习支持'));
    const form = el('form', undefined, 'course-policy-form');
    const enabled = el('input'),
      peer = el('input'),
      guidance = el('textarea');
    enabled.type = peer.type = 'checkbox';
    guidance.maxLength = 2000;
    guidance.rows = 4;
    const field = (name, input) => {
      const label = el('label', name);
      input.setAttribute('aria-label', name);
      label.append(input);
      form.append(label);
    };
    field('启用本教学班 AI 辅导', enabled);
    field('启用 AI 学习伙伴', peer);
    field('教师学习提示（师生可见）', guidance);
    const status = el('p', '正在读取教学设置…', 'course-settings-note');
    status.setAttribute('role', 'status');
    const save = el('button', '保存教学设置', 'button primary');
    save.type = 'submit';
    const reload = el('button', '重新读取', 'button secondary');
    reload.type = 'button';
    const actions = el('div', undefined, 'course-policy-actions');
    actions.append(save, reload);
    form.append(
      el('p', '关闭后无法继续提问，已有私人对话仍由本人查看。保存设置不会生成内容。', 'muted'),
      actions,
    );
    policyPanel.append(form, status);
    let policy,
      changed = false,
      stopped = false,
      busy = false,
      pending;
    const controller = new AbortController();
    const setDirty = (dirty) => {
      changed = dirty;
      shell.setDirty('course-policy', dirty, root);
    };
    const disable = () => {
      for (const input of [enabled, peer, guidance, save])
        input.disabled = busy || !policy || stopped;
      peer.disabled ||= policy?.peer_enabled === undefined;
      reload.disabled = busy || stopped;
      if (pending) {
        enabled.disabled = peer.disabled = guidance.disabled = reload.disabled = true;
        save.disabled = stopped;
      }
      save.textContent = pending ? '重试同一保存' : '保存教学设置';
    };
    const endpoint = '/api/zhiban/tutor/' + tenant + '/offerings/' + offering;
    async function request(body, key) {
      const headers = { 'x-zhiban-request': 'identity-v1' };
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]);
      if (body) {
        const proof = await fetch('/api/zhiban/identity/csrf', {
          headers,
          signal,
          cache: 'no-store',
        });
        if (!proof.ok) throw Object.assign(Error('会话已变化，请重新登录。'), { definitive: true });
        headers['x-zhiban-csrf'] = (await proof.json()).csrfToken;
        headers['x-zhiban-command'] = key;
        headers['content-type'] = 'application/json';
      }
      const response = await fetch(endpoint + (body ? '' : '?mode=TEACHER'), {
        headers,
        signal,
        cache: 'no-store',
        method: body ? 'POST' : 'GET',
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const data = await response.json();
      if (!response.ok)
        throw Object.assign(
          Error(
            response.status === 409
              ? '设置已被更新，请重新读取后修改。'
              : [401, 403].includes(response.status)
                ? '当前会话或责任教师权限已变化，请返回我的课程。'
                : '教学设置暂不可用，请稍后重试。',
          ),
          { definitive: response.status >= 400 && response.status < 500 },
        );
      return data;
    }
    async function loadPolicy() {
      const data = await request();
      if (stopped) return;
      if (data.canManageContent !== true) {
        policy = undefined;
        status.textContent = '只有本课程责任教师可以修改教学设置。';
        return;
      }
      policy = data.policy;
      enabled.checked = policy.enabled;
      peer.checked = policy.peer_enabled === true;
      guidance.value = policy.guidance;
      setDirty(false);
      status.textContent =
        '已读取当前设置。' +
        (data.capability?.ready ? '' : '尚无可用模型，启用后仍需完成模型配置才能提问。');
    }
    reload.onclick = async () => {
      if (changed && !confirm('重新读取会放弃尚未保存的设置，是否继续？')) return;
      busy = true;
      disable();
      try {
        await loadPolicy();
      } catch (error) {
        if (!stopped) status.textContent = error.message;
      } finally {
        busy = false;
        disable();
      }
    };
    form.oninput = () => {
      setDirty(true);
      status.textContent = '有未保存的教学设置。';
    };
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (busy || !policy || stopped) return;
      pending ||= {
        key: crypto.randomUUID(),
        body: {
          type: 'SET_POLICY',
          mode: 'TEACHER',
          revision: policy.revision,
          enabled: enabled.checked,
          guidance: guidance.value,
          ...(policy.peer_enabled !== undefined ? { peerEnabled: peer.checked } : {}),
        },
      };
      busy = true;
      disable();
      status.textContent = '正在保存教学设置…';
      try {
        await request(pending.body, pending.key);
        pending = undefined;
        setDirty(false);
        await loadPolicy();
        if (!stopped) status.textContent = '教学设置已保存。';
      } catch (error) {
        if (error.definitive) pending = undefined;
        if (!stopped)
          status.textContent = error.message + (pending ? ' 保存结果待确认，请重试同一保存。' : '');
      } finally {
        busy = false;
        disable();
      }
    };
    window.addEventListener(
      'pagehide',
      () => {
        stopped = true;
        controller.abort();
      },
      { once: true },
    );
    root.append(policyPanel, overview);
    disable();
    void loadPolicy()
      .catch((error) => {
        if (!stopped) status.textContent = error.message;
      })
      .finally(disable);
    const tools = el('section', undefined, 'course-settings-panel');
    const toolHeading = el('h3', '教学设置');
    toolHeading.id = 'course-settings-tools';
    const nav = el('nav', undefined, 'course-settings-actions');
    nav.setAttribute('aria-labelledby', toolHeading.id);
    const icons = window.zhibanMemberPresentation?.icon;
    for (const [label, description, part, glyph] of [
      ['进入目录编排', '调整章节和活动顺序，保存或发布目录。', '', 'book'],
      ['编辑讲义与图片', '查看和管理本课程的学习资料。', 'resources', 'folder'],
      ['教师 AI 备课', '生成、采用并审核备课内容。', 'agents', 'grid'],
      ['设置课程 AI 辅导', '管理课程 AI 辅导设置。', 'tutor', 'bot'],
      ['查看任教名单', '查看本教学班的责任教师和辅导教师。', 'teachers', 'account'],
    ]) {
      const link = el('a', undefined, 'course-settings-action');
      link.href = shell.href(part) + (part === '' ? '#edit-outline' : '');
      const copy = el('span', undefined, 'course-settings-action-copy');
      copy.append(el('strong', label), el('small', description));
      if (icons) link.append(icons(glyph, 'course-settings-icon'));
      link.append(copy);
      link.setAttribute('aria-label', label);
      nav.append(link);
    }
    tools.append(toolHeading, nav);
    root.append(
      el(
        'p',
        '课程名称、编号、学期和任教安排由机构管理员维护；本页教学设置由责任教师保存。',
        'course-settings-note',
      ),
      tools,
    );
    return;
  }
  root.classList.add('course-teacher-roster');
  const member = window.zhibanMemberPresentation;
  const organization = el('span', '—');
  const button = (text, action, className = 'button secondary') => {
    const node = el('button', text, className);
    node.type = 'button';
    node.onclick = action;
    return node;
  };
  function avatar() {
    const node = el('span', undefined, 'course-roster-avatar');
    node.setAttribute('aria-hidden', 'true');
    if (member?.icon) node.append(member.icon('account', 'course-roster-icon'));
    return node;
  }

  const title = el('h1', '教师任教', 'course-teacher-tab');
  const form = el('form', undefined, 'course-roster-toolbar');
  const scope = el('div', undefined, 'course-roster-scope');
  const unit = el('span', '机构');
  const group = el('span', '教学班');
  unit.append(organization);
  group.append(el('span', info.name));
  scope.append(unit, group);
  const searchGroup = el('div', undefined, 'course-roster-search');
  const search = el('input');
  search.type = 'search';
  search.maxLength = 120;
  search.placeholder = '教师姓名';
  search.setAttribute('aria-label', '搜索任教姓名');
  const submit = el('button', '查询', 'button course-roster-primary');
  submit.type = 'submit';
  submit.setAttribute('aria-label', '查询任教名单');
  if (member?.icon) submit.replaceChildren(member.icon('search', 'course-roster-icon'));
  searchGroup.append(search, submit);
  form.append(scope, searchGroup);
  const results = el('section');
  results.setAttribute('aria-label', '本教学班任教关系');
  const status = el('p', undefined, 'course-roster-status');
  status.setAttribute('role', 'status');
  const pager = el('nav', undefined, 'course-pagination');
  pager.setAttribute('aria-label', '任教名单分页');
  const sizeLabel = el('label', '每页');
  const size = el('select');
  size.setAttribute('aria-label', '任教名单每页条数');
  for (const value of ['10', '20', '50']) size.append(new Option(value, value));
  size.value = '20';
  sizeLabel.append(size);
  const previous = button('上一页', () => {
    index--;
    void load();
  });
  const next = button('下一页', () => {
    index++;
    void load();
  });
  const pageLabel = el('span');
  const refresh = button('刷新任教名单', () => void load());
  pager.append(previous, pageLabel, next, sizeLabel, refresh);
  root.append(title, form, status, results, pager);

  const dialog = el('dialog', undefined, 'course-teacher-detail');
  dialog.setAttribute('aria-labelledby', 'course-teacher-detail-title');
  const header = el('header');
  const dialogTitle = el('h2', '成员详情');
  dialogTitle.id = 'course-teacher-detail-title';
  const closeIcon = button('×', () => dialog.close(), 'course-teacher-close');
  closeIcon.setAttribute('aria-label', '关闭成员详情');
  closeIcon.autofocus = true;
  header.append(dialogTitle, closeIcon);
  const body = el('div', undefined, 'course-teacher-detail-body');
  const footer = el('footer');
  footer.append(button('关闭', () => dialog.close(), 'button course-roster-primary'));
  dialog.append(header, body, footer);
  dialog.addEventListener('close', () => {
    if (!dialog.open) body.replaceChildren();
  });
  root.append(dialog);

  function openDetail(row, trigger) {
    if (busy || dead || dialog.open) return;
    const hero = el('div', undefined, 'course-teacher-detail-hero');
    const identity = el('div');
    identity.append(
      el('strong', row.name || '未登记姓名'),
      el('p', row.teacher_role === 'RESPONSIBLE' ? '责任教师' : '辅导教师'),
    );
    hero.append(avatar(), identity);
    const section = el('section');
    const facts = el('dl');
    const org = el('dd', organization.textContent, 'course-teacher-organization');
    for (const [key, value] of [
      ['机构', org],
      ['教学班', el('dd', info.name)],
      ['任教起始', el('dd', new Date(Number(row.valid_from)).toLocaleString('zh-CN'))],
    ]) {
      const fact = el('div');
      fact.append(el('dt', key), value);
      facts.append(fact);
    }
    section.append(el('h3', '基本信息'), facts);
    body.replaceChildren(hero, section);
    trigger.focus();
    dialog.showModal();
  }

  function table(rows) {
    const scroll = el('div', undefined, 'course-roster-scroll');
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', '任教名单表格区域');
    const grid = el('table');
    grid.setAttribute('aria-label', '课程教师名单');
    const head = grid.createTHead().insertRow();
    for (const label of ['成员信息', '机构', '教学班', '任教关系']) {
      const th = el('th', label);
      th.scope = 'col';
      head.append(th);
    }
    const content = grid.createTBody();
    for (const row of rows) {
      const tr = content.insertRow();
      const trigger = button(
        row.name || '未登记姓名',
        () => openDetail(row, trigger),
        'course-teacher-name',
      );
      trigger.setAttribute('aria-haspopup', 'dialog');
      trigger.prepend(avatar());
      tr.onclick = (event) => {
        if (!trigger.contains(event.target)) openDetail(row, trigger);
      };
      tr.insertCell().append(trigger);
      const unitCell = tr.insertCell();
      unitCell.className = 'course-teacher-organization';
      unitCell.textContent = organization.textContent;
      tr.insertCell().textContent = info.name;
      tr.insertCell().textContent = row.teacher_role === 'RESPONSIBLE' ? '责任教师' : '辅导教师';
    }
    scroll.append(grid);
    return scroll;
  }

  let q = '';
  let limit = size.value;
  let cursors = [null];
  let index = 0;
  let busy = false;
  let dead = false;
  const controller = new AbortController();
  const channel =
    typeof BroadcastChannel === 'function' ? new BroadcastChannel('zhiban-session') : null;
  const stop = () => {
    dead = true;
    controller.abort();
    channel?.close();
    if (dialog.open) dialog.close();
    root.replaceChildren(el('p', '会话已变化，请从我的课程重新进入。'));
  };
  if (channel) channel.onmessage = stop;
  window.addEventListener('pagehide', stop, { once: true });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && dead) location.reload();
  });

  void member
    ?.spaceName(tenant)
    .then((name) => {
      if (dead || !name) return;
      organization.textContent = name;
      root.querySelectorAll('.course-teacher-organization').forEach((node) => {
        node.textContent = name;
      });
    })
    .catch(() => {});

  function applyFilters() {
    if (busy || dead) return;
    q = search.value.trim();
    limit = size.value;
    cursors = [null];
    index = 0;
    void load();
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    applyFilters();
  };
  size.onchange = applyFilters;

  async function load() {
    if (busy || dead) return;
    busy = true;
    if (dialog.open) dialog.close();
    for (const control of [submit, size, refresh, previous, next]) control.disabled = true;
    status.textContent = '正在读取任教名单…';
    pageLabel.textContent = '';
    results.replaceChildren();
    try {
      const query = new URLSearchParams({ offering, q, limit });
      if (cursors[index]) query.set('cursor', cursors[index]);
      const response = await fetch(`/api/zhiban/workspace/${tenant}/teachers?${query}`, {
        headers: { 'x-zhiban-request': 'identity-v1' },
        credentials: 'same-origin',
        cache: 'no-store',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
      });
      if (!response.ok)
        throw Error(
          [401, 403].includes(response.status)
            ? '任教资格或会话已变化，请返回我的课程重新进入。'
            : '任教名单暂不可用，请刷新重试。',
        );
      const data = await response.json();
      if (dead) return;
      status.textContent = '';
      results.append(
        data.rows.length
          ? table(data.rows)
          : el('p', '暂无匹配的任教关系。', 'course-roster-empty'),
      );
      pageLabel.textContent = `第 ${index + 1} 页 · 本页 ${data.rows.length} 条`;
      paginationUI.render(pager, {
        key: JSON.stringify([search.value, size.value]),
        page: index + 1,
        knownPages: cursors.length,
        hasNext: !!data.nextCursor,
        size: size.value,
        move: (target) => {
          if (busy || dead) return false;
          if (target > index + 1 && !cursors[target - 1]) cursors[target - 1] = data.nextCursor;
          index = target - 1;
          return load();
        },
        resize: (value) => {
          size.value = value;
          return applyFilters();
        },
      });
      cursors[index + 1] = data.nextCursor;
      previous.disabled = index === 0;
      next.disabled = !data.nextCursor || index >= 99;
    } catch (error) {
      if (!dead) {
        status.textContent = error.message;
        previous.disabled = index === 0;
      }
    } finally {
      busy = false;
      if (!dead) {
        submit.disabled = false;
        size.disabled = false;
        refresh.disabled = false;
      }
    }
  }
  await load();
})();

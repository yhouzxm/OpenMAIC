/* Read-only teacher report. Session remains in the HttpOnly same-origin cookie. */
(async () => {
  if (window.zhibanCoursePage && !(await window.zhibanCoursePage.ready)) return;
  const root = document.getElementById('analytics');
  const params = new URLSearchParams(window.zhibanCoursePage?.query ?? location.search);
  const tenant = params.get('tenant'),
    offering = params.get('offering');
  let generation = 0,
    controller,
    state,
    filter = 'ALL',
    search = '';
  const objectiveLink =
    /^#objectives-([0-9a-f-]{36})-([0-9a-f-]{36})-([1-9][0-9]{0,9})-([1-9][0-9]{0,9})(-comparison)?$/.exec(
      location.hash,
    );
  let view =
    location.hash === '#resilience'
      ? 'resilience'
      : location.hash === '#cases' || /^#followup-case-[0-9a-f-]{36}$/.test(location.hash)
        ? 'cases'
        : ['#followups', '#hub-followups'].includes(location.hash)
          ? 'followups'
          : location.hash === '#objectives' || objectiveLink
            ? 'objectives'
            : location.hash === '#statistics'
              ? 'statistics'
              : 'overview';
  if (location.hash === '#hub-followups' && /^[0-9a-f-]{36}$/.test(tenant || '')) {
    const back = document.createElement('a');
    back.href = '/zhiban?space=' + tenant + '#hub-work';
    back.className = 'button secondary';
    back.textContent = '返回跨班待办';
    root.before(back);
  }
  let caseFilters = { q: '', state: 'ALL' },
    caseCursors = [null],
    casePage = 0,
    caseDialog = null,
    noteDirty = false;
  let reminderCleanup = null;
  const answerPreviews = new Set();
  window.addEventListener('beforeunload', (event) => {
    if (noteDirty) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  let followFilters = { q: '', state: 'ATTENTION', limit: '20' },
    followCursors = [null],
    followPage = 0;
  const followPagination = window.zhibanPagination.create();
  const casePagination = window.zhibanPagination.create();
  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function viewHeading(title, ...actions) {
    const heading = el('header', undefined, 'analytics-heading');
    heading.append(el('h2', title), ...actions);
    return heading;
  }
  function methodology(text) {
    const detail = el('details', undefined, 'analytics-method');
    detail.append(el('summary', '统计口径'), el('p', text, 'analytics-note'));
    return detail;
  }
  function reportTable(columns, caption) {
    const wrapper = el('div', undefined, 'analytics-table');
    const table = el('table');
    table.setAttribute('role', 'table');
    table.append(el('caption', caption));
    const head = table.createTHead();
    const body = table.createTBody();
    head.setAttribute('role', 'rowgroup');
    body.setAttribute('role', 'rowgroup');
    const row = head.insertRow();
    row.setAttribute('role', 'row');
    for (const column of columns) {
      const cell = el('th', column);
      cell.scope = 'col';
      cell.setAttribute('role', 'columnheader');
      row.append(cell);
    }
    wrapper.append(table);
    return {
      wrapper,
      clear: () => body.replaceChildren(),
      append(...cells) {
        const row = body.insertRow();
        row.setAttribute('role', 'row');
        for (const [index, cell] of cells.entries()) {
          cell.setAttribute('role', 'cell');
          if (index > 0) {
            const label = el('span', columns[index], 'analytics-cell-label');
            label.setAttribute('aria-hidden', 'true');
            cell.prepend(label);
          }
          row.append(cell);
        }
      },
      empty(message) {
        const row = body.insertRow();
        row.setAttribute('role', 'row');
        const cell = row.insertCell();
        cell.setAttribute('role', 'cell');
        cell.colSpan = columns.length;
        cell.className = 'analytics-empty-row';
        cell.textContent = message;
      },
    };
  }
  function status(row) {
    return row.gradeVersion !== null
      ? 'GRADED'
      : row.submissionVersion !== null
        ? 'WAITING'
        : row.attemptNo !== null
          ? 'STARTED'
          : 'NEW';
  }
  const labels = {
    GRADED: '成绩已发布',
    WAITING: '已提交 · 待发布成绩',
    STARTED: '已开始 · 未提交',
    NEW: '尚未开始',
  };
  function clear() {
    answerPreviews.forEach((stop) => stop());
    answerPreviews.clear();
    reminderCleanup?.();
    reminderCleanup = null;
    state = null;
    syncView();
    root.replaceChildren(modeBar);
  }
  function error(text) {
    clear();
    const n = el('p', text, 'notice');
    n.setAttribute('role', 'alert');
    root.append(n);
  }
  function render() {
    root.replaceChildren(modeBar);
    const label = el('label', '查看活动');
    const select = el('select');
    select.id = 'activity';
    select.setAttribute('aria-label', '查看活动');
    for (const activity of state.activities) {
      const option = el('option', activity.title + ' · 发布版本 ' + activity.version);
      option.value = activity.id + ':' + activity.version;
      option.selected =
        state.selected?.id === activity.id && state.selected.version === activity.version;
      select.append(option);
    }
    select.disabled = !state.activities.length;
    select.onchange = () => {
      const [id, version] = select.value.split(':');
      void load({ id, version: Number(version) });
    };
    label.append(select);
    const refresh = el('button', '刷新数据', 'button analytics-primary');
    refresh.type = 'button';
    refresh.onclick = () => void load(state.selected);

    const s = state.summary;
    const scope = el('div', undefined, 'analysis-scope');
    const group = window.zhibanCoursePage?.info?.name;
    scope.append(
      el('strong', group || '当前教学班'),
      el('span', '在班学生 ' + s.enrolled + ' 人'),
      el('span', '已发布活动 ' + s.publishedActivities + ' 项'),
    );
    if (nestedContext) {
      const observe = el('a', '学生观察');
      observe.href = window.zhibanCoursePage.href('learning-profile');
      scope.append(observe);
    }
    root.append(scope);
    const report = el('section', undefined, 'analytics-report');
    report.append(viewHeading(view === 'overview' ? '活动参与情况' : '课程活动', refresh));
    const controls = el('div', undefined, 'analytics-controls');
    const tools = el('div', undefined, 'analytics-tools');
    tools.append(label);
    const metadata = el('div', undefined, 'analytics-metadata');
    metadata.append(el('span', '统计时点：' + new Date(state.asOf).toLocaleString('zh-CN')));
    controls.append(tools, metadata);
    report.append(controls);
    root.append(report);
    if (!state.selected) {
      report.append(el('p', '暂无当前发布活动。', 'empty-state'));
      return;
    }
    metadata.append(
      methodology(
        '按当前在班名单统计。每人仅计所选发布版本的最新尝试及其最新提交，成绩仅计最新已发布人工评分。平均得分率为学生得分率的未加权平均，不作为课程总评。',
      ),
    );
    if (view === 'overview') {
      const stats = el('section', undefined, 'analytics-cards analysis-totals');
      stats.setAttribute('aria-label', '学习分析总览');
      for (const [title, n] of [
        ['已开始', s.started + ' / ' + s.enrolled],
        ['已提交', s.submitted + ' / ' + s.enrolled],
        ['未提交', s.notSubmitted + ' 人'],
        ['待发布成绩', s.awaitingGrade + ' 人'],
        ['平均得分率', s.averagePercent === null ? '—' : s.averagePercent + '%'],
      ]) {
        const item = el('div', undefined, 'analytics-metric');
        item.append(el('span', title), el('strong', n));
        if (title === '平均得分率') item.append(el('small', '成绩已发布 ' + s.graded + ' 人'));
        stats.append(item);
      }
      report.append(stats, el('h3', '参与分布'));
      const distribution = el('dl', undefined, 'analytics-distribution');
      for (const [key, name] of Object.entries(labels).reverse()) {
        const count = state.students.filter((student) => status(student) === key).length;
        const row = el('div');
        const value = el('dd');
        const meter = el('meter');
        meter.max = Math.max(1, s.enrolled);
        meter.value = count;
        meter.setAttribute('aria-hidden', 'true');
        value.append(meter, el('span', count + ' / ' + s.enrolled + ' 人'));
        row.append(el('dt', name), value);
        distribution.append(row);
      }
      report.append(distribution);
      return;
    }
    if (!state.students.length) {
      report.append(el('p', '当前教学班没有在班学生。', 'empty-state'));
      return;
    }
    const searchLabel = el('label', '查找学生');
    const input = el('input');
    input.type = 'search';
    input.value = search;
    input.placeholder = '学生姓名';
    searchLabel.append(input);
    const filterLabel = el('label', '学习状态');
    const statusFilter = el('select');
    statusFilter.setAttribute('aria-label', '学习状态');
    for (const [key, value] of Object.entries({ ALL: '全部学生', ...labels })) {
      const o = el('option', value);
      o.value = key;
      o.selected = key === filter;
      statusFilter.append(o);
    }
    filterLabel.append(statusFilter);
    tools.append(searchLabel, filterLabel);
    const count = el('p', undefined, 'analytics-result-count');
    count.setAttribute('aria-live', 'polite');
    report.append(count);
    const table = reportTable(
      ['学生', '学习状态', '提交时间', '已发布成绩'],
      '学生明细 · ' + state.selected.title + ' · 版本 ' + state.selected.version,
    );
    report.append(table.wrapper);
    function rows() {
      table.clear();
      const needle = search.toLocaleLowerCase();
      const selected = state.students.filter(
        (r) =>
          (filter === 'ALL' || status(r) === filter) &&
          (r.displayName || '').toLocaleLowerCase().includes(needle),
      );
      count.textContent = '显示 ' + selected.length + ' / ' + state.students.length + ' 位学生';
      for (const r of selected) {
        const name = el('td');
        studentIdentity(name, r, state.students);
        const badge = el('span', labels[status(r)], 'analytics-status ' + status(r).toLowerCase());
        const cell = el('td');
        cell.append(badge);
        const attempts =
          r.attemptNo === null
            ? '—'
            : '#' +
              r.attemptNo +
              ' / ' +
              (r.submissionVersion === null ? '未提交' : 'v' + r.submissionVersion);
        const score =
          r.gradeVersion === null
            ? '—'
            : r.scorePoints / 100 + ' / ' + r.maxPoints / 100 + ' · v' + r.gradeVersion;
        if (r.attemptNo !== null) cell.append(el('small', '尝试 ' + attempts));
        table.append(
          name,
          cell,
          el('td', r.submittedAt === null ? '—' : new Date(r.submittedAt).toLocaleString('zh-CN')),
          el('td', score),
        );
      }
      if (!selected.length) table.empty('没有符合筛选条件的学生。');
    }
    input.oninput = () => {
      search = input.value;
      rows();
    };
    statusFilter.onchange = () => {
      filter = statusFilter.value;
      rows();
    };
    rows();
  }
  const followLabels = {
    RISK_SUPPORT: '教师审阅后登记支持',
    ALL_PENDING: '全部待跟进',
    OVERDUE: '逾期未交',
    NOT_STARTED: '尚未开始',
    IN_PROGRESS: '已开始未交',
    AWAITING_GRADE: '已提交待发布成绩',
    ATTENTION: '待我处理（待评分与逾期）',
  };
  const modeBar = el('nav', undefined, 'analytics-tabs');
  modeBar.setAttribute('aria-label', '学习分析视图');
  for (const [key, name] of [
    ['overview', '总览'],
    ['statistics', '课程活动'],
    ['objectives', '学习目标复盘'],
    ['resilience', '学习韧性'],
    ['followups', '待跟进名单'],
    ['cases', '跟进记录与结案'],
  ]) {
    const b = el('button', name);
    b.dataset.view = key;
    b.type = 'button';
    b.onclick = () => {
      if (view === key && !(key === 'cases' && location.hash.startsWith('#followup-case-'))) return;
      followPagination.cancel();
      casePagination.cancel();
      const selection = state?.selected ?? null;
      view = key;
      syncView();
      followCursors = [null];
      followPage = 0;
      history.replaceState(null, '', '#' + key);
      void load(selection);
    };
    modeBar.append(b);
  }
  function syncView() {
    root.dataset.view = view;
    for (const button of modeBar.children) {
      if (button.dataset.view === view) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
  }
  syncView();
  root.prepend(modeBar);
  function studentIdentity(cell, row, rows) {
    cell.append(el('strong', row.displayName || '姓名待核对'));
    if (
      row.displayName &&
      rows.some((x) => x.displayName === row.displayName && x.membershipId !== row.membershipId)
    )
      cell.append(el('small', '同名，请核对选课名单'));
  }
  let returnTop = null;
  function renderFollowups(data) {
    const metadata = el('div', undefined, 'analytics-metadata');
    metadata.append(
      el('span', '统计时点：' + new Date(data.asOf).toLocaleString('zh-CN')),
      methodology(
        '按当前在班学生和当前发布的正式活动列出。每项取最新尝试和提交。逾期按服务器时点与截止时间判定，和未开始或已开始未交存在重叠。汇总按事项计数，随搜索变化。练习、草稿、撤回活动和已发布成绩的最新提交不列入。',
      ),
    );
    root.replaceChildren(modeBar, viewHeading('教师待跟进名单'), metadata);
    const summary = el('section', undefined, 'analytics-cards analytics-metric-strip');
    summary.setAttribute('aria-label', '待跟进汇总');
    for (const [key, name, number] of [
      ['ATTENTION', '待我处理', data.summary.overdue + data.summary.awaitingGrade],
      ['AWAITING_GRADE', '待评分或发布', data.summary.awaitingGrade],
      ['OVERDUE', '逾期未交', data.summary.overdue],
      ['ALL_PENDING', '全部待跟进', data.summary.pending],
    ]) {
      const card = el('button', undefined, 'analytics-metric');
      card.type = 'button';
      card.setAttribute('aria-label', name + ' ' + number + ' 条');
      card.setAttribute('aria-pressed', String(followFilters.state === key));
      card.onclick = () => {
        followPagination.cancel();
        followFilters.state = key;
        followPage = 0;
        followCursors = [null];
        void loadFollowups();
      };
      const label =
        key === 'AWAITING_GRADE' ? '我先批改' : key === 'OVERDUE' ? '需要联系 · 逾期' : name;
      card.setAttribute(
        'aria-label',
        name + ' ' + number + ' 条' + (name === label ? '' : ' · ' + label),
      );
      card.append(el('span', label), el('strong', String(number)));
      summary.append(card);
    }
    root.append(summary);
    const form = el('form', undefined, 'analytics-tools');
    const searchLabel = el('label', '学生或活动'),
      input = el('input');
    input.type = 'search';
    input.setAttribute('aria-label', '搜索待跟进学生或活动');
    input.maxLength = 120;
    input.value = followFilters.q;
    input.placeholder = '学生姓名或活动标题';
    searchLabel.append(input);
    const stateLabel = el('label', '跟进原因'),
      select = el('select');
    select.setAttribute('aria-label', '跟进原因');
    for (const [key, name] of Object.entries(followLabels).filter(
      ([key]) => key !== 'RISK_SUPPORT',
    )) {
      const option = el('option', name);
      option.value = key;
      select.append(option);
    }
    select.value = followFilters.state;
    stateLabel.append(select);
    const submit = el('button', '查询待跟进名单', 'button analytics-primary');
    submit.type = 'submit';
    const refresh = el('button', '刷新待跟进名单', 'button secondary');
    refresh.type = 'button';
    refresh.onclick = () => {
      followPage = 0;
      followCursors = [null];
      void loadFollowups();
    };
    submit.setAttribute('aria-label', submit.textContent);
    submit.textContent = '查询';
    refresh.setAttribute('aria-label', refresh.textContent);
    refresh.textContent = '刷新';
    form.append(searchLabel, stateLabel, submit, refresh);
    form.onsubmit = (e) => {
      e.preventDefault();
      followPagination.cancel();
      followFilters = { ...followFilters, q: input.value.trim(), state: select.value };
      followPage = 0;
      followCursors = [null];
      void loadFollowups();
    };
    root.append(form, el('p', `共 ${data.totalMatches} 条`, 'analytics-result-count'));
    const table = reportTable(
      ['学生', '活动／发布版本', '跟进依据', '发布截止时间', '最新尝试／提交', '处理入口'],
      '当前待跟进事项',
    );
    root.append(table.wrapper);
    for (const r of data.rows) {
      const student = el('td'),
        activity = el('td'),
        actions = el('td');
      studentIdentity(student, r, data.rows);
      activity.append(el('strong', r.title), el('small', '发布版本 ' + r.version));
      const context = `space=${tenant}&offering=${offering}`;
      const back = nestedContext ? `/zhiban/teacher/courses/${course}` : null;
      if (r.submissionId) {
        const a = el('a', '查看提交与评分');
        a.href =
          (back
            ? back + '/grades?' + context
            : `/zhiban/grading?tenant=${tenant}&offering=${offering}`) +
          `#followup-grading-${r.activityId}-${r.membershipId}-${r.submissionId}`;
        actions.append(a);
      } else if (back) {
        const a = el('a', '查看原活动');
        a.href = back + '/classrooms?' + context + '#activity-' + r.activityId;
        actions.append(a);
      } else {
        const a = el('a', '进入课程活动');
        a.href = `/zhiban?space=${tenant}`;
        actions.append(a);
      }
      if (data.caseManagementEnabled && (!r.submissionId || r.caseId)) {
        const b = el(
          'button',
          r.caseId ? (r.caseState === 'CLOSED' ? '查看已结案跟进' : '查看进行中跟进') : '记录跟进',
          'button secondary',
        );
        b.type = 'button';
        b.onclick = () => {
          returnTop = window.scrollY;
          if (r.caseId) void loadCaseDetail(r.caseId);
          else editCase(r);
        };
        actions.append(b);
        if (r.caseUpdatedAt != null)
          actions.append(
            el('small', '最近处理 ' + new Date(Number(r.caseUpdatedAt)).toLocaleString('zh-CN')),
          );
      }
      const reason = el('td');
      reason.append(
        el(
          'span',
          followLabels[r.reason],
          'analytics-status ' +
            (r.reason === 'OVERDUE'
              ? 'overdue'
              : r.reason === 'AWAITING_GRADE'
                ? 'waiting'
                : 'started'),
        ),
      );
      if (r.reason === 'OVERDUE') reason.append(el('small', r.attemptId ? '已开始' : '尚未开始'));
      table.append(
        student,
        activity,
        reason,
        el(
          'td',
          r.deadlineAt === null
            ? '无截止时间'
            : new Date(Number(r.deadlineAt)).toLocaleString('zh-CN'),
        ),
        el(
          'td',
          r.attemptNo === null
            ? '尚无尝试'
            : `尝试 #${r.attemptNo} / ` +
                (r.submissionVersion === null
                  ? '未提交'
                  : `提交 v${r.submissionVersion} · ${new Date(Number(r.submittedAt)).toLocaleString('zh-CN')}`),
        ),
        actions,
      );
    }
    if (!data.rows.length) table.empty('暂无符合条件的待跟进事项。');
    const pager = el('nav');
    pager.setAttribute('aria-label', '待跟进分页');
    root.append(pager, workload());
    followPagination.render(pager, {
      key: JSON.stringify(followFilters),
      page: followPage + 1,
      knownPages: followCursors.length,
      hasNext: !!data.next,
      size: followFilters.limit,
      sizes: [20, 50],
      move: (target) => {
        if (target === followPage + 2) followCursors[target - 1] = data.next;
        followPage = target - 1;
        return loadFollowups();
      },
      resize: (limit) => {
        followFilters = { ...followFilters, limit };
        followCursors = [null];
        followPage = 0;
        return loadFollowups();
      },
    });
  }
  async function loadFollowups() {
    const current = ++generation;
    controller?.abort();
    controller = new AbortController();
    clear();
    root.setAttribute('aria-busy', 'true');
    root.append(el('p', '正在读取待跟进名单…', 'muted'));
    const requestController = controller,
      timer = setTimeout(() => requestController.abort(), 10000);
    try {
      const q = new URLSearchParams(followFilters);
      if (followCursors[followPage]) q.set('cursor', followCursors[followPage]);
      const r = await fetch(
        `/api/zhiban/analytics/${tenant}/offerings/${offering}/followups?${q}`,
        {
          headers: { 'x-zhiban-request': 'identity-v1' },
          credentials: 'same-origin',
          cache: 'no-store',
          signal: requestController.signal,
        },
      );
      if (current !== generation) return;
      const data = await r.json();
      if (current !== generation) return;
      if (!r.ok) {
        error(
          r.status === 403
            ? '当前任教或教师授权已失效。'
            : r.status === 401
              ? '登录已失效，请返回工作台。'
              : r.status === 400
                ? '筛选或游标无效，请重新查询。'
                : '待跟进名单暂不可用，请重新打开页面。',
        );
        return;
      }
      renderFollowups(data);
      if (returnTop !== null) {
        window.scrollTo(0, returnTop);
        returnTop = null;
      }
    } catch {
      if (current === generation) error('待跟进名单读取失败，请重新打开页面。');
    } finally {
      clearTimeout(timer);
      if (current === generation) root.setAttribute('aria-busy', 'false');
    }
  }
  const caseBase = `/api/zhiban/analytics/${tenant}/offerings/${offering}/followup-cases`;
  function batchReminders() {
    const panel = el('details', undefined, 'analytics-brief');
    const title = el('input'),
      body = el('textarea'),
      preview = el('button', '预览提醒', 'button secondary'),
      confirm = el('button', '确认逐人发送', 'button analytics-primary'),
      results = el('ol'),
      status = el('p');
    status.setAttribute('role', 'status');
    title.maxLength = 120;
    body.maxLength = 2000;
    const field = (label, control) => {
      const line = el('label', label);
      line.append(control);
      return line;
    };
    const tools = el('div', undefined, 'analytics-tools');
    tools.append(field('提醒标题', title), field('学生可见正文', body), preview, confirm);
    confirm.hidden = true;
    panel.append(
      el('summary', '批量提醒逾期未交学生'),
      el(
        'p',
        '先勾选本页进行中的跟进记录。每位学生只发一条，同人多项保留首条。仅发送下方填写的内容，请勿填写他人信息。',
      ),
      tools,
      status,
      results,
    );
    const choices = new Map(),
      base = '/api/zhiban/reminders/' + tenant + '/offerings/' + offering;
    let jobs = [],
      busy = false;
    const reset = () => {
      jobs = [];
      confirm.hidden = true;
      results.replaceChildren();
      status.textContent = '';
    };
    title.oninput = body.oninput = reset;
    function lock(value) {
      busy = value;
      for (const control of [title, body, preview, confirm, ...choices.keys()])
        control.disabled = value;
    }
    const reasons = {
      CLOSED: '已结案',
      WITHDRAWN: '已退选或选课已变化',
      SUBMITTED: '已有提交',
      PENDING: '已有待确认提醒',
      NOT_DUE: '未到期或活动版本已变化',
    };
    preview.onclick = async () => {
      if (busy) return;
      reset();
      const selected = [...choices].filter(([box]) => box.checked);
      if (!title.value.trim() || !body.value.trim() || !selected.length) {
        status.textContent = '请勾选记录并填写提醒标题与正文。';
        return;
      }
      lock(true);
      try {
        status.textContent = '正在核对选课和提交记录…';
        const seen = new Set(),
          batch = crypto.randomUUID();
        for (const [, r] of selected) {
          if (!panel.isConnected) return;
          const row = el(
              'li',
              r.student_name + ' · ' + r.activity_title + ' v' + r.activity_version + ' — ',
            ),
            note = el('span');
          row.append(note);
          results.append(row);
          try {
            const { preview: p } = await caseRequest('?case=' + r.id, null, null, base);
            if (p.revision !== r.revision || p.status !== 'READY') {
              note.textContent = '跳过 · ' + (reasons[p.status] || '记录已变化，请刷新');
              continue;
            }
            if (seen.has(r.membership_id)) {
              note.textContent = '跳过 · 已选同一学生';
              continue;
            }
            seen.add(r.membership_id);
            note.textContent = '待确认';
            jobs.push({
              note,
              key: batch + '_' + r.id,
              command: {
                type: 'SEND_REMINDER',
                caseId: r.id,
                revision: r.revision,
                onlyIfOverdue: true,
                title: title.value.trim(),
                body: body.value.trim(),
              },
            });
          } catch {
            note.textContent = '核对失败，不发送。请检查任教权限与服务状态。';
          }
        }
        status.textContent = '待发送 ' + jobs.length + ' 人，确认后逐人重新核对。';
        confirm.textContent = '确认逐人发送';
        confirm.hidden = !jobs.length;
      } finally {
        lock(false);
      }
    };
    confirm.onclick = async () => {
      if (busy || !jobs.length) return;
      lock(true);
      const retry = [];
      try {
        for (const job of jobs) {
          if (!panel.isConnected) return;
          try {
            const reply = await caseRequest('', job.command, job.key, base);
            if (reply.status !== 'DELIVERED_IN_APP') throw Error();
            job.note.textContent =
              '已送达站内 · ' + new Date(Number(reply.sentAt)).toLocaleString('zh-CN');
          } catch (err) {
            if (!err.definitive) {
              job.note.textContent = '结果不确定，请原批重试';
              retry.push(job);
            } else
              job.note.textContent =
                '跳过 · ' +
                (err.code === 'INVALID_STATE'
                  ? '已有提交或活动已变化'
                  : err.code === 'FORBIDDEN'
                    ? '退选或权限失效'
                    : err.code === 'CONFLICT'
                      ? '记录已变或已有待确认提醒'
                      : err.message);
          }
        }
        jobs = retry;
        confirm.hidden = !retry.length;
        status.textContent = retry.length
          ? '请保留本页并重试结果不确定的记录。'
          : '本批处理结束，请核对逐人结果。';
        confirm.textContent = '重试未确认结果';
      } finally {
        lock(false);
        if (retry.length)
          for (const c of [title, body, preview, ...choices.keys()]) c.disabled = true;
      }
    };
    return {
      panel,
      add(r, cell) {
        const box = el('input');
        box.type = 'checkbox';
        box.setAttribute('aria-label', '选择提醒 ' + r.student_name + ' ' + r.activity_title);
        box.onchange = () => {
          reset();
          panel.open = true;
        };
        choices.set(box, r);
        cell.prepend(box);
      },
    };
  }

  function workload() {
    const block = el('details', undefined, 'analytics-brief'),
      form = el('form', undefined, 'analytics-tools'),
      result = el('p'),
      list = el('ol'),
      samples = [];
    result.setAttribute('role', 'status');
    block.append(
      el('summary', '教学负担对照'),
      el(
        'p',
        '自愿手工抽样，仅在当前页面计算。请对照相同类型、相同件数的作品，不记录姓名。离开或刷新清空。',
      ),
      form,
      result,
      list,
    );
    function input(label, min, step) {
      const line = el('label', label),
        n = el('input');
      n.type = 'number';
      n.min = min;
      n.step = step;
      n.required = true;
      line.append(n);
      form.append(line);
      return n;
    }
    const size = input('每批作品数', 1, 1),
      before = input('原流程分钟', 0.1, 0.1),
      after = input('调整后分钟', 0.1, 0.1),
      contacts = input('额外联系次数', 0, 1);
    form.append(el('button', '加入对照', 'button secondary'));
    function render() {
      list.replaceChildren();
      size.readOnly = !!samples.length;
      const median = (values) => {
        const sorted = values.sort((a, b) => a - b),
          mid = Math.floor(sorted.length / 2);
        return Number(((sorted[mid] + sorted[sorted.length - 1 - mid]) / 2).toFixed(2));
      };
      result.textContent = samples.length
        ? '每批 ' +
          size.value +
          ' 件 · ' +
          samples.length +
          ' 组 · 用时中位数 ' +
          median(samples.map((s) => s.a)) +
          ' → ' +
          median(samples.map((s) => s.b)) +
          ' 分钟 · 额外联系共 ' +
          samples.reduce((n, s) => n + s.c, 0) +
          ' 次'
        : '暂无配对样本';
      for (const sample of samples) {
        const li = el('li', sample.a + ' → ' + sample.b + ' 分钟 · 额外联系 ' + sample.c + ' 次 '),
          remove = el('button', '移除此组', 'button secondary');
        remove.onclick = () => {
          samples.splice(samples.indexOf(sample), 1);
          render();
        };
        li.append(remove);
        list.append(li);
      }
    }
    form.onsubmit = (e) => {
      e.preventDefault();
      samples.push({ a: before.valueAsNumber, b: after.valueAsNumber, c: contacts.valueAsNumber });
      before.value = after.value = contacts.value = '';
      render();
      before.focus();
    };
    render();
    return block;
  }
  async function caseRequest(suffix = '', command = null, key = null, base = caseBase) {
    const c = new AbortController(),
      timeout = setTimeout(() => c.abort(), 10000);
    const headers = { 'x-zhiban-request': 'identity-v1' };
    try {
      if (command) {
        const csrf = await fetch('/api/zhiban/identity/csrf', {
          headers,
          cache: 'no-store',
          signal: c.signal,
        });
        if (!csrf.ok) throw Object.assign(Error('登录已失效，请重新登录。'), { definitive: true });
        headers['x-zhiban-csrf'] = (await csrf.json()).csrfToken;
        headers['x-zhiban-command'] = key;
        headers['content-type'] = 'application/json';
      }
      const r = await fetch(base + suffix, {
        headers,
        method: command ? 'POST' : 'GET',
        cache: 'no-store',
        signal: c.signal,
        ...(command ? { body: JSON.stringify(command) } : {}),
      });
      const data = await r.json();
      if (!r.ok)
        throw Object.assign(
          Error(
            r.status === 403
              ? '当前任教或教师授权已失效。'
              : r.status === 401
                ? '登录已失效，请重新登录。'
                : r.status === 409
                  ? '记录或学习事实已变化；输入保留。请读取新版本后再处理，或回名单查看已有跟进。'
                  : r.status === 400
                    ? '跟进内容或参数无效。'
                    : '跟进记录暂不可用。',
          ),
          { definitive: r.status >= 400 && r.status < 500, code: data.error?.code },
        );
      return data;
    } finally {
      clearTimeout(timeout);
    }
  }
  function setNoteDirty(value) {
    noteDirty = value;
    window.zhibanCoursePage?.setDirty('followup-note', value, caseDialog);
  }
  function editCase(target, record = null) {
    if (caseDialog) return;
    const dialog = el('dialog', undefined, 'followup-editor');
    caseDialog = dialog;
    dialog.setAttribute('aria-label', record ? '处理跟进记录' : '新建人工跟进');
    const title = el('h2', record ? '追加跟进／结案' : '记录人工跟进'),
      message = el('p');
    message.setAttribute('role', 'status');
    const form = el('form'),
      label = el('label', '跟进内容／处理说明'),
      text = el('textarea');
    text.setAttribute('aria-label', '跟进内容／处理说明');
    text.maxLength = 2000;
    text.rows = 6;
    text.required = true;
    label.append(text);
    text.oninput = () => setNoteDirty(text.value.length > 0);
    const actionLabel = el('label', '处理动作'),
      action = el('select');
    action.setAttribute('aria-label', '处理动作');
    function options() {
      action.replaceChildren();
      for (const [value, name] of record
        ? record.state === 'CLOSED'
          ? [['REOPEN_CASE', '重新打开']]
          : [
              ['ADD_NOTE', '追加跟进'],
              ['CLOSE_CASE', '结案'],
            ]
        : [['CREATE_CASE', '创建跟进']]) {
        const o = el('option', name);
        o.value = value;
        action.append(o);
      }
    }
    options();
    actionLabel.append(action);
    const save = el('button', '保存跟进', 'button analytics-primary'),
      retry = el('button', '按原命令重试', 'button secondary'),
      refresh = el('button', '读取新版本并保留输入', 'button secondary'),
      cancel = el('button', '放弃未保存内容并关闭', 'button secondary');
    save.type = 'submit';
    retry.type = refresh.type = cancel.type = 'button';
    retry.hidden = true;
    refresh.hidden = !record;
    let pending = null,
      busy = false;
    const close = () => {
      setNoteDirty(false);
      dialog.close();
      dialog.remove();
      caseDialog = null;
    };
    cancel.onclick = () => {
      if (!busy) close();
    };
    dialog.oncancel = (e) => {
      e.preventDefault();
      if (!busy && !pending && !noteDirty) close();
      else if (noteDirty)
        message.textContent = '输入尚未保存，请保存或明确选择放弃未保存内容并关闭。';
    };
    refresh.onclick = async () => {
      if (busy || pending) return;
      try {
        record = (await caseRequest('/' + record.id)).record;
        options();
        message.textContent = '已更新版本，输入保留。';
      } catch (e) {
        message.textContent = e.message;
      }
    };
    async function send() {
      if (busy || !pending) return;
      busy = true;
      save.disabled =
        retry.disabled =
        cancel.disabled =
        action.disabled =
        text.disabled =
        refresh.disabled =
          true;
      try {
        const result = await caseRequest('', pending.command, pending.key);
        pending = null;
        close();
        await loadCaseDetail(result.id);
      } catch (e) {
        if (e.definitive) pending = null;
        message.textContent = e.message + (pending ? ' 结果待确认，请按原命令号重试。' : '');
        retry.hidden = !pending;
      } finally {
        busy = false;
        save.disabled = !!pending;
        retry.disabled = false;
        cancel.disabled = !!pending;
        action.disabled = text.disabled = refresh.disabled = !!pending;
      }
    }
    form.onsubmit = (e) => {
      e.preventDefault();
      if (busy || pending || !text.value.trim()) return;
      const command = record
        ? { type: action.value, id: record.id, revision: record.revision, body: text.value.trim() }
        : {
            type: 'CREATE_CASE',
            activityId: target.activityId,
            version: target.version,
            membershipId: target.membershipId,
            body: text.value.trim(),
          };
      pending = { command, key: crypto.randomUUID() };
      void send();
    };
    retry.onclick = () => void send();
    const actions = el('div', undefined, 'analytics-action-group');
    actions.append(cancel, refresh, retry, save);
    form.append(actionLabel, label, actions);
    dialog.append(
      title,
      el(
        'p',
        (record ? record.activity_title : target.title) +
          ' · ' +
          (record ? record.student_name : target.displayName || '姓名待核对'),
      ),
      el('p', '仅当前任教教师可见。结案只标记人工处理结果，不修改成绩或消除未交事实。', 'muted'),
      message,
      form,
    );
    document.body.append(dialog);
    dialog.showModal();
    text.focus();
  }
  async function loadCases() {
    const current = ++generation;
    controller?.abort();
    clear();
    root.setAttribute('aria-busy', 'true');
    try {
      const search = new URLSearchParams(caseFilters);
      if (caseCursors[casePage]) search.set('cursor', caseCursors[casePage]);
      const data = await caseRequest('?' + search);
      if (current !== generation) return;
      root.append(viewHeading('人工跟进记录与结案'));
      const form = el('form', undefined, 'analytics-tools'),
        qLabel = el('label', '搜索跟进记录'),
        q = el('input'),
        stateLabel = el('label', '跟进记录状态'),
        state = el('select'),
        submit = el('button', '查询跟进记录', 'button analytics-primary');
      q.type = 'search';
      q.placeholder = '学生姓名或活动标题';
      q.maxLength = 120;
      q.value = caseFilters.q;
      qLabel.append(q);
      state.setAttribute('aria-label', '跟进记录状态');
      for (const [v, name] of [
        ['ALL', '全部状态'],
        ['OPEN', '进行中'],
        ['CLOSED', '已结案'],
      ]) {
        const o = el('option', name);
        o.value = v;
        state.append(o);
      }
      state.value = caseFilters.state;
      stateLabel.append(state);
      submit.type = 'submit';
      form.append(qLabel, stateLabel, submit);
      form.onsubmit = (e) => {
        e.preventDefault();
        casePagination.cancel();
        caseFilters = { q: q.value.trim(), state: state.value };
        caseCursors = [null];
        casePage = 0;
        void loadCases();
      };
      root.append(form);
      if (!casePage && !data.rows.length) {
        root.append(
          el(
            'p',
            caseFilters.q || caseFilters.state !== 'ALL'
              ? '没有匹配的记录，请调整筛选条件。'
              : '本班还没有跟进记录。',
            'empty-state',
          ),
        );
        return;
      }
      const batch = batchReminders();
      if (data.rows.some((r) => r.state === 'OPEN')) root.append(batch.panel);
      const table = reportTable(['学生', '活动', '状态', '最近处理', '操作'], '跟进记录');
      for (const r of data.rows) {
        const activity = el('td');
        activity.append(
          el('strong', r.activity_title),
          el('small', '发布版本 ' + r.activity_version),
        );
        const closed = r.state === 'CLOSED';
        const status = el('td');
        status.append(
          el(
            'span',
            closed ? '已结案' : '进行中',
            'analytics-status ' + (closed ? 'graded' : 'started'),
          ),
        );
        const updated = el('td', new Date(Number(r.updated_at)).toLocaleString('zh-CN'));

        const open = el('button', '查看跟进记录', 'button analytics-link-action');
        open.type = 'button';
        open.onclick = () => void loadCaseDetail(r.id);
        const action = el('td');
        action.append(open);
        const name = el('td', r.student_name);
        if (!closed) batch.add(r, name);
        table.append(name, activity, status, updated, action);
      }
      if (!data.rows.length) table.empty('暂无匹配的人工跟进记录。');
      root.append(table.wrapper);
      const pager = el('nav');
      pager.setAttribute('aria-label', '跟进记录分页');
      root.append(pager);
      casePagination.render(pager, {
        key: JSON.stringify(caseFilters),
        page: casePage + 1,
        knownPages: caseCursors.length,
        hasNext: !!data.next,
        move: (target) => {
          if (target === casePage + 2) caseCursors[target - 1] = data.next;
          casePage = target - 1;
          return loadCases();
        },
      });
    } catch (e) {
      if (current === generation) error(e.message);
    } finally {
      if (current === generation) root.setAttribute('aria-busy', 'false');
    }
  }
  async function loadCaseDetail(id, cursor = null) {
    view = 'cases';
    syncView();
    history.replaceState(null, '', '#followup-case-' + id);
    const current = ++generation;
    controller?.abort();
    clear();
    root.setAttribute('aria-busy', 'true');
    try {
      const data = await caseRequest(
        '/' + id + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''),
      );
      if (current !== generation) return;
      const r = data.record;
      const closed = r.state === 'CLOSED';
      const brief = el('section', undefined, 'analytics-brief');
      brief.append(
        el(
          'span',
          '人工跟进：' + (closed ? '已结案' : '进行中'),
          'analytics-status ' + (closed ? 'graded' : 'started'),
        ),
        el(
          'p',
          `活动发布版本 ${r.activity_version} · 记录版本 ${r.revision}`,
          'analytics-metadata',
        ),
        el(
          'p',
          `创建人：${r.creator_name} · ${new Date(Number(r.created_at)).toLocaleString('zh-CN')}`,
        ),
      );
      const evidence = el('details');
      evidence.append(
        el('summary', '查看创建时的事实依据'),
        el(
          'p',
          (followLabels[r.evidence.reason] || r.evidence.reason) +
            ' · ' +
            new Date(Number(r.evidence.asOf)).toLocaleString('zh-CN'),
        ),
        el('p', '此快照不是当前学习完成或成绩证明。'),
      );
      brief.append(evidence);
      const edit = el(
          'button',
          r.state === 'CLOSED' ? '重新打开跟进' : '追加跟进或结案',
          'button analytics-primary',
        ),
        back = el('button', '返回跟进记录列表', 'button secondary');
      edit.onclick = () => editCase(null, r);
      back.onclick = () => {
        history.replaceState(null, '', '#cases');
        void loadCases();
      };
      const worklist = el('button', '返回待跟进名单', 'button secondary');
      worklist.type = 'button';
      worklist.onclick = () => {
        view = 'followups';
        syncView();
        history.replaceState(null, '', '#followups');
        void loadFollowups();
      };
      const links = el('div', undefined, 'analytics-action-group analytics-back-links');
      links.append(back, worklist);
      root.append(links, viewHeading(r.activity_title + ' · ' + r.student_name, edit));
      if (nestedContext) {
        const plan = el('a', '制定／查看补救计划', 'button secondary');
        plan.href = `/zhiban/teacher/courses/${course}/remediation?space=${tenant}&offering=${offering}#case-${r.id}`;
        links.append(plan);
      }
      root.append(brief, el('h3', '处理历史', 'analytics-section-title'));
      const timeline = el('ol', undefined, 'analytics-timeline');
      root.append(timeline);
      const reminders = el('section', undefined, 'card analytics-reminders');
      reminderCleanup = window.zhibanReminders?.mount(reminders, tenant, offering, r);
      const names = {
        CREATE_CASE: '创建跟进',
        ADD_NOTE: '追加跟进',
        CLOSE_CASE: '结案',
        REOPEN_CASE: '重新打开',
      };
      for (const event of data.rows) {
        const entry = el('li');
        entry.append(
          el('h4', names[event.action] + ' · ' + event.actor_name),
          el(
            'p',
            new Date(Number(event.created_at)).toLocaleString('zh-CN') +
              ' · 版本 ' +
              event.revision,
            'analytics-metadata',
          ),
          el('p', event.body, 'followup-note-body'),
        );
        timeline.append(entry);
      }
      if (data.next) {
        const next = el('button', '查看更早处理记录', 'button secondary');
        next.onclick = () => void loadCaseDetail(id, data.next);
        root.append(next);
      }
      if (cursor) {
        const latest = el('button', '回到最新处理记录', 'button secondary');
        latest.onclick = () => void loadCaseDetail(id);
        root.append(latest);
      }
      root.append(reminders);
    } catch (e) {
      if (current === generation) error(e.message);
    } finally {
      if (current === generation) root.setAttribute('aria-busy', 'false');
    }
  }
  let objectiveSelection = objectiveLink
    ? {
        chapter: objectiveLink[1],
        activity: objectiveLink[2],
        publication: objectiveLink[3],
        version: objectiveLink[4],
        ...(objectiveLink[5] ? { comparison: '1' } : {}),
      }
    : null;
  let objectiveCursors = [null];
  let objectivePage = 0;
  function objectiveButton(label, action) {
    const button = el('button', label, 'button secondary');
    button.type = 'button';
    button.onclick = action;
    return button;
  }
  function renderObjectiveReview(data) {
    const heading = viewHeading('学习目标复盘');
    root.replaceChildren(modeBar, heading);
    if (!data.selected) {
      const list = el('ol');
      list.append(
        el('li', '核对已发布章节中是否有学习目标。'),
        el('li', '核对目标是否关联已发布的正式作业或测验。'),
      );
      const box = el('section', undefined, 'analysis-check');
      box.append(el('h3', '暂无可复盘的活动'), list);
      if (nestedContext && window.zhibanCoursePage?.info?.can_manage_content) {
        const edit = el('a', '编辑章节', 'button secondary');
        edit.href = window.zhibanCoursePage.href() + '#edit-outline';
        box.append(edit);
      }
      root.append(box);
      return;
    }
    const selected = data.selected;
    const key = (target) => target.chapterId + ':' + target.activityId;
    const select = el('select');
    const label = el('label', '学习目标与活动');
    for (const target of data.targets) {
      const option = el('option', target.chapterTitle + ' · ' + target.title);
      option.value = key(target);
      select.append(option);
    }
    select.value = key(selected);
    const start = (target, review = false, comparison = false) => {
      objectivePage = 0;
      objectiveCursors = [null];
      objectiveSelection = {
        chapter: target.chapterId,
        activity: target.activityId,
        publication: data.publication,
        version: target.version,
        ...(review ? { review: '1' } : {}),
        ...(comparison ? { comparison: '1' } : {}),
      };
      void loadObjectiveReview();
    };
    select.onchange = () => start(data.targets.find((target) => key(target) === select.value));
    label.append(select);
    const tools = el('div', undefined, 'analytics-tools');
    const reviewLabel = el('label', '只看建议复核补讲的学员');
    const review = el('input');
    review.type = 'checkbox';
    review.checked = objectiveSelection?.review === '1';
    review.onchange = () => start(selected, review.checked);
    reviewLabel.prepend(review);
    reviewLabel.classList.add('objective-review-filter');
    tools.append(
      label,
      objectiveButton('刷新复盘', () => start(selected, review.checked, data.comparison)),
    );
    if (nestedContext && data.canManageContent) {
      const edit = el('a', '去章节编排补讲', 'button analytics-primary');
      edit.href =
        `/zhiban/teacher/courses/${course}?space=${tenant}&offering=${offering}` +
        `#reteach-${selected.chapterId}-${selected.activityId}-${data.publication}-${selected.version}`;
      const reuse = el('a', '复核与复用教学模板', 'button');
      reuse.href =
        '/zhiban/teacher/courses/' +
        course +
        '?space=' +
        tenant +
        '&offering=' +
        offering +
        '#reuse-outline';
      const actions = el('div', undefined, 'analytics-action-group');
      actions.append(edit, reuse);
      heading.append(actions);
    }
    if (data.reteaching) {
      tools.append(
        objectiveButton(data.comparison ? '返回学习目标复盘' : '对照补讲前后作品', () =>
          start(selected, false, !data.comparison),
        ),
      );
    }
    const report = el('section', undefined, 'analytics-report');
    const brief = el('div', undefined, 'analytics-brief');
    brief.append(
      el(
        'p',
        `目录 v${data.publication} · ${selected.title} v${selected.version} · ${new Date(data.asOf).toLocaleString('zh-CN')}`,
        'muted',
      ),
      el('h3', selected.objective),
    );
    if (selected.criteria) {
      const criteria = el('p');
      criteria.append(el('strong', '评价标准'), '　' + selected.criteria);
      brief.append(criteria);
    }
    report.append(brief);
    const c = data.counts;
    const metric = (caption, numerator, denominator) => {
      const card = el('article', undefined, 'analytics-metric');
      card.append(el('span', caption), el('strong', numerator + ' / ' + denominator));
      return card;
    };
    const stats = el('div', undefined, 'analytics-cards analytics-metric-strip');
    if (data.reteaching) {
      const { guidance, publication, startedAt } = data.reteaching;
      brief.append(
        el(
          'p',
          `补讲安排发布于目录 v${publication} · ${new Date(startedAt).toLocaleString('zh-CN')}`,
          'muted',
        ),
        el('p', guidance, 'followup-note-body'),
      );
    }
    if (data.comparison) {
      stats.append(
        metric('补讲前有提交 / 在班', c.baseline, c.enrolled),
        metric('补讲后有提交 / 在班', c.submitted, c.enrolled),
        metric('前后均有作品 / 在班', c.paired, c.enrolled),
        metric('发布得分率提高 / 前后均已评分', c.improved, c.ratedPairs),
      );
      report.append(
        stats,
        el(
          'p',
          '按同一学员、同一活动发布版本，取补讲发布前和之后各自最后一次正式提交。与发布时间同毫秒的记录不纳入前后对照。',
          'analytics-note',
        ),
      );
    } else {
      stats.append(
        metric('已首次提交 / 在班', c.submitted, c.enrolled),
        metric('最新提交有反馈 / 已提交', c.latestFeedback, c.submitted),
        metric('首次反馈后再提交 / 有再提交', c.afterFeedback, c.retried),
        metric('建议复核补讲 / 在班', c.needsReview, c.enrolled),
      );
      report.append(
        stats,
        el(
          'p',
          `待评分 ${c.submitted - c.graded} 人，尚无提交证据 ${c.enrolled - c.submitted} 人，首末发布得分率提高 ${c.improved} 人。`,
          'muted',
        ),
        el(
          'p',
          selected.thresholdBps === null
            ? '本版本没有已发布的分数达标线。补讲线索来自当前有效的补救评估。'
            : `本版本达标线为 ${selected.thresholdBps / 100}%。最新发布成绩低于达标线，或补救评估仍需继续时，列为建议复核。未提交和待评分单独计算。`,
          'analytics-note',
        ),
      );
      if (data.remediationAvailable)
        report.append(el('p', `本活动有 ${c.remediation} 位学员关联补救计划。`, 'muted'));
    }
    if (data.comparison)
      report.append(
        el(
          'p',
          `缺少前后配对 ${c.enrolled - c.paired} 人，已配对但缺双侧评分 ${c.paired - c.ratedPairs} 人。`,
          'muted',
        ),
      );
    const notes = report.querySelectorAll('.analytics-note');
    const details = el('details', undefined, 'analytics-method');
    details.append(
      el('summary', '查看复核依据与统计口径'),
      ...notes,
      el('p', '缺测不计零分。作品变化可能受练习或评分调整影响，不能据此推断因果。'),
    );
    report.append(details);
    root.append(tools, report);
    if (!data.comparison) root.append(reviewLabel);

    function submissionContent(submission, label) {
      const detail = el('details');
      const result = el('p', undefined, 'followup-note-body');
      result.setAttribute('aria-live', 'polite');
      detail.append(el('summary', '查看' + label + '正文'), result);
      let loading = false;
      let loaded = false;
      detail.ontoggle = async () => {
        if (!detail.open || loaded || loading) return;
        loading = true;
        result.textContent = '正在读取作品…';
        try {
          const query = new URLSearchParams({ submission: submission.id, limit: '10' });
          const response = await fetch(
            `/api/zhiban/assessment/${tenant}/offerings/${offering}/publications?${query}`,
            {
              headers: { 'x-zhiban-request': 'identity-v1' },
              cache: 'no-store',
              signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
            },
          );
          if (!response.ok) throw new Error('作品暂不可读取。');
          const data = await response.json();
          if (!detail.isConnected) return;
          if (data.mode !== 'TEACHER' || data.review?.id !== submission.id)
            throw new Error('作品暂不可读取。');
          result.textContent = data.review.answer;
          if (data.submissionAttachments && window.zhibanSubmissionFiles) {
            const files = el('section');
            files.setAttribute('aria-label', label + '附件');
            detail.append(files);
            void window.zhibanSubmissionFiles(tenant, offering, submission.id, files);
          }
          loaded = true;
        } catch {
          if (detail.isConnected) result.textContent = '作品暂不可读取，收起后可重试。';
        } finally {
          loading = false;
        }
      };
      return detail;
    }
    function quizSubmissionContent(submission, label) {
      const detail = el('details');
      const result = el('div', undefined, 'quiz-product');
      let stop;
      detail.append(el('summary', '查看' + label + '答卷'), result);
      detail.ontoggle = () => {
        if (!detail.isConnected) return;
        if (detail.open && !stop) {
          stop = window.zhibanQuiz.renderSubmissionPreview(tenant, offering, result, submission.id);
          answerPreviews.add(stop);
        } else if (!detail.open && stop) {
          stop();
          answerPreviews.delete(stop);
          stop = null;
        }
      };
      return detail;
    }
    const cellFor = (submission, label) => {
      const cell = el('td');
      if (!submission) {
        cell.textContent = '尚无提交';
        return cell;
      }
      cell.append(el('p', `尝试 ${submission.attempt} · 提交 v${submission.version}`));
      cell.append(el('small', new Date(submission.at).toLocaleString('zh-CN')));
      if (selected.activityType === 'TEXT_RESPONSE')
        cell.append(submissionContent(submission, label));
      else if (data.comparison && selected.activityType === 'QUIZ')
        cell.append(quizSubmissionContent(submission, label));
      if (!submission.grade) {
        cell.append(el('p', '成绩待发布'));
        return cell;
      }
      const grade = submission.grade;
      cell.append(
        el('p', `${grade.score / 100} / ${grade.maximum / 100} · 成绩 v${grade.version}`),
      );
      if (grade.feedback) {
        const detail = el('details');
        detail.append(
          el('summary', label + '的已发布反馈'),
          el('p', grade.feedback, 'followup-note-body'),
        );
        cell.append(detail);
      }
      return cell;
    };
    const firstLabel = data.comparison ? '补讲前作品' : '首次提交';
    const latestLabel = data.comparison ? '补讲后作品' : '最新提交';
    const columns = data.comparison
      ? ['学员', firstLabel, latestLabel, '作品对照']
      : ['学员', '首次提交与反馈', '最新提交与反馈', '再提交变化', '补救与复核线索'];
    const table = reportTable(columns, data.comparison ? '补讲前后作品' : '学员证据');
    for (const learner of data.students) {
      const latest =
        learner.latest?.id === learner.first?.id && learner.first
          ? el('td', '同首次提交')
          : cellFor(learner.latest, latestLabel);
      if (!data.comparison && learner.latest && selected.activityType === 'QUIZ') {
        const link = el('a', '查看最新答卷');
        const grades = nestedContext
          ? `/zhiban/teacher/courses/${course}/grades?space=${tenant}&offering=${offering}`
          : `/zhiban/grading?tenant=${tenant}&offering=${offering}`;
        link.href =
          grades +
          `#followup-grading-${selected.activityId}-${learner.member}-${learner.latest.id}`;
        latest.append(link);
      }
      const changes = el('td');
      if (data.comparison) {
        if (!learner.first || !learner.latest) changes.textContent = '前后作品待齐';
        else if (learner.scoreChange === null) changes.textContent = '前后成绩待齐';
        else
          changes.textContent = `发布得分率变化 ${learner.scoreChange > 0 ? '+' : ''}${learner.scoreChange} 个百分点`;
        table.append(
          el('td', learner.name || '姓名待核对'),
          cellFor(learner.first, firstLabel),
          latest,
          changes,
        );
        continue;
      }
      if (learner.first && learner.latest?.id !== learner.first.id) {
        changes.append(
          el('p', learner.feedbackBeforeRetry ? '首次反馈发布后有再提交' : '有再提交'),
        );
        changes.append(
          el(
            'p',
            learner.scoreChange === null
              ? '首末成绩待齐'
              : `发布得分率变化 ${learner.scoreChange > 0 ? '+' : ''}${learner.scoreChange} 个百分点`,
          ),
        );
      } else changes.textContent = '暂无再提交';
      const support = el('td');
      if (learner.belowThreshold) support.append(el('p', '最新成绩低于达标线'));
      if (learner.remediation) {
        const plan = learner.remediation;
        const outcome =
          { ACHIEVED: '教师评估已达成', NEEDS_MORE: '教师评估仍需继续' }[plan.outcome] ||
          '待教师评估';
        support.append(el('p', outcome));
        if (plan.reviewedAt)
          support.append(el('small', new Date(plan.reviewedAt).toLocaleString('zh-CN')));
        if (nestedContext) {
          const link = el('a', '查看原补救记录');
          link.href = `/zhiban/teacher/courses/${course}/remediation?space=${tenant}&offering=${offering}#plan-${plan.id}`;
          support.append(link);
        }
      }
      if (learner.needsReview)
        support.append(el('p', '建议复核是否补讲', 'analytics-status waiting'));
      if (!support.childElementCount)
        support.textContent = data.remediationAvailable ? '暂无复核线索' : '补救记录不可用';
      table.append(
        el('td', learner.name || '姓名待核对'),
        cellFor(learner.first, firstLabel),
        latest,
        changes,
        support,
      );
    }
    if (data.students.length) root.append(table.wrapper);
    else
      root.append(
        el(
          'p',
          review.checked ? '暂无符合复核条件的学员。' : '当前没有可显示的在班学员。',
          'empty-state',
        ),
      );
    if (objectivePage || data.next) {
      const pager = el('nav', undefined, 'course-pagination');
      pager.setAttribute('aria-label', '学员证据分页');
      const move = (page) => {
        objectiveSelection = {
          chapter: selected.chapterId,
          activity: selected.activityId,
          publication: data.publication,
          version: selected.version,
          ...(review.checked ? { review: '1' } : {}),
          ...(data.comparison ? { comparison: '1' } : {}),
        };
        objectivePage = page;
        void loadObjectiveReview();
      };
      const prev = objectiveButton('上一页', () => move(objectivePage - 1));
      const next = objectiveButton('下一页', () => {
        objectiveCursors[objectivePage + 1] = data.next;
        move(objectivePage + 1);
      });
      prev.disabled = objectivePage === 0;
      next.disabled = !data.next;
      pager.append(prev, el('span', `第 ${objectivePage + 1} 页`), next);
      root.append(pager);
    }
    root.append(workload());
  }
  async function loadObjectiveReview() {
    const current = ++generation;
    controller?.abort();
    const requestController = (controller = new AbortController());
    clear();
    root.setAttribute('aria-busy', 'true');
    root.append(el('p', '正在读取学习目标证据…', 'muted'));
    const timer = setTimeout(() => requestController.abort(), 10000);
    try {
      const query = new URLSearchParams(objectiveSelection ?? {});
      if (objectiveCursors[objectivePage]) query.set('after', objectiveCursors[objectivePage]);
      const r = await fetch(
        `/api/zhiban/analytics/${tenant}/offerings/${offering}/objective-review?${query}`,
        {
          headers: { 'x-zhiban-request': 'identity-v1' },
          cache: 'no-store',
          signal: requestController.signal,
        },
      );
      if (current !== generation) return;
      if (r.status === 409) {
        error('目录或活动版本已变更，请读取当前发布版。');
        root.append(
          objectiveButton('读取当前发布版', () => {
            objectiveSelection = null;
            objectivePage = 0;
            objectiveCursors = [null];
            void loadObjectiveReview();
          }),
        );
        return;
      }
      if (!r.ok) {
        error(
          r.status === 401 || r.status === 403
            ? '登录或任教权限已变化，请从教师工作台重新进入。'
            : '学习目标证据暂不可用，请稍后再试。',
        );
        return;
      }
      const data = await r.json();
      if (current === generation) renderObjectiveReview(data);
    } catch {
      if (current === generation) error('学习目标证据读取失败，请检查连接。');
    } finally {
      clearTimeout(timer);
      if (current === generation) root.setAttribute('aria-busy', 'false');
    }
  }
  // The board receives only current teaching events and explicit help requests.
  // Student ratings and research participation are never part of this response.
  async function loadDecisions() {
    const current = ++generation;
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    clear();
    root.setAttribute('aria-busy', 'true');
    const board = el('div', undefined, 'zb-decisions');
    root.append(board);
    const workspace = window.zhibanWorkspace;
    const { impactLabels, strategies, difficulties, supportStates } = workspace.supportLabels;
    const makeButton = (text, fn) => {
      const b = el('button', text);
      b.type = 'button';
      b.onclick = fn;
      return b;
    };
    const title = el('header'),
      intro = el('div');
    const reload = makeButton('刷新证据', read);
    intro.append(el('h2', '学习韧性与支持'));
    title.append(intro, reload);
    const notice = el('p'),
      content = el('div');
    notice.setAttribute('role', 'status');
    board.append(title, notice, content);
    const columns = ['1 天', '2 天', '3–4 天', '5–7 天', '8 天以上'];
    const bands = ['待核实', '常规回应', '提供支架', '重点跟进', '优先联系'];
    const labels = {
      SEND: '发起求助',
      MORE: '仍需支持',
      REPLY: '教师回应',
      ADOPTED: '采用建议',
      RESOLVED: '本人反馈解决',
      REVIEW: '教师复核',
      CLOSE: '结案',
      SUBMIT: '首次提交',
      RETRY: '再次提交',
      ENTER: '进入课堂任务',
    };
    let data,
      offset = 0,
      page = 0,
      weekly = true,
      cell = '',
      drawer;
    const searchBox = el('input');
    searchBox.type = 'search';
    searchBox.placeholder = '搜索学生姓名';
    searchBox.setAttribute('aria-label', '搜索学生姓名');
    const controls = el('div', undefined, 'decision-tools');
    const select = (label, options) => {
      const input = el('select');
      input.setAttribute('aria-label', label);
      for (const [key, text] of Object.entries(options)) input.add(new Option(text, key));
      input.onchange = () => {
        cell = '';
        page = 0;
        paint();
      };
      return input;
    };
    const status = select('处理状态', {
      '': '全部状态',
      OPEN: '待回应与再次求助',
      ...supportStates,
    });
    const category = select('困难类型', { '': '全部困难类型', ...difficulties });
    searchBox.oninput = () => {
      page = 0;
      paint();
    };
    controls.append(
      searchBox,
      status,
      category,
      makeButton('重置', () => {
        searchBox.value = status.value = category.value = cell = '';
        page = offset = 0;
        paint();
      }),
    );
    board.insertBefore(controls, content);
    async function read() {
      if (signal.aborted) return;
      data = null;
      notice.textContent = '正在核对任教与在班关系…';
      content.replaceChildren();
      reload.disabled = true;
      try {
        const value = await workspace.decisions(tenant, offering, signal);
        if (current !== generation || signal.aborted) return;
        data = value;
        notice.textContent =
          '截至 ' +
          data.today +
          ' · 北京时间近 30 天 · 在班 ' +
          data.learners.length +
          ' 人 · 仅教学记录，不含私人自评与科研';
        paint();
      } catch (error) {
        if (!signal.aborted) {
          notice.textContent =
            error.status === 403
              ? '当前没有本班任教权限。'
              : error.status === 401
                ? '登录已失效，请重新登录。'
                : '暂时无法读取，请刷新重试。';
          drawer?.close();
        }
      } finally {
        reload.disabled = false;
        if (current === generation) root.setAttribute('aria-busy', 'false');
      }
    }
    function show(person, period) {
      const d = el('dialog', undefined, 'zb-decision-drawer');
      drawer = d;
      const close = () => d.close();
      const h = el('header');
      h.append(el('strong', person.name + ' · 恢复轨迹'), makeButton('关闭', close));
      d.setAttribute('aria-label', '个人恢复轨迹');
      d.append(h);
      signal.addEventListener('abort', close, { once: true });
      d.onclose = () => {
        signal.removeEventListener('abort', close);
        d.remove();
      };
      const days = Object.entries(person.days).sort(([a], [b]) => b.localeCompare(a));
      d.append(el('h3', period ? '所选时段' : '近 30 天教学事件'));
      const list = days.filter(([date]) => !period || period.includes(date));
      if (!list.length) d.append(el('p', '没有教学事件记录。'));
      for (const [date, row] of list)
        d.append(
          el(
            'p',
            date +
              '　' +
              Object.entries(row)
                .map(([k, n]) => labels[k] + ' ' + n)
                .join(' · '),
          ),
        );
      d.append(
        el('h3', '本班支持记录'),
        el('small', '包含全部在办事项和近 30 天结案。提交或结案不代表困难已解决。'),
      );
      if (!person.cases.length) d.append(el('p', '没有可查看的求助。'));
      for (const q of person.cases) {
        const section = el('section');
        section.append(
          el('strong', q.title + ' · v' + q.version),
          el(
            'p',
            [
              supportStates[q.state],
              difficulties[q.category],
              q.reports + ' 个求助日',
              impactLabels[q.impact - 1] || '影响未说明',
              q.priority ? bands[q.priority.level] : null,
            ]
              .filter(Boolean)
              .join(' · '),
          ),
          makeButton(q.state === 'CLOSED' ? '查看结案依据' : '核对与跟进', () => {
            close();
            workspace.activitySupport(tenant, q, read);
          }),
        );
        d.append(section);
      }
      document.body.append(d);
      d.showModal();
    }
    const narrow = matchMedia('(max-width:650px)');
    narrow.addEventListener('change', paint, { signal });
    function paint() {
      if (!data || signal.aborted) return;
      const filtered = data.learners
        .map((p, i) => {
          const cases = p.cases.filter(
            (q) =>
              (!category.value || q.category === category.value) &&
              (!status.value ||
                (status.value === 'OPEN'
                  ? ['PENDING', 'MORE'].includes(q.state)
                  : q.state === status.value)),
          );
          const primary = cases
            .filter((q) => q.priority)
            .sort(
              (a, b) =>
                b.priority.level - a.priority.level ||
                b.priority.row - a.priority.row ||
                b.reports - a.reports,
            )[0];
          const point = primary?.priority;
          const unknown = cases.some((q) => ['PENDING', 'MORE'].includes(q.state) && !q.priority);
          return {
            ...p,
            name: p.name || '未登记姓名 · ' + (i + 1),
            matches: cases,
            unknown,
            point,
            bucket: point ? point.row + '-' + point.column : unknown ? 'unknown' : '',
          };
        })
        .filter(
          (p) =>
            p.name.includes(searchBox.value.trim()) &&
            ((!status.value && !category.value) || p.matches.length),
        )
        .sort(
          (a, b) =>
            (b.point?.level ?? 0) - (a.point?.level ?? 0) || Number(b.unknown) - Number(a.unknown),
        );
      content.replaceChildren();
      const top = el('div', undefined, 'decision-grid'),
        matrix = el('div'),
        guide = el('aside');
      const assigned = filtered.filter((p) => p.point).length;
      matrix.append(
        el('h3', '支持优先级矩阵　' + assigned + ' 人'),
        el('small', '任务影响 × 同一事项求助天数 · 点人数筛选学生'),
      );
      const t = el('table');
      t.setAttribute('aria-label', '任务影响与求助天数');
      for (let y = 4; y >= 0; y--) {
        const row = el('tr'),
          caption = el('th', impactLabels[y]);
        caption.scope = 'row';
        row.append(caption);
        for (let x = 0; x < 5; x++) {
          const key = y + '-' + x,
            count = filtered.filter((p) => p.bucket === key).length;
          const level = data.bands[y][x],
            td = el('td');
          const b = makeButton(String(count), () => {
            cell = cell === key ? '' : key;
            page = 0;
            paint();
          });
          b.dataset.band = level;
          b.setAttribute(
            'aria-label',
            [impactLabels[y], columns[x], bands[level], count + ' 人'].join(' · '),
          );
          b.setAttribute('aria-pressed', String(cell === key));
          b.disabled = !count && cell !== key;
          td.append(b);
          row.append(td);
        }
        t.append(row);
      }
      const axis = el('tr');
      axis.append(el('th', '求助天数'), ...columns.map((n) => el('th', n)));
      t.append(axis);
      matrix.append(t);
      guide.append(el('h3', '如何跟进'));
      ['按常规答疑', '给示例或拆解步骤', '核对上次建议与进展', '先核实阻碍，再联系学生'].forEach(
        (tip, i) => {
          const line = el('p'),
            label = el('b', bands[i + 1]);
          label.dataset.band = i + 1;
          line.append(label, tip);
          guide.append(line);
        },
      );
      guide.append(
        el('small', '仅列待回应或再次求助，每人取最高优先项。颜色表示跟进顺序，不代表风险评分。'),
      );
      const pending = filtered.filter((p) => p.unknown).length;
      guide.append(
        makeButton('待核实 · ' + pending + ' 人', () => {
          cell = cell === 'unknown' ? '' : 'unknown';
          page = 0;
          paint();
        }),
      );
      const jump = (node) => {
        node.tabIndex = -1;
        node.focus({ preventScroll: true });
        node.scrollIntoView({ block: 'start' });
      };
      const links = el('div', undefined, 'decision-links');
      const reviewHeading = el('h3', '指导前后复核');
      links.append(
        makeButton('看班级动态', () => jump(caption)),
        makeButton('查看复核', () => jump(reviewHeading)),
      );
      matrix.insertBefore(links, matrix.firstChild);
      top.append(matrix, guide);
      content.append(top);
      const people = filtered.filter(
        (p) => !cell || (cell === 'unknown' ? p.unknown : p.bucket === cell),
      );
      const caption = el('header'),
        navn = el('div', undefined, 'decision-tools');
      const span = weekly ? 7 : 1,
        size = narrow.matches ? 4 : weekly ? 5 : 7;
      const day = (i) => new Date(Date.parse(data.today) - 86400000 * i).toISOString().slice(0, 10);
      const periods = Array.from(
        { length: Math.min(size, Math.ceil((30 - offset) / span)) },
        (_, j) =>
          Array.from({ length: Math.min(span, 30 - offset - j * span) }, (_, k) =>
            day(offset + j * span + k),
          ),
      ).reverse();
      const prev = makeButton('更早', () => {
          offset += size * span;
          paint();
        }),
        next = makeButton('更近', () => {
          offset = Math.max(0, offset - size * span);
          paint();
        });
      prev.disabled = offset + size * span >= 30;
      next.disabled = !offset;
      const switcher = makeButton(weekly ? '按日查看' : '按周查看', () => {
        weekly = !weekly;
        offset = 0;
        paint();
      });
      navn.append(switcher, prev, next);
      navn.append(makeButton('返回矩阵', () => jump(top)));
      caption.append(el('h3', '班级动态热力图 · ' + people.length + ' 人'), navn);
      content.append(caption);
      if (cell) {
        const [y, x] = cell.split('-').map(Number);
        content.append(
          makeButton(
            (cell === 'unknown'
              ? '待核实'
              : impactLabels[y] + ' · ' + columns[x] + ' · ' + bands[data.bands[y][x]]) +
              '　取消筛选',
            () => {
              cell = '';
              page = 0;
              paint();
            },
          ),
        );
      }
      content.append(
        el(
          'small',
          '每格显示最近动作与事件总数。暖色为求助，青色为学习，蓝色为教师回应与复核。— 表示无记录。',
        ),
      );
      const grid = el('table', undefined, 'decision-series'),
        header = el('tr');
      grid.setAttribute('aria-label', '学生分时段教学事件');
      header.append(
        el('th', '学生'),
        ...periods.map((d) =>
          el('th', d.at(-1).slice(5) + (d.length > 1 ? ' ～ ' + d[0].slice(5) : '')),
        ),
      );
      grid.append(header);
      const pages = Math.max(1, Math.ceil(people.length / 10));
      page = Math.min(page, pages - 1);
      for (const p of people.slice(page * 10, page * 10 + 10)) {
        const tr = el('tr'),
          th = el('th'),
          who = makeButton(p.name, () => show(p));
        th.append(who);
        if (p.point || p.unknown) th.append(el('small', p.point ? bands[p.point.level] : '待核实'));
        tr.append(th);
        for (const dates of periods) {
          const n = dates.reduce(
            (a, k) => a + Object.values(p.days[k] || {}).reduce((x, y) => x + y, 0),
            0,
          );
          const td = el('td');
          if (n) {
            const last = p.latest[dates.find((d) => p.latest[d])];
            const b = makeButton(labels[last], () => show(p, dates));
            b.append(el('small', '共 ' + n + ' 条'));
            b.dataset.event = ['SEND', 'MORE'].includes(last)
              ? 'help'
              : ['REPLY', 'REVIEW', 'CLOSE'].includes(last)
                ? 'review'
                : 'learn';
            b.setAttribute(
              'aria-label',
              p.name +
                ' · ' +
                dates.at(-1) +
                ' 至 ' +
                dates[0] +
                ' · 最近动作 ' +
                labels[last] +
                ' · 共 ' +
                n +
                ' 条事件',
            );
            td.append(b);
          } else td.textContent = '—';
          tr.append(td);
        }
        grid.append(tr);
      }
      if (people.length) content.append(grid);
      else content.append(el('p', '没有匹配的学生。'));
      if (pages > 1) {
        const pager = el('div', undefined, 'decision-tools');
        const back = makeButton('上一页', () => {
            page--;
            paint();
          }),
          more = makeButton('下一页', () => {
            page++;
            paint();
          });
        back.disabled = !page;
        more.disabled = page + 1 >= pages;
        pager.append(back, el('span', page + 1 + ' / ' + pages), more);
        content.append(pager);
      }
      content.append(
        reviewHeading,
        el('small', '近 30 天每项求助按最后一次指导统计。各项结果可重叠，不作因果判断。'),
      );
      const groups = new Map();
      for (const q of people.flatMap((p) => p.matches)) {
        const r = q.comparison;
        if (!r) continue;
        const key = strategies[r.strategy] + ' v' + r.strategy_version;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(r);
      }
      if (!groups.size) content.append(el('p', '暂无符合条件的教师指导。'));
      for (const [label, list] of groups) {
        const count = (k) => list.filter((r) => r[k]).length;
        const line = el('div', undefined, 'decision-outcome');
        line.append(el('strong', label + ' · ' + list.length + ' 项'));
        for (const [key, value] of [
          ['采用', count('adopted')],
          ['新提交', count('submitted')],
          ['自报解决', list.filter((r) => r.resolved && !r.more).length],
          ['仍需支持', count('more')],
          ['已复核', count('reviewed')],
        ]) {
          const badge = el('span', key + ' ' + value);
          badge.dataset.ratio = String(Math.ceil((value * 4) / list.length));
          if (key === '仍需支持' && value) badge.dataset.band = 3;
          line.append(badge);
        }
        content.append(line);
      }
    }
    await read();
  }
  async function load(selection) {
    if (view === 'resilience') return loadDecisions();
    if (view === 'cases') return loadCases();
    if (view === 'followups') return loadFollowups();
    if (view === 'objectives') return loadObjectiveReview();
    const current = ++generation;
    controller?.abort();
    controller = new AbortController();
    clear();
    root.setAttribute('aria-busy', 'true');
    root.append(el('p', '正在读取教学班统计…', 'muted'));
    const requestController = controller;
    const timer = setTimeout(() => requestController.abort(), 10000);
    try {
      const q = selection
        ? '?' +
          new URLSearchParams({ activityId: selection.id, version: String(selection.version) })
        : '';
      const r = await fetch(
        '/api/zhiban/analytics/' +
          encodeURIComponent(tenant) +
          '/offerings/' +
          encodeURIComponent(offering) +
          q,
        {
          headers: { 'x-zhiban-request': 'identity-v1' },
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
        },
      );
      if (current !== generation) return;
      if (!r.ok) {
        error(
          r.status === 401
            ? '登录已失效，请返回工作台重新登录。'
            : r.status === 403
              ? '当前身份没有该教学班的任教权限。'
              : r.status === 409
                ? '活动发布版本已变更，请重新打开统计页面。'
                : '统计暂不可用，请稍后重新打开页面。',
        );
        return;
      }
      const result = await r.json();
      if (current !== generation) return;
      state = result;
      render();
    } catch {
      if (current === generation) error('统计读取失败，请检查连接并重新打开页面。');
    } finally {
      clearTimeout(timer);
      if (current === generation) root.setAttribute('aria-busy', 'false');
    }
  }
  const channel =
    typeof BroadcastChannel === 'function' ? new BroadcastChannel('zhiban-session') : null;
  if (channel)
    channel.onmessage = () => {
      generation++;
      controller?.abort();
      root.setAttribute('aria-busy', 'false');
      if (caseDialog) {
        setNoteDirty(false);
        caseDialog.close();
        caseDialog.remove();
        caseDialog = null;
      }
      error('登录状态已变化，请返回工作台。');
    };
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) void load(null);
  });
  window.addEventListener('pagehide', () => {
    generation++;
    controller?.abort();
    clear();
    channel?.close();
  });
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const course = params.get('course');
  const simpleContext = [...params.keys()].sort().join(',') === 'offering,tenant';
  const nestedContext =
    [...params.keys()].sort().join(',') === 'course,offering,role,tenant' &&
    params.get('role') === 'teacher' &&
    uuid.test(course);
  const validContext = simpleContext || nestedContext;
  const courseReturn = nestedContext
    ? `/zhiban/teacher/courses/${course}/analytics?space=${tenant}&offering=${offering}`
    : '/zhiban?space=' + encodeURIComponent(tenant || '');
  if (nestedContext && !window.zhibanCoursePage?.embedded) {
    const back = document.querySelector('.topbar .brand');
    back.href = courseReturn;
    back.textContent = '← 返回课程工作区';
  }
  if (!tenant || !offering || !uuid.test(tenant) || !uuid.test(offering) || !validContext) {
    error('教学班地址无效，请从工作台进入教师统计。');
    root.setAttribute('aria-busy', 'false');
  } else {
    const initialCase = /^#followup-case-([0-9a-f-]{36})$/.exec(location.hash)?.[1];
    if (initialCase) void loadCaseDetail(initialCase);
    else void load(null);
  }
})();

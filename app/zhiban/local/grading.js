/* Teacher-only bounded review queue. A queue row never supplies authorization. */
(async () => {
  if (window.zhibanCoursePage && !(await window.zhibanCoursePage.ready)) return;
  const root = document.getElementById('grading-list'),
    message = document.getElementById('grading-message'),
    editor = document.getElementById('grading-editor');
  const paginationUI = window.zhibanPagination.create();
  const params = new URLSearchParams(window.zhibanCoursePage?.query ?? location.search),
    tenant = params.get('tenant'),
    offering = params.get('offering');
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const course = params.get('course'),
    role = params.get('role');
  const fromCourse =
    course !== null &&
    role === 'teacher' &&
    uuid.test(course) &&
    params.getAll('course').length === 1 &&
    params.getAll('role').length === 1;
  const noCourse = course === null && role === null;
  // Fixed UUID-only navigation hints; the queue still checks current teacher access.
  const classroom = /^#classroom-grading-([0-9a-f-]{36})-([0-9a-f-]{36})$/.exec(location.hash);
  const followup = /^#followup-grading-([0-9a-f-]{36})-([0-9a-f-]{36})(?:-([0-9a-f-]{36}))?$/.exec(
    location.hash,
  );
  const hubSubmission = location.hash.startsWith('#hub-review-')
    ? location.hash
        .slice('#hub-review-'.length)
        .replace(/-(reviews|home|support|results|auto)$/, '')
    : null;
  let followupSubmission = followup?.[3] ?? hubSubmission ?? undefined;
  const invalidFollowup =
    location.hash.startsWith('#followup-grading') &&
    (!followup ||
      !followup
        .slice(1)
        .filter(Boolean)
        .every((id) => uuid.test(id)));
  const invalidClassroom =
    location.hash.startsWith('#classroom-grading') &&
    (!classroom || !fromCourse || !classroom.slice(1).every((id) => uuid.test(id)));
  if (
    (hubSubmission !== null && (!fromCourse || !uuid.test(hubSubmission))) ||
    invalidClassroom ||
    invalidFollowup ||
    !uuid.test(tenant || '') ||
    !uuid.test(offering || '') ||
    [...params.keys()].some(
      (k) => !['tenant', 'offering', ...(fromCourse ? ['course', 'role'] : [])].includes(k),
    ) ||
    (!fromCourse && !noCourse) ||
    params.getAll('tenant').length !== 1 ||
    params.getAll('offering').length !== 1
  ) {
    message.textContent = '评分地址无效，请从教师工作台进入。';
    return;
  }
  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const button = (text, fn) => {
    const b = el('button', text);
    b.type = 'button';
    b.onclick = () => void fn();
    return b;
  };
  let activityType = 'ALL';
  let queryExpanded = false;
  let q = '',
    state = classroom || followupSubmission ? 'ALL' : 'TODO',
    activity = followup?.[1] ?? classroom?.[1] ?? null,
    activityName = followup?.[1] ?? classroom?.[1] ?? '',
    limit = '20',
    cursors = [null],
    page = 0,
    epoch = 0,
    closed = false,
    loading = false,
    selected = null,
    gradeCleanup = null,
    pickerCleanup = () => {};
  let bookCleanup = null,
    bookMode =
      !!window.zhibanGradebook &&
      !classroom &&
      !followup &&
      ['#book', '#gradebook-entry'].includes(location.hash);
  const modeBar = el('nav');
  modeBar.setAttribute('aria-label', '成绩视图');
  modeBar.className = 'course-subpage-tabs grades-tabs';
  const total = document.getElementById('final-grades');
  function setLoading(pending, text) {
    loading = pending;
    root.setAttribute('aria-busy', String(pending));
    modeBar.querySelectorAll('button').forEach((button) => (button.disabled = pending));
    if (pending) message.textContent = text;
    else if (message.textContent === text) message.textContent = '';
  }
  function setView(view) {
    root.hidden = view === 'total';
    editor.hidden = true;
    if (total) total.hidden = view !== 'total';
    for (const button of modeBar.querySelectorAll('button')) {
      button.removeAttribute('aria-current');
      if (
        button.textContent === { book: '课程成绩簿', queue: '待评分列表', total: '课程总评' }[view]
      )
        button.setAttribute('aria-current', 'page');
    }
  }
  if (['#hub-queue', '#hub-queue-support'].includes(location.hash) || hubSubmission) {
    const hubBack = el('a', '返回跨班待办', 'button secondary');
    const origin = new URLSearchParams({ space: tenant });
    if (hubSubmission && location.hash.endsWith('-reviews')) origin.set('view', 'reviews');
    if (location.hash.endsWith('-support')) origin.set('view', 'support');
    const direct = /-(support|home)$/.test(location.hash);
    hubBack.href = '/zhiban?' + origin + (direct ? '' : '#hub-work');
    if (direct) hubBack.textContent = origin.has('view') ? '返回学生求助' : '返回教学工作台';
    if (location.hash.endsWith('-results')) {
      hubBack.href = '/zhiban/course-results?' + new URLSearchParams({ tenant, offering });
      hubBack.textContent = '返回课堂结果';
    }
    if (location.hash.endsWith('-auto')) {
      hubBack.href = window.zhibanCoursePage.href('auto-grading') + '#jobs';
      hubBack.textContent = '返回 AI 评分管理';
    }
    root.before(hubBack);
  }
  root.before(modeBar);
  async function showBook() {
    if (loading || closed) return;
    bookMode = true;
    setView('book');
    if (!followup && !classroom && location.hash !== '#gradebook-entry')
      history.replaceState(null, '', '#book');
    closeEditor();
    pickerCleanup();
    await reloadBook();
  }
  async function reloadBook() {
    const loadingText = '正在读取课程成绩簿…';
    setLoading(true, loadingText);
    try {
      if (bookCleanup) await bookCleanup.refresh();
      else bookCleanup = await window.zhibanGradebook.render(root, tenant, offering, review);
      if (closed) bookCleanup?.();
    } finally {
      setLoading(false, loadingText);
    }
  }
  modeBar.append(
    ...(window.zhibanGradebook ? [button('课程成绩簿', showBook)] : []),
    button('待评分列表', () => {
      if (loading || closed) return;
      bookMode = false;
      setView('queue');
      if (!followup && !classroom) history.replaceState(null, '', '#queue');
      bookCleanup?.();
      bookCleanup = null;
      closeEditor();
      return load();
    }),
  );
  if (total)
    modeBar.append(
      button('课程总评', () => {
        if (loading || closed) return;
        closeEditor();
        setView('total');
      }),
    );
  setView(bookMode ? 'book' : 'queue');
  const controllers = new Set();
  async function request(domain, kind, filters) {
    const c = new AbortController();
    controllers.add(c);
    const timer = setTimeout(() => c.abort(), 10000);
    try {
      const search = new URLSearchParams(
        Object.entries(filters).filter(([, v]) => v !== null && v !== undefined),
      );
      const r = await (window.zhibanMemberPresentation?.read || fetch)(
        `/api/zhiban/${domain}/${tenant}/offerings/${offering}/${kind}?${search}`,
        {
          headers: { 'x-zhiban-request': 'identity-v1' },
          credentials: 'same-origin',
          cache: 'no-store',
          signal: c.signal,
        },
      );
      const data = await r.json();
      if (!r.ok)
        throw new Error(
          {
            FORBIDDEN: '当前任教或教师授权已失效。',
            UNAUTHENTICATED: '登录已失效，请返回工作台。',
            INVALID_INPUT: '筛选或游标无效，请重新查询。',
          }[data.error?.code] || '评分名单暂时不可用，请重试。',
        );
      return data;
    } finally {
      clearTimeout(timer);
      controllers.delete(c);
    }
  }
  let reviewEntry = null;
  let confirmedReturn = false;
  let returnFocus = null;
  let listScroll = 0;
  function closeEditor() {
    selected = null;
    gradeCleanup?.();
    gradeCleanup = null;
    editor.replaceChildren();
    editor.hidden = true;
    document.body.classList.remove('grading-detail-open');
    modeBar.hidden = false;
    root.hidden = total ? !total.hidden : false;
  }
  function returnToList() {
    closeEditor();
    if (closed) return;
    const target = returnFocus?.isConnected
      ? returnFocus
      : root.querySelector('button:not(:disabled),input');
    target?.focus({ preventScroll: true });
    window.scrollTo(0, listScroll);
  }
  window.addEventListener('popstate', (event) => {
    if (closed || !reviewEntry) return;
    if (event.state?.gradingReview === reviewEntry.row.id) {
      if (!selected) void review(reviewEntry.row, false);
    } else if (selected) {
      if (!confirmedReturn && gradeCleanup?.canLeave && !gradeCleanup.canLeave()) history.forward();
      else returnToList();
      confirmedReturn = false;
    }
  });
  async function review(row, push = true) {
    closeEditor();
    selected = row.id;
    if (push) {
      reviewEntry = { row };
      returnFocus = document.activeElement;
      listScroll = window.scrollY;
      history.pushState({ ...history.state, gradingReview: row.id }, '');
    }
    root.hidden = true;
    modeBar.hidden = true;
    editor.hidden = false;
    document.body.classList.add('grading-detail-open');
    const slot = el('section');
    const heading = el('div', undefined, 'grades-heading');
    const back = button(bookMode ? '返回成绩簿' : '返回待评分列表', () => {
      if (gradeCleanup?.busy()) return;
      if (history.state?.gradingReview === row.id && reviewEntry) {
        confirmedReturn = true;
        history.back();
      } else returnToList();
    });
    back.className = 'grade-review-back';
    // The course shell already prompts for unsaved changes on buttons outside the form.
    const title = el('h2', row.activity_title);
    title.tabIndex = -1;
    heading.append(
      ...(hubSubmission && /-(auto|results)$/.test(location.hash) ? [] : [back]),
      title,
      el(
        'p',
        row.student_name +
          (row.submission_version ? ' · 第 ' + row.submission_version + ' 次提交' : ''),
        'muted',
      ),
    );
    if (row.activity_version && row.attempt_no) {
      const versions = el('details', undefined, 'grade-versions');
      versions.append(
        el('summary', '提交详情'),
        el(
          'small',
          `尝试 ${row.attempt_no} · 活动版本 ${row.activity_version} · 提交版本 ${row.submission_version}`,
        ),
      );
      heading.append(versions);
    }
    if (followup || classroom) {
      const contextBack = root.querySelector('a[data-grading-origin]');
      if (contextBack) heading.prepend(contextBack.cloneNode(true));
    }
    heading.className = 'grade-review-heading';
    editor.append(heading, slot);
    title.focus();
    const destroy = await window.zhibanAssessment.render(
      tenant,
      { id: offering },
      slot,
      (id) => (id === row.membership_id ? row.student_name : id),
      { paged: true, review: true, submissions: [{ id: row.id }], activities: [], attempts: [] },
      () => (bookMode ? reloadBook() : load()),
    );
    if (closed || selected !== row.id || !slot.isConnected) destroy?.();
    else gradeCleanup = destroy;
  }
  function reset() {
    cursors = [null];
    page = 0;
  }
  function picker(parent) {
    const details = el('details');
    details.append(el('summary', '按活动筛选'));
    const panel = el('section');
    details.append(panel);
    parent.append(details);
    let dead = false,
      index = 0,
      history = [null],
      query = '',
      busy = false,
      version = 0,
      initialized = false;
    pickerCleanup = () => {
      dead = true;
      version++;
    };
    async function read() {
      if (dead || closed || busy) return;
      busy = true;
      const generation = ++version;
      panel.querySelectorAll('input,button').forEach((n) => (n.disabled = true));
      try {
        const data = await request('learning', 'activities', {
          q: query,
          limit: '10',
          cursor: history[index],
        });
        if (dead || closed || version !== generation || !panel.isConnected) return;
        panel.replaceChildren();
        const form = el('form', undefined, 'course-filters'),
          label = el('label', '搜索筛选活动'),
          input = el('input');
        input.maxLength = 120;
        input.value = query;
        label.append(input);
        const submit = el('button', '查询筛选活动');
        submit.type = 'submit';
        form.append(label, submit);
        form.onsubmit = (e) => {
          e.preventDefault();
          if (busy) return;
          query = input.value.trim();
          history = [null];
          index = 0;
          void read();
        };
        panel.append(form);
        for (const a of data.rows)
          panel.append(
            button('选择活动 ' + a.title, () => {
              if (loading) return;
              activity = a.id;
              activityName = a.title;
              reset();
              closeEditor();
              return load();
            }),
          );
        if (!data.rows.length) panel.append(el('p', '暂无匹配活动。'));
        const prev = button('上一页活动选项', () => {
            if (!busy && index > 0) {
              index--;
              return read();
            }
          }),
          next = button('下一页活动选项', () => {
            if (!busy && data.nextCursor) {
              history[++index] = data.nextCursor;
              return read();
            }
          });
        prev.disabled = index === 0;
        next.disabled = !data.nextCursor;
        panel.append(el('p', `活动选项第 ${index + 1} 页`), prev, next);
      } catch (e) {
        if (!dead && !closed)
          panel.replaceChildren(el('p', e.message), button('重试活动选项', read));
      } finally {
        busy = false;
      }
    }
    details.addEventListener('toggle', () => {
      if (details.open && !initialized) {
        initialized = true;
        void read();
      }
    });
  }
  async function load() {
    if (closed || loading) return;
    const loadingText = '正在读取待评分列表…';
    setLoading(true, loadingText);
    const generation = ++epoch;
    root.querySelectorAll('input,select,button').forEach((n) => (n.disabled = true));
    try {
      const data = await request('assessment', 'queue', {
        q,
        state,
        activityType,
        activity,
        ...(followup ? { member: followup[2] } : {}),
        id: followupSubmission,
        limit,
        cursor: cursors[page],
      });
      if (closed || generation !== epoch) return;
      if (activity && data.rows.length) activityName = data.rows[0].activity_title;
      pickerCleanup();
      root.replaceChildren();
      message.textContent = '';
      const back = el('a', fromCourse ? '返回课程工作区' : '返回课程工作台', 'button secondary');
      back.href = fromCourse
        ? `/zhiban/teacher/courses/${course}/grades?space=${tenant}&offering=${offering}`
        : '/zhiban?space=' + tenant;
      if (hubSubmission) {
        const row = data.rows.find((r) => r.id === hubSubmission);
        if (!row) {
          closeEditor();
          root.append(el('p', '这份提交已被替代或不可访问，请返回列表核对。', 'notice'));
        } else if (row.grading_state === 'PUBLISHED' && !/-(auto|results)$/.test(location.hash)) {
          root.append(el('p', '这份作品已发布成绩。', 'muted'));
        } else {
          root.append(button('打开评分', () => review(row, false)));
          if (!selected) void review(row, false);
        }
        return;
      }
      if (followup) {
        const followupBack = el('a', '返回待跟进名单', 'button secondary');
        followupBack.dataset.gradingOrigin = 'followup';
        followupBack.href = fromCourse
          ? `/zhiban/teacher/courses/${course}/analytics?space=${tenant}&offering=${offering}#followups`
          : `/zhiban/analytics?tenant=${tenant}&offering=${offering}#followups`;
        root.append(followupBack);
        if (followupSubmission) {
          root.append(
            el('p', '待办中的提交版本', 'muted'),
            button('查看该学员的最新提交', () => {
              followupSubmission = undefined;
              history.replaceState(null, '', `#followup-grading-${followup[1]}-${followup[2]}`);
              closeEditor();
              return load();
            }),
          );
          const row = data.rows[0];
          if (row) {
            root.append(
              button('打开评分', () => {
                if (!selected) return review(row);
                editor.scrollIntoView({ block: 'nearest' });
              }),
            );
            if (!selected) void review(row, false);
          }
          if (!row) {
            closeEditor();
            root.append(
              el('p', '这份提交已被新版本替代或已不可访问。请查看该学员的最新提交。', 'notice'),
            );
          }
          return;
        }
      }
      if (classroom) {
        const classroomBack = el('a', '返回本次课堂', 'button secondary');
        classroomBack.dataset.gradingOrigin = 'classroom';
        classroomBack.href =
          `/zhiban/teacher/courses/${course}/classrooms?space=${tenant}&offering=${offering}` +
          '#classroom-' +
          classroom[2];
        root.append(classroomBack);
        root.append(
          el(
            'p',
            '课堂入口预选活动并包含已发布成绩；可调整筛选。列表按活动汇总教学班尝试，并非仅限本课堂进入记录。',
            'muted',
          ),
        );
      }
      if (!window.zhibanCoursePage?.embedded) root.append(back);
      const heading = el('header', undefined, 'grades-heading');
      heading.append(el('h3', '最新正式提交'));
      const count = el(
        'p',
        `本页 ${data.rows.length} 份${state === 'TODO' ? '待处理作品' : '作品'}${data.nextCursor ? ' · 后面还有更多' : ''}`,
        'teacher-review-count',
      );
      heading.append(count);
      if (fromCourse && !followup && !classroom) {
        const worklist = el('a', '教学待办', 'button secondary');
        worklist.href = `/zhiban/teacher/courses/${course}/analytics?space=${tenant}&offering=${offering}#followups`;
        heading.append(worklist);
      }
      root.append(heading);
      const f = el('form', undefined, 'course-filters grades-query grades-queue-query'),
        label = el('label', '搜索学生或活动'),
        input = el('input');
      input.value = q;
      input.maxLength = 120;
      input.placeholder = '姓名或活动标题';
      label.append(input);
      f.append(label);
      const st = el('label', '评分状态'),
        select = el('select');
      select.setAttribute('aria-label', '评分状态');
      for (const [v, t] of [
        ['TODO', '待处理（未评分／待发布）'],
        ['UNSCORED', '未评分'],
        ['MANUAL', '待简答评分'],
        ['DRAFT', '待发布'],
        ['PUBLISHED', '已发布'],
        ['ALL', '全部'],
      ]) {
        const o = el('option', t);
        o.value = v;
        select.append(o);
      }
      select.value = state;
      st.append(select);
      f.append(st);
      const typeLabel = el('label', '活动类型'),
        typeSelect = el('select');
      typeSelect.setAttribute('aria-label', '活动类型');
      for (const [value, label] of [
        ['ALL', '全部活动'],
        ['TEXT_RESPONSE', '文字作业'],
        ['QUIZ', '课程测验'],
      ]) {
        const option = el('option', label);
        option.value = value;
        typeSelect.append(option);
      }
      typeSelect.value = activityType;
      typeLabel.append(typeSelect);
      f.append(typeLabel);
      const sz = el('label', '评分每页条数'),
        size = el('select');
      size.setAttribute('aria-label', '评分每页条数');
      for (const v of ['10', '20', '50']) {
        const o = el('option', v);
        o.value = v;
        size.append(o);
      }
      size.value = limit;
      sz.append(size);
      f.append(sz);
      const submit = el('button', '查询评分');
      submit.type = 'submit';
      submit.className = 'button primary';
      const queryActions = el('div', undefined, 'grades-query-actions');
      queryActions.append(submit, button('刷新评分名单', load));
      f.append(queryActions);
      f.onsubmit = (e) => {
        e.preventDefault();
        if (loading) return;
        q = input.value.trim();
        state = select.value;
        activityType = typeSelect.value;
        limit = size.value;
        reset();
        closeEditor();
        void load();
      };
      const queryDisclosure = el('details', undefined, 'teacher-review-filters');
      queryDisclosure.open =
        queryExpanded || !!q || state !== 'TODO' || activityType !== 'ALL' || !!activity;
      queryDisclosure.addEventListener('toggle', () => {
        queryExpanded = queryDisclosure.open;
      });
      queryDisclosure.append(el('summary', '筛选作品与评分状态'), f);
      root.append(queryDisclosure);
      const filters = el('div', undefined, 'grades-activity-tools');
      if (activity) filters.append(el('p', '已选活动：' + activityName, 'muted'));
      if (activity)
        filters.append(
          button('清除活动筛选', () => {
            activity = null;
            activityName = '';
            reset();
            closeEditor();
            return load();
          }),
        );
      picker(filters);
      queryDisclosure.append(filters);
      const list = el('div', undefined, 'management-list grading-rows');
      root.append(list);
      if (data.rows.length) {
        const headings = el('div', undefined, 'grades-queue-head');
        headings.append(
          ...['活动名称', '学生', '评分状态', '操作'].map((label) => el('span', label)),
        );
        list.append(headings);
      }
      for (const row of data.rows) {
        const card = el('article', undefined, 'management-card');
        const student = el('div', undefined, 'grades-student');
        student.append(
          el('p', row.student_name),
          el(
            'small',
            row.submission_version > 1 ? '第 ' + row.submission_version + ' 次提交' : '首次提交',
          ),
          // Internal membership IDs remain request keys, not learner-facing identifiers.
        );
        const actions = el('div', undefined, 'grades-actions');
        card.dataset.gradingState = row.grading_state;
        card.append(
          el('h3', row.activity_title),
          student,
          el(
            'p',
            {
              UNSCORED: '未评分',
              MANUAL: '待简答评分',
              DRAFT: '评分草稿待发布',
              PUBLISHED: '已发布 · 成绩版本 ' + row.published_version,
            }[row.grading_state],
            'grades-state',
          ),
          actions,
        );
        actions.append(
          button(row.grading_state === 'PUBLISHED' ? '查看成绩／更正' : '打开评分', () =>
            review(row),
          ),
        );
        actions.firstElementChild.className = 'button primary';
        if (row.submitted_at) {
          student.append(
            el(
              'small',
              '提交于 ' + new Date(Number(row.submitted_at)).toLocaleString('zh-CN'),
              'teacher-submitted-time',
            ),
          );
        }
        if (row.lab_notebook_id && fromCourse) {
          const report = el('a', '查看完整实验数据与版本', 'button secondary');
          report.href = `/zhiban/teacher/courses/${course}/classroom-plan?space=${tenant}&offering=${offering}#notebook-${row.lab_notebook_id}`;
          actions.append(report);
        }
        list.append(card);
      }
      if (!data.rows.length) list.append(el('p', '暂无匹配的正式提交。'));
      const nav = el('nav', undefined, 'course-pagination');
      nav.setAttribute('aria-label', '评分名单分页');
      const prev = button('上一页评分', () => {
          if (!loading && page > 0) {
            page--;
            closeEditor();
            return load();
          }
        }),
        next = button('下一页评分', () => {
          if (!loading && data.nextCursor) {
            cursors[++page] = data.nextCursor;
            closeEditor();
            return load();
          }
        });
      prev.disabled = page === 0;
      next.disabled = !data.nextCursor;
      paginationUI.render(nav, {
        key: JSON.stringify([q, state, activity, limit, activityType]),
        page: page + 1,
        knownPages: cursors.length,
        hasNext: !!data.nextCursor,
        move: (target) => {
          if (loading) return false;
          if (target > page + 1 && !cursors[target - 1]) cursors[target - 1] = data.nextCursor;
          page = target - 1;
          closeEditor();
          return load();
        },
      });
      if (page > 0 || data.nextCursor) root.append(nav);
    } catch (e) {
      if (!closed && generation === epoch) {
        pickerCleanup();
        closeEditor();
        root.replaceChildren(el('p', e.message, 'notice'), button('重新读取评分名单', load));
      }
    } finally {
      setLoading(false, loadingText);
    }
  }
  function close() {
    if (closed) return;
    closed = true;
    epoch++;
    controllers.forEach((c) => c.abort());
    pickerCleanup();
    bookCleanup?.();
    closeEditor();
    root.replaceChildren();
    message.textContent = '会话已变化，请返回工作台。';
    channel?.close();
  }
  const channel =
    typeof BroadcastChannel === 'function' ? new BroadcastChannel('zhiban-session') : null;
  if (channel) channel.onmessage = close;
  window.addEventListener('pagehide', close, { once: true });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });
  void (bookMode ? showBook() : load());
})();

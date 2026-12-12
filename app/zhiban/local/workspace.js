/* Read-only bounded course workspace. A listed course is never an authorization capability. */
(() => {
  // Context is navigation only; server queries still decide course access.
  const returnLink = document.querySelector('[data-workspace-return]');
  const context = new URLSearchParams(location.search);
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const routePattern =
    /^\/zhiban\/(teacher|student)\/courses\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/(classrooms|resources|students|grades|analytics|introduction|coursework|discussions))?$/;
  const courseRoute = (path) => {
    const m = routePattern.exec(path);
    if (!m) return null;
    const allowed =
      m[1] === 'teacher'
        ? ['', 'classrooms', 'resources', 'students', 'grades', 'analytics', 'discussions']
        : ['', 'introduction', 'coursework', 'resources', 'grades', 'discussions'];
    return allowed.includes(m[3] ?? '')
      ? { role: m[1], courseId: m[2], section: m[3] ?? '' }
      : null;
  };
  const courseHref = (role, courseId, tenant, offering, section = '') =>
    `/zhiban/${role}/courses/${courseId}${section ? '/' + section : ''}?space=${tenant}&offering=${offering}`;
  if (returnLink && uuid.test(context.get('tenant') ?? '')) {
    const query = new URLSearchParams({ space: context.get('tenant') });
    if (uuid.test(context.get('offering') ?? '')) query.set('offering', context.get('offering'));
    const role = context.get('role'),
      course = context.get('course');
    if (
      ['teacher', 'student'].includes(role) &&
      uuid.test(course ?? '') &&
      uuid.test(context.get('offering') ?? '')
    ) {
      returnLink.href = courseHref(
        role,
        course,
        context.get('tenant'),
        context.get('offering'),
        'resources',
      );
      returnLink.textContent = '返回课程工作区';
    } else {
      returnLink.href = '/zhiban?' + query;
      returnLink.textContent = '返回课程工作台';
    }
  }
  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const button = (text, fn) => {
    const b = el('button', text, 'button secondary');
    b.type = 'button';
    b.addEventListener('click', () => void fn());
    return b;
  };
  const link = (text, url) => {
    const a = el('a', text, 'button secondary');
    a.href = url;
    return a;
  };
  const errors = {
    UNAUTHENTICATED: '登录已失效，请重新登录。',
    FORBIDDEN: '当前身份或课程关系已变化，请刷新空间。',
    INVALID_INPUT: '查询条件无效，请重新搜索。',
  };
  window.zhibanWorkspace = {
    courseRoute,
    async render(tenant, root) {
      const paginationUI = window.zhibanPagination.create();
      let q = '',
        state = 'ALL',
        limit = '20',
        cursors = [null],
        index = 0,
        generation = 0,
        destroyed = false,
        loading = false,
        observer = null,
        channel = null;
      const controllers = new Set(),
        children = new Set();
      async function request(kind, filters) {
        const c = new AbortController();
        controllers.add(c);
        const timer = setTimeout(() => c.abort(), 10000);
        try {
          const search = new URLSearchParams(
            Object.entries(filters).filter(([, v]) => v !== null && v !== undefined),
          );
          const r = await (window.zhibanMemberPresentation?.read || fetch)(
            `/api/zhiban/workspace/${tenant}/${kind}?${search}`,
            {
              headers: { 'x-zhiban-request': 'identity-v1' },
              credentials: 'same-origin',
              cache: 'no-store',
              signal: c.signal,
            },
          );
          const data = await r.json();
          if (!r.ok)
            throw Object.assign(
              new Error(errors[data.error?.code] || '课程暂时无法读取，请稍后重试。'),
              { status: r.status },
            );
          return data;
        } finally {
          clearTimeout(timer);
          controllers.delete(c);
        }
      }
      function clear() {
        children.forEach((fn) => fn());
        children.clear();
        root.replaceChildren();
      }
      function destroy() {
        if (destroyed) return;
        destroyed = true;
        generation++;
        controllers.forEach((c) => c.abort());
        clear();
        observer?.disconnect();
        channel?.close();
        window.removeEventListener('pagehide', destroy);
      }
      function filterForm(
        parent,
        { searchLabel, sizeLabel, statusLabel, query, size, status, submit, teacher, icon },
      ) {
        const f = el(
          'form',
          undefined,
          teacher ? 'course-filters teacher-catalog-filters' : 'course-filters',
        );
        const label = el('label', searchLabel),
          input = el('input');
        input.value = query;
        input.maxLength = 120;
        input.setAttribute('aria-label', searchLabel);
        if (teacher) {
          label.classList.add('teacher-catalog-keyword');
          input.type = 'search';
          const field = el('span', undefined, 'teacher-catalog-field');
          if (icon) field.append(icon('search', 'catalog-search-icon'));
          field.append(input);
          label.append(field);
        } else {
          label.append(input);
        }
        f.append(label);
        let stateSelect = null;
        if (statusLabel) {
          const st = el('label', statusLabel);
          stateSelect = el('select');
          stateSelect.setAttribute('aria-label', statusLabel);
          for (const [v, t] of [
            ['ALL', '全部'],
            ['OPEN', '进行中'],
            ['CLOSED', '已结束'],
          ]) {
            const o = el('option', t);
            o.value = v;
            stateSelect.append(o);
          }
          stateSelect.value = status;
          st.append(stateSelect);
          f.append(st);
        }
        const sizeSelect = el('select');
        sizeSelect.setAttribute('aria-label', sizeLabel);
        for (const value of ['10', '20', '50']) {
          const option = el('option', value);
          option.value = value;
          sizeSelect.append(option);
        }
        sizeSelect.value = size;
        const sl = el('label', sizeLabel);
        sl.append(sizeSelect);
        f.append(sl);
        const b = el('button', '搜索', teacher ? 'button primary' : 'button secondary');
        b.type = 'submit';
        if (teacher) {
          const actions = el('div', undefined, 'teacher-catalog-actions');
          const reset = button('重置', () => {
            if (loading) return;
            if (query || status !== 'ALL') {
              submit('', size, 'ALL');
            } else {
              input.value = '';
              stateSelect.value = 'ALL';
              sizeSelect.value = size;
            }
          });
          actions.append(reset, b);
          f.append(actions);
        } else {
          f.append(b);
        }
        f.addEventListener('submit', (e) => {
          e.preventDefault();
          submit(input.value.trim(), sizeSelect.value, stateSelect?.value);
        });
        parent.append(f);
        return f;
      }
      async function drawCourse(route) {
        const offering = context.get('offering');
        // This extra field forces a full activity-page navigation; it never supplies authority.
        const taskNavigation =
          context.getAll('classroomTask').length === 1 &&
          uuid.test(context.get('classroomTask') ?? '') &&
          context.getAll('classroomAttempt').length === 1 &&
          uuid.test(context.get('classroomAttempt') ?? '') &&
          route.role === 'student' &&
          route.section === 'coursework' &&
          /^#classroom-activity-[0-9a-f-]{36}-[1-9][0-9]{0,14}-[0-9a-f-]{36}$/.test(location.hash);
        const jointNavigation =
          taskNavigation &&
          ['jointResource', 'jointPublication', 'jointDispatch'].every(
            (k) => context.getAll(k).length === 1 && uuid.test(context.get(k) ?? ''),
          );
        if (
          !uuid.test(offering ?? '') ||
          context.getAll('offering').length !== 1 ||
          context.getAll('space').length !== 1 ||
          [...context.keys()].some(
            (k) =>
              ![
                'space',
                'offering',
                ...(taskNavigation ? ['classroomTask', 'classroomAttempt'] : []),
                ...(jointNavigation ? ['jointResource', 'jointPublication', 'jointDispatch'] : []),
              ].includes(k),
          )
        ) {
          clear();
          root.append(
            el('p', '课程地址无效，请从课程列表进入。', 'notice'),
            link('返回我的课程', `/zhiban?space=${tenant}`),
          );
          return;
        }
        const data = await request('courses', { q: offering, limit: '50' });
        if (destroyed || !root.isConnected) return;
        root.dispatchEvent(
          new CustomEvent('workspace-context', { detail: { roles: data.roles || [] } }),
        );
        const mode = route.role.toUpperCase();
        const o =
          data.mode === 'MEMBER'
            ? data.rows.find(
                (row) =>
                  row.id === offering && row.course_id === route.courseId && row.mode === mode,
              )
            : null;
        if (!o) {
          clear();
          root.append(
            el('p', '当前课程不可访问，或课程关系已变化。', 'notice'),
            link('返回我的课程', `/zhiban?space=${tenant}`),
          );
          return;
        }
        clear();
        const wrap = el('section', undefined, `course-workspace ${route.role}-course`);
        wrap.classList.toggle('course-directory-home', route.section === '');
        wrap.dataset.offering = o.id;
        wrap.dataset.course = o.course_id;
        wrap.dataset.mode = mode;
        const listUrl = `/zhiban?space=${tenant}`;
        const hero = el('header', undefined, 'course-hero');
        const heading = el('div', undefined, 'course-hero-copy');
        const titleLine = el('div', undefined, 'course-title-line');
        titleLine.append(el('h1', o.course_name));
        const back = link('我的课程', listUrl);
        const icon = window.zhibanMemberPresentation?.icon;
        if (icon) back.prepend(icon('arrow', 'course-back-icon'));
        heading.append(
          back,
          titleLine,
          el('p', `课程代码：${o.course_code ?? o.code}　学期：${o.term_name}`),
        );
        hero.append(heading);
        const titleBadges = el('span', undefined, 'course-title-badges');
        titleBadges.append(
          el(
            'span',
            o.status === 'OPEN' ? '进行中' : '已结束',
            `course-status${o.status === 'OPEN' ? ' is-open' : ''}`,
          ),
          el(
            'span',
            route.role === 'teacher'
              ? o.teacher_role === 'RESPONSIBLE'
                ? '责任教师'
                : '辅导教师'
              : '学生',
            'course-role',
          ),
        );
        titleLine.append(titleBadges);
        if (route.section === '') {
          const actions = el('div', undefined, 'course-hero-actions');
          back.classList.add('course-home-return');
          actions.append(back);
          hero.append(actions);
        } else if (route.role === 'teacher' && o.can_manage_content) {
          const settings = el('a', '课程设置', 'button secondary course-settings-link');
          settings.href = `/zhiban/teacher/courses/${o.course_id}/settings?space=${tenant}&offering=${o.id}`;
          hero.append(settings);
        }

        wrap.append(hero);
        const body = el('div', undefined, 'course-body');
        const nav = el('nav', undefined, 'course-inner-nav');
        nav.setAttribute('aria-label', '课程内导航');
        const items =
          route.role === 'teacher'
            ? [
                ['', '章节'],
                ['resources', '课程资源'],
                ['agents', 'AI 备课'],
                ['classrooms', '课堂与互动'],
                ['classroom-plan', '教案与实验'],
                ['pbl', 'PBL 项目'],
                ['course-results', '课堂结果'],
                ['learning-center', '学习中心'],
                ['discussions', '课程讨论'],
                ['teachers', '课程教师'],
                ['students', '选课学生'],
                ['grades', '学生成绩'],
                ['auto-grading', 'AI 评分管理'],
                ['analytics', '学习分析'],
                ['evidence-profile', '六维证据与 EMA'],
                ['attainment', '校内证书'],
                ['remediation', '学习支持'],
                ['risk', '风险审阅'],
                ['concepts', '概念纠错'],
                ['learning-profile', '学习观察'],
                ['tutor', 'AI 学习辅导'],
                ['settings', '课程设置'],
              ]
            : [
                ['', '章节'],
                ['introduction', '课程简介'],
                ['coursework', '学习活动'],
                ['resources', '课程资源'],
                ['learning-center', '学习中心'],
                ['discussions', '课程讨论'],
                ['grades', '学习成绩'],
                ['attainment', '校内证书'],
                ['reminders', '站内提醒'],
                ['remediation', '巩固练习'],
                ['concepts', '概念纠错'],
                ['learning-profile', '教师观察与我的说明'],
                ['evidence-profile', '学习反馈与自评'],
                ['classroom-plan', '教案与实验'],
                ['course-results', '课堂成果与共享结果'],
                ['pbl', '小组项目'],
                ['tools', 'AI 学习辅导'],
              ];
        for (const [section, title] of items) {
          if (
            !o.can_manage_content &&
            ['agents', 'settings', 'auto-grading', 'classroom-plan'].includes(section)
          )
            continue;
          const a = el('a', title);
          a.dataset.destination = section;
          a.href =
            section === 'course-results'
              ? `/zhiban/course-results?tenant=${tenant}&offering=${o.id}`
              : courseHref(route.role, o.course_id, tenant, o.id, section);
          if (section === route.section) a.setAttribute('aria-current', 'page');
          nav.append(a);
        }
        const panel = el('section', undefined, 'course-panel');
        panel.setAttribute('aria-label', '课程内容');
        panel.dataset.section = route.section;
        body.append(nav, panel);
        wrap.append(body);
        root.append(wrap);
        document.dispatchEvent(new Event('zhiban-course-ready'));
        if (route.section === '') {
          const outlineRoot = el('section');
          panel.append(outlineRoot);
          if (window.zhibanCurriculum) {
            const cleanup = await window.zhibanCurriculum.render(
              tenant,
              o,
              outlineRoot,
              route.role,
              (section) => courseHref(route.role, o.course_id, tenant, o.id, section),
            );
            if (typeof cleanup === 'function') children.add(cleanup);
          }
        } else if (route.section === 'discussions') {
          const cleanup = await window.zhibanDiscussion.render(tenant, o, panel);
          if (typeof cleanup === 'function') children.add(cleanup);
        } else if (['classrooms', 'coursework'].includes(route.section)) {
          const authorFlow = route.role === 'teacher' && window.zhibanCurriculum?.flow();
          const focused = authorFlow?.kind === 'ACTIVITY';
          const classroomHub = route.role === 'teacher' && !focused && !!window.zhibanClassrooms;
          const classroomRoot = el('section');
          const historyRoot = classroomHub ? el('section') : null;
          const activityRoot = el('section', undefined, 'course-activities');
          activityRoot.id = focused ? 'chapter-activity-editor' : 'course-assessments';
          if (classroomHub) panel.classList.add('course-classroom-hub');
          if (focused) {
            panel.append(link('← 返回原章节', authorFlow.backUrl));
            panel.append(
              el(
                'h2',
                authorFlow.action === 'edit'
                  ? '编辑教学活动'
                  : authorFlow.quiz
                    ? '新建测验'
                    : '新建作业',
              ),
            );
          } else {
            const heading = el('header', undefined, 'course-classroom-heading');
            heading.append(el('h2', route.role === 'teacher' ? '课堂与互动' : '学习活动'));
            panel.append(heading);
          }
          if (classroomHub) {
            classroomRoot.id = 'course-classroom-dispatch';
            historyRoot.id = 'course-classroom-history';
            const tabs = el('div', undefined, 'classroom-workspace-tabs');
            tabs.setAttribute('role', 'tablist');
            tabs.setAttribute('aria-label', '课堂与互动');
            const views = [classroomRoot, activityRoot, historyRoot];
            const buttons = ['课堂派发', '考核任务', '派发记录'].map((name, index) => {
              const tab = el('button', name);
              const view = views[index];
              tab.type = 'button';
              tab.id = view.id + '-tab';
              tab.setAttribute('role', 'tab');
              tab.setAttribute('aria-controls', view.id);
              view.setAttribute('role', 'tabpanel');
              view.setAttribute('aria-labelledby', tab.id);
              view.tabIndex = 0;
              tab.onclick = () => show(index);
              tab.onkeydown = (event) => {
                const next = {
                  ArrowLeft: (index + 2) % 3,
                  ArrowRight: (index + 1) % 3,
                  Home: 0,
                  End: 2,
                }[event.key];
                if (next === undefined) return;
                event.preventDefault();
                show(next);
                buttons[next].focus();
              };
              return tab;
            });
            function show(index) {
              buttons.forEach((tab, position) => {
                const selected = position === index;
                tab.setAttribute('aria-selected', String(selected));
                tab.tabIndex = selected ? 0 : -1;
                views[position].hidden = !selected;
              });
            }
            const deepLink = () => {
              if (
                location.hash === '#course-assessments' ||
                /^#(?:classroom-)?activity-/.test(location.hash)
              )
                show(1);
              else if (/^#classroom-[0-9a-f-]+$/.test(location.hash)) show(0);
            };
            tabs.append(...buttons);
            panel.append(tabs, ...views);
            show(0);
            deepLink();
            window.addEventListener('hashchange', deepLink);
            children.add(() => window.removeEventListener('hashchange', deepLink));
          }
          if (!focused && window.zhibanClassrooms && route.role !== 'student') {
            if (!classroomHub) panel.append(classroomRoot);
            const done = await window.zhibanClassrooms.render(
              tenant,
              o,
              classroomRoot,
              route.role,
              (part) => courseHref(route.role, o.course_id, tenant, o.id, part),
              historyRoot,
            );
            children.add(done);
          }
          const taskContext =
            /^#classroom-activity-([0-9a-f-]{36})-([1-9][0-9]{0,14})-([0-9a-f-]{36})$/.exec(
              location.hash,
            );
          if (taskContext)
            (panel.querySelector(':scope > .course-classroom-heading') ?? panel).append(
              link(
                '返回本次课堂',
                courseHref(
                  route.role,
                  o.course_id,
                  tenant,
                  o.id,
                  route.role === 'teacher' ? 'classrooms' : 'coursework',
                ) +
                  '#classroom-' +
                  taskContext[3],
              ),
            );
          if (!classroomHub) panel.append(activityRoot);
          if (route.role === 'student' && window.zhibanClassrooms) {
            panel.classList.add('student-coursework');
            const classroomDisclosure = el('details', undefined, 'student-classroom-disclosure');
            classroomDisclosure.append(el('summary', '本班课堂与课堂记录'), classroomRoot);
            panel.append(classroomDisclosure);
            let initialized = false;
            const loadClassroom = () => {
              if (!classroomDisclosure.open || initialized) return;
              initialized = true;
              void window.zhibanClassrooms
                .render(tenant, o, classroomRoot, route.role, (part) =>
                  courseHref(route.role, o.course_id, tenant, o.id, part),
                )
                .then((done) => {
                  if (!classroomRoot.isConnected) {
                    done?.();
                    return;
                  }
                  if (typeof done === 'function') children.add(done);
                })
                .catch(() => {
                  if (!classroomRoot.isConnected) return;
                  initialized = false;
                  const message = el('p', '课堂暂时未能读取，请重试。');
                  message.setAttribute('role', 'alert');
                  classroomRoot.replaceChildren(message, button('重试课堂', loadClassroom));
                });
            };
            classroomDisclosure.addEventListener('toggle', loadClassroom);
            if (
              /^#classroom-/.test(location.hash) &&
              !/^#classroom-activity-/.test(location.hash)
            ) {
              classroomDisclosure.open = true;
              loadClassroom();
            }
          }
          if (window.zhibanLearning) {
            const cleanup = await window.zhibanLearning.render(tenant, o, activityRoot, (id) => id);
            if (typeof cleanup === 'function') children.add(cleanup);
          }
        } else if (route.section === 'introduction') {
          panel.append(
            el('h2', '课程简介'),
            el('p', o.course_description || '暂无课程简介。', 'course-description'),
          );
          panel.append(el('p', `${o.name} · ${o.term_name}`, 'muted'));
        } else if (route.section === 'students') {
          const icon = window.zhibanMemberPresentation?.icon;
          const list = el('section', undefined, 'course-student-list');
          list.setAttribute('aria-label', '选课学生');
          const toolbar = el('form', undefined, 'course-roster-toolbar');
          const scope = el('div', undefined, 'course-roster-scope');
          const organization = el('span', '—');
          const unit = el('span', '机构');
          const group = el('span', '教学班');
          unit.append(organization);
          group.append(el('span', o.name));
          scope.append(unit, group);
          const search = el('div', undefined, 'course-roster-search');
          const input = el('input');
          input.type = 'search';
          input.maxLength = 120;
          input.placeholder = '学生姓名 / 成员编号';
          input.setAttribute('aria-label', input.placeholder);
          const submit = el('button', '搜索', 'button course-roster-primary');
          submit.type = 'submit';
          if (icon) {
            submit.setAttribute('aria-label', '搜索学生');
            submit.replaceChildren(icon('search', 'course-roster-icon'));
          }
          search.append(input, submit);
          toolbar.append(scope, search);

          const actions = el('div', undefined, 'course-roster-actions');
          const exportButton = button('导出当前页', exportPage);
          exportButton.className = 'button course-roster-primary';
          exportButton.disabled = true;
          const status = el('p', undefined, 'course-roster-status');
          status.setAttribute('role', 'status');
          actions.append(exportButton, status);
          const results = el('div');
          list.append(toolbar, actions, results);
          panel.append(list);

          let cursors = [null];
          let page = 0;
          let pageSize = '20';
          const rosterPagination = window.zhibanPagination.create();
          let query = '';
          let busy = false;
          let closed = false;
          const active = () => !destroyed && !closed && list.isConnected;
          children.add(() => {
            closed = true;
          });
          const organizationName =
            window.zhibanMemberPresentation?.spaceName(tenant).catch(() => '') ??
            Promise.resolve('');
          void organizationName.then((name) => {
            if (active() && name) {
              organization.textContent = name;
              results.querySelectorAll('.course-roster-organization').forEach((cell) => {
                cell.textContent = name;
              });
            }
          });
          const readPage = () =>
            request('roster', {
              offering: o.id,
              limit: pageSize,
              cursor: cursors[page],
              q: query,
            });
          toolbar.addEventListener('submit', (event) => {
            event.preventDefault();
            if (busy) return;
            query = input.value.trim();
            page = 0;
            cursors = [null];
            void read();
          });

          function studentTable(rows) {
            const scroll = el('div', undefined, 'course-roster-scroll');
            scroll.tabIndex = 0;
            scroll.setAttribute('role', 'region');
            scroll.setAttribute('aria-label', '学生名单表格区域');
            const table = el('table');
            table.setAttribute('aria-label', '选课学生名单');
            const head = table.createTHead().insertRow();
            for (const title of ['学生', '机构', '教学班', '课程角色']) {
              const heading = el('th', title);
              heading.scope = 'col';
              head.append(heading);
            }
            const body = table.createTBody();
            for (const row of rows) {
              const tr = body.insertRow();
              const identity = el('div', undefined, 'course-roster-identity');
              const avatar = el('span', undefined, 'course-roster-avatar');
              avatar.setAttribute('aria-hidden', 'true');
              if (icon) avatar.append(icon('account', 'course-roster-icon'));
              const details = el('div');
              if (row.name) details.append(el('strong', row.name));
              details.append(el('small', row.membership_id));
              identity.append(avatar, details);
              tr.insertCell().append(identity);
              const unitCell = tr.insertCell();
              unitCell.className = 'course-roster-organization';
              unitCell.textContent = organization.textContent;
              tr.insertCell().textContent = o.name;
              tr.insertCell().textContent = '学生';
            }
            scroll.append(table);
            return scroll;
          }

          async function read() {
            busy = true;
            submit.disabled = true;
            exportButton.disabled = true;
            status.textContent = '正在读取学生名单…';
            results.replaceChildren();
            try {
              const data = await readPage();
              if (!active()) return;
              status.textContent = '';
              if (data.rows.length) results.append(studentTable(data.rows));
              else
                results.append(
                  el(
                    'p',
                    query ? '没有符合条件的学生。' : '本教学班暂无选课学生。',
                    'course-roster-empty',
                  ),
                );
              const pager = el('nav', undefined, 'course-pagination');
              pager.setAttribute('aria-label', '选课学生分页');
              const previous = button('上一页', () => {
                if (!busy && page > 0) {
                  page--;
                  void read();
                }
              });
              previous.disabled = page === 0;
              const next = button('下一页', () => {
                if (!busy && data.nextCursor) {
                  cursors[++page] = data.nextCursor;
                  void read();
                }
              });
              next.disabled = !data.nextCursor;
              rosterPagination.render(pager, {
                key: JSON.stringify([o.id, query, pageSize]),
                page: page + 1,
                knownPages: cursors.length,
                hasNext: !!data.nextCursor,
                size: pageSize,
                move: (target) => {
                  if (busy || !active()) return false;
                  if (target > page + 1 && !cursors[target - 1])
                    cursors[target - 1] = data.nextCursor;
                  page = target - 1;
                  return read();
                },
                resize: (value) => {
                  if (busy || !active()) return;
                  pageSize = value;
                  page = 0;
                  cursors = [null];
                  return read();
                },
              });
              results.append(pager);
              exportButton.disabled = !data.rows.length;
            } catch (e) {
              if (!active()) return;
              status.textContent = e.message;
              results.append(button('重试名单', read));
            } finally {
              busy = false;
              if (active()) submit.disabled = false;
            }
          }

          async function exportPage() {
            if (busy) return;
            busy = true;
            submit.disabled = true;
            exportButton.disabled = true;
            status.textContent = '正在导出当前页…';
            try {
              // Re-read the page so export uses the same current roster authorization and filter.
              const data = await readPage();
              if (!active()) return;
              if (!data.rows.length) {
                await read();
                return;
              }
              const name = await organizationName;
              if (!active()) return;
              const rows = [
                ['学生姓名', '成员编号', '机构', '教学班', '课程角色'],
                ...data.rows.map((row) => [
                  row.name ?? '',
                  row.membership_id,
                  name,
                  o.name,
                  '学生',
                ]),
              ];
              const csv = rows
                .map((row) =>
                  row
                    .map((field) => {
                      // Quoting alone does not prevent spreadsheet formula interpretation.
                      const value =
                        /^[\s\u0000-\u001f]*[=+\-@]/u.test(field) || /^[\t\r\n]/u.test(field)
                          ? "'" + field
                          : field;
                      return '"' + value.replaceAll('"', '""') + '"';
                    })
                    .join(','),
                )
                .join('\r\n');
              const url = URL.createObjectURL(
                new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }),
              );
              const download = el('a');
              download.href = url;
              download.download = '选课学生.csv';
              document.body.append(download);
              download.click();
              download.remove();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
              status.textContent = `已导出本页 ${data.rows.length} 名学生。`;
            } catch (e) {
              if (active()) {
                if (e.status === 401 || e.status === 403) results.replaceChildren();
                status.textContent = e.message;
              }
            } finally {
              busy = false;
              if (active()) {
                submit.disabled = false;
                exportButton.disabled = !results.querySelector('tbody tr');
              }
            }
          }
          void read();
        }
      }
      function draw(data) {
        clear();
        const globalClassroom =
          window.zhibanClassrooms &&
          [
            '/zhiban/classroom',
            '/zhiban/teacher/classrooms',
            '/zhiban/student/classrooms',
          ].includes(location.pathname);
        const icon = window.zhibanMemberPresentation?.icon;
        const teacher = !globalClassroom && data.roles?.includes('TEACHER');
        const header = el('div', undefined, 'workspace-header catalog-header');
        header.append(el('h2', globalClassroom ? '课堂入口 · 选择教学班' : '我的课程'));
        root.append(header);
        const catalogFilters = filterForm(root, {
          searchLabel: '搜索我的课程',
          sizeLabel: '每页条数',
          statusLabel: '课程状态',
          query: q,
          size: limit,
          status: state,
          teacher,
          icon,
          submit: (v, l, s) => {
            if (loading) return;
            q = v;
            limit = l;
            state = s;
            index = 0;
            cursors = [null];
            void load();
          },
        });
        if (teacher) root.classList.add('teacher-catalog');
        catalogFilters.id = 'catalog-filters';
        const searchLabel = catalogFilters.querySelector('label');
        const searchInput = searchLabel.querySelector('input');
        searchInput.placeholder = '课程名称 / 课程代码';
        if (!teacher) {
          root.classList.add('student-catalog');
          searchInput.setAttribute('form', catalogFilters.id);
          searchLabel.classList.add('catalog-search');
          searchInput.type = 'search';
        }
        const list = el('div', undefined, 'academic-grid workspace-courses');
        root.append(list);
        for (const o of data.rows) {
          const card = el('article', undefined, 'card academic-card course-list-card');
          card.dataset.offering = o.id;
          const cover = el('a', undefined, 'course-cover');
          cover.tabIndex = -1;
          cover.append(icon ? icon('book', 'course-cover-icon') : el('span', '▤'));
          const summary = el('div', undefined, 'course-list-summary');
          const titleRow = el('div', undefined, 'course-list-title');
          titleRow.append(el('h3', o.course_name));
          const roleBadge = el(
            'span',
            o.mode === 'TEACHER'
              ? o.teacher_role === 'RESPONSIBLE'
                ? '责任教师'
                : '辅导教师'
              : '已选课程',
            'course-role-badge',
          );
          const badges = el('div', undefined, 'course-list-badges');
          const meta = el('div', undefined, 'course-list-meta');
          meta.append(
            el('span', `课程代码：${o.course_code || o.code || '—'}`),
            el('span', `学期：${o.term_name}`),
          );
          summary.append(titleRow, badges, meta);
          const stateBadge = el(
            'span',
            o.status === 'OPEN' ? '进行中' : '已结束',
            `course-state-badge ${o.status === 'OPEN' ? 'is-open' : ''}`,
          );
          badges.append(stateBadge, roleBadge);
          const enter = link(
            globalClassroom ? '进入课堂任务' : o.mode === 'STUDENT' ? '进入学习' : '进入课程工作区',
            courseHref(
              o.mode.toLowerCase(),
              o.course_id,
              tenant,
              o.id,
              globalClassroom ? (o.mode === 'TEACHER' ? 'classrooms' : 'coursework') : '',
            ),
          );
          enter.classList.add('course-enter-link');
          if (icon) enter.append(icon('arrow', 'course-enter-icon'));
          cover.href = enter.href;
          cover.setAttribute('aria-label', `进入${o.course_name}`);
          const titleLink = el('a', o.course_name);
          titleLink.href = enter.href;
          titleRow.querySelector('h3').replaceChildren(titleLink);
          const actions = el('div', undefined, 'course-card-actions');
          let shortcut;
          if (!globalClassroom) {
            if (o.mode === 'TEACHER' && o.can_manage_content && o.status === 'OPEN')
              shortcut = link('编辑课程结构', enter.href + '#edit-outline');
            else if (o.mode === 'TEACHER' && o.teacher_role === 'TUTOR')
              shortcut = link(
                '待批作业',
                courseHref('teacher', o.course_id, tenant, o.id, 'grades') + '#queue',
              );
            else if (o.mode === 'STUDENT' && o.resume_activity_id)
              shortcut = link(
                '继续作答',
                courseHref('student', o.course_id, tenant, o.id, 'coursework') +
                  '#activity-' +
                  o.resume_activity_id,
              );
          }
          if (shortcut) {
            shortcut.classList.add('course-card-shortcut');
            actions.append(shortcut);
          }
          if (o.mode === 'TEACHER' && !globalClassroom && o.teacher_role !== 'TUTOR') {
            const review = link(
              '待批作业',
              courseHref('teacher', o.course_id, tenant, o.id, 'grades') + '#queue',
            );
            review.classList.add('course-card-review');
            actions.append(review);
          }
          actions.append(enter);
          card.append(cover, summary, actions);
          list.append(card);
          if (context.get('offering') === o.id) {
            const learning = card.querySelector('details.learning-section');
            if (learning) learning.open = true;
          }
        }
        if (!data.rows.length)
          list.append(
            el(
              'p',
              index
                ? '本页已无可访问课程，可返回上一页或重新搜索。'
                : q || state !== 'ALL'
                  ? '没有符合条件的课程。'
                  : '暂无可访问课程。',
              'card catalog-empty',
            ),
          );
        const nav = el('nav', undefined, 'course-pagination');
        nav.setAttribute('aria-label', '课程分页');
        const prev = button('上一页课程', () => {
            if (!loading && index > 0) {
              index--;
              return load();
            }
          }),
          next = button('下一页课程', () => {
            if (!loading && data.nextCursor) {
              cursors[++index] = data.nextCursor;
              return load();
            }
          });
        prev.disabled = index === 0;
        next.disabled = !data.nextCursor;
        paginationUI.render(nav, {
          key: JSON.stringify([tenant, q, state, limit]),
          page: index + 1,
          knownPages: cursors.length,
          hasNext: !!data.nextCursor,
          size: limit,
          move: (target) => {
            if (loading || destroyed) return false;
            if (target > index + 1 && !cursors[target - 1]) cursors[target - 1] = data.nextCursor;
            index = target - 1;
            return load();
          },
          resize: (value) => {
            if (loading || destroyed) return;
            limit = value;
            index = 0;
            cursors = [null];
            return load();
          },
        });
        if (index > 0 || data.nextCursor) root.append(nav);
      }
      async function load() {
        if (destroyed || loading) return true;
        loading = true;
        const epoch = ++generation;
        root.querySelectorAll('button,input,select').forEach((n) => (n.disabled = true));
        try {
          const route = courseRoute(location.pathname);
          if (route) {
            await drawCourse(route);
            return true;
          }
          const data = await request('courses', { q, state, limit, cursor: cursors[index] });
          if (destroyed || epoch !== generation || !root.isConnected) return true;
          root.dispatchEvent(
            new CustomEvent('workspace-context', { detail: { roles: data.roles } }),
          );
          if (data.mode === 'ADMIN') {
            clear();
            const admin = el('section', undefined, 'management-root'),
              message = el('p', undefined, 'management-message'),
              content = el('section');
            message.setAttribute('role', 'status');
            message.setAttribute('aria-live', 'polite');
            admin.append(el('h2', '教务管理'), message, content);
            root.append(admin);
            children.add(window.zhibanManagement.mount(tenant, content, message));
            return true;
          }
          draw(data);
          return true;
        } catch (e) {
          if (!destroyed && epoch === generation && root.isConnected) {
            clear();
            const p = el('p', e.message, 'notice');
            p.setAttribute('role', 'alert');
            root.append(
              p,
              button('重试课程', () => load()),
            );
          }
          return true;
        } finally {
          loading = false;
        }
      }
      root.replaceChildren(el('p', '正在加载我的课程…', 'muted'));
      await load();
      if (!root.isConnected) {
        destroy();
        return true;
      }
      channel =
        typeof BroadcastChannel === 'function' ? new BroadcastChannel('zhiban-session') : null;
      if (channel)
        channel.onmessage = () => {
          destroy();
          if (root.isConnected) root.append(el('p', '登录状态已变化，请返回工作台。', 'notice'));
        };
      window.addEventListener('pagehide', destroy, { once: true });
      observer = new MutationObserver(() => {
        if (!root.isConnected) destroy();
      });
      observer.observe(document.body, { childList: true, subtree: true });
      return true;
    },
  };
})();

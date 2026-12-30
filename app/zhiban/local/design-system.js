/* Zhiban surfaces only. The shell supplies the already authorized navigation. */
(() => {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs) => {
    const n = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const art = (box, cls) =>
    svg('svg', { viewBox: box, class: cls, 'aria-hidden': 'true', focusable: 'false' });
  // An open book, a turning page and a rising sun.
  function mark() {
    const logo = art('0 0 40 40', 'zb-mark');
    logo.append(
      svg('circle', { cx: 20, cy: 8, r: 5, fill: '#eb9e39' }),
      svg('path', {
        d: 'M2 12Q12 12 18.5 20V36Q12 29 2 28ZM38 12Q28 12 21.5 20V36Q28 29 38 28Z',
        fill: '#09685c',
      }),
      svg('path', {
        d: 'M6 20q7 1 12 7m16-7q-7 1-12 7',
        fill: 'none',
        stroke: 'white',
        'stroke-width': 1.5,
      }),
    );
    return logo;
  }
  // Small course covers retain the existing illustration.
  function landscape() {
    const scene = art('0 0 640 460', 'zb-landscape');
    scene.setAttribute('preserveAspectRatio', 'xMidYMax slice');
    const path = (d, fill, attrs = {}) => scene.append(svg('path', { d, fill, ...attrs }));
    path('M0 0H640V460H0Z', '#ebf3ee');
    scene.append(svg('circle', { cx: 412, cy: 183, r: 59, fill: '#f2ba71' }));
    path(
      'M0 202L58 187L100 196L161 169L182 172L211 160L287 207L348 189L389 218L483 174L502 177L568 140L640 160V320H0Z',
      '#c7ded6',
    );
    path(
      'M0 185L54 198L95 219L155 229L208 205L254 219L309 247L370 223L410 229L516 202L545 188L640 164V316H0Z',
      '#95c0b7',
    );
    path(
      'M0 226L76 211L116 224L186 235L261 264L308 275L344 265L388 266L472 232L546 240L640 201V318H0Z',
      '#65a498',
    );
    path('M0 270H640V460H0Z', '#d5e8df');
    path('M0 196Q68 208 148 257L237 285H0ZM640 187L551 219L519 249L412 278H640Z', '#327a74');
    path('M0 258L70 279L152 287L120 293H0ZM640 242L597 275L493 284L531 289H640Z', '#235d5e');
    path('M371 275h78l-29 5h-32zm10 12h62l-55 4zm31 12h38l-41 4zm-41 13h49l-25 3z', '#fff4d5');
    path(
      'M88 313h118m-52 13h81m-78 22h143m88-18h90m-72 17h133m-260 34h126M183 291h93m-19 13h40m172-3h60',
      'none',
      { stroke: '#a4ccc1', 'stroke-width': 2 },
    );
    path('M318 316l-32 37h32Zm4-19v56h23Z', '#fffefa');
    path('M280 356h71l-9 7h-51Z M320 294h2v63h-2Z', '#195253');
    path('M0 294Q79 300 155 353L284 407L382 443L640 460H0Z', '#23736b');
    path('M640 309Q551 325 505 365T345 417L174 460H640Z', '#14595a');
    for (const [x, y, h] of [
      [38, 344, 100],
      [73, 357, 88],
      [93, 356, 54],
      [564, 393, 76],
      [601, 382, 136],
      [626, 363, 103],
      [538, 399, 50],
    ]) {
      path('M0 0l-9 32h5l-11 24h6l-12 25h17v22h8V81h17L9 56h6L4 32h5Z', '#10494a', {
        transform: 'translate(' + x + ' ' + (y - h) + ') scale(' + h / 100 + ')',
      });
    }
    path('M0 329Q92 332 179 392L319 447Q433 426 540 385L640 354V460H0Z', '#103f44');
    path('M247 128q9-1 14 6 4-9 14-10m18-14q6 0 10 5 3-7 10-7m-2 35q6 0 9 4 3-6 9-6', 'none', {
      stroke: '#205353',
      'stroke-width': 2.6,
      'stroke-linecap': 'round',
    });
    return scene;
  }

  function update(toggle) {
    const open = !document.body.classList.contains('zb-folded');
    toggle.setAttribute('aria-expanded', String(open));
    toggle.title = open ? '收起侧栏' : '展开侧栏';
    toggle.setAttribute('aria-label', toggle.title);
  }
  function decorate(top, icon) {
    if (!top) return;
    const body = document.body;
    const type = body.dataset.screen;
    const course = body.querySelector('.course-workspace');
    const teacher = course?.classList.contains('teacher-course') || body.dataset.role === 'TEACHER';
    let screen = '';
    if (body.dataset.courseSurface === 'grading' && body.querySelector('.course-workspace'))
      screen = 'grading';
    else if (course?.classList.contains('course-directory-home')) screen = 'chapter';
    else if (course) screen = teacher ? 'teaching' : 'study';
    else if (body.querySelector('.platform-frame')) screen = 'platform';
    else if (body.querySelector('.admin-catalog[data-catalog="offerings"]')) screen = 'admin';
    else if (body.querySelector('.student-catalog,.teacher-catalog')) screen = 'catalog';
    else if (body.querySelector('.admin-frame')) screen = 'office';
    else if (body.querySelector('.member-shell')) screen = 'member';
    if (!screen || type === 'login') {
      body.removeAttribute('data-studio');
      top.querySelector('.zb-tools')?.remove();
      const brand = top.querySelector('.brand');
      if (brand && type !== 'login' && !brand.querySelector('.zb-mark')) brand.prepend(mark());
      top.querySelectorAll('.zb-line').forEach((n) => n.remove());
      return;
    }
    body.dataset.studio = screen;
    const nav = body.querySelector('.course-inner-nav,.role-sidebar');
    const brand = top.querySelector('.brand');
    if (brand && !brand.querySelector('.zb-mark')) brand.prepend(mark());
    if (!nav) return;
    nav.id ||= 'studio-navigation';
    let tools = top.querySelector('.zb-tools');
    if (!tools) {
      tools = document.createElement('div');
      tools.className = 'zb-tools';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'zb-fold';
      toggle.append(icon('panel', 'zb-line'));
      toggle.setAttribute('aria-controls', nav.id);
      toggle.onclick = () => {
        body.classList.toggle('zb-folded');
        update(toggle);
        try {
          sessionStorage.setItem(
            'zb-sidebar',
            body.classList.contains('zb-folded') ? 'closed' : 'open',
          );
        } catch {}
      };
      try {
        body.classList.toggle('zb-folded', sessionStorage.getItem('zb-sidebar') === 'closed');
      } catch {}
      update(toggle);
      tools.append(toggle, document.createElement('span'));
      brand.after(tools);
    }
    if (tools.firstChild.getAttribute('aria-controls') !== nav.id)
      tools.firstChild.setAttribute('aria-controls', nav.id);
    const label =
      screen === 'platform'
        ? '平台管理'
        : ['admin', 'office'].includes(screen)
          ? body.dataset.adminPage === 'services'
            ? '系统管理'
            : ['accounts', 'onboarding'].includes(body.dataset.adminPage)
              ? '成员管理'
              : body.dataset.adminPage === 'profile'
                ? '个人设置'
                : '教务管理'
          : teacher
            ? '教学工作区'
            : '学习空间';
    const current = nav.querySelector('a[aria-current="page"]')?.textContent.trim();
    const trail =
      teacher && screen === 'catalog'
        ? '全部任教班级'
        : current && current !== label
          ? label + '　›　' + current
          : label;
    if (tools.lastChild.textContent !== trail) tools.lastChild.textContent = trail;
    const account = top.querySelector('.header-account');
    if (account && !account.querySelector('svg')) account.prepend(icon('account', 'zb-line'));
    for (const exit of top.querySelectorAll('.topbar-actions > button,.header-exit'))
      if (exit.textContent === '退出' && !exit.querySelector('svg'))
        exit.prepend(icon('exit', 'zb-line'));
  }
  // Keep row labels tied to the visible column names, including optional columns.
  function labelRow(row) {
    const heading = row.closest('table')?.tHead?.rows[0];
    if (!heading) return;
    for (const cell of row.cells)
      cell.dataset.label = heading.cells[cell.cellIndex]?.textContent || '';
  }
  // Links only select a view. The workspace still determines membership and loads its own rows.
  function taskNavigation(nav, role) {
    const course = nav.querySelector('a.role-nav-item');
    if (!course || !['TEACHER', 'STUDENT'].includes(role)) return;
    const teacher = role === 'TEACHER';
    const onHome = course.hasAttribute('aria-current');
    const start = new URL(course.href);
    const view = new URLSearchParams(location.search).get('view');
    const link = (label, scope) => {
      const a = document.createElement('a');
      a.className = 'role-nav-item';
      a.textContent = label;
      const url = new URL(start);
      if (scope) url.searchParams.set('view', scope);
      a.href = url.href;
      return a;
    };
    const home = link(teacher ? '教学工作台' : '学习首页');
    course.href = link('', 'courses').href;
    course.before(home);
    const shortcuts = teacher
      ? [link('待批作业', 'reviews'), link('学生求助', 'support')]
      : [link('学习计划', 'week'), link('教师反馈', 'feedback')];
    course.after(...shortcuts);
    if (teacher) {
      const extra = [...nav.querySelectorAll('a.role-nav-item')].filter(
        (a) => a !== home && a !== course && !shortcuts.includes(a),
      );
      if (extra.length) {
        const tools = document.createElement('details');
        tools.className = 'teacher-shortcuts';
        const caption = document.createElement('summary');
        caption.textContent = '跨班工具';
        tools.append(caption, ...extra);
        tools.open = extra.some((a) => a.hasAttribute('aria-current'));
        nav.querySelectorAll('.zb-nav-group').forEach((n) => n.remove());
        nav.append(tools);
      }
    }
    if (!onHome) return;
    course.removeAttribute('aria-current');
    const current = [course, ...shortcuts].find(
      (a) => new URL(a.href).searchParams.get('view') === view,
    );
    (current || home).setAttribute('aria-current', 'page');
  }
  window.zhibanDesign = { mark, landscape, decorate, labelRow, taskNavigation };
})();

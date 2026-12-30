/* Course chrome only. Every business read/write remains server-authorized. */
(() => {
  // Reuse the portal's local vector presentation on standalone course surfaces.
  if (!window.zhibanAdminShell && !document.querySelector('script[src="/zhiban/admin-shell.js"]')) {
    const presentation = document.createElement('script');
    presentation.src = '/zhiban/admin-shell.js';
    document.head.append(presentation);
  }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const path =
    /^\/zhiban\/(teacher|student)\/courses\/([0-9a-f-]{36})\/(settings|teachers|tools|agents|resources|grades|analytics|reminders|remediation|risk|concepts|learning-profile|attainment|auto-grading|evidence-profile|tutor|classroom-plan|pbl|learning-center)(?:\/([0-9a-f-]{36}))?$/.exec(
      location.pathname,
    );
  const input = new URLSearchParams(location.search);
  const authoringEntry = path?.[1] === 'teacher' && path?.[3] === 'agents';
  const toolsEntry = path?.[1] === 'student' && path?.[3] === 'tools';
  const surface = document.body.dataset.courseSurface;
  const resultEntry = surface === 'course-results';
  const embedded = resultEntry || !!path || input.has('course') || input.has('role');
  let role = path?.[1] ?? input.get('role');
  let course = path?.[2] ?? input.get('course');
  const tenant = input.get(path ? 'space' : 'tenant');
  const offering = input.get('offering');
  const section =
    path?.[3] ??
    {
      content: 'resources',
      'course-results': 'course-results',
      grading: 'grades',
      analytics: 'analytics',
      progress: 'grades',
      reminder: 'reminders',
      remediation: 'remediation',
      risk: 'risk',
      concept: 'concepts',
      learner: 'learning-profile',
      ema: 'evidence-profile',
      attainment: 'attainment',
      'auto-grading': 'auto-grading',
      tutor: 'tutor',
      flow: 'classroom-plan',
      pbl: 'pbl',
    }[surface];
  const query = path
    ? new URLSearchParams({ tenant, offering, course, role }).toString()
    : location.search;
  let authorizedOffering = null,
    authorizedInfo = null;
  const dirty = new Map();
  let leaving = false;
  const setDirty = (key, value, root) => {
    if (value) {
      dirty.set(key, root);
      leaving = false;
    } else dirty.delete(key);
  };
  document.addEventListener(
    'click',
    (event) => {
      const control = event.target.closest?.('a[href],button');
      if (!control || !dirty.size || control.disabled || event.defaultPrevented) return;
      // A fixed source opens separately and leaves the current draft in place.
      // Keep the unload guard armed on the original page.
      if (
        control.matches(
          '#tutor :is(.tutor-lookup,.kb-results,.kb-catalog) a[target="_blank"][rel~="noopener"]',
        )
      )
        return;
      if (control.dataset.courseLogout || control.closest('dialog[data-course-logout-dialog]'))
        return;
      if (
        control.tagName === 'BUTTON' &&
        control.dataset.courseInPlace === 'content-adoption' &&
        control.closest('.lesson-panel')
      )
        return;
      if (
        control.tagName === 'BUTTON' &&
        [...dirty.values()].some((root) => root?.contains(control))
      )
        return;
      if (!confirm('有未保存的修改，确认放弃修改并离开？')) {
        event.preventDefault();
        event.stopImmediatePropagation();
      } else if (control.tagName === 'A') leaving = true;
    },
    true,
  );
  window.addEventListener('beforeunload', (event) => {
    if (dirty.size && !leaving) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const classroomContext =
    /^#classroom-resource-([0-9a-f-]{36})-([1-9][0-9]{0,14})-([0-9a-f-]{36})$/.exec(location.hash);
  const href = (part = '') =>
    `/zhiban/${role}/courses/${course}${part ? '/' + part : ''}?space=${tenant}&offering=${offering}${part === 'agents' && input.get('aiCourse') === course ? '&aiCourse=' + course : ''}`;
  if (classroomContext) {
    const addReturn = () => {
      const a = el('a', '返回本次课堂', 'button secondary');
      a.href =
        href(role === 'teacher' ? 'classrooms' : 'coursework') +
        '#classroom-' +
        classroomContext[3];
      document.body.prepend(a);
    };
    if (document.readyState === 'loading')
      document.addEventListener('DOMContentLoaded', addReturn, { once: true });
    else addReturn();
  }
  // Presentation adapter for the existing content bundle. Never changes content or authorization.
  // Keeping the installed bundle immutable lets the current disposable classroom stay running.
  if (surface === 'content') {
    const root = document.querySelector('main#root');
    if (root) {
      const teacherNote = '编辑草稿后保存，再显式发布。预览不产生学习完成或成绩。';
      const readerNote = '这里只展示已发布讲义。阅读预览不代表已完成作答或获得成绩。';
      const teacherEmpty = '选择教学内容以查看或编辑。';
      const readerEmpty = '请选择已发布讲义进行阅读。';
      const adapt = () => {
        const canEdit = !!root.querySelector('input[aria-label="新内容标题"]');
        for (const p of root.querySelectorAll(
          ':scope > p:not([role]), :scope > .content-layout > .content-editor > p:not([role])',
        )) {
          const text = p.textContent;
          const next = [teacherNote, readerNote].includes(text)
            ? canEdit
              ? teacherNote
              : readerNote
            : [teacherEmpty, readerEmpty].includes(text)
              ? canEdit
                ? teacherEmpty
                : readerEmpty
              : null;
          if (next && next !== text) p.textContent = next;
        }
      };
      const observer = new MutationObserver(adapt);
      observer.observe(root, { childList: true, subtree: true, characterData: true });
      adapt();
      window.addEventListener('pagehide', () => observer.disconnect(), { once: true });
    }
  }
  async function bootstrap() {
    if (!embedded) return true;
    const main = document.querySelector('main');
    const loading = el('p', '正在确认课程访问权限…', 'loading');
    main.hidden = true;
    main.before(loading);
    try {
      const keys = [...input.keys()].sort().join(',');
      const gradeCourse = input.get('gradeCourse'),
        supportFrom = input.get('supportFrom'),
        hubCourse = input.get('hubCourse'),
        aiCourse = input.get('aiCourse'),
        toolsCourse = input.get('toolsCourse');
      const expected = path
        ? [
            'offering',
            'space',
            ...(gradeCourse !== null ? ['gradeCourse'] : []),
            ...(supportFrom !== null ? ['supportFrom'] : []),
            ...(hubCourse !== null ? ['hubCourse'] : []),
            ...(aiCourse !== null ? ['aiCourse'] : []),
            ...(authoringEntry && uuid.test(input.get('chapter') ?? '') ? ['chapter'] : []),
            ...(toolsCourse !== null ? ['toolsCourse'] : []),
            ...(role === 'student' && section === 'learning-center' && input.get('textOnly') === '1'
              ? ['textOnly']
              : []),
          ]
            .sort()
            .join(',')
        : resultEntry
          ? uuid.test(input.get('attempt') ?? '')
            ? 'attempt,offering,tenant'
            : 'offering,tenant'
          : 'course,offering,role,tenant';
      if (
        gradeCourse !== null &&
        (!path ||
          section !== 'grades' ||
          !uuid.test(gradeCourse) ||
          gradeCourse !== course ||
          supportFrom !== null)
      )
        throw new Error('成绩返回地址无效，请从成绩入口进入。');
      if (
        supportFrom !== null &&
        (!path ||
          !['profile', 'support'].includes(supportFrom) ||
          ![
            'grades',
            'learning-profile',
            'concepts',
            'risk',
            'reminders',
            'remediation',
            'analytics',
          ].includes(section))
      )
        throw new Error('学习支持返回地址无效，请从课程入口进入。');
      if (
        hubCourse !== null &&
        (supportFrom === null || hubCourse !== course || !uuid.test(hubCourse))
      )
        throw new Error('学习支持返回地址无效，请从课程入口进入。');
      if (aiCourse !== null && (!authoringEntry || aiCourse !== course || !uuid.test(aiCourse)))
        throw new Error('备课返回地址无效，请从课程入口进入。');
      if (authoringEntry && (!tenant || !offering))
        throw new Error('请先选择备课课程所在空间和教学班。');
      if (
        toolsCourse !== null &&
        (!toolsEntry || toolsCourse !== course || !uuid.test(toolsCourse))
      )
        throw new Error('辅导返回地址无效，请从课程入口进入。');
      if (toolsEntry && (!tenant || !offering))
        throw new Error('请先选择辅导课程所在空间和教学班。');
      if (surface === 'course-administration' && (!tenant || !offering))
        throw new Error('请先在我的课程选择教学班，再进入课程设置或任教名单。');
      const expectedRole = toolsEntry
        ? ['student']
        : authoringEntry
          ? ['teacher']
          : [
                'content',
                'remediation',
                'concept',
                'learner',
                'ema',
                'attainment',
                'auto-grading',
                'tutor',
                'flow',
                'pbl',
              ].includes(surface)
            ? ['teacher', 'student']
            : [['progress', 'reminder'].includes(surface) ? 'student' : 'teacher'];
      if (
        keys !== expected ||
        (!resultEntry && (!expectedRole.includes(role) || !uuid.test(course ?? ''))) ||
        ![tenant, offering].every((x) => uuid.test(x ?? '')) ||
        (path?.[4] && !uuid.test(path[4]))
      )
        throw new Error('课程地址无效，请从课程列表进入。');
      const response = await fetch(
        `/api/zhiban/workspace/${tenant}/courses?q=${offering}&limit=50`,
        {
          headers: { 'x-zhiban-request': 'identity-v1' },
          credentials: 'same-origin',
          cache: 'no-store',
          signal: AbortSignal.timeout(10000),
        },
      );
      if (!response.ok)
        throw new Error(
          response.status === 401
            ? '登录已失效，请返回工作台登录。'
            : '当前课程不可访问，或课程关系已变化。',
        );
      const data = await response.json();
      // The original results URL carries only the offering. Use the current authorized roster.
      if (resultEntry && data.mode === 'MEMBER') {
        const current = data.rows.find(
          (row) => row.id === offering && ['TEACHER', 'STUDENT'].includes(row.mode),
        );
        course = current?.course_id;
        role = current?.mode.toLowerCase();
        if (!role || !uuid.test(course ?? '')) throw new Error('当前课程不可访问。');
      }
      const o =
        data.mode === 'MEMBER' &&
        data.rows.find(
          (row) =>
            row.id === offering && row.course_id === course && row.mode === role.toUpperCase(),
        );
      if (!o) throw new Error('当前课程不可访问，或课程关系已变化。');
      authorizedOffering = Object.freeze({ id: o.id, status: o.status });
      authorizedInfo = Object.freeze({ ...o });
      document.body.classList.add('portal');
      if (role === 'teacher') document.body.dataset.teachingWorkspace = 'true';
      document.body.dataset.screen = 'course';
      const top = document.querySelector('.topbar');
      const brand = top.querySelector('.brand');
      brand.textContent = '智伴·创学';
      brand.href = `/zhiban?space=${tenant}`;
      top.querySelector('.local').textContent =
        role === 'teacher' ? '教师课程工作区' : '学生课程工作区';
      const wrap = el('section', undefined, `course-workspace ${role}-course`);
      const hero = el('header', undefined, 'course-hero');
      const copy = el('div', undefined, 'course-hero-copy');
      const titleLine = el('div', undefined, 'course-title-line');
      titleLine.append(el('h1', o.course_name));
      const back = el('a', '我的课程', 'button secondary');
      const icon = window.zhibanMemberPresentation?.icon;
      if (icon) back.prepend(icon('arrow', 'course-back-icon'));
      back.href = `/zhiban?space=${tenant}`;
      if (section === 'grades' && (gradeCourse || location.hash === '#gradebook-entry')) {
        back.textContent = '返回全局成绩入口';
        if (icon) back.prepend(icon('arrow', 'course-back-icon'));
        back.href = `/zhiban/${role}/grades?space=${tenant}${gradeCourse ? '&courseId=' + gradeCourse : ''}`;
      }
      copy.append(
        back,
        titleLine,
        el('p', `课程代码：${o.course_code ?? o.code}　学期：${o.term_name}`),
      );
      hero.append(copy);
      const titleBadges = el('span', undefined, 'course-title-badges');
      titleBadges.append(
        el(
          'span',
          o.status === 'OPEN' ? '进行中' : '已结束',
          `course-status${o.status === 'OPEN' ? ' is-open' : ''}`,
        ),
        el(
          'span',
          role === 'teacher'
            ? o.teacher_role === 'RESPONSIBLE'
              ? '责任教师'
              : '辅导教师'
            : '学生',
          'course-role',
        ),
      );
      titleLine.append(titleBadges);
      if (role === 'teacher' && o.can_manage_content && section !== 'settings') {
        const settings = el('a', '课程设置', 'button secondary course-settings-link');
        settings.href = `/zhiban/teacher/courses/${course}/settings?space=${tenant}&offering=${o.id}`;
        hero.append(settings);
      }

      const body = el('div', undefined, 'course-body');
      const nav = el('nav', undefined, 'course-inner-nav');
      nav.setAttribute('aria-label', '课程内导航');
      const items =
        role === 'teacher'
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
      for (const [part, label] of items) {
        if (
          !o.can_manage_content &&
          ['agents', 'settings', 'auto-grading', 'classroom-plan'].includes(part)
        )
          continue;
        const a = el('a', label);
        a.dataset.destination = part;
        a.href =
          part === 'course-results'
            ? `/zhiban/course-results?tenant=${tenant}&offering=${offering}`
            : href(part);
        if (part === section || (role === 'student' && part === 'tools' && section === 'tutor'))
          a.setAttribute('aria-current', 'page');
        nav.append(a);
      }
      main.classList.add('course-panel', 'course-surface');
      main.dataset.section = section;
      if (surface === 'grading') {
        const total = document.getElementById('final-grades');
        if (total) {
          total.hidden = true;
          main.append(total);
        }
      }
      // The course name is the page h1; static subpage headings remain h2.
      for (const heading of main.querySelectorAll('h1')) {
        const replacement = el('h2');
        for (const attribute of heading.attributes)
          replacement.setAttribute(attribute.name, attribute.value);
        replacement.append(...heading.childNodes);
        heading.replaceWith(replacement);
      }
      main.removeAttribute('hidden');
      loading.replaceWith(wrap);
      body.append(nav, main);
      wrap.append(hero, body);
      document.dispatchEvent(new Event('zhiban-course-ready'));
      document.title = `${o.course_name} · ${items.find(([part]) => part === section)?.[1] ?? '课程工作区'}`;
      const channel =
        typeof BroadcastChannel === 'function' ? new BroadcastChannel('zhiban-session') : null;
      const logout = el('button', '退出', 'button secondary header-exit');
      logout.type = 'button';
      logout.dataset.courseLogout = 'true';
      const sessionNotice = el('span');
      sessionNotice.setAttribute('role', 'status');
      top.querySelector('.local')?.remove();
      top.querySelectorAll('.header-exit').forEach((button) => button.remove());
      top.append(logout, sessionNotice);
      let signingOut = false;
      logout.onclick = async () => {
        if (signingOut) return;
        signingOut = true;
        logout.disabled = true;
        if (dirty.size) {
          const confirmed = await new Promise((resolve) => {
            const dialog = el('dialog');
            dialog.dataset.courseLogoutDialog = 'true';
            dialog.setAttribute('aria-label', '退出登录确认');
            dialog.append(el('p', '有未保存修改。退出将放弃这些修改，已保存的作答和成绩会保留。'));
            const finish = (value) => {
              dialog.close();
              dialog.remove();
              resolve(value);
            };
            const stay = el('button', '取消，继续编辑', 'button secondary');
            stay.type = 'button';
            stay.onclick = () => finish(false);
            const leave = el('button', '放弃未保存修改并退出', 'button primary');
            leave.type = 'button';
            leave.onclick = () => finish(true);
            dialog.oncancel = (event) => {
              event.preventDefault();
              finish(false);
            };
            dialog.append(stay, leave);
            document.body.append(dialog);
            dialog.showModal();
            stay.focus();
          });
          if (!confirmed) {
            signingOut = false;
            logout.disabled = false;
            logout.focus();
            return;
          }
        }
        sessionNotice.textContent = '正在退出…';
        const headers = { 'x-zhiban-request': 'identity-v1' };
        const leave = () => {
          dirty.clear();
          leaving = true;
          main.hidden = true;
          channel?.postMessage('session-changed');
          location.replace('/zhiban');
        };
        try {
          const csrf = await fetch('/api/zhiban/identity/csrf', {
            headers,
            credentials: 'same-origin',
            cache: 'no-store',
            signal: AbortSignal.timeout(10000),
          });
          if (csrf.status === 401) {
            leave();
            return;
          }
          if (!csrf.ok) throw Error('csrf');
          const token = (await csrf.json()).csrfToken;
          if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw Error('csrf');
          const response = await fetch('/api/zhiban/identity/logout', {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json', 'x-zhiban-csrf': token },
            credentials: 'same-origin',
            cache: 'no-store',
            body: '{}',
            signal: AbortSignal.timeout(10000),
          });
          if (!response.ok && response.status !== 401) throw Error('logout');
          leave();
        } catch {
          sessionNotice.textContent = '退出未完成，请重试。';
          signingOut = false;
          logout.disabled = false;
        }
      };
      if (channel)
        channel.onmessage = () => {
          dirty.clear();
          leaving = true;
          channel.close();
          location.reload();
        };
      window.addEventListener(
        'pagehide',
        () => {
          dirty.clear();
          channel?.close();
        },
        { once: true },
      );
      return true;
    } catch (error) {
      main.remove();
      loading.className = 'notice';
      loading.textContent = error.message;
      const back = el('a', '返回工作台');
      back.href = '/zhiban';
      loading.after(back);
      if (authoringEntry && uuid.test(course)) {
        const select = el('a', '返回教师 AI 备课课程列表');
        select.href = `/zhiban/teacher/agents?${uuid.test(tenant ?? '') ? 'space=' + tenant + '&' : ''}courseId=${course}`;
        back.after(select);
      }
      if (toolsEntry && uuid.test(course)) {
        const select = el('a', '返回 AI 学习辅导课程列表');
        select.href = `/zhiban/student/tools?${uuid.test(tenant ?? '') ? 'space=' + tenant + '&' : ''}courseId=${course}`;
        back.after(select);
      }
      return false;
    }
  }
  window.zhibanCoursePage = {
    query,
    embedded,
    authoringEntry,
    href,
    setDirty,
    observationTabs(enrollment, active) {
      const nav = el('nav', undefined, 'observation-tabs');
      nav.setAttribute('aria-label', '学生观察');
      for (const [part, text] of [
        ['learning-profile', '观察记录'],
        ['evidence-profile', '学习证据与 EMA'],
        ['analytics', '返回待跟进'],
      ]) {
        const a = el('a', text);
        a.href =
          href(part) +
          (part === 'analytics' ? '#followups' : enrollment ? '#student-' + enrollment : '');
        if (part === active) a.setAttribute('aria-current', 'page');
        nav.append(a);
      }
      return nav;
    },
    get info() {
      return authorizedInfo;
    },
    get offering() {
      return authorizedOffering;
    },
    ready: bootstrap(),
  };
  // Skip the slide editor, export libraries and media on a metered lecture read.
  if (document.querySelector('meta[name="zhiban-content-loader"]')) {
    const full = () => {
      const script = el('script');
      script.src = '/zhiban/content-client.js';
      script.onerror = () =>
        document.getElementById('root')?.append(el('p', '图文版加载失败，请刷新重试。'));
      document.head.append(script);
    };
    const net = navigator.connection;
    const compact =
      path &&
      role === 'student' &&
      section === 'learning-center' &&
      (input.get('textOnly') === '1' ||
        net?.saveData ||
        ['slow-2g', '2g'].includes(net?.effectiveType));
    if (!compact) full();
    else
      void window.zhibanCoursePage.ready.then(async (ready) => {
        if (!ready) return;
        const root = document.getElementById('root');
        const back = el('a', '返回课程目录');
        back.href = href();
        const original = el('button', '查看图文原版');
        original.type = 'button';
        original.onclick = () => {
          root.replaceChildren(el('p', '正在加载图文原版…'));
          full();
        };
        const read = async (url, headers = {}) => {
          const response = await fetch(url, {
            headers: { 'x-zhiban-request': 'identity-v1', ...headers },
            cache: 'no-store',
            signal: AbortSignal.timeout(20000),
          });
          if (!response.ok) throw Error();
          return response.json();
        };
        root.replaceChildren(el('p', '正在核对讲义版本…'));
        try {
          const data = await read(
            '/api/zhiban/learning/' + tenant + '/offerings/' + offering + '/outline',
          );
          if (data.mode !== 'STUDENT') throw Error();
          const units = data.chapters.flatMap((ch) => ch.units);
          const unit = path[4] ? units.find((u) => u.id === path[4]) : units[0];
          if (!unit || unit.kind !== 'LECTURE') {
            full();
            return;
          }
          const resource = data.resources.find(
            (r) => r.id === unit.target && r.state === 'PUBLISHED' && !r.quarantined,
          );
          if (!resource) throw Error();
          const preview = await read(
            '/api/zhiban/content/' +
              tenant +
              '/offerings/' +
              offering +
              '/resources/' +
              unit.target +
              '/preview?source=published',
            {
              accept: 'application/vnd.zhiban.lecture-text+json',
              ...(resource.publication?.publication_no
                ? { 'x-zhiban-publication-version': String(resource.publication.publication_no) }
                : {}),
            },
          );
          const article = el('article', undefined, 'outline-lecture-page');
          article.append(el('h2', unit.title), el('p', '文字模式 · 图片需切回原版查看'));
          if (window.zhibanWorkspace?.activityMoment && preview.pages?.length) {
            const sample = el('button', '即时自评', 'button secondary');
            sample.type = 'button';
            sample.onclick = () =>
              window.zhibanWorkspace.activityMoment(tenant, {
                source: resource.interactive ? 'INTERACTIVE' : 'LECTURE',
                offering_id: offering,
                id: unit.target,
                version: Number(resource.publication.publication_no),
                title: unit.title,
              });
            article.append(sample);
          }
          if (!preview.pages?.length)
            article.append(el('p', '本课件没有可用的文字讲义，请切回原版。'));
          else
            preview.pages.forEach((text, index) => {
              article.append(el('h3', '第 ' + (index + 1) + ' 页'));
              for (const line of (text || '本页需切回原版查看。').split('\n'))
                article.append(el('p', line));
            });
          root.replaceChildren(original, article, back);
        } catch {
          root.replaceChildren(
            el('p', '无法核对当前文字版，请检查网络或返回课程确认访问权限。'),
            original,
            back,
          );
        }
      });
  }
})();

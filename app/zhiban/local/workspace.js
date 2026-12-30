/* Course workspace with private learning arrangements. A listed course is never an authorization capability. */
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
  const difficulties = {
    KNOWLEDGE: '知识理解',
    TIME: '时间安排',
    METHOD: '学习方法',
    TOOLS: '数字工具使用',
    REQUIREMENTS: '任务要求理解',
    TEAM: '协作',
    RESOURCES: '学习资源不足',
    OTHER: '其他困难',
  };
  const impactLabels = ['能继续学习', '有些费力', '部分步骤受阻', '关键步骤受阻', '暂时无法继续'];
  function impactField() {
    const field = supportField('对当前任务的影响（选填，教师可见）', { '': '暂不说明' });
    impactLabels.forEach((label, i) => field.input.add(new Option(label, String(i + 1))));
    return field;
  }
  const strategies = {
    EXPLAIN: '解释概念',
    EXAMPLE: '举例说明',
    HINT: '分层提示',
    STEPS: '拆分任务',
    PLAN: '调整学习计划',
    PRACTICE: '补充练习',
    REMEDIATION: '补救学习',
    FOLLOW_UP: '人工跟进',
  };
  const supportStates = {
    PENDING: '待教师回应',
    WAITING: '待学生反馈',
    REVIEW: '待复核',
    MORE: '需要继续支持',
    CLOSED: '已结案',
  };
  const stepNames = {
    SEND: '求助摘要',
    REPLY: '教师回应',
    RECEIVED: '学生已收到回应',
    ADOPTED: '学生已采用建议',
    RESOLVED: '学生认为已解决',
    MORE: '仍需支持',
    REVIEW: '教师复核',
    CLOSE: '教师复核结案',
  };
  const supportField = (name, choices, max = 800) => {
    const input = el(choices ? 'select' : 'textarea');
    if (choices)
      for (const [value, text] of Object.entries(choices)) input.add(new Option(text, value));
    else {
      input.maxLength = max;
      input.rows = 3;
    }
    const label = el('label', name);
    label.append(input);
    return { label, input };
  };
  async function supportFetch(path, payload, abort, tutor = false) {
    const signal = AbortSignal.any([abort, AbortSignal.timeout(12000)]);
    const headers = { 'x-zhiban-request': 'identity-v1' };
    const read = window.zhibanMemberPresentation?.read || fetch;
    const init = { headers, cache: 'no-store', signal };
    if (payload) {
      const csrf = await read('/api/zhiban/identity/csrf', init);
      if (!csrf.ok) throw Object.assign(Error(), { status: csrf.status });
      headers['x-zhiban-csrf'] = (await csrf.json()).csrfToken;
      headers['Content-Type'] = 'application/json';
      if (tutor) headers['x-zhiban-command'] = crypto.randomUUID();
      init.method = 'POST';
      init.body = JSON.stringify(payload);
    }
    const res = await (payload ? fetch : read)(path, init);
    if (!res.ok) throw Object.assign(Error(), { status: res.status });
    return res.json();
  }
  function courseHeat(tenant, offering, caption, staff, refresh = () => {}) {
    const dialog = el('dialog', undefined, 'zb-support zb-course-heat'),
      header = el('header'),
      body = el('div'),
      ac = new AbortController();
    if (staff) dialog.classList.add('teacher-trend');
    const title = staff ? '班级韧性热力图' : '我的学习韧性热力图';
    dialog.dataset.offering = offering;
    dialog.setAttribute('aria-label', title);
    header.append(
      el('strong', title),
      button('关闭', () => dialog.close()),
    );
    dialog.append(header, body);
    dialog.onclose = () => {
      ac.abort();
      dialog.remove();
    };
    for (const event of ['pagehide', 'hashchange', 'popstate'])
      window.addEventListener(event, () => dialog.close(), { once: true, signal: ac.signal });
    document.body.append(dialog);
    dialog.showModal();
    // Keep view preferences only for the current dialog and its fixed offering.
    let scene = '',
      resizeHeat = null,
      offset = 0;
    async function load() {
      if (!dialog.open) return;
      resizeHeat?.();
      body.replaceChildren(el('p', '正在核对教学班与活动版本…'));
      try {
        const data = await supportFetch(
          '/api/zhiban/workspace/' + tenant + '/support',
          { action: 'TREND', offering },
          ac.signal,
        );
        if (!dialog.open) return;
        if (data.teacher !== staff) throw Error();
        const dates = new Map(data.days.map((row) => [row.day, row]));
        const metrics = [
          ['SEND', '主动求助'],
          ['REPLY', '教师回应'],
          ['MORE', '仍需支持'],
          ['ADOPTED', '采用建议'],
          ['ENTER', '进入课堂任务'],
          ['SUBMIT', '首次提交'],
          ['RETRY', '再次提交'],
          ['RESOLVED', '自报解决'],
          ['REVIEW', '继续观察'],
          ['CLOSE', '复核结案'],
        ];
        if (!staff)
          metrics.unshift(['confidence', '信心'], ['difficulty', '困难'], ['mood', '心情']);
        const day = (i) =>
          new Date(Date.parse(data.today + 'T00:00:00Z') - 86400000 * i).toISOString().slice(0, 10);
        const count = (start, key) =>
          Array.from({ length: 7 }, (_, i) => dates.get(day(i + start))?.[key] || 0).reduce(
            (a, b) => a + b,
            0,
          );
        body.replaceChildren(
          el('h2', caption),
          el(
            'p',
            staff
              ? '本班近 30 天 · 不含私人自评。进入任务不代表出勤或完成。'
              : '仅本人可见。信心、困难和心情取所选场景当天最后一次自评（1–5），不计成绩。',
          ),
          el(
            'small',
            '当前在班 · 近 30 天（北京时间）。自评按当前版本，求助保留发起时的版本。事件按次数计，5 次起同色。— 表示无记录。颜色不代表能力或风险。',
          ),
        );
        if (staff) {
          const details = el('details');
          const note = body.lastElementChild;
          note.textContent =
            '北京时间。求助按发起时的版本统计，5 次起同色。— 表示无记录，颜色不表示能力或风险。';
          details.append(el('summary', '统计口径'), note);
          body.append(details);
        }
        const rows = el('div'),
          out = el('output', '点按数字查看日期与含义。'),
          nav = el('div', undefined, 'heat-nav'),
          span = el('strong');
        if (staff && data.course)
          body.append(
            link(
              '打开支持矩阵与恢复轨迹',
              courseHref('teacher', data.course, tenant, offering, 'analytics') + '#resilience',
            ),
          );
        const readings = el('p', undefined, 'zb-personal-change');
        const filter = el('select');
        if (!staff) {
          for (const [code, label] of Object.entries({
            '': '全部场景',
            COURSEWORK: '作业与测验',
            LECTURE: '讲义阅读',
            INTERACTIVE: '交互课件',
            CLASSROOM: '课堂任务',
          }))
            filter.add(new Option(label, code));
          const caption = el('label', '个人自评范围（仅筛选前三行）');
          caption.append(filter);
          body.append(caption, readings);
          filter.value = scene;
        }
        const widthQuery = matchMedia('(max-width: 560px)');
        let size = widthQuery.matches ? 4 : 7;
        offset = Math.floor(offset / size) * size;
        const older = button('更早', () => {
            offset += size;
            draw();
          }),
          newer = button('更近', () => {
            offset -= size;
            draw();
          });
        nav.append(older, span, newer);
        const draw = () => {
          if (!staff) {
            const rated = data.days
              .map((r) => (filter.value ? r.contexts?.[filter.value] : r))
              .filter((r) => r?.confidence)
              .slice(-2);
            readings.textContent = !rated.length
              ? '该范围近 30 天没有填写自评，缺失不作判断。'
              : (rated.length === 1 ? '最近一次' : '最近两个自评日（前 → 后）') +
                ' · ' +
                metrics
                  .slice(0, 3)
                  .map(([k, n]) => n + ' ' + rated.map((r) => r[k]).join(' → '))
                  .join('　') +
                '。青色越深，信心或心情自评分越高；琥珀色越深，困难越大。';
          }
          const days = Array.from({ length: Math.min(size, 30 - offset) }, (_, i) =>
            day(offset + i),
          ).reverse();
          older.disabled = offset + size >= 30;
          newer.disabled = offset === 0;
          span.textContent = days[0].slice(5) + ' 至 ' + days.at(-1).slice(5);
          out.textContent = '点按数字查看日期与含义。';
          const table = el('table'),
            head = el('tr');
          table.setAttribute('aria-label', title);
          head.append(el('th', '日期'), ...days.map((d) => el('th', d.slice(5))));
          table.append(head);
          for (const [key, name] of metrics) {
            const tr = el('tr'),
              th = el('th', name);
            th.scope = 'row';
            tr.append(th);
            for (const d of days) {
              const row = dates.get(d),
                v =
                  filter.value && /^[a-z]/.test(key)
                    ? row?.contexts?.[filter.value]?.[key]
                    : row?.[key],
                cell = el('td');
              if (v == null) cell.textContent = '—';
              else {
                const text = d + ' · ' + name + ' ' + v + (/^[a-z]/.test(key) ? ' / 5' : ' 次');
                const tile = button(String(v), () => {
                  out.textContent = text;
                });
                tile.className = 'heat-tile';
                tile.dataset.metric = key;
                tile.dataset.level = String(Math.min(5, v));
                tile.setAttribute('aria-label', text);
                cell.append(tile);
              }
              tr.append(cell);
            }
            table.append(tr);
          }
          rows.replaceChildren(table);
        };
        filter.onchange = () => {
          scene = filter.value;
          draw();
        };
        if (data.days.length) {
          const resize = () => {
            size = widthQuery.matches ? 4 : 7;
            offset = Math.floor(offset / size) * size;
            draw();
          };
          widthQuery.addEventListener('change', resize, { signal: ac.signal });
          resizeHeat = () => widthQuery.removeEventListener('change', resize);
          draw();
          body.append(
            el(
              'p',
              '近 7 天仍需支持 ' + count(0, 'MORE') + ' 次，前 7 天 ' + count(7, 'MORE') + ' 次。',
            ),
            nav,
            rows,
            out,
          );
        } else body.append(el('p', '近 30 天暂无记录。'));
        body.append(
          el('h3', staff ? '优先跟进' : '我的进行中求助'),
          el('small', '不限发起日期。优先显示再次求助、待回应和待复核事项。'),
        );
        if (!data.queue.length) body.append(el('p', '暂无进行中的求助。'));
        for (const item of data.queue) {
          const row = el('section'),
            text = el('div');
          text.append(
            el('strong', [item.student_name, item.title].filter(Boolean).join(' · ')),
            el(
              'small',
              [
                supportStates[item.state],
                difficulties[item.category],
                new Date(Number(item.updated_at)).toLocaleDateString('zh-CN', {
                  timeZone: 'Asia/Shanghai',
                }),
              ]
                .filter(Boolean)
                .join(' · '),
            ),
          );
          row.append(
            text,
            button(staff ? '核对与跟进' : '查看回应', () =>
              activitySupport(tenant, item, async () => {
                // Both projections authenticate the same session. Finish TREND before inbox.
                await load();
                refresh();
              }),
            ),
          );
          body.append(row);
        }
        if (data.more) body.append(el('p', '仅列前 10 项，完整记录请在工作台求助列表查看。'));
        body.append(button('刷新热力图', load));
      } catch {
        body.replaceChildren(
          el('p', '无法读取当前教学班，请核对选课或任教状态。'),
          button('重新读取', load),
        );
      }
    }
    void load();
  }
  function activityMoment(tenant, r) {
    const dialog = el('dialog', undefined, 'zb-support'),
      body = el('div'),
      notice = el('p', '', 'support-status'),
      header = el('header'),
      ac = new AbortController();
    const stages = {
      START: r.source === 'CLASSROOM' ? '进入任务前' : '开始前',
      PRACTICE:
        { LECTURE: '阅读中', INTERACTIVE: '互动练习中', CLASSROOM: '已进入课堂任务' }[r.source] ||
        '练习中',
      SUBMITTED: '提交后',
      FEEDBACK: '收到反馈',
      RETRY: '再次练习',
    };
    const messages = {
      SKIPPED: '今天已跳过',
      DONE: '本阶段已记录',
      LIMIT: '今天已达到三次上限',
      EXPIRED: '本阶段采样已过期',
      OPEN: '可开始自评',
      ACTIVE: '请按此刻感受填写',
    };
    const tips = {
      TEACHER: '可通过学习求助联系教师。',
      TUTOR: '可通过学习求助获取分步提示。',
      PAUSE: '可以休息一下，稍后继续。',
      PRACTICE: '试着独立完成下一步。',
    };
    dialog.setAttribute('aria-label', '即时自评');
    header.append(
      el('strong', '即时自评'),
      button('关闭', () => dialog.close()),
    );
    notice.setAttribute('role', 'status');
    dialog.append(header, body, notice);
    let busy = false,
      timer;
    dialog.onclose = () => {
      clearInterval(timer);
      ac.abort();
      dialog.remove();
    };
    for (const event of ['pagehide', 'hashchange', 'popstate'])
      window.addEventListener(event, () => dialog.close(), { once: true, signal: ac.signal });
    document.body.append(dialog);
    dialog.showModal();
    async function run(decision = 'VIEW', token, ratings = null) {
      if (busy) return;
      busy = true;
      for (const control of body.querySelectorAll('button,select')) control.disabled = true;
      clearInterval(timer);
      notice.textContent = decision === 'VIEW' ? '正在读取…' : '正在保存…';
      try {
        const data = await supportFetch(
          '/api/zhiban/workspace/' + tenant + '/support',
          {
            offering: r.offering_id,
            activity: r.id,
            version: r.version,
            ...(r.source ? { source: r.source } : {}),
            action: 'MOMENT',
            decision,
            ...(token ? { token, ratings } : {}),
          },
          ac.signal,
        );
        if (!dialog.open) return;
        notice.textContent = messages[data.state];
        body.replaceChildren(
          el('h2', r.title + ' · ' + stages[data.stage]),
          el(
            'p',
            '自愿填写，仅本人可见，不计成绩，不用于研究。' +
              (r.source
                ? '每阶段每天一次，不计出勤或完成。'
                : '每项活动每天最多三个阶段，每阶段一次。') +
              '开始后请在 15 分钟内填写。',
          ),
        );
        const act = (label, d) => button(label, () => run(d, data.token));
        if (data.state === 'OPEN') body.append(act('开始即时自评', 'BEGIN'));
        if (data.state === 'ACTIVE') {
          const form = el('form'),
            time = el('p'),
            submit = el('button', '保存自评', 'button primary');
          submit.type = 'submit';
          for (const [name, text] of [
            ['confidence', '信心'],
            ['difficulty', '困难程度'],
            ['mood', '心情'],
          ]) {
            const label = el('label', text),
              select = el('select');
            select.name = name;
            select.required = true;
            select.add(new Option('请选择', ''));
            for (let i = 1; i <= 5; i++)
              select.add(
                new Option(
                  String(i) +
                    (i === 1
                      ? name === 'mood'
                        ? ' · 很差'
                        : ' · 很低'
                      : i === 5
                        ? name === 'mood'
                          ? ' · 很好'
                          : ' · 很高'
                        : ''),
                  String(i),
                ),
              );
            label.append(select);
            form.append(label);
          }
          const until = Date.now() + data.remaining;
          const tick = () => {
            const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
            time.textContent = seconds
              ? '剩余 ' + Math.floor(seconds / 60) + ' 分 ' + (seconds % 60) + ' 秒'
              : '采样已过期';
            if (!seconds) {
              clearInterval(timer);
              submit.disabled = true;
              void run();
            }
          };
          timer = setInterval(tick, 1000);
          tick();
          form.onsubmit = (e) => {
            e.preventDefault();
            void run(
              'ANSWER',
              data.token,
              Object.fromEntries(Array.from(new FormData(form), ([k, v]) => [k, Number(v)])),
            );
          };
          form.append(time, submit);
          body.append(form);
        }
        if (['OPEN', 'ACTIVE'].includes(data.state)) body.append(act('本活动今天跳过', 'SKIP'));
        if (data.suggestion)
          body.append(
            el(
              'p',
              r.source && ['TEACHER', 'TUTOR'].includes(data.suggestion)
                ? '先记下卡住的步骤，回看示例，仍有疑问可联系任课教师。'
                : tips[data.suggestion],
            ),
          );
        if (data.suggestion || (r.source && data.state !== 'ACTIVE'))
          body.append(
            button('学习求助', () => {
              dialog.close();
              activitySupport(tenant, { ...r, context_source: r.source });
            }),
          );
        const log = el('details');
        log.append(el('summary', '我的记录 · 近 30 天（北京时间）'));
        if (!data.history.length) log.append(el('p', '还没有记录。'));
        for (const h of data.history) {
          const t = new Date(h.at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }),
            v = h.ratings;
          log.append(
            el(
              'p',
              t +
                ' · ' +
                stages[h.stage] +
                ' · ' +
                (v
                  ? '信心 ' + v.confidence + ' / 困难 ' + v.difficulty + ' / 心情 ' + v.mood
                  : h.status === 'SKIP'
                    ? '已跳过'
                    : messages[h.status]),
            ),
          );
        }
        body.append(
          log,
          button('本班学习热力图', () =>
            courseHeat(tenant, r.offering_id, '本教学班 · 学习与支持', false),
          ),
        );
      } catch (e) {
        body.replaceChildren(button('重新读取', () => run()));
        notice.textContent =
          e.status === 409
            ? '活动或采样状态已变化，请重新读取。'
            : e.status === 403
              ? '当前无权查看本活动。'
              : '无法确认自评状态，请重新读取。';
      } finally {
        busy = false;
      }
    }
    void run();
  }
  function activitySupport(tenant, r, refresh = () => {}) {
    const dialog = el('dialog', undefined, 'zb-support'),
      body = el('div'),
      notice = el('p', '', 'support-status');
    const ac = new AbortController();
    const key = { offering: r.offering_id, activity: r.activity_id || r.id, version: r.version };
    if (r.context_source) key.source = r.context_source;
    let id = r.activity_id ? r.id : null,
      busy = false;
    const call = (action, fields = {}) =>
      supportFetch(
        '/api/zhiban/workspace/' + tenant + '/support',
        { ...key, action, ...fields },
        ac.signal,
      );
    const header = el('header');
    header.append(
      el('strong', '学习支持'),
      button('关闭', () => dialog.close()),
    );
    dialog.setAttribute('aria-label', '学习支持');
    dialog.dataset.offering = key.offering;
    notice.setAttribute('role', 'status');
    dialog.append(header, body, notice);
    dialog.onclose = () => {
      ac.abort();
      dialog.remove();
    };
    for (const event of ['pagehide', 'hashchange', 'popstate'])
      window.addEventListener(event, () => dialog.close(), { once: true, signal: ac.signal });
    document.body.append(dialog);
    dialog.showModal();
    const say = (message) => {
      notice.textContent = message;
    };
    const fail = (e) => {
      say(
        e.status === 409
          ? '记录、活动版本或学习进度已变化，请重新核对。'
          : e.status === 403 || e.status === 401
            ? '当前身份或选课关系已变化，请重新进入课程。'
            : '暂时无法确认结果，请重新读取后再操作。',
      );
      notice.append(button('重新读取', () => load()));
    };
    async function submit(action, fields) {
      if (busy) return;
      busy = true;
      const pending = body.querySelectorAll('button:enabled,select:enabled,textarea:enabled');
      for (const input of pending) input.disabled = true;
      body.setAttribute('aria-busy', 'true');
      say('正在保存…');
      try {
        const result = await call(action, fields);
        id = result.id;
        await load(action === 'SEND' ? '已发送给本班任课教师。' : '已保存。');
        void refresh();
      } catch (e) {
        fail(e);
      } finally {
        body.removeAttribute('aria-busy');
        for (const input of pending) input.disabled = false;
        busy = false;
      }
    }
    const primary = (text, fn) => {
      const b = button(text, fn);
      b.classList.remove('secondary');
      return b;
    };
    function compose(c) {
      const category = supportField('哪里遇到了困难？（可跳过）', {
        '': '暂不选择',
        ...difficulties,
      });
      const impact = impactField();
      const summary = supportField('发给教师的问题摘要');
      summary.input.placeholder = '例如：我算出了两次读数的差值，但不知道怎样说明变化。';
      const privacy = el(
        'small',
        key.source
          ? '仅向本班任课教师发送活动与版本、所选困难、任务影响和确认后的摘要。不会发送自评分值。'
          : '只发送本次活动、学习进度、所选困难、任务影响和你确认的摘要。本班当前任课教师可见。请勿填写私人情况。',
      );
      const preview = el('section', undefined, 'support-preview');
      const reset = () => {
        preview.replaceChildren();
        preview.hidden = true;
      };
      reset();
      summary.input.oninput = category.input.onchange = impact.input.onchange = reset;
      const ai = el('details'),
        notes = el('div');
      ai.append(el('summary', '先请 AI 给提示（可选）'), notes);
      const review = primary('预览求助', () => {
        const message = summary.input.value.trim(),
          difficulty = category.input.value || null,
          level = Number(impact.input.value);
        if (!message) {
          say('请先写下想问教师的问题。');
          summary.input.focus();
          return;
        }
        say('');
        const confirm = primary('确认发送给教师', () =>
          submit('SEND', {
            token: c.token,
            difficulty,
            ...(level ? { impact: level } : {}),
            confirmed: true,
            message,
          }),
        );
        preview.replaceChildren(
          el('strong', '发送前确认'),
          el(
            'p',
            c.offering_name +
              ' · ' +
              c.title +
              ' · 第 ' +
              key.version +
              ' 版' +
              (difficulty ? ' · ' + difficulties[difficulty] : '') +
              (level ? ' · ' + impactLabels[level - 1] : ''),
          ),
          el('p', message),
          button('返回修改', () => {
            reset();
            summary.input.focus();
          }),
          button('放弃未发摘要', () => {
            summary.input.value = '';
            category.input.value = impact.input.value = '';
            reset();
            say('已放弃，未发送给教师。');
            summary.input.focus();
          }),
          confirm,
        );
        preview.hidden = false;
        confirm.focus();
      });
      body.append(category.label, impact.label, ai, summary.label, privacy, review, preview);
      ai.ontoggle = async () => {
        if (!ai.open || notes.childElementCount) return;
        const path = '/api/zhiban/tutor/' + tenant + '/offerings/' + key.offering,
          mode = 'STUDENT';
        const read = (id) =>
          supportFetch(path + '?mode=STUDENT' + (id ? '&id=' + id : ''), null, ac.signal);
        const post = (data) => supportFetch(path, { mode, ...data }, ac.signal, true);
        const status = el('small', '正在核对本班可用的讲义…');
        status.setAttribute('role', 'status');
        const unavailable = () => {
          status.textContent = 'AI 暂不可用。可以直接在下方求助教师。';
        };
        notes.append(status);
        try {
          const data = await read();
          if (!data.policy.enabled || !data.capability.ready) return unavailable();
          const source = supportField(
            '参考讲义',
            Object.fromEntries([
              ['', '不引用讲义'],
              ...data.resources.map((x) => [x.id, x.title + ' · 第 ' + x.publicationNo + ' 版']),
            ]),
          );
          const level = supportField('提示方式', {
            QUESTION: '先追问判断依据',
            CLUE: '只给一条线索',
            CASE: '换个情境举例',
            CHECK: '给我自检方法',
          });
          const prompts = {
            QUESTION: '只用一个问题追问我判断所依据的条件，不给出解题步骤。',
            CLUE: '只指出一个可核对的条件，把下一步留给我。',
            CASE: '使用与原题不同的虚构生活或岗位情境举例，最后提出一个迁移问题。',
            CHECK: '给一个自检动作和一个反例，供我独立复核。',
          };
          const question = supportField('我的问题（仅供私人辅导）');
          const answer = el('section', undefined, 'support-answer');
          status.textContent =
            '问题、所选困难和活动标题将交给 AI 辅导。对话保存在本人课程辅导中，不会发给教师。';
          const ask = button('获取提示', async () => {
            const text = question.input.value.trim(),
              resourceId = source.input.value || null;
            if (!text) {
              question.input.focus();
              return;
            }
            ask.disabled = true;
            answer.textContent = '正在生成提示，可随时直接求助教师。';
            const kind = category.input.value,
              hintMode = level.input.value;
            try {
              const fresh = await call('CONTEXT');
              if (fresh.token !== c.token) throw Error();
              const created = await post({
                type: 'CREATE_SESSION',
                title: '活动辅导 · ' + c.title.slice(0, 80),
                resourceId,
              });
              const start = await read(created.id);
              if (
                resourceId &&
                start.session.source?.publicationNo !==
                  data.resources.find((x) => x.id === resourceId).publicationNo
              )
                throw Error();
              await post({
                type: 'ASK',
                id: created.id,
                revision: start.session.revision,
                message: [
                  '请辅导我，不代写作业、不提供正式测验答案。' +
                    '本次只做以下一步。' +
                    prompts[hintMode],
                  '用不超过 240 字给出提示。末行用“求助摘要：”开头，仅根据我的问题拟一句可编辑的提问，去掉个人信息，不包含答案。',
                  '活动：' + c.title + '（第 ' + key.version + ' 版）',
                  '困难：' + (difficulties[kind] || '未选择'),
                  '我的问题：' + text,
                ].join('\n'),
              });
              const until = Date.now() + 95000;
              while (Date.now() < until && !ac.signal.aborted) {
                await new Promise((resolve) => setTimeout(resolve, 1300));
                const result = await read(created.id),
                  turn = result.rows[0];
                if (!turn || turn.state === 'RUNNING') continue;
                if (turn.state !== 'COMPLETED' || (await call('CONTEXT')).token !== c.token)
                  throw Error();
                const parts = turn.answer.split(/(?:^|\n)\s*\*{0,2}求助摘要[：:]\*{0,2}/);
                const suggestion = parts[1]?.split('\n')[0].trim();
                answer.replaceChildren(
                  el(
                    'small',
                    'AI 提示 · ' + (result.session.source?.title || '概念辅导') + ' · 请自行核对',
                  ),
                  el('p', parts[0].trim(), 'support-hint'),
                  button('收起提示', () => {
                    answer.replaceChildren();
                    ai.open = false;
                    ai.querySelector('summary').focus();
                  }),
                );
                if (suggestion && suggestion.length <= 240)
                  answer.append(
                    el('p', '建议提问 · ' + suggestion),
                    button('将建议提问填入摘要', () => {
                      if (summary.input.value.trim() && !confirm('替换已填写的问题摘要？')) return;
                      summary.input.value = suggestion;
                      reset();
                      summary.input.focus();
                    }),
                  );
                return;
              }
              throw Error();
            } catch {
              answer.textContent = '未能获取提示。可直接求助教师，或稍后在私人辅导中查看。';
            } finally {
              ask.disabled = false;
            }
          });
          notes.append(source.label, level.label, question.label, ask, answer);
        } catch {
          unavailable();
        }
      };
    }
    function timeline(c) {
      const h = c.request,
        f = h.facts;
      id = h.id;
      const base = { id, revision: h.revision };
      const list = el('ol');
      for (const step of h.steps) {
        const row = el('li');
        row.append(
          el(
            'small',
            stepNames[step.action] +
              ' · ' +
              new Date(Number(step.happened_at)).toLocaleString('zh-CN'),
          ),
        );
        if (!key.source && ['REPLY', 'CLOSE', 'REVIEW'].includes(step.action)) {
          const evidence = step.submissionVersion
            ? '提交第 ' + step.submissionVersion + ' 版'
            : step.attemptNo
              ? '第 ' + step.attemptNo + ' 次作答中'
              : '尚未开始';
          row.firstChild.append(' · 当时' + evidence);
        }
        if (step.impact) row.append(el('small', '任务影响 · ' + impactLabels[step.impact - 1]));
        if (step.message) row.append(el('p', step.message));
        if (step.next_step)
          row.append(el('p', strategies[step.strategy] + ' · ' + step.next_step, 'support-next'));
        list.append(row);
      }
      body.append(
        el(
          'strong',
          [supportStates[h.state], difficulties[h.difficulty]].filter(Boolean).join(' · '),
        ),
        list,
      );
      if (f.replied)
        body.append(
          el(
            'p',
            [
              f.received ? '已确认收到' : '尚未确认收到',
              f.adopted ? '已采用建议' : '未确认采用',
              f.more ? '仍需支持' : f.resolved ? '本人认为已解决' : '未确认解决',
              key.source ? '' : f.studied ? '有后续学习记录' : '暂无后续学习记录',
              f.revised ? '已提交修订作品' : f.submitted ? '已完成后续提交' : '',
              f.reviewed ? '教师已复核' : '',
            ]
              .filter(Boolean)
              .join(' · '),
            'support-facts',
          ),
        );
      if (h.comparisons?.length) {
        const table = el('section', undefined, 'zb-comparison');
        table.append(el('h3', key.source ? '指导与本人反馈' : '指导前后 · 作品与反馈'));
        for (const [i, r] of h.comparisons.entries()) {
          const work = (n, v) =>
            n ? '第 ' + n + ' 次作答' + (v ? ' · 提交 v' + v : ' · 未提交') : '未开始';
          table.append(
            el('strong', '第 ' + (i + 1) + ' 轮 · ' + strategies[r.strategy]),
            ...(key.source
              ? []
              : [el('p', work(r.attempts[0], r.before) + ' → ' + work(r.attempts[1], r.after))]),
            el(
              'small',
              [
                r.more ? '仍需支持' : r.resolved ? '本人反馈解决' : '解决情况待确认',
                r.adopted ? '已采用' : '',
                r.revised ? '已修订' : r.submitted ? '有新提交' : '',
                r.reviewed ? '已复核' : '',
              ]
                .filter(Boolean)
                .join(' · '),
            ),
          );
        }
        body.append(table);
      }
      const fields = el('div', undefined, 'support-controls');
      const url = (section) =>
        courseHref(c.teacher ? 'teacher' : 'student', c.course_id, tenant, key.offering, section);
      if (c.teacher) {
        if (!key.source)
          fields.append(
            link(
              c.submissionId ? '查看这份作品' : '查看评分',
              url('grades') +
                (c.submissionId ? '#hub-review-' + c.submissionId : '#hub-queue') +
                (new URLSearchParams(location.search).get('view') === 'support' ? '-support' : ''),
            ),
          );
        fields.append(link('跟进与补学', url('analytics') + '#hub-followups'));
      } else if (key.source && !c.returnSession && !c.returnUnit) {
        fields.append(
          el('small', '原活动已结束或版本已变化，仍可核对求助记录。'),
          link('返回课程', url('')),
        );
      } else {
        const back = c.returnSession
          ? url('coursework') + '#classroom-' + c.returnSession
          : c.returnUnit
            ? url('learning-center/' + encodeURIComponent(c.returnUnit))
            : url('coursework') + '#activity-' + key.activity;
        const resume = link('返回原活动', back);
        if (location.pathname + location.search + location.hash === back)
          resume.onclick = (e) => {
            e.preventDefault();
            dialog.close();
          };
        fields.append(resume);
      }
      body.append(fields);
      if (h.state === 'CLOSED') return;
      if (c.teacher) {
        const strategy = supportField('支持方式', strategies);
        const response = supportField('给学生的回应');
        const next = supportField('下一步学习建议', null, 400);
        const respond = primary(f.replied ? '继续跟进' : '发送回应', () => {
          const message = response.input.value.trim(),
            nextStep = next.input.value.trim();
          if (!message || !nextStep) return say('请填写回应与下一步建议。');
          submit('REPLY', { ...base, message, nextStep, strategy: strategy.input.value });
        });
        const follow = el('details');
        follow.className = 'teacher-guidance';
        respond.classList.add('teacher-reply');
        const [method, hint] = {
          KNOWLEDGE: ['HINT', '先找一个不确定的概念，再用自己的话举例。'],
          TIME: ['PLAN', '先选一个可用的短时段，完成第一小步并保存草稿。'],
          METHOD: ['STEPS', '把任务拆成两步，先列出已知条件，再核对下一步。'],
          TOOLS: ['STEPS', '指出卡住的操作步骤和提示，请勿发送账号或密码。'],
          REQUIREMENTS: ['EXAMPLE', '对照任务要求，列出需要提交的内容和核对方法。'],
          TEAM: ['FOLLOW_UP', '写明已完成的部分和需要协作的下一步。'],
          RESOURCES: ['REMEDIATION', '说明缺少的材料，我会核对可用的替代资源。'],
        }[h.difficulty] || ['FOLLOW_UP', '先说明已尝试的步骤和仍不清楚的地方。'];
        follow.open = !f.replied || f.more;
        const suggest = button('采用建议并编辑', () => {
          if (!next.input.value.trim()) {
            strategy.input.value = method;
            next.input.value = hint;
            next.input.focus();
          } else next.input.focus();
        });
        next.input.addEventListener('input', () => {
          suggest.disabled = !!next.input.value.trim();
        });
        const preview = el('details', undefined, 'teacher-preview');
        const text = el('p');
        const paint = () => {
          if (preview.open)
            text.textContent = [
              c.student_name || '求助学生',
              response.input.value || '请填写回应',
              strategies[strategy.input.value],
              next.input.value || '请填写下一步建议',
            ].join('\n');
        };
        preview.append(el('summary', '预览回复'), text);
        preview.ontoggle = paint;
        follow.addEventListener('input', paint);
        suggest.addEventListener('click', paint);
        follow.append(
          el('summary', f.replied ? '继续指导' : '回应学生'),
          el(
            'small',
            (f.more ? '学生仍需支持，请核对上轮建议后调整。' : '') +
              '可选建议 · ' +
              strategies[method] +
              '：' +
              hint,
          ),
          suggest,
          strategy.label,
          response.label,
          next.label,
          preview,
          respond,
        );
        if (f.replied && !f.more && (f.received || f.adopted || f.resolved || f.studied)) {
          const reason = supportField('复核依据与后续安排');
          const check = (action) => {
            const message = reason.input.value.trim();
            if (!message) return say('请填写复核依据，结论将向学生展示。');
            submit(action, { ...base, message, token: c.token });
          };
          body.append(reason.label);
          if (!f.reviewed) body.append(button('复核后继续观察', () => check('REVIEW')));
          if (f.adopted || f.resolved || f.studied)
            body.append(primary('复核并结案', () => check('CLOSE')));
        }
        body.append(follow);
      } else if (f.replied && !f.more) {
        for (const [action, label, done] of [
          ['RECEIVED', '我已收到', f.received],
          ['ADOPTED', '我已采用建议', f.adopted],
          ['RESOLVED', '问题已解决', f.resolved],
        ]) {
          if (!done) fields.append(button(label, () => submit(action, base)));
        }
        const more = supportField('还有哪里需要帮助？'),
          impact = impactField();
        body.append(
          more.label,
          impact.label,
          button('请求继续支持', () => {
            const message = more.input.value.trim();
            if (!message) return say('请简要说明还需要什么帮助。');
            submit('MORE', {
              ...base,
              message,
              ...(impact.input.value ? { impact: Number(impact.input.value) } : {}),
            });
          }),
        );
      }
    }
    async function load(message = '') {
      say('正在核对活动…');
      try {
        const c = await call(id ? 'DETAIL' : 'CONTEXT', id ? { id } : {});
        if (!dialog.open) return;
        body.replaceChildren(
          el('h2', c.title),
          el(
            'small',
            [
              c.offering_name,
              c.student_name,
              key.source ? '' : c.activity_type === 'QUIZ' ? '在线测验' : '文字作业',
              '活动第 ' + key.version + ' 版',
              key.source
                ? ''
                : (c.request?.state === 'CLOSED' ? '结案时' : '') +
                  (c.submitted
                    ? '已提交第 ' + c.submitted + ' 版'
                    : c.started
                      ? '作答中'
                      : '未开始'),
              c.deadline_at && Number(c.deadline_at) <= Date.now() ? '已截止' : '',
            ]
              .filter(Boolean)
              .join(' · '),
          ),
        );
        if (c.request) timeline(c);
        else compose(c);
        say(message);
        dialog.scrollTop = 0;
      } catch (e) {
        body.replaceChildren();
        dialog.dataset.readError = String(e.status || e.name);
        fail(e);
      }
    }
    void load();
  }
  const playerMoment = document.getElementById('interactive-moment');
  if (playerMoment) {
    const { tenant, offering, resource, version } = playerMoment.dataset;
    playerMoment.onclick = () =>
      activityMoment(tenant, {
        source: 'INTERACTIVE',
        offering_id: offering,
        id: resource,
        version: Number(version),
        title: '交互课件',
      });
  }
  window.zhibanWorkspace = {
    decisions: (tenant, offering, signal) =>
      supportFetch(
        '/api/zhiban/workspace/' + tenant + '/support',
        { action: 'DECISIONS', offering },
        signal,
      ),
    supportLabels: { impactLabels, strategies, difficulties, supportStates },
    courseHeat,
    activityMoment,
    activitySupport,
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
      async function request(kind, filters, payload) {
        const c = new AbortController();
        controllers.add(c);
        const timer = setTimeout(
          () => c.abort(),
          kind === 'suggest' || payload?.action === 'ASSIST' ? 50000 : 10000,
        );
        try {
          const search = new URLSearchParams(
            Object.entries(filters).filter(([, v]) => v !== null && v !== undefined),
          );
          const headers = { 'x-zhiban-request': 'identity-v1' };
          if (payload) {
            const csrf = await (window.zhibanMemberPresentation?.read || fetch)(
              '/api/zhiban/identity/csrf',
              {
                headers,
                credentials: 'same-origin',
                cache: 'no-store',
                signal: c.signal,
              },
            );
            if (!csrf.ok) throw Object.assign(Error('登录已失效'), { status: csrf.status });
            headers['x-zhiban-csrf'] = (await csrf.json()).csrfToken;
            headers['Content-Type'] = 'application/json';
            if (kind === 'knowledge') headers['x-zhiban-command'] = crypto.randomUUID();
          }
          const r = await (payload ? fetch : window.zhibanMemberPresentation?.read || fetch)(
            kind === 'knowledge'
              ? `/api/zhiban/tutor/${tenant}/offerings/${filters.offering}`
              : `/api/zhiban/workspace/${tenant}/${kind}` + (search.size ? '?' + search : ''),
            {
              headers,
              ...(payload ? { method: 'POST', body: JSON.stringify(payload) } : {}),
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
          const organization = el('span', '未登记');
          const unit = el('span', '机构');
          const group = el('span', '教学班');
          unit.append(organization);
          group.append(el('span', o.name));
          scope.append(unit, group);
          const search = el('div', undefined, 'course-roster-search');
          const input = el('input');
          input.type = 'search';
          input.maxLength = 120;
          input.placeholder = '学生姓名';
          input.setAttribute('aria-label', input.placeholder);
          const submit = el('button', '搜索', 'button course-roster-primary');
          submit.type = 'submit';
          if (icon) {
            submit.setAttribute('aria-label', '搜索学生');
            submit.prepend(icon('search', 'course-roster-icon'));
          }
          search.append(input, submit);
          toolbar.append(scope, search);

          const heading = el('header', undefined, 'people-header');
          const exportButton = button('导出当前页', exportPage);
          exportButton.className = 'button secondary';
          exportButton.disabled = true;
          const status = el('p', undefined, 'course-roster-status');
          status.setAttribute('role', 'status');
          heading.append(el('h1', '选课学生', 'people-heading'), exportButton);
          const results = el('div');
          list.append(heading, toolbar, status, results);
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
            for (const title of ['学生姓名', '学号', '学习情况']) {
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
              details.append(el('strong', row.name || '姓名需核对'));
              if (!row.name || rows.some((other) => other !== row && other.name === row.name)) {
                const verify = el('details');
                verify.append(
                  el('summary', '核对身份'),
                  el('small', '成员尾号 ' + row.membership_id.slice(-6)),
                );
                details.append(verify);
              }
              identity.append(avatar, details);
              tr.insertCell().append(identity);
              tr.insertCell().append(
                el('span', row.student_no || '需核对', row.student_no ? '' : 'people-check'),
              );
              const link = el('a', '学习观察', 'people-link');
              link.href =
                courseHref(route.role, o.course_id, tenant, o.id, 'learning-profile') +
                '#student-' +
                row.id;
              tr.insertCell().append(link);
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
              rosterPagination.render(pager, {
                compactCount: data.rows.length,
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
                ['学生姓名', '学号', '核对状态', '机构', '教学班', '课程角色'],
                ...data.rows.map((row) => [
                  row.name ?? '',
                  row.student_no ?? '',
                  row.name && row.student_no ? '' : '需核对',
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
      // Independent of the catalog's search, status and current page. Collect
      // bounded summaries only. Never reuse a partial result after a failed page.
      function taskHub(kind, courses = []) {
        const teaching = kind === 'work';
        const view = new URLSearchParams(location.search).get('view');
        const home = teaching && !['reviews', 'support'].includes(view);
        const inbox = teaching && view === 'support';
        const deskLink = (name, scope) => {
          const a = el('a', name, 'desk-link');
          a.href = '/zhiban?' + new URLSearchParams({ space: tenant, view: scope });
          return a;
        };
        const hub = el('section', undefined, 'zb-task-hub');
        const heading = teaching ? '跨班待办' : '今天学什么';
        hub.setAttribute('aria-label', heading);
        hub.dataset.center = kind;
        root.append(hub);
        let dead = false,
          run = 0;
        children.add(() => {
          dead = true;
          run++;
        });
        const show = (rows, scope, asOf) => {
          const key = 'zb-plans-' + scope;
          const clock = (t) => new Date(Number(t) + 28800000).toISOString().slice(0, 16);
          const today = clock(asOf).slice(0, 10);
          const day = 86400000,
            monday =
              Date.parse(today + 'T00:00:00+08:00') - ((new Date(today).getUTCDay() + 6) % 7) * day;
          const active = (r) =>
            r.actions.includes('PLAN') ||
            (!r.scheduleAvailable &&
              !r.changed &&
              !r.blocked &&
              !r.expired &&
              (!r.submitted || (r.allow_resubmit && (r.draft || r.feedback))));
          const planned = (r) => r.plan && !r.plan.stale && active(r);
          const reviewInWeek = (r, offset) =>
            r.practice?.reviewAt >= monday + offset * day &&
            r.practice.reviewAt < monday + (offset + 7) * day;
          const inWeek = (r, offset) =>
            reviewInWeek(r, offset) ||
            (r.plan &&
              r.plan.startsAt >= monday + offset * day &&
              r.plan.startsAt < monday + (offset + 7) * day);
          const isToday = (r) =>
            (r.practice?.reviewAt && clock(r.practice.reviewAt).slice(0, 10) === today) ||
            (planned(r) && clock(r.plan.startsAt).slice(0, 10) === today);
          const late = (r) => planned(r) && r.plan.startsAt + r.plan.minutes * 60000 < Number(asOf);
          const priority = (r) => (!active(r) ? 4 : isToday(r) ? 0 : late(r) ? 1 : r.plan ? 3 : 2);
          const sort = () =>
            rows.sort((a, b) =>
              teaching
                ? b.pending - a.pending || a.id.localeCompare(b.id)
                : priority(a) - priority(b) ||
                  (a.plan?.startsAt || Infinity) - (b.plan?.startsAt || Infinity) ||
                  (Number(a.deadline_at) || Infinity) - (Number(b.deadline_at) || Infinity) ||
                  Number(b.draft) - Number(a.draft) ||
                  Number(b.updated_at || 0) - Number(a.updated_at || 0) ||
                  a.id.localeCompare(b.id),
            );
          sort();
          const summary = el('div', undefined, 'hub-lead');
          const panel = el('div', undefined, 'hub-panel'),
            tools = el('form', undefined, 'hub-tools'),
            list = el('div');
          const message = el('div', undefined, 'hub-message');
          message.setAttribute('role', 'status');
          const query = el('input');
          query.type = 'search';
          query.maxLength = 120;
          query.placeholder = teaching ? '课程或教学班' : '课程、任务或可用时间，如 15 分钟';
          query.setAttribute('aria-label', query.placeholder);
          const select = (title, options) => {
            const s = el('select');
            s.setAttribute('aria-label', title);
            for (const [value, text] of options) s.add(new Option(text, value));
            return s;
          };
          const filter = select(
            '任务范围',
            teaching
              ? [
                  ['all', '所有开课班'],
                  ['pending', '有待评分'],
                  ['reviews', '逐份批改'],
                ]
              : [
                  ['all', '作业与测验'],
                  ['todo', '尚未提交'],
                  ['draft', '接着写'],
                  ['feedback', '教师反馈'],
                  ['receipt', '已交回执'],
                  ['plan', '今天的计划'],
                  ['week', '本周计划'],
                  ['nextWeek', '下周计划'],
                  ['reschedule', '需要重排'],
                  ['scheduled', '全部安排'],
                  ['errors', '跨课错题'],
                  ['retry', '当前待巩固'],
                  ['dueReview', '到期复习'],
                  ['quiz', '在线测验'],
                  ['past', '已截止'],
                ],
          );
          const time = select('本章预计用时', [
            ['0', '不限用时'],
            ...['10', '15', '30', '60'].map((n) => [n, n + ' 分钟内']),
          ]);
          const classFilter = teaching
            ? select('待批教学班', [
                ['', '全部教学班'],
                ...rows.map((r) => [r.id, r.course_name + ' · ' + r.name]),
              ])
            : null;
          const hint = el('div', teaching ? '仅显示各次作答的最新提交。' : '', 'hub-note');
          const go = el('button', teaching ? '查询' : '找任务', 'button');
          go.type = 'submit';
          if (classFilter) {
            tools.append(classFilter);
            classFilter.onchange = () => {
              query.value = '';
              renderList();
            };
            query.oninput = () => {
              classFilter.value = '';
            };
          }
          tools.append(query, filter);
          if (!teaching) tools.append(time);
          tools.append(
            go,
            button('重置', () => {
              tools.reset();
              renderList();
            }),
            button('刷新', () => (teaching ? renderList(page) : refresh(true))),
          );
          let page = 0;
          const toggle = button('展开', () => {
            panel.hidden = !panel.hidden;
            updateBar();
            if (!panel.hidden) query.focus();
            else if (teaching && filter.value === 'reviews') {
              reviewVersion++;
              list.replaceChildren();
              filter.value = 'pending';
              renderList();
            }
          });
          panel.id = 'hub-' + kind;
          toggle.setAttribute('aria-controls', panel.id);
          const url = (r, section) =>
            courseHref(
              teaching ? 'teacher' : 'student',
              r.course_id,
              tenant,
              r.offering_id || r.id,
              section,
            );
          const workLink = (r) => url(r, 'coursework') + '#activity-' + r.id;
          const feedbackLink = (r) => url(r, 'grades') + '#feedback-' + r.id;
          const label = (r) =>
            r.changed
              ? '选课或活动版本已变化'
              : r.expired
                ? '已截止'
                : r.blocked
                  ? '请核对先修与版本'
                  : r.draft
                    ? '草稿已保存'
                    : r.submitted
                      ? r.feedback
                        ? '已有教师反馈'
                        : r.published
                          ? '成绩已发布'
                          : '已提交'
                      : r.started
                        ? '已开始'
                        : '未开始';
          const action = (r) =>
            r.draft ? '继续作答' : r.submitted ? '查看回执' : r.started ? '继续作答' : '查看任务';
          const planner = el('div', undefined, 'study-suggestion');
          const flash = el('div', undefined, 'hub-flash');
          flash.setAttribute('role', 'status');
          let suggestionRun = 0;
          function dismiss() {
            suggestionRun++;
            planner.replaceChildren();
          }
          function arrange(r, initialMinutes, remove = false) {
            if (hub.querySelector('dialog')) return;
            const dialog = el('dialog', undefined, 'personal-arrangement');
            dialog.setAttribute('aria-label', '个人学习安排');
            const form = el('form');
            const warning = el('div', undefined, 'hub-flash');
            warning.setAttribute('role', 'status');
            form.append(
              el('strong', remove ? '取消这项安排？' : '个人学习安排'),
              el('p', r.course_name + ' · ' + r.title),
            );
            const start = el('input'),
              duration = el('input');
            start.type = 'datetime-local';
            start.required = true;
            start.min = today + 'T00:00';
            start.max = clock(Number(asOf) + 365 * day);
            start.value = clock(Math.max(Number(asOf), r.plan?.startsAt || 0));
            duration.type = 'number';
            duration.min = '1';
            duration.max = '720';
            duration.required = true;
            duration.value = String(
              initialMinutes ||
                r.plan?.minutes ||
                Number(time.value) ||
                Math.min(30, r.estimatedMinutes || 15),
            );
            const stamp = () => Date.parse(start.value + ':00+08:00');
            const check = () => {
              warning.textContent =
                r.deadline_at && stamp() + Number(duration.value) * 60000 >= Number(r.deadline_at)
                  ? '预计结束时间达到或超过正式截止时间，请提前安排。保存不会延长截止时间。'
                  : '';
            };
            if (!remove) {
              const dateLabel = el('label', '开始时间（北京时间）'),
                durationLabel = el('label', '可用分钟');
              dateLabel.append(start);
              durationLabel.append(duration);
              form.append(dateLabel, durationLabel);
              start.oninput = duration.oninput = check;
              check();
            }
            form.append(
              el(
                'small',
                remove
                  ? '只取消个人日程，课程要求和已保存的作答不变。'
                  : (r.deadline_at
                      ? '正式截止 ' + clock(r.deadline_at).replace('T', ' ') + ' · '
                      : '') + '仅本人可见，不改变课程要求。',
              ),
              warning,
            );
            const actions = el('div', undefined, 'hub-actions');
            const close = button(remove ? '保留' : '取消', () => dialog.close());
            const save = el('button', remove ? '确认取消' : '保存安排', 'button');
            save.type = 'submit';
            actions.append(close, save);
            form.append(actions);
            dialog.append(form);
            hub.append(dialog);
            dialog.onclose = () => dialog.remove();
            dialog.oncancel = (e) => {
              if (save.disabled) e.preventDefault();
            };
            form.onsubmit = async (e) => {
              e.preventDefault();
              if (save.disabled) return;
              save.disabled = close.disabled = true;
              warning.textContent = '正在核对版本并保存…';
              try {
                await request(
                  'plan',
                  {},
                  {
                    id: r.id,
                    offering: r.offering_id,
                    source: r.source,
                    revision: r.planRevision,
                    startsAt: remove ? null : stamp(),
                    minutes: remove ? null : Number(duration.value),
                  },
                );
                dialog.close();
                if (hub.contains(panel))
                  await refresh(true, {
                    filter: filter.value,
                    term: query.value,
                    time: time.value,
                    notice: remove ? '已取消个人安排。' : '已保存个人安排，可在其他设备查看。',
                  });
              } catch (error) {
                if ([401, 403, 409, 404].includes(error.status)) {
                  dialog.close();
                  if (hub.contains(panel))
                    await refresh(true, {
                      notice: '身份、任务或计划有变化，已重新读取，请核对后再操作。',
                    });
                } else {
                  save.disabled = close.disabled = false;
                  warning.textContent = '未能确认保存。请检查时间，或关闭后刷新计划再试。';
                }
              }
            };
            dialog.showModal();
          }
          async function suggest() {
            const intent = query.value.trim(),
              attempt = ++suggestionRun;
            planner.replaceChildren();
            if (!intent) {
              planner.append(
                el('span', '请先输入学习需求，例如“我有 20 分钟，想复习传感器读数”。'),
              );
              query.focus();
              return;
            }
            const local = () => {
              dismiss();
              renderList();
              flash.textContent = '已使用普通筛选，未改动计划。';
            };
            const start = button('确认请求建议', async () => {
              start.disabled = true;
              const note = el('span', '正在核对任务并生成建议…');
              planner.append(note);
              try {
                const res = await request(
                  'suggest',
                  {},
                  { intent, minutes: Number(time.value), scope },
                );
                if (attempt !== suggestionRun || !hub.contains(panel)) return;
                const r = rows.find(
                  (x) =>
                    x.source === res.source && x.id === res.id && x.planRevision === res.revision,
                );
                if (res.mode !== 'MODEL' || !r || !active(r)) {
                  local();
                  flash.textContent = 'AI 暂不可用或没有可靠匹配，已按课程事实筛选。';
                  return;
                }
                planner.replaceChildren(
                  el('strong', 'AI 建议 · ' + r.course_name + ' / ' + r.title),
                  el('p', res.reason),
                  el(
                    'small',
                    '参考 ' +
                      res.count +
                      ' 项可安排任务' +
                      (res.partial ? '（部分候选）' : '') +
                      ' · 本次建议 ' +
                      res.minutes +
                      ' 分钟' +
                      (r.deadline_at
                        ? ' · 正式截止 ' + clock(r.deadline_at).replace('T', ' ')
                        : '') +
                      '。请核对后自行选择。',
                  ),
                );
                const options = el('div', undefined, 'hub-actions');
                if (r.scheduleAvailable)
                  options.append(button('调整并安排', () => arrange(r, res.minutes)));
                options.append(
                  link('打开任务', workLink(r)),
                  link('进入课程导师', url(r, 'tutor')),
                  button('直接向教师求助', () => activitySupport(tenant, r, () => showHelp())),
                  link('概念纠错', url(r, 'concepts')),
                  link('课程资源', url(r, 'resources')),
                  button('重新选择', () => {
                    dismiss();
                    query.focus();
                    query.select();
                  }),
                  button('不采用', local),
                );

                const readings = el('div');
                readings.setAttribute('role', 'status');
                const find = button('查找配套资料', async () => {
                  find.disabled = true;
                  readings.textContent = '正在核对本班学习资料…';
                  try {
                    const hit = await request(
                      'knowledge',
                      { offering: r.offering_id },
                      {
                        type: 'KNOWLEDGE',
                        action: 'PLAN',
                        mode: 'STUDENT',
                        style: '进一步学习',
                        query: String(r.objective || r.title).slice(0, 200),
                      },
                    );
                    readings.replaceChildren();
                    if (hit.conflict) readings.append(el('p', '资料数值存在差异，请与教师核对。'));
                    if (hit.approved)
                      readings.append(el('p', '教师审定 · ' + hit.approved.explanation));
                    for (const s of hit.sources.slice(0, 3)) {
                      const args = new URLSearchParams({ tenant, offering: r.offering_id });
                      const href =
                        s.kind === 'MATERIAL'
                          ? `/api/zhiban/materials/${tenant}/offerings/${r.offering_id}/${s.id}/download?source=published&version=${s.version}`
                          : s.kind === 'NATIVE'
                            ? '/zhiban/native-published?' +
                              args +
                              '&resource=' +
                              s.id +
                              '&publication=' +
                              s.publication
                            : '/zhiban/content?' +
                              args +
                              '#lecture-' +
                              s.id +
                              '-' +
                              s.publication +
                              '-p' +
                              s.page;
                      const citation = el(
                        'a',
                        s.title + ' · v' + s.version + ' · ' + s.location,
                        'hub-reading',
                      );
                      citation.href = href;
                      readings.append(citation, el('p', s.text));
                    }
                    if (!hit.sources.length)
                      readings.textContent = '未找到关联资料，可在课程辅导中换个关键词查询。';
                  } catch {
                    readings.textContent = '本班资料暂不可用，请重新核对任务。';
                  } finally {
                    find.disabled = false;
                  }
                });
                options.append(find);
                planner.append(options, readings);
              } catch (error) {
                if (attempt !== suggestionRun || !hub.contains(panel)) return;
                if ([401, 403, 409].includes(error.status))
                  await refresh(true, { notice: '任务或身份已变化，请重新选择。' });
                else {
                  local();
                  flash.textContent = 'AI 请求未完成，已改用普通筛选。';
                }
              }
            });
            planner.append(
              el(
                'p',
                '将把学习需求及部分课程、章节、任务标题、教学目标、进度与剩余时间发给配置的模型。请勿输入个人敏感信息。不会发送作答、成绩或私人日程。',
              ),
              start,
              button('仅用普通筛选', local),
            );
          }
          if (!teaching) {
            tools.append(button('AI 学习建议', suggest));
            query.oninput = dismiss;
            tools.onreset = dismiss;
          }
          // Shortcuts share the original scoped query, pagination and review return state.
          const openScope = (value) => {
            tools.reset();
            filter.value = value;
            panel.hidden = false;
            renderList();
            if (tools.closest('details:not([open])')) {
              panel.scrollIntoView({ block: 'start' });
            } else {
              filter.focus({ preventScroll: true });
              tools.scrollIntoView({ block: 'start' });
            }
          };
          const shortcuts = el('div', undefined, 'hub-shortcuts');
          const addShortcut = (name, value) => {
            const control = button(name, () => openScope(value));
            control.setAttribute('aria-controls', panel.id);
            control.dataset.scope = value;
            shortcuts.append(control);
          };
          if (teaching) {
            addShortcut('逐份批改', 'reviews');
            addShortcut('有待评的班级', 'pending');
          } else {
            addShortcut('本周计划', 'week');
            addShortcut('接着写', 'draft');
            addShortcut('教师反馈', 'feedback');
            addShortcut('提交回执', 'receipt');
          }
          function weekView() {
            const week = el('section', undefined, 'hub-week');
            const header = el('div', undefined, 'hub-week-title');
            header.append(el('strong', '本周计划'));
            if (view === 'week') {
              const reset = button('整周', () => openScope('week'));
              reset.className = 'desk-link';
              reset.dataset.range = 'week';
              header.append(reset);
            } else header.append(el('small', '北京时间'));
            const dates = el('div', undefined, 'hub-days');
            const dayNames = '一二三四五六日';
            const scheduled = rows.filter(
              (r) => (planned(r) && inWeek(r, 0)) || reviewInWeek(r, 0),
            );
            for (let i = 0; i < 7; i++) {
              const date = clock(monday + i * day).slice(0, 10);
              const range = 'day-' + date;
              const count = scheduled.filter((r) => scheduledOn(r, date)).length;
              filter.add(new Option(date.slice(5) + ' 的安排', range));
              const btn = button('', () => openScope(range));
              btn.className = 'hub-day';
              btn.dataset.range = range;
              btn.append(el('span', dayNames[i]), el('strong', String(Number(date.slice(-2)))));
              btn.setAttribute('aria-label', date + '，' + count + ' 项安排');
              if (date === today) btn.setAttribute('aria-current', 'date');
              if (count) btn.classList.add('has-plan');
              dates.append(btn);
            }
            week.append(header, dates);
            const next = scheduled.filter(isToday).sort((a, b) => timeToday(a) - timeToday(b))[0];
            if (next) {
              const entry = button(clock(timeToday(next)).slice(-5) + '　' + next.title, () =>
                openScope('plan'),
              );
              entry.className = 'hub-today';
              week.append(entry);
            } else {
              week.append(
                el(
                  'small',
                  scheduled.length
                    ? '今天暂无安排，选择日期查看本周任务。'
                    : '本周暂无安排，可选择任务安排时间。',
                ),
              );
            }
            return week;
          }
          function scheduledOn(r, date) {
            return (
              (planned(r) && clock(r.plan.startsAt).startsWith(date)) ||
              (r.practice?.reviewAt && clock(r.practice.reviewAt).startsWith(date))
            );
          }
          function timeToday(r) {
            return Math.min(
              planned(r) && clock(r.plan.startsAt).startsWith(today) ? r.plan.startsAt : Infinity,
              r.practice?.reviewAt && clock(r.practice.reviewAt).startsWith(today)
                ? r.practice.reviewAt
                : Infinity,
            );
          }
          const available = rows.filter(
            (r) => !teaching && active(r) && !r.blocked && !r.expired && !r.changed,
          );
          const focusTask =
            available.find((r) => isToday(r) || r.draft || (!r.submitted && r.started)) ||
            available.find((r) => !r.submitted) ||
            available[0];
          function updateBar() {
            toggle.textContent = panel.hidden ? (teaching ? '查看各班' : '全部任务') : '收起';
            toggle.setAttribute('aria-expanded', String(!panel.hidden));
            for (const shortcut of shortcuts.querySelectorAll('[data-scope]'))
              shortcut.setAttribute(
                'aria-pressed',
                String(!panel.hidden && filter.value === shortcut.dataset.scope),
              );
            summary.replaceChildren();
            const first = focusTask;
            if (teaching)
              summary.append(
                el(
                  'span',
                  rows.length +
                    ' 个开课班 · ' +
                    rows.reduce((sum, r) => sum + r.pending, 0) +
                    ' 份待评分',
                ),
              );
            else if (first) {
              const a = el('a', undefined, 'hub-resume');
              a.append(
                el('strong', first.course_name),
                el('span', first.title),
                el(
                  'b',
                  first.feedback && !first.draft
                    ? '查看教师反馈'
                    : first.started || first.draft
                      ? '继续学习'
                      : '开始学习',
                ),
              );
              a.href = first.feedback && !first.draft ? feedbackLink(first) : workLink(first);
              summary.append(
                a,
                el(
                  'small',
                  label(first) +
                    (isToday(first)
                      ? ' · 今日计划'
                      : first.deadline_at
                        ? ' · ' +
                          new Date(Number(first.deadline_at)).toLocaleDateString('zh-CN') +
                          ' 截止'
                        : ''),
                  !first.deadline_at && !isToday(first) && !first.draft
                    ? 'hub-summary-status'
                    : undefined,
                ),
              );
            } else
              summary.append(
                el(
                  'span',
                  rows.length
                    ? '暂无可直接继续的作业或测验，请核对章节和其他活动。'
                    : '暂无已发布的文字作业或测验，其他活动请查看课程章节。',
                ),
              );
          }
          function item(r) {
            const row = el('div', undefined, 'hub-row'),
              text = el('div'),
              actions = el('div', undefined, 'hub-actions');
            text.append(el('strong', teaching ? r.course_name : r.title));
            if (teaching) {
              text.append(el('span', r.name + ' · ' + r.pending + ' 份待评分'));
              actions.append(
                link('待评分', url(r, 'grades') + '#hub-queue'),
                link('跟进名单', url(r, 'analytics') + '#hub-followups'),
              );
            } else {
              text.append(
                el(
                  'span',
                  [
                    r.course_name,
                    r.name,
                    r.type === 'QUIZ' ? '在线测验' : '文字作业',
                    r.reteaching ? '补讲任务' : null,
                    r.chapter,
                    r.minutes ? '全章约 ' + r.minutes + ' 分钟' : null,
                  ]
                    .filter(Boolean)
                    .join(' · '),
                ),
              );
              text.append(
                el(
                  'small',
                  [
                    label(r),
                    r.submitted ? '已交第 ' + r.submitted + ' 版' : null,
                    r.deadline_at
                      ? '截止 ' +
                        new Date(Number(r.deadline_at)).toLocaleString('zh-CN', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · '),
                ),
              );
              if (r.objective) text.append(el('small', '学习目标 · ' + r.objective));
              if (r.published) {
                const read = link(r.feedback ? '查看反馈' : '查看成绩', feedbackLink(r));
                if (filter.value === 'feedback') read.classList.add('desk-read-feedback');
                actions.append(read);
              }
              if (r.changed || r.blocked) actions.append(link('核对章节', url(r, '')));
              if (!r.changed && (r.submitted || active(r)))
                actions.append(link(active(r) ? action(r) : '查看回执', workLink(r)));
              if (r.chapter) actions.append(link('补学与作品', url(r, 'tutor') + '#collection'));
              if (r.practice) {
                const p = r.practice;
                text.append(
                  el(
                    'small',
                    p.status +
                      (p.paused
                        ? ' · 复习已暂停'
                        : p.reviewAt
                          ? ' · 延迟自测 ' + clock(p.reviewAt).replace('T', ' ')
                          : ''),
                  ),
                );
                if (p.route) text.append(el('small', p.route));
                if (p.errors)
                  actions.append(
                    link('回看错题 · ' + p.errors, url(r, 'tutor') + '#mistakes-' + r.id),
                  );
                actions.append(link('目标自测', url(r, 'tutor') + '#practice-' + r.id));
              }
              if (r.plan) {
                const desc = r.plan.stale
                  ? '来源已换版，请核对章节'
                  : r.plan.conflict
                    ? '与正式截止时间冲突'
                    : late(r)
                      ? '安排时间已过，可重排'
                      : !active(r)
                        ? '请核对当前状态'
                        : '个人安排';
                text.append(
                  el(
                    'small',
                    desc +
                      ' · ' +
                      clock(r.plan.startsAt).replace('T', ' ') +
                      ' · ' +
                      r.plan.minutes +
                      ' 分钟',
                    'hub-slot',
                  ),
                );
              }
              const more = el('details');
              const feedbackView = filter.value === 'feedback';
              more.append(el('summary', feedbackView ? '更多操作' : '辅导与资料'));
              const schedule = feedbackView ? more : actions;
              if (active(r) && r.scheduleAvailable)
                schedule.append(button(r.plan ? '调整安排' : '加入今天', () => arrange(r)));
              if (r.plan) schedule.append(button('取消安排', () => arrange(r, null, true)));
              more.append(
                link('课程辅导', url(r, 'tools')),
                link('课程资源', url(r, 'resources')),
                link('课堂讨论（公开）', url(r, 'discussions')),
              );
              actions.append(
                button('学习求助', () => activitySupport(tenant, r, () => showHelp())),
                more,
              );
            }
            row.append(text, actions);
            return row;
          }
          // Only bounded navigation hints survive the teacher's round trip.
          // Never persist search text, names or queue rows.
          let reviewVersion = 0,
            reviewCursors = [null];
          async function readReviews(position, destination = position) {
            const version = ++reviewVersion;
            message.textContent = '正在核对待评分的最新提交…';
            list.replaceChildren();
            try {
              const data = await request('reviews', {
                limit: '10',
                cursor: reviewCursors[position],
                q: classFilter.value || query.value.trim(),
              });
              if (dead || version !== reviewVersion || !panel.isConnected) return;
              if (position < destination && data.nextCursor) {
                reviewCursors[position + 1] = data.nextCursor;
                return readReviews(position + 1, destination);
              }
              page = position;
              message.textContent = data.rows.length
                ? '本页 ' + data.rows.length + ' 份，按最新提交排列。'
                : '当前范围没有待评分作品。';
              for (const row of data.rows) {
                if (classFilter.value && row.offering_id !== classFilter.value) continue;
                const line = el('div', undefined, 'hub-row');
                const info = el('div');
                info.append(
                  el('strong', row.title),
                  el('span', [row.student_name || '学员', row.course_name, row.name].join(' · ')),
                  el(
                    'small',
                    (row.submitted > 1 ? '第 ' + row.submitted + ' 版' : '首次提交') +
                      ' · ' +
                      new Date(Number(row.submitted_at)).toLocaleString('zh-CN'),
                  ),
                );
                const target = new URL(url(row, 'grades'), location.href);
                const reviews = view === 'reviews';
                target.hash = 'hub-review-' + row.id + (reviews ? '-reviews' : '');
                line.append(info, link('打开评分', target.href));
                list.append(line);
              }
              if (position > 0 || data.nextCursor) {
                const pager = el('div', undefined, 'hub-actions');
                const prev = button('上一页', () => readReviews(position - 1));
                const next = button('下一页', () => {
                  reviewCursors[position + 1] = data.nextCursor;
                  return readReviews(position + 1);
                });
                prev.disabled = position === 0;
                next.disabled = !data.nextCursor;
                pager.append(prev, el('span', '第 ' + (position + 1) + ' 页'), next);
                list.append(pager);
              }
            } catch (e) {
              if (!dead && version === reviewVersion) {
                list.replaceChildren();
                message.textContent = e.message || '待评分作品读取失败，请重新查询。';
              }
            }
          }
          const returning = teaching && (location.hash === '#hub-work' || view === 'reviews');
          let restorePage = 0;
          if (returning)
            try {
              const view = JSON.parse(sessionStorage.getItem(key + '-return'));
              if (['pending', 'reviews'].includes(view?.filter)) filter.value = view.filter;
              if (
                Number.isSafeInteger(view?.page) &&
                view.page > 0 &&
                view.page <= rows.length * 1000
              )
                restorePage = view.page;
              const saved = rows.find((r) => r.id === view?.offering);
              if (saved && view.field === 'id') classFilter.value = saved.id;
              if (saved && ['course_name', 'name'].includes(view?.field))
                query.value = saved[view.field];
            } catch {
              /* no storage */
            }
          function rememberQueue() {
            try {
              const term = query.value.trim();
              const match = term && rows.find((r) => r.course_name === term || r.name === term);
              sessionStorage.setItem(
                key + '-return',
                JSON.stringify({
                  filter: filter.value,
                  page: !term || match ? page : 0,
                  offering: classFilter.value || match?.id,
                  field: classFilter.value ? 'id' : match?.name === term ? 'name' : 'course_name',
                }),
              );
            } catch {
              /* navigation still works */
            }
          }
          if (teaching)
            list.addEventListener('click', (event) => {
              if (event.target.closest('a')) rememberQueue();
            });
          function renderList(at = 0) {
            updateBar();
            if (!teaching) {
              for (const day of hub.querySelectorAll('.hub-week [data-range]')) {
                day.setAttribute(
                  'aria-pressed',
                  String(!panel.hidden && day.dataset.range === filter.value),
                );
              }
              const heading = panel.closest('.desk-focused')?.querySelector('.desk-results-title');
              if (heading)
                heading.textContent =
                  filter.value === 'feedback'
                    ? '已收到反馈的作品'
                    : filter.value === 'week'
                      ? '本周任务'
                      : filter.selectedOptions[0]?.textContent || '任务';
            }
            flash.textContent = '';
            page = at;
            if (teaching && view === 'reviews') rememberQueue();
            reviewVersion++;
            if (teaching && filter.value === 'reviews') {
              reviewCursors = [null];
              void readReviews(0, at);
              return;
            }
            const raw = query.value.trim().toLowerCase();
            // Local, explainable intent filters. No chat transcripts or model calls.
            const duration = !teaching && raw.match(/(\d{1,3})\s*(分钟|小时)/);
            const minutes = duration
              ? Number(duration[1]) * (duration[2] === '小时' ? 60 : 1)
              : Number(time.value);
            const recover = !teaching && /没学|中断|接着|恢复|上次|继续|没上课/.test(raw);
            const period =
              !teaching && raw.match(/(?:周|星期)[一二三四五六日天](?:上午|下午|晚上)?/);
            const clean = raw
              .replace(/\d+\s*(?:分钟|小时)|(?:周|星期)[一二三四五六日天](?:上午|下午|晚上)?/g, ' ')
              .replace(
                /(?:我|本周|这周|最近|只有|有空|有时间|想|需要|可以|安排|学习|能学|请|帮忙|先|上夜班|上白班|复习|课程中|课程里|知识点|知识|重点|回顾|[，。？、,?])/g,
                ' ',
              );
            const words = clean.split(/[\s的]+/).filter(Boolean);
            const keyword = (r) =>
              [r.course_name, r.title, r.chapter, r.objective, r.name].join(' ').toLowerCase();
            const exact = raw && rows.some((r) => keyword(r).includes(raw));
            const recoveredTerms = words.filter((w) => rows.some((r) => keyword(r).includes(w)));
            const matches = rows.filter((r) => {
              if (teaching)
                return (
                  (!classFilter.value || classFilter.value === r.id) &&
                  (filter.value !== 'pending' || r.pending > 0) &&
                  (r.course_name + ' ' + r.name).toLowerCase().includes(raw)
                );
              const corpus = keyword(r);
              return (
                (!minutes || (Number(r.minutes) > 0 && Number(r.minutes) <= minutes)) &&
                (exact
                  ? corpus.includes(raw)
                  : (recover ? recoveredTerms : words).every((w) => corpus.includes(w))) &&
                (filter.value.startsWith('day-')
                  ? scheduledOn(r, filter.value.slice(4))
                  : {
                      all: true,
                      todo: !r.submitted,
                      draft: r.draft && active(r),
                      feedback: r.feedback && r.published,
                      receipt: r.submitted,
                      plan: isToday(r),
                      week: inWeek(r, 0),
                      nextWeek: inWeek(r, 7),
                      errors: r.practice?.errors > 0,
                      retry: r.practice?.needsPractice === true,
                      dueReview: r.practice?.reviewAt && r.practice.reviewAt <= Date.now(),
                      scheduled: !!r.plan || !!r.practice?.reviewAt,
                      quiz: r.type === 'QUIZ',
                      reschedule: r.plan && (r.plan.stale || r.plan.conflict || late(r)),
                      past: r.expired,
                    }[filter.value])
              );
            });
            if (recover)
              matches.sort(
                (a, b) =>
                  Number(active(b) && b.started) - Number(active(a) && a.started) ||
                  priority(a) - priority(b),
              );
            message.textContent = [
              matches.length
                ? '共 ' + matches.length + ' 项'
                : '未找到匹配项，可放宽条件或查看课程。',
              minutes ? '按整章预计时长筛选，不含未标时长的任务。' : '',
              period ? '你选择了' + period[0] + '，请对照截止日期后自行安排。' : '',
              recover ? '优先找回已开始且可继续的作答。' : teaching ? '按待评分数量排序。' : '',
            ]
              .filter(Boolean)
              .join(' ');
            page = Math.min(page, Math.max(0, Math.ceil(matches.length / 5) - 1));
            if (!teaching && minutes && !matches.some(active)) {
              const candidate = rows.find(
                (r) => active(r) && (!words.length || words.every((w) => keyword(r).includes(w))),
              );
              message.append(
                el(
                  'span',
                  ' 暂无可确认能在这段时间完成的任务。可先核对要求，记下下一步，不会自动占用日程。',
                ),
              );
              if (candidate)
                message.append(link('先读要求 · ' + candidate.title, workLink(candidate)));
            }
            if (!teaching && raw && matches.length) {
              const first = matches.find(active);
              if (first)
                message.textContent +=
                  ' 建议先看「' +
                  first.title +
                  '」' +
                  (first.draft
                    ? '，已有草稿可以接着写。'
                    : first.deadline_at
                      ? '，请留意截止时间。'
                      : '，可先阅读要求，再决定是否加入今天。');
            }
            if (!teaching && ['week', 'nextWeek', 'scheduled', 'plan'].includes(filter.value)) {
              const when = (r) =>
                Math.min(r.plan?.startsAt || Infinity, r.practice?.reviewAt || Infinity);
              matches.sort((a, b) => when(a) - when(b));
              message.textContent = matches.length
                ? matches.length +
                  ' 项 · 已安排 ' +
                  matches.reduce((sum, r) => sum + (r.plan?.minutes || 0), 0) +
                  ' 分钟（不含延迟自测）'
                : '当前范围内暂无安排。';
            }
            list.replaceChildren(...matches.slice(page * 5, page * 5 + 5).map(item));
            if (matches.length > 5) {
              const nav = el('div', undefined, 'hub-actions');
              const prev = button('上一页', () => renderList(page - 1)),
                next = button('下一页', () => renderList(page + 1));
              prev.disabled = page === 0;
              next.disabled = (page + 1) * 5 >= matches.length;
              nav.append(prev, el('span', page + 1 + ' / ' + Math.ceil(matches.length / 5)), next);
              list.append(nav);
            }
          }
          tools.onsubmit = (e) => {
            e.preventDefault();
            renderList();
          };
          filter.onchange = time.onchange = () => {
            dismiss();
            renderList();
          };
          const intro = el('div', undefined, 'hub-intro');
          intro.append(el('strong', heading), summary);

          shortcuts.prepend(toggle);
          planner.setAttribute('aria-live', 'polite');
          panel.append(tools, flash, planner, message, list);
          if (teaching || rows.some((r) => !r.scheduleAvailable)) panel.append(hint);
          if (!teaching && rows.some((r) => !r.scheduleAvailable))
            hint.textContent =
              '此环境尚未启用计划存储，仍可学习和筛选作业、测验。其他活动请查看章节。';
          // Read the original domain on demand. Do not turn course material, lab history or
          // a remediation reference into another assignment or add them to the pending count.
          function otherActivities() {
            const box = el('details', undefined, 'hub-sources');
            const panel = el('div', undefined, 'hub-tools'),
              output = el('div');
            const courses = select('查阅课程', [['', '请选择课程']]);
            const domain = select('学习内容', [
              ['outline', '讲义与课件'],
              ['classrooms', '课堂与互动'],
              ['pbl', '项目'],
              ['flow', '实验记录'],
              ['remediation', '巩固练习'],
            ]);
            let available = [],
              serial = 0,
              next = null,
              first = true;
            const more = button('继续读入课程', () => readCourses(next));
            more.hidden = true;
            output.setAttribute('aria-live', 'polite');
            box.append(el('summary', '按课程查阅讲义、课堂、项目、实验与补救'), panel, output);
            panel.append(courses, domain, more);
            async function readCourses(cursor) {
              more.disabled = true;
              try {
                const data = await request('courses', { limit: '50', state: 'OPEN', cursor });
                if (!box.isConnected) return;
                for (const r of data.rows) {
                  if (r.mode !== 'STUDENT' || available.some((c) => c.id === r.id)) continue;
                  available.push(r);
                  courses.add(new Option(r.course_name + ' · ' + r.name, r.id));
                }
                next = data.nextCursor;
                more.hidden = !next;
                if (!available.length)
                  output.textContent = next
                    ? '本页暂无可选课程，请继续读入。'
                    : '暂无可查阅的在读课程。';
              } catch {
                first = true;
                output.textContent = '暂时无法读取课程，请收起再试。';
              } finally {
                more.disabled = false;
              }
            }
            async function load(after = null) {
              const course = available.find((c) => c.id === courses.value),
                ticket = ++serial,
                kind = domain.value;
              if (!course) {
                output.replaceChildren();
                return;
              }
              const series = ['outline', 'classrooms'].includes(kind);
              const suffix = series
                ? '/' + kind
                : kind === 'remediation'
                  ? '?mode=STUDENT' + (after ? '&cursor=' + encodeURIComponent(after) : '')
                  : after
                    ? '?after=' + encodeURIComponent(after)
                    : '';
              const dest = (section) =>
                courseHref('student', course.course_id, tenant, course.id, section);
              const c = new AbortController(),
                timer = setTimeout(() => c.abort(), 12000);
              controllers.add(c);
              output.replaceChildren(el('small', '正在核对本课程的可见内容…'));
              try {
                const res = await fetch(
                  '/api/zhiban/' +
                    (series ? 'learning' : kind) +
                    '/' +
                    tenant +
                    '/offerings/' +
                    course.id +
                    suffix,
                  {
                    credentials: 'same-origin',
                    headers: { 'x-zhiban-request': 'identity-v1' },
                    cache: 'no-store',
                    signal: c.signal,
                  },
                );
                if (!res.ok) throw Error();
                const data = await res.json();
                if (ticket !== serial || !box.isConnected) return;
                if (kind !== 'remediation' && data.mode !== 'STUDENT') throw Error();
                const entries = new Map();
                const add = (id, title, detail, href, cta) => {
                  if (uuid.test(id) && !entries.has(id))
                    entries.set(id, { title, detail, href, cta });
                };
                if (kind === 'outline') {
                  for (const ch of data.chapters)
                    for (const u of ch.units) {
                      if (u.kind === 'ACTIVITY') continue;
                      const r =
                        u.kind === 'LECTURE'
                          ? data.resources.find(
                              (a) => a.id === u.target && a.state === 'PUBLISHED' && !a.quarantined,
                            )
                          : data.materials?.find(
                              (a) => a.id === u.target && a.status === 'PUBLISHED',
                            );
                      if (!r) continue;
                      add(
                        u.target,
                        u.title,
                        [
                          ch.title,
                          u.kind === 'MATERIAL'
                            ? '课程资料'
                            : r.interactive
                              ? '互动内容'
                              : '讲义或课件',
                          r.publication?.publication_no
                            ? '发布版 ' + r.publication.publication_no
                            : null,
                          ch.studyPlan?.minutes ? '全章约 ' + ch.studyPlan.minutes + ' 分钟' : null,
                        ]
                          .filter(Boolean)
                          .join(' · '),
                        dest('learning-center/' + u.id),
                        '打开内容',
                      );
                    }
                } else if (kind === 'classrooms') {
                  for (const s of data.sessions)
                    if (s.state !== 'DRAFT')
                      add(
                        s.id,
                        s.title,
                        { ENDED: '已结束', ACTIVE: '当前任务', PUBLISHED: '已发布' }[s.state] ||
                          '查看课堂状态',
                        dest('coursework') + '#classroom-' + s.id,
                        '进入课堂',
                      );
                } else
                  for (const r of data.rows) {
                    if (kind === 'pbl' && r.published_version)
                      add(
                        r.id,
                        r.title,
                        (r.state === 'OPEN' ? '开放' : '已关闭') +
                          ' · 发布版 ' +
                          r.published_version,
                        dest('pbl') + '#project-' + r.id,
                        '打开项目',
                      );
                    if (kind === 'flow')
                      add(
                        r.id,
                        r.title,
                        r.classroom_title + ' · ' + (r.submission_id ? '已提交' : '未提交'),
                        dest('classroom-plan') + '#notebook-' + r.id,
                        '查看记录',
                      );
                    if (kind === 'remediation')
                      add(
                        r.id,
                        r.title,
                        ({ ACTIVE: '进行中', CLOSED: '已结束', CANCELLED: '已取消' }[r.state] ||
                          '查看计划') +
                          (r.due_at ? ' · 目标时间 ' + clock(r.due_at).replace('T', ' ') : ''),
                        dest('remediation') + '#plan-' + r.id,
                        '查看巩固任务',
                      );
                  }
                output.replaceChildren();
                for (const { title, detail, href, cta } of entries.values()) {
                  const row = el('div', undefined, 'hub-row'),
                    text = el('div');
                  text.append(el('strong', title), el('small', detail));
                  row.append(text, link(cta, href));
                  output.append(row);
                }
                if (!entries.size)
                  output.append(el('small', '本页暂无可查阅记录，请核对课程章节和其他活动。'));
                if (after) output.append(button('返回第一页', () => load()));
                if (data.next) output.append(button('下一页记录', () => load(data.next)));
              } catch {
                if (ticket === serial)
                  output.replaceChildren(
                    el('small', '当前内容无法读取，请核对权限或稍后重试。'),
                    button('重试', () => load(after)),
                  );
              } finally {
                clearTimeout(timer);
                controllers.delete(c);
              }
            }
            courses.onchange = domain.onchange = () => load();
            box.ontoggle = () => {
              if (box.open && first) {
                first = false;
                void readCourses(null);
              }
            };
            return box;
          }
          function studentArchive() {
            const certs = el('div');
            let serial = 0;
            async function certificates(after = null) {
              const seq = ++serial,
                ctrl = new AbortController();
              controllers.add(ctrl);
              if (!after) certs.replaceChildren();
              try {
                const result = await supportFetch(
                  '/api/zhiban/attainment/' +
                    tenant +
                    '?' +
                    new URLSearchParams({
                      mode: 'STUDENT',
                      view: 'RECORDS',
                      ...(after ? { cursor: after } : {}),
                    }),
                  null,
                  ctrl.signal,
                );
                if (seq !== serial || dead) return;
                certs.querySelector('button')?.remove();
                if (!after && !result.rows.length) certs.append(el('p', '暂无本人校内成果。'));
                for (const r of result.rows) {
                  certs.append(
                    el(
                      'p',
                      [
                        r.snapshot.courseName,
                        r.snapshot.rule.title,
                        r.kind === 'CERTIFICATE' ? '校内证书' : '校内学分',
                        new Date(Number(r.issued_at)).toLocaleDateString('zh-CN'),
                        r.state !== 'ACTIVE' ? '已撤销' : r.source.current ? '有效' : '需复核',
                      ].join(' · '),
                    ),
                  );
                }
                if (result.next)
                  certs.append(button('更多校内成果', () => certificates(result.next)));
              } catch {
                if (seq === serial)
                  certs.replaceChildren(el('p', '无法核验本人校内成果，请稍后重试。'));
              } finally {
                controllers.delete(ctrl);
              }
            }
            const box = el('details', undefined, 'hub-sources');
            const output = el('div'),
              search = el('input'),
              more = button('继续加载课程', () => load(cursor));
            let cursor = null,
              entries = [],
              ticket = 0;
            more.hidden = true;
            const chosen = new Map(),
              order = el('div'),
              receipt = el('p'),
              files = el('div');
            receipt.setAttribute('role', 'status');
            let edition = 0;
            function arrange() {
              edition++;
              order.replaceChildren();
              receipt.textContent = '';
              const list = [...chosen.values()];
              function swap(i, j) {
                [list[i], list[j]] = [list[j], list[i]];
                chosen.clear();
                for (const item of list) chosen.set(item.d.id, item);
                arrange();
              }
              list.forEach(({ d, course }, i) => {
                const row = el('div');
                row.append(
                  el(
                    'span',
                    i + 1 + ' · ' + course.course_name + ' · ' + d.title + ' v' + d.revision,
                  ),
                );
                if (i > 0) row.append(button('上移', () => swap(i, i - 1)));
                if (i < list.length - 1) row.append(button('下移', () => swap(i, i + 1)));
                order.append(row);
              });
              files.hidden = !list.length;
            }
            async function exportWorks() {
              const current = ++edition;
              const c = new AbortController();
              controllers.add(c);
              receipt.textContent = '正在逐班核验授权和版本…';
              try {
                const approved = new Map();
                for (const { course } of chosen.values()) {
                  if (current !== edition || dead) return;
                  if (approved.has(course.id)) continue;
                  const items = [...chosen.values()]
                    .filter((v) => v.course.id === course.id)
                    .map(({ d }) => ({ id: d.id, revision: d.revision }));
                  const response = await supportFetch(
                    '/api/zhiban/tutor/' + tenant + '/offerings/' + course.id,
                    { type: 'COLLECTION', mode: 'STUDENT', action: 'EXPORT', items },
                    c.signal,
                    true,
                  );
                  approved.set(course.id, response);
                }
                if (dead || current !== edition || !box.open) return;
                const works = [...chosen.values()].map(({ d, course }) => {
                  const checked = approved.get(course.id);
                  const w = checked.works.find((v) => v.id === d.id && v.revision === d.revision);
                  if (!w) throw Error();
                  return {
                    ...w,
                    course: course.course_name,
                    offering: course.name,
                    checkedAt: checked.checkedAt,
                  };
                });
                const a = el('a');
                a.href = URL.createObjectURL(
                  new Blob(
                    [JSON.stringify({ scope: '本人作品说明，不代表学校认证', works }, null, 2)],
                    { type: 'application/json;charset=utf-8' },
                  ),
                );
                a.download = '本人作品集.json';
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                receipt.textContent =
                  '已生成 ' + works.length + ' 项说明。请妥善保管，导出后无法远程撤回。';
              } catch {
                if (current === edition)
                  receipt.textContent = '未导出。请重新核对身份、任务版本和选中作品。';
              } finally {
                controllers.delete(c);
              }
            }
            files.append(
              el('h4', '本次作品集顺序'),
              order,
              el('p', '仅导出本人说明和出处，不含笔记、原文、他人意见或正式成绩。'),
              button('导出选中说明', exportWorks),
              receipt,
            );
            arrange();
            search.placeholder = '搜索课程、目标、错题或成果';
            search.setAttribute('aria-label', search.placeholder);
            function draw() {
              output.replaceChildren();
              for (const { course, details, archive } of entries) {
                const content = el('details');
                const dest = (section) =>
                  courseHref('student', course.course_id, tenant, course.id, section);
                const tasks = rows.filter((r) => r.offering_id === course.id);
                const title = course.course_name + ' · ' + course.name;
                content.append(
                  el('summary', title + (course.status === 'CLOSED' ? ' · 已结课' : '')),
                );
                if (archive) {
                  for (const chapter of archive.chapters || [])
                    content.append(
                      el('p', [chapter.title, chapter.objective].filter(Boolean).join(' · ')),
                    );
                  if (archive.practice?.attempts)
                    content.append(
                      el(
                        'p',
                        '历次目标自测 · 作答 ' +
                          archive.practice.attempts +
                          ' 次，答对 ' +
                          archive.practice.correct +
                          ' 次，含重复练习',
                      ),
                    );
                  for (const path of archive.practiceHistory || []) {
                    const group = el('details');
                    group.append(
                      el(
                        'summary',
                        path.title + ' · 自测 v' + path.version + ' · 关联版本 ' + path.link,
                      ),
                      el('p', '每次只记录当时的作答结果。重复练习与首次迁移分别看，不折算成绩。'),
                    );
                    for (const step of path.events) {
                      const label =
                        ['', '学前自测', '巩固练习', '独立迁移', '延迟练习'][step.stage] ||
                        '自主练习';
                      group.append(
                        el(
                          'p',
                          new Date(Number(step.at)).toLocaleString('zh-CN') +
                            ' · ' +
                            label +
                            (step.stage === 4 ? ' 第 ' + step.round + ' 轮' : '') +
                            ' · ' +
                            (step.correct === true
                              ? '本次答对'
                              : step.correct === false
                                ? '本次需复习'
                                : '结果未知'),
                        ),
                      );
                    }
                    content.append(group);
                  }
                  for (const activity of archive.activities || []) {
                    content.append(
                      el(
                        'p',
                        activity.title +
                          ' v' +
                          activity.version +
                          ' · 已提交 ' +
                          activity.submitted +
                          ' 次 · ' +
                          new Date(Number(activity.latest)).toLocaleDateString('zh-CN'),
                      ),
                    );
                    if (activity.revisions?.length > 1) {
                      const story = el('details');
                      story.append(
                        el('summary', '查看修订与反馈 · ' + activity.title),
                        el('p', '仅对照同一任务版本。不同任务的提交次数不能直接比较能力。'),
                      );
                      for (const [i, rev] of activity.revisions.entries())
                        story.append(
                          el(
                            'p',
                            '第 ' +
                              (i + 1) +
                              ' 次提交 · v' +
                              rev.version +
                              ' · ' +
                              new Date(Number(rev.at)).toLocaleString('zh-CN') +
                              ' · ' +
                              (rev.feedback || '此版暂无公开反馈'),
                          ),
                        );
                      content.append(story);
                    }
                    if (activity.feedback)
                      content.append(el('p', '最近一次提交的公开反馈 · ' + activity.feedback));
                    else content.append(el('p', '最近一次提交暂无公开反馈'));
                  }
                }
                for (const r of tasks) {
                  content.append(
                    el(
                      'p',
                      [
                        r.title,
                        r.objective,
                        r.submitted ? '已交 v' + r.submitted : r.draft ? '草稿' : '未交',
                        r.practice?.status,
                      ]
                        .filter(Boolean)
                        .join(' · '),
                    ),
                  );
                  if (r.feedback) content.append(link('查看公开反馈', feedbackLink(r)));
                  if (course.status === 'OPEN' && r.practice && !r.practice.paused)
                    content.append(link('继续目标练习与复习', dest('tutor') + '#practice-' + r.id));
                  if (r.practice?.errors)
                    content.append(
                      link(
                        '错题 ' + r.practice.errors + ' 次',
                        dest('tutor') + '#mistakes-' + r.id,
                      ),
                    );
                }
                if (details)
                  for (const d of details
                    .slice()
                    .sort((a, b) => (a.rank ?? 10000) - (b.rank ?? 10000))) {
                    const row = el('label');
                    if (d.trial) {
                      const note = el('p');
                      content.append(
                        button('核验模拟微证书 · ' + d.title, async () => {
                          const scope = ticket,
                            c = new AbortController();
                          controllers.add(c);
                          note.textContent = '正在核验…';
                          try {
                            const { trial } = await supportFetch(
                              '/api/zhiban/tutor/' + tenant + '/offerings/' + course.id,
                              { type: 'COLLECTION', mode: 'STUDENT', action: 'TRIAL', id: d.id },
                              c.signal,
                              true,
                            );
                            if (dead || scope !== ticket) return;
                            note.textContent = [
                              trial.scope,
                              trial.id,
                              '版本 ' + trial.revision,
                              { TRIAL: '模拟核验通过', REVOKED: '已撤销', STALE: '已换版，需复核' }[
                                trial.state
                              ],
                              trial.title,
                              trial.issuer,
                              trial.requirements,
                              trial.criteria,
                              trial.objective,
                              ...trial.history.map(
                                (e) =>
                                  new Date(Number(e.created_at)).toLocaleDateString('zh-CN') +
                                  (e.action === 'ENDORSE' ? ' 核验' : ' 撤销'),
                              ),
                            ]
                              .filter(Boolean)
                              .join(' · ');
                          } catch {
                            note.textContent = '无法核验，请重新检查授权与版本。';
                          } finally {
                            controllers.delete(c);
                          }
                        }),
                        note,
                      );
                    }
                    if (d.noteId) {
                      const notice = el('small');
                      notice.setAttribute('role', 'status');
                      const download = button('下载私人笔记 · ' + d.title, async () => {
                        const current = ticket,
                          c = new AbortController();
                        controllers.add(c);
                        download.disabled = true;
                        try {
                          const { note } = await supportFetch(
                            '/api/zhiban/tutor/' + tenant + '/offerings/' + course.id,
                            {
                              type: 'COLLECTION',
                              mode: 'STUDENT',
                              action: 'EXPORT_NOTE',
                              id: d.noteId,
                              revision: d.revision,
                            },
                            c.signal,
                            true,
                          );
                          if (dead || current !== ticket || !box.open || !download.isConnected)
                            return;
                          const a = el('a');
                          a.href = URL.createObjectURL(
                            new Blob(
                              [
                                JSON.stringify(
                                  { course: course.course_name, offering: course.name, note },
                                  null,
                                  2,
                                ),
                              ],
                              { type: 'application/json;charset=utf-8' },
                            ),
                          );
                          a.download = '私人学习笔记.json';
                          a.click();
                          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                          notice.textContent = '已生成私人文件，请妥善保管。';
                        } catch {
                          notice.textContent = '资料或权限已变化，请重新核对。';
                        } finally {
                          controllers.delete(c);
                          download.disabled = false;
                        }
                      });
                      content.append(download, notice);
                    }
                    if (d.id && !d.stale) {
                      const check = el('input');
                      check.type = 'checkbox';
                      check.checked = chosen.has(d.id);
                      check.onchange = () => {
                        if (check.checked && chosen.size >= 50) {
                          check.checked = false;
                          receipt.textContent = '每次最多选择 50 项，请分次导出。';
                          return;
                        }
                        if (check.checked) chosen.set(d.id, { course, d });
                        else chosen.delete(d.id);
                        arrange();
                      };
                      row.append(check);
                    }
                    row.append(
                      el(
                        'span',
                        [d.title, d.label, d.category, 'v' + d.revision]
                          .filter(Boolean)
                          .join(' · '),
                      ),
                    );
                    content.append(row, el('br'));
                  }
                else content.append(el('p', '暂时无法核对作品与笔记，请重新加载。'));
                if (course.status !== 'CLOSED')
                  content.append(
                    link('查看作品、笔记与反思', dest('tutor') + '#collection'),
                    link('项目贡献', dest('pbl')),
                    link('课程章节', dest('')),
                  );
                if (content.textContent.toLowerCase().includes(search.value.trim().toLowerCase()))
                  output.append(content);
              }
              if (!output.childElementCount) output.append(el('p', '当前范围无匹配结果。'));
            }
            async function load(after) {
              selectedErrors.clear();
              renderRevision();
              stopLookup();
              verifyTicket++;
              checkResult.textContent = '';
              const current = ++ticket;
              more.hidden = true;
              if (!after) {
                entries = [];
                chosen.clear();
                arrange();
                output.replaceChildren(el('p', '正在核对当前学号的课程…'));
              }
              const c = new AbortController();
              controllers.add(c);
              try {
                const page = await request('courses', {
                  limit: '10',
                  state: 'ALL',
                  cursor: after,
                });
                const batch = [];
                for (const course of page.rows.filter((r) => r.mode === 'STUDENT')) {
                  if (current !== ticket || dead) return;
                  let details = null,
                    archive = null;
                  try {
                    archive = await supportFetch(
                      '/api/zhiban/tutor/' + tenant + '/offerings/' + course.id,
                      { type: 'COLLECTION', mode: 'STUDENT', action: 'INDEX' },
                      c.signal,
                      true,
                    );
                    details = archive.entries;
                  } catch (e) {
                    if (e.status === 401) throw e;
                  }
                  batch.push({ course, details, archive });
                }
                if (current !== ticket || dead) return;
                entries.push(...batch);
                cursor = page.nextCursor;
                more.hidden = !cursor;
                draw();
              } catch {
                if (current === ticket) {
                  entries = [];
                  chosen.clear();
                  arrange();
                  output.textContent = '本次无法读取，请核对当前身份后重试。';
                }
              } finally {
                controllers.delete(c);
              }
            }
            // Read current practice projections on demand. Never cache student answers in the archive.
            const errors = el('details'),
              phrase = el('input'),
              found = el('div'),
              status = el('p');
            phrase.type = 'search';
            phrase.placeholder = '课程、知识目标、题干或自报错因';
            phrase.setAttribute('aria-label', '跨课搜索错题');
            status.setAttribute('role', 'status');
            let scan,
              start = 0;
            const revisionList = el('section'),
              selectedErrors = new Map();
            function renderRevision() {
              revisionList.replaceChildren();
              if (!selectedErrors.size) return;
              revisionList.append(
                el('h4', '本次考前复习清单'),
                el('small', '可改顺序、标记或移除。关闭档案后清空，不改预约或成绩。'),
              );
              for (const [key, x] of selectedErrors) {
                const line = el('div'),
                  label = el('label'),
                  done = el('input');
                done.type = 'checkbox';
                done.checked = x.done;
                done.onchange = () => {
                  x.done = done.checked;
                };
                label.append(done, el('span', x.title));
                line.append(
                  label,
                  link('回到复练', x.url),
                  button('移到最前', () => {
                    const others = [...selectedErrors];
                    selectedErrors.clear();
                    selectedErrors.set(key, x);
                    for (const [k, v] of others) selectedErrors.set(k, v);
                    renderRevision();
                  }),
                  button('移出清单', () => {
                    selectedErrors.delete(key);
                    renderRevision();
                  }),
                );
                revisionList.append(line);
              }
            }
            const scanButton = button('查找错题', () => lookup(0));
            const nextTen = button('继续查找后十班', () => lookup(start));
            function stopLookup() {
              scan?.abort();
              scan = null;
              scanButton.disabled = false;
              nextTen.hidden = true;
              found.replaceChildren();
              status.textContent = '';
            }
            async function lookup(offset) {
              stopLookup();
              const current = ticket,
                query = phrase.value.trim().toLowerCase();
              const active = entries.filter((r) => r.course.status !== 'CLOSED');
              const batch = active.slice(offset, offset + 10);
              if (!batch.length) {
                status.textContent = '请先加载在读课程。';
                return;
              }
              const ctrl = new AbortController();
              scan = ctrl;
              controllers.add(ctrl);
              scanButton.disabled = true;
              const result = document.createDocumentFragment();
              let total = 0;
              try {
                for (const { course } of batch) {
                  status.textContent = '正在核对「' + course.course_name + '」…';
                  const reply = await supportFetch(
                    '/api/zhiban/tutor/' + tenant + '/offerings/' + course.id,
                    { type: 'PRACTICE_PATH', mode: 'STUDENT', action: 'LIST', withTags: true },
                    ctrl.signal,
                    true,
                  );
                  if (dead || current !== ticket || scan !== ctrl) return;
                  for (const p of reply.paths) {
                    const name = [course.course_name, course.name, p.chapter, p.title, p.objective]
                      .filter(Boolean)
                      .join(' · ');
                    const hits = p.mistakes.filter((s) =>
                      [name, s.text, s.choice, s.recordedCause]
                        .join(' ')
                        .toLowerCase()
                        .includes(query),
                    );
                    if (!hits.length) continue;
                    total += hits.length;
                    const group = el('details');
                    group.append(el('summary', name + ' · ' + hits.length + ' 次错答'));
                    for (const h of hits)
                      group.append(
                        el(
                          'p',
                          new Date(h.at).toLocaleDateString('zh-CN') +
                            ' · ' +
                            h.text +
                            ' · ' +
                            (h.recordedCause || '尚未记录错因'),
                        ),
                        button('加入考前复习', () => {
                          const key = [course.id, p.id, p.link, h.seq].join('/');
                          if (!selectedErrors.has(key))
                            selectedErrors.set(key, {
                              title: name + ' · ' + h.text,
                              done: false,
                              url:
                                courseHref(
                                  'student',
                                  course.course_id,
                                  tenant,
                                  course.id,
                                  'tutor',
                                ) +
                                '#mistakes-' +
                                p.id,
                            });
                          renderRevision();
                        }),
                      );
                    group.append(
                      link(
                        '核对选择与复练',
                        courseHref('student', course.course_id, tenant, course.id, 'tutor') +
                          '#mistakes-' +
                          p.id,
                      ),
                    );
                    result.append(group);
                  }
                }
                found.replaceChildren(result);
                start = offset + batch.length;
                nextTen.hidden = start >= active.length;
                status.textContent =
                  '已查第 ' + (offset + 1) + ' 至 ' + start + ' 班，匹配 ' + total + ' 次错答。';
              } catch {
                if (scan === ctrl && !dead) {
                  selectedErrors.clear();
                  renderRevision();
                  status.textContent = '无法核对这组课程，请重新加载并核对选课状态。';
                }
              } finally {
                controllers.delete(ctrl);
                if (scan === ctrl) scanButton.disabled = false;
              }
            }
            stopLookup();
            phrase.oninput = stopLookup;
            errors.ontoggle = () => {
              if (!errors.open) stopLookup();
            };
            errors.append(
              el('summary', '跨课程错题'),
              el(
                'p',
                '仅查下方已加载的课程。每次查十个班，每项自测查当前版本最近 100 次错答。错因按本人逐题标记查找。',
              ),
              phrase,
              scanButton,
              nextTen,
              status,
              found,
            );
            const sourceFile = el('input'),
              checkResult = el('p');
            sourceFile.type = 'file';
            sourceFile.accept = '.json,application/json';
            sourceFile.setAttribute('aria-label', '选择本人作品集文件');
            checkResult.setAttribute('role', 'status');
            let verifyTicket = 0;
            sourceFile.onchange = () => {
              verifyTicket++;
              checkResult.textContent = '';
            };
            const verifyFile = button('核对携带文件', async () => {
              const file = sourceFile.files?.[0],
                stamp = ++verifyTicket,
                scope = ticket;
              if (!file || file.size > 2000000) {
                checkResult.textContent = '请选择不超过 2 MB 的本人作品集 JSON 文件。';
                return;
              }
              const ctrl = new AbortController();
              controllers.add(ctrl);
              checkResult.textContent = '逐班核验中，文件正文留在本机。';
              try {
                const { works } = JSON.parse(await file.text());
                if (
                  !Array.isArray(works) ||
                  !works.length ||
                  works.length > 50 ||
                  new Set(works.map((w) => w.id)).size !== works.length
                )
                  throw Error();
                for (const oid of new Set(works.map((w) => w.offeringId))) {
                  if (stamp !== verifyTicket || scope !== ticket || dead) return;
                  const row = entries.find((e) => e.course.id === oid);
                  if (!row) throw Error();
                  const subset = works.filter((w) => w.offeringId === oid);
                  if (
                    subset.some(
                      (w) =>
                        typeof w.id !== 'string' ||
                        !/^[0-9a-f-]{36}$/.test(w.id) ||
                        !Number.isSafeInteger(w.revision),
                    )
                  )
                    throw Error();
                  const fresh = await supportFetch(
                    '/api/zhiban/tutor/' + tenant + '/offerings/' + oid,
                    {
                      type: 'COLLECTION',
                      mode: 'STUDENT',
                      action: 'EXPORT',
                      items: subset.map(({ id, revision }) => ({ id, revision })),
                    },
                    ctrl.signal,
                    true,
                  );
                  if (fresh.works.length !== subset.length) throw Error();
                  for (const [i, w] of fresh.works.entries()) {
                    const expected = {
                      ...w,
                      course: row.course.course_name,
                      offering: row.course.name,
                    };
                    const fileItem = subset[i];
                    if (
                      Object.keys(fileItem).length !== Object.keys(expected).length + 1 ||
                      !Number.isSafeInteger(fileItem.checkedAt) ||
                      Object.entries(expected).some(([k, v]) => fileItem[k] !== v)
                    )
                      throw Error();
                  }
                }
                if (stamp === verifyTicket && scope === ticket && !dead)
                  checkResult.textContent =
                    works.length +
                    ' 项与本人当前记录一致。核对不含文件时间与排序，不代表学校认证。';
              } catch {
                if (stamp === verifyTicket && scope === ticket)
                  checkResult.textContent =
                    '核对未通过。请加载所选课程，检查学号、内容、版本和授权。';
              } finally {
                controllers.delete(ctrl);
              }
            });
            search.oninput = draw;
            box.append(
              el('summary', '我的学习档案'),
              el(
                'p',
                '限当前学号有权查看的在读和已结课教学班。已结课仅查本人记录。作品集核验需先加载对应班级。',
              ),
              errors,
              revisionList,
              search,
              button('核验本人证书与跨班学分', () => certificates()),
              certs,
              link('查看历史依据与选择导出', '/zhiban/attainment?tenant=' + tenant),
              files,
              sourceFile,
              verifyFile,
              checkResult,
              button('重新核对', () => load(null)),
              output,
              more,
            );
            box.ontoggle = () => {
              if (box.open) load(null);
              else {
                stopLookup();
                selectedErrors.clear();
                renderRevision();
                phrase.value = '';
                verifyTicket++;
                checkResult.textContent = '';
                sourceFile.value = '';
                serial++;
                certs.replaceChildren();
                chosen.clear();
                arrange();
                ticket++;
                entries = [];
                output.replaceChildren();
              }
            };
            return box;
          }

          if (!teaching) panel.append(studentArchive(), otherActivities());
          const help = el('details', undefined, 'hub-support');
          const compact = el('div', undefined, 'help-preview');
          const deskItem = (action, heading, meta, end) => {
            action.className = 'teacher-item';
            const info = el('span');
            info.append(heading, el('small', meta.filter(Boolean).join(' · ')));
            action.append(info, end);
            return action;
          };
          const title = inbox ? '求助记录' : teaching ? '筛选与热力图' : '我的求助';
          const labelNode = el('summary', title);
          const output = el('div');
          const archive = el('select');
          archive.setAttribute('aria-label', '求助状态');
          for (const [code, name] of Object.entries({ '': '全部进行中', ...supportStates }))
            archive.add(new Option(name, code));
          // The server binds scope to the tenant, membership and task/work query.
          // Persist UI hints only, never rows, names, messages, ratings or authorization.
          const supportKey = 'zb-hub-support:' + scope + (inbox ? ':inbox' : '');
          let selectedOffering = '';
          try {
            const saved = JSON.parse(sessionStorage.getItem(supportKey));
            if (saved?.open === true) help.open = true;
            if (typeof saved?.offering === 'string' && uuid.test(saved.offering))
              selectedOffering = saved.offering;
            if (typeof saved?.status === 'string' && Object.hasOwn(supportStates, saved.status))
              archive.value = saved.status;
          } catch {
            // Private browsing may disable session storage.
          }
          if (inbox) help.open = true;
          function rememberHelp() {
            if (dead || !help.isConnected) return;
            try {
              sessionStorage.setItem(
                supportKey,
                JSON.stringify({
                  open: help.open,
                  offering: selectedOffering,
                  status: archive.value,
                }),
              );
            } catch {
              // Keep in-page controls usable without storage.
            }
          }
          const refreshHelp = button('刷新求助', () => {
            void showHelp();
            void authorizedHeatClasses();
          });
          let serial = 0,
            currentCursor = null;
          async function showHelp(cursor = null) {
            const ticket = ++serial;
            currentCursor = cursor;
            try {
              const data = await request(teaching ? 'inbox' : 'requests', {
                limit: '10',
                cursor,
                q: archive.value || null,
              });
              if (ticket !== serial || dead || !help.isConnected) return;
              labelNode.textContent =
                title +
                (archive.value
                  ? ' · ' + supportStates[archive.value]
                  : data.rows.length
                    ? ' · ' + data.rows.length + (data.nextCursor ? '+' : '') + ' 条进行中'
                    : '');
              output.replaceChildren();
              compact.replaceChildren();
              if (home && !data.rows.length)
                compact.append(
                  el('p', archive.value ? '当前筛选下暂无求助。' : '暂无进行中的求助。'),
                );
              if (!data.rows.length)
                output.append(
                  el('small', archive.value ? '当前状态下暂无求助。' : '暂无进行中的求助。'),
                );
              for (const r of data.rows) {
                const row = el('div', undefined, 'hub-row'),
                  text = el('div');
                text.append(
                  el('strong', r.title),
                  el(
                    'span',
                    [r.course_name, r.name, r.student_name, supportStates[r.state]]
                      .filter(Boolean)
                      .join(' · '),
                  ),
                );
                row.append(
                  text,
                  button(teaching ? '查看与处理' : '查看回应', () =>
                    activitySupport(tenant, r, () => showHelp()),
                  ),
                );
                output.append(row);
                if (home && compact.childElementCount < 3) {
                  compact.append(
                    deskItem(
                      button('', () => {
                        help.open = true;
                        activitySupport(tenant, r, () => showHelp());
                      }),
                      el('strong', r.title),
                      [r.student_name, r.course_name, r.name],
                      el('span', supportStates[r.state], 'teacher-state'),
                    ),
                  );
                }
              }
              if (cursor) output.append(button('返回首页', () => showHelp()));
              if (data.nextCursor) output.append(button('下一页', () => showHelp(data.nextCursor)));
            } catch {
              if (ticket === serial && !dead && help.isConnected)
                compact.replaceChildren(el('p', '求助暂时无法读取，请刷新。'));
              if (ticket === serial)
                output.replaceChildren(el('small', '求助记录暂不可用，请稍后刷新。'));
            }
          }
          archive.onchange = () => {
            rememberHelp();
            void showHelp();
          };
          help.append(labelNode, archive, refreshHelp, output);
          // Task rows miss offerings with only reading, classroom or interactive content.
          // Read the role-filtered catalog independently of the current search/page.
          const heatTools = el('div', undefined, 'hub-tools');
          if (teaching) {
            const filters = el('div', undefined, 'teacher-help-filter');
            filters.append(archive, refreshHelp);
            help.insertBefore(filters, output);
            help.append(heatTools);
          } else help.insertBefore(heatTools, archive);
          let heatRun = 0;
          async function authorizedHeatClasses(background = false) {
            const ticket = ++heatRun;
            const stale = () => dead || ticket !== heatRun || !help.open || !help.isConnected;
            const previous = heatTools.querySelector('select');
            if (!background || !previous) heatTools.replaceChildren(el('small', '正在核对教学班…'));
            const options = new Map();
            let cursor = null;
            try {
              do {
                const page = await request('courses', { state: 'OPEN', limit: '50', cursor });
                if (stale()) return;
                for (const row of page.rows) {
                  if (row.mode !== (teaching ? 'TEACHER' : 'STUDENT') || row.status !== 'OPEN')
                    continue;
                  options.set(
                    row.id,
                    [row.course_name, row.name, row.term_name, row.code]
                      .filter(Boolean)
                      .join(' · '),
                  );
                }
                cursor = page.nextCursor;
              } while (cursor);
              // A saved ID can only select an entry in a fresh, complete authorized catalog.
              if (background && previous) {
                const prior = [...previous.options];
                const unchanged =
                  prior.length === options.size &&
                  prior.every((item) => options.get(item.value) === item.textContent);
                if (unchanged) return;
                for (const dialog of document.querySelectorAll(
                  'dialog.zb-support[open][data-offering]',
                )) {
                  const id = dialog.dataset.offering;
                  if (!options.has(id) && prior.some((item) => item.value === id)) dialog.close();
                }
                // Relationships changed. Re-read the rest of the dashboard as well.
                void load();
              }
              if (!options.has(selectedOffering)) {
                selectedOffering = options.keys().next().value || '';
                rememberHelp();
              }
              if (!options.size) {
                heatTools.replaceChildren(el('small', '暂无可查看热力图的开课班。'));
                return;
              }
              const choose = select('热力图教学班', [...options]);
              if (options.has(selectedOffering)) choose.value = selectedOffering;
              choose.onchange = () => {
                selectedOffering = choose.value;
                rememberHelp();
              };
              heatTools.replaceChildren(
                choose,
                button(teaching ? '班级韧性热力图' : '我的学习韧性热力图', () =>
                  courseHeat(tenant, choose.value, options.get(choose.value), teaching, () =>
                    showHelp(),
                  ),
                ),
              );
            } catch {
              if (!stale())
                heatTools.replaceChildren(
                  el('small', '教学班读取失败。'),
                  button('重试', () => authorizedHeatClasses()),
                );
            }
          }
          help.ontoggle = () => {
            if (!help.isConnected || dead) return;
            rememberHelp();
            if (help.open) void authorizedHeatClasses();
            else {
              heatRun++;
              heatTools.replaceChildren();
            }
          };
          help.addEventListener('workspace-recheck', () => {
            void showHelp(currentCursor);
            void authorizedHeatClasses(true);
          });
          if (!teaching || home || inbox) void showHelp();
          // Always resolve titles and return links from current authorized domain reads.
          function continuity() {
            const box = el('details', undefined, 'hub-continuity'),
              controls = el('div', undefined, 'hub-tools'),
              result = el('div'),
              notice = el('p');
            notice.setAttribute('role', 'status');
            box.append(
              el('summary', teaching ? '使用反馈与教务转介' : '跨课日程与学习步骤'),
              controls,
              notice,
              result,
            );
            const modes = [['REPORTS', '使用反馈与教务转介']];
            if (!teaching)
              modes.unshift(
                ['ALL', '跨课日程'],
                ['outline', '讲义与课件'],
                ['classrooms', '课堂'],
                ['pbl', '项目'],
                ['flow', '实验'],
                ['remediation', '巩固'],
                ['ACTIVITY', '作业与测验'],
              );
            const mode = select('查找学习内容', modes);
            const course = select('选择开课班', [['', '全部开课班']]);
            const categories = {
              FIND: '找不到任务',
              DRAFT: '不会保存草稿',
              RETURN: '无法继续学习',
              ACCESS: '材料无法打开',
              EXTENSION: '申请个别延期',
              MAKEUP: '申请补学',
              ALTERNATIVE: '申请替代任务',
            };
            const replies = {
              REQUEST: '等待任课教师回应',
              REOPEN: '需要继续帮助',
              LOCATE: '进入全部任务，清除筛选后按课程名查找。',
              RESUME: '打开接着写，按原活动保存草稿，再核对已保存提示。',
              RETRY: '重新登录原学号，打开章节核对版本或使用文字版。',
              CONTACT: '请通过原活动的学习求助联系本班教师。',
              REFER: '请按学校流程向教务提交申请。尚未批准，原规则不变。',
              CLOSED: '本人已确认解决',
              WITHDRAW: '本人已撤回',
            };
            const steps = {
              PREPARE: '尚未开始 · 先看要求',
              READ: '已看要求 · 阅读材料',
              TRY: '已读材料 · 尝试练习',
              CHECK: '已练习 · 核对结果',
              DONE: '已核对 · 自记结束',
            };
            const study = (offering, payload) =>
              ['REPORTS', 'MARKERS'].includes(payload.action)
                ? request('study', { offering, action: payload.action })
                : request('study', {}, { offering, ...payload });
            let courses = [],
              serial = 0,
              opened = false;
            const budget = el('input');
            budget.type = 'number';
            budget.min = '0';
            budget.max = '10080';
            budget.placeholder = '本周预算（分钟）';
            budget.setAttribute('aria-label', '本周预算（分钟）（仅本次比较）');
            const balance = el('small');
            controls.append(
              mode,
              course,
              button('重新核对', () => load(true)),
            );
            if (!teaching) controls.append(budget, balance);
            function reports(c, data) {
              const history = new Map();
              const events = data.events.slice().sort((a, b) => b.seq - a.seq);
              for (const e of events) {
                if (!history.has(e.id)) history.set(e.id, []);
                history.get(e.id).push(e);
              }
              const section = el('section');
              section.append(el('strong', c.course_name + ' · ' + c.name));
              const send = async (payload, b) => {
                b.disabled = true;
                try {
                  await study(c.id, { action: 'REPORT', ...payload });
                  await load();
                } catch {
                  notice.textContent = '未确认处理结果，请重新核对状态后再操作。';
                }
              };
              if (!teaching) {
                const category = select('选择使用障碍或教务事项', [
                  ['', '请选择事项'],
                  ...Object.entries(categories),
                ]);
                const submit = button('自愿发送给本班教师', () => {
                  if (!category.value) return;
                  void send(
                    { id: crypto.randomUUID(), event: 'REQUEST', category: category.value, seq: 0 },
                    submit,
                  );
                });
                section.append(
                  el(
                    'p',
                    '只发送所选类别，不含作答或私聊，不参与研究。可跳过。教务事项仍须另行办理。',
                  ),
                  category,
                  submit,
                );
              }
              if (!history.size) section.append(el('p', '本班暂无记录。'));
              for (const [id, log] of history) {
                const { category, event, seq } = log[0],
                  pending = ['REQUEST', 'REOPEN'].includes(event);
                const part = el('div', undefined, 'hub-actions');
                const trail = el('details');
                trail.append(el('summary', categories[category] + ' · ' + replies[event]));
                for (const e of log)
                  trail.append(
                    el('p', clock(e.at_ms).replace('T', ' ') + ' · ' + replies[e.event]),
                  );
                part.append(trail);
                if (!['CLOSED', 'WITHDRAW'].includes(event)) {
                  const options = teaching
                    ? pending
                      ? ['EXTENSION', 'MAKEUP', 'ALTERNATIVE'].includes(category)
                        ? ['REFER']
                        : ['LOCATE', 'RESUME', 'RETRY', 'CONTACT']
                      : []
                    : pending
                      ? ['WITHDRAW']
                      : ['CLOSED', 'REOPEN'];
                  for (const k of options) {
                    const b = button(
                      {
                        CLOSED: '确认解决',
                        REOPEN: '仍需帮助',
                        WITHDRAW: '撤回反馈',
                        REFER: '告知教务办理路径',
                      }[k] || replies[k],
                      () => send({ id, category, seq, event: k }, b),
                    );
                    part.append(b);
                  }
                }
                section.append(part);
              }
              result.append(section);
            }
            async function load(reset = false) {
              const tick = ++serial,
                kind = mode.value,
                previous = course.value;
              const alive = () => tick === serial && box.isConnected && box.open && !dead;
              result.replaceChildren();
              balance.textContent = '';
              budget.oninput = null;
              budget.hidden = kind === 'REPORTS';
              notice.textContent = '正在按当前身份核对各班内容…';
              try {
                if (reset || !courses.length) {
                  let cursor = null;
                  const list = [],
                    seen = new Set();
                  do {
                    const data = await request('courses', { limit: '50', state: 'OPEN', cursor });
                    if (!alive()) return;
                    for (const c of data.rows)
                      if (c.mode === (teaching ? 'TEACHER' : 'STUDENT') && !seen.has(c.id)) {
                        seen.add(c.id);
                        list.push(c);
                      }
                    cursor = data.nextCursor;
                  } while (cursor);
                  courses = list;
                  course.replaceChildren(new Option('全部开课班', ''));
                  for (const c of courses)
                    course.add(new Option(c.course_name + ' · ' + c.name, c.id));
                  if (seen.has(previous)) course.value = previous;
                }
                const chosen = courses.filter((c) => !course.value || c.id === course.value);
                const all = [];
                let failed = 0;
                for (const c of chosen) {
                  if (!alive()) return;
                  let data;
                  try {
                    data = await study(c.id, {
                      action: kind === 'REPORTS' ? 'REPORTS' : 'MARKERS',
                    });
                  } catch (e) {
                    if (e.status === 401 || chosen.length === 1) throw e;
                    failed++;
                    continue;
                  }
                  if (!alive()) return;
                  if (kind === 'REPORTS') {
                    if (!alive()) return;
                    reports(c, data);
                    continue;
                  }
                  const markers = data.markers;
                  const dest = (section) =>
                    courseHref('student', c.course_id, tenant, c.id, section);
                  const add = (
                    type,
                    id,
                    version,
                    title,
                    href,
                    due,
                    locked = false,
                    task = null,
                  ) => {
                    if (!uuid.test(id)) return;
                    const old = markers.find((m) => m.kind === type && m.target === id);
                    const stale = !!old && old.version !== String(version);
                    const m = stale ? null : old;
                    all.push({
                      c,
                      type,
                      id,
                      version: String(version),
                      title,
                      href,
                      due: Number(due) || 0,
                      locked,
                      task,
                      old,
                      stale,
                      step: m?.step,
                      start: Number((task ? task.plan?.startsAt : m?.starts_at) || 0),
                      minutes: Number((task ? task.plan?.minutes : m?.minutes) || 0),
                    });
                  };
                  if (kind === 'ALL' || kind === 'ACTIVITY')
                    for (const r of rows.filter((r) => r.offering_id === c.id))
                      add(
                        'ACTIVITY',
                        r.id,
                        r.source,
                        r.title,
                        workLink(r),
                        r.deadline_at,
                        !active(r),
                        r,
                      );
                  for (const type of kind === 'ALL'
                    ? ['outline', 'classrooms', 'pbl', 'flow', 'remediation']
                    : kind === 'ACTIVITY'
                      ? []
                      : [kind]) {
                    let after = null;
                    const seen = new Set();
                    try {
                      do {
                        if (!alive()) return;
                        const series = ['outline', 'classrooms'].includes(type);
                        const path =
                          '/api/zhiban/' +
                          (series ? 'learning' : type) +
                          '/' +
                          tenant +
                          '/offerings/' +
                          c.id +
                          (series
                            ? '/' + type
                            : type === 'remediation'
                              ? '?mode=STUDENT' +
                                (after ? '&cursor=' + encodeURIComponent(after) : '')
                              : after
                                ? '?after=' + encodeURIComponent(after)
                                : '');
                        const data = await supportFetch(path, null, AbortSignal.timeout(12000));
                        if (!alive()) return;
                        if (type !== 'remediation' && data.mode !== 'STUDENT') throw Error();
                        if (type === 'outline') {
                          for (const ch of data.chapters)
                            for (const u of ch.units) {
                              const ref =
                                u.kind === 'LECTURE'
                                  ? data.resources.find(
                                      (r) =>
                                        r.id === u.target &&
                                        r.state === 'PUBLISHED' &&
                                        !r.quarantined,
                                    )
                                  : u.kind === 'MATERIAL'
                                    ? data.materials?.find(
                                        (r) => r.id === u.target && r.status === 'PUBLISHED',
                                      )
                                    : null;
                              if (ref)
                                add(
                                  type,
                                  u.id,
                                  [
                                    data.publicationNo,
                                    u.target,
                                    ref.publication?.publication_no ?? ref.published_version ?? 0,
                                  ].join(':'),
                                  u.title,
                                  dest('learning-center/' + u.id),
                                );
                            }
                        } else if (type === 'classrooms') {
                          for (const s of data.sessions)
                            if (s.state !== 'DRAFT')
                              add(
                                type,
                                s.id,
                                s.revision || s.state,
                                s.title,
                                dest('coursework') + '#classroom-' + s.id,
                                s.closes_at,
                                s.state === 'ENDED',
                              );
                        } else
                          for (const r of data.rows) {
                            if (type === 'pbl' && r.published_version)
                              add(
                                type,
                                r.id,
                                r.published_version,
                                r.title,
                                dest('pbl') + '#project-' + r.id,
                                r.deadline_at,
                                r.state !== 'OPEN' ||
                                  (!!r.deadline_at && Number(r.deadline_at) <= Number(asOf)),
                              );
                            if (type === 'flow')
                              add(
                                type,
                                r.id,
                                r.revision || 1,
                                r.title,
                                dest('classroom-plan') + '#notebook-' + r.id,
                                r.due_at,
                                !!r.submission_id,
                              );
                            if (type === 'remediation')
                              add(
                                type,
                                r.id,
                                r.revision || r.state,
                                r.title,
                                dest('remediation') + '#plan-' + r.id,
                                r.due_at,
                                r.state !== 'ACTIVE',
                              );
                          }
                        after = series ? null : data.next;
                        if (after && seen.has(after)) throw Error();
                        seen.add(after);
                      } while (after);
                    } catch (e) {
                      if (e.status === 401) throw e;
                      failed++;
                    }
                  }
                }
                if (!alive()) return;
                if (kind === 'REPORTS') {
                  notice.textContent = failed
                    ? '部分班级暂不可用，请重新核对。'
                    : chosen.length
                      ? '仅本班教学服务。需要正式审批的事项不能在此批准。'
                      : '暂无有效开课班。';
                  return;
                }
                const week = all.filter(
                  (r) => !r.locked && r.start >= monday && r.start < monday + 7 * day,
                );
                const total = week.reduce((n, r) => n + r.minutes, 0);
                budget.oninput = () => {
                  balance.textContent =
                    (failed ? '部分内容未读取。' : '') +
                    '本次范围本周已安排 ' +
                    total +
                    ' 分钟' +
                    (budget.value && budget.checkValidity()
                      ? total > Number(budget.value)
                        ? '，超出 ' + (total - Number(budget.value)) + ' 分钟，可自行调整。'
                        : '，剩余 ' + (Number(budget.value) - total) + ' 分钟。'
                      : '');
                };
                budget.oninput();
                notice.textContent =
                  (failed ? failed + ' 组内容未能读取，请重新核对。' : '') +
                  '共 ' +
                  all.length +
                  ' 项，按个人安排或截止时间排序。自记步骤不代表正式完成。';
                all.sort(
                  (a, b) =>
                    (a.start || a.due || Infinity) - (b.start || b.due || Infinity) ||
                    a.title.localeCompare(b.title),
                );
                let offset = 0;
                function draw() {
                  result.replaceChildren();
                  for (const r of all.slice(offset, offset + 8)) {
                    const line = el('details'),
                      state = el('p');
                    const clash =
                      r.start &&
                      all.some(
                        (x) =>
                          x !== r &&
                          !x.locked &&
                          x.start &&
                          x.start < r.start + r.minutes * 60000 &&
                          x.start + x.minutes * 60000 > r.start,
                      );
                    const when = r.start
                      ? ' · ' +
                        clock(r.start).replace('T', ' ') +
                        (clash ? ' · 时间重叠' : '') +
                        (r.due && r.start + r.minutes * 60000 > r.due ? ' · 超出期限' : '') +
                        (!r.locked && r.step !== 'DONE' && r.start + r.minutes * 60000 < Date.now()
                          ? ' · 请确认进度或重排'
                          : '')
                      : '';
                    line.append(
                      el(
                        'summary',
                        r.title +
                          ' · ' +
                          r.c.course_name +
                          when +
                          (r.step ? ' · ' + steps[r.step] : ''),
                      ),
                      el(
                        'p',
                        r.c.name +
                          (r.due ? ' · 期限 ' + clock(r.due).replace('T', ' ') : '') +
                          (r.stale ? ' · 版本已变，请重新核对。' : '') +
                          (r.locked ? ' · 不可新排，查看原要求。' : ''),
                      ),
                      link('打开原内容', r.href),
                    );
                    if (r.task) {
                      line.append(
                        button('学习求助', () => activitySupport(tenant, r.task, () => showHelp())),
                      );
                      if (!r.locked) line.append(button('安排作答时间', () => arrange(r.task)));
                    }
                    const progress = select('个人学习步骤', Object.entries(steps));
                    progress.value = r.step || 'PREPARE';
                    const start = el('input'),
                      length = el('input');
                    start.type = 'datetime-local';
                    start.setAttribute('aria-label', '本人安排（北京时间）');
                    if (r.start) start.value = clock(r.start);
                    length.type = 'number';
                    length.min = '1';
                    length.max = '720';
                    length.value = String(r.minutes || 10);
                    length.setAttribute('aria-label', '投入分钟');
                    if (!r.locked || (!r.task && r.start)) {
                      const save = button('保存个人步骤', async () => {
                        const stamp =
                          !r.task && start.value ? Date.parse(start.value + ':00+08:00') : null;
                        if (
                          stamp !== null &&
                          (!Number.isFinite(stamp) ||
                            !length.value ||
                            !length.checkValidity() ||
                            r.locked)
                        ) {
                          state.textContent = '请核对时间和分钟数，已结束的任务只能清除时间。';
                          return;
                        }
                        save.disabled = true;
                        try {
                          await study(r.c.id, {
                            action: 'MARK',
                            kind: r.type,
                            target: r.id,
                            version: r.version,
                            revision: r.old?.revision ?? null,
                            step: progress.value,
                            position: null,
                            startsAt: stamp,
                            minutes: stamp === null ? null : Number(length.value),
                          });
                          await load();
                          if (box.isConnected && notice.textContent.includes('按个人安排'))
                            notice.prepend('已同步。');
                        } catch {
                          state.textContent = '未确认保存，可能已在另一设备修改，请重新核对。';
                        }
                      });
                      line.append(progress);
                      if (!r.task)
                        line.append(el('p', '北京时间 · 可留空或清空取消安排'), start, length);
                      line.append(save, state);
                    }
                    result.append(line);
                  }
                  if (offset)
                    result.append(
                      button('前 8 项', () => {
                        offset -= 8;
                        draw();
                      }),
                    );
                  if (offset + 8 < all.length)
                    result.append(
                      button('后 8 项', () => {
                        offset += 8;
                        draw();
                      }),
                    );
                }
                draw();
              } catch (e) {
                if (alive()) {
                  result.replaceChildren();
                  notice.textContent =
                    e.status === 429
                      ? '请求较多，请稍后重新核对。'
                      : e.status === 401 || e.status === 403
                        ? '无法确认当前身份或部分课程权限，请重新核对。'
                        : '读取未完成，请重新核对。';
                }
              }
            }
            mode.onchange = course.onchange = () => load();
            box.ontoggle = () => {
              if (!box.open) {
                serial++;
                result.replaceChildren();
                return;
              }
              if (!opened && !teaching) mode.value = 'ALL';
              opened = true;
              void load(true);
            };
            return box;
          }
          function firstSteps() {
            const guide = el('details', undefined, 'hub-guide'),
              body = el('div');
            const stepKey = 'zb-guide-' + scope;
            const items = [
              [
                '找任务',
                'all',
                '展开全部任务。可按课程名称或可用时间查找，再打开真实任务，先看要求和截止时间。',
              ],
              [
                '保存并继续',
                'draft',
                '在文字作业中保存草稿，看到已保存提示后再离开。这里仅显示仍可继续的草稿。',
              ],
              [
                '检查回执',
                'receipt',
                '提交后核对活动、版本和回执。断网或没有回执时，先刷新确认，不要重复提交。',
              ],
              ['查看反馈', 'feedback', '查看教师已公开的建议。允许重交时回到原任务修改。'],
            ];
            let step = 0;
            try {
              const saved = Number(localStorage.getItem(stepKey));
              if (Number.isInteger(saved) && items[saved]) step = saved;
            } catch {
              /* private browsing */
            }
            function draw() {
              const [name, key, tip] = items[step];
              const go = button(
                '查看我的' + { all: '任务', draft: '草稿', receipt: '回执', feedback: '反馈' }[key],
                () => {
                  tools.reset();
                  filter.value = key;
                  panel.hidden = false;
                  updateBar();
                  renderList();
                  filter.focus();
                },
              );
              body.replaceChildren(
                el('strong', step + 1 + ' / ' + items.length + ' · ' + name),
                el('p', tip),
                go,
              );
              const change = (n) => {
                step = n;
                try {
                  localStorage.setItem(stepKey, String(step));
                } catch {
                  /* optional */
                }
                draw();
              };
              if (step > 0) body.append(button('上一步', () => change(step - 1)));
              if (step < items.length - 1) body.append(button('继续指引', () => change(step + 1)));
              else body.append(button('重新查看', () => change(0)));
              body.append(
                button('暂时跳过', () => {
                  guide.open = false;
                }),
                el('p', '遇到操作问题？在跨课日程中选择“使用反馈与教务转介”。'),
              );
            }
            guide.append(el('summary', '第一次学习 · 找任务与找回草稿'), body);
            draw();
            return guide;
          }
          panel.prepend(...(teaching ? [] : [firstSteps()]), continuity());
          const controls = el('div', undefined, 'hub-controls');
          controls.append(shortcuts, help);
          const banner = el('header', undefined, 'desk-title');
          const headingBox = el('div');
          const name = hub
            .closest('.role-shell')
            ?.querySelector('.sidebar-profile-name')?.textContent;
          const hour = Number(clock(asOf).slice(11, 13));
          const greeting =
            hour < 6 ? '夜深了' : hour < 12 ? '上午好' : hour < 18 ? '下午好' : '晚上好';
          const welcome = el('h1', teaching ? '教学工作台' : greeting);
          if (!teaching) {
            const personal = el(
              'span',
              name && name !== '个人资料' ? name + '，' : '',
              'desk-person',
            );
            welcome.prepend(personal);
          }
          const dateText =
            Number(today.slice(5, 7)) +
            ' 月 ' +
            Number(today.slice(-2)) +
            ' 日，星期' +
            '日一二三四五六'[new Date(today).getUTCDay()];
          headingBox.append(welcome, teaching ? summary : el('p', '今天是 ' + dateText));
          banner.append(headingBox);
          const grid = el('div', undefined, 'desk-grid');
          const main = el('div', undefined, 'desk-stack');
          const side = el('div', undefined, 'desk-stack');
          grid.append(main, side);
          const icon = window.zhibanMemberPresentation?.icon;
          const tasks = el('section', undefined, 'desk-box');
          const taskHeader = el('div', undefined, 'desk-bar');
          const jump = teaching ? deskLink('全部 ›', 'reviews') : deskLink('查看计划 ›', 'week');
          jump.className = 'desk-link';
          taskHeader.append(el('h2', teaching ? '待批作业' : '学习任务'), jump);
          const listPreview = el('div', undefined, 'desk-rows');
          if (!teaching) listPreview.setAttribute('aria-live', 'polite');
          tasks.append(taskHeader);
          const feedback = rows.filter((r) => !teaching && r.feedback && r.published && !r.changed);
          const section = (title) => {
            const box = el('section', undefined, 'desk-box');
            box.append(el('h2', title));
            side.append(box);
            return box;
          };
          function previewItems(mode) {
            const items = rows.filter(
              (r) => mode === 0 || (mode === 1 ? !r.submitted : !!r.submitted),
            );
            listPreview.replaceChildren();
            if (!items.length) listPreview.append(el('p', '该范围暂无任务。'));
            // Keep the resume action and the first task consistent without reordering the full queue.
            if (focusTask && items.includes(focusTask)) {
              items.splice(items.indexOf(focusTask), 1);
              items.unshift(focusTask);
            }
            for (const task of items.slice(0, 3)) {
              const entry = el('a');
              entry.href =
                task.feedback && task.published && !task.draft && !task.changed
                  ? feedbackLink(task)
                  : workLink(task);
              const detail = el('span');
              detail.append(
                el('strong', task.title),
                el('small', task.course_name + (task.type === 'QUIZ' ? ' · 在线测验' : '')),
              );
              const symbol = el('span', undefined, 'desk-symbol');
              entry.dataset.state = task.draft ? 'draft' : task.submitted ? 'submitted' : 'open';
              const quiz = task.type === 'QUIZ';
              if (quiz) symbol.classList.add('quiz');
              if (icon) symbol.append(icon(quiz ? 'grid' : 'document', 'zb-line'));
              entry.append(symbol, detail, el('span', label(task), 'desk-state'));
              listPreview.append(entry);
            }
          }
          if (teaching) {
            if (home) {
              const classes = section('任教课程');
              const bar = el('div', undefined, 'desk-bar');
              bar.append(classes.firstChild, deskLink('全部 ›', 'courses'));
              classes.append(bar);
              const visible = courses.filter((c) => c.mode === 'TEACHER').slice(0, 4);
              for (const c of visible) {
                const name = el('a', c.course_name);
                name.href = url(c, '');
                const tutor = c.teacher_role === 'TUTOR';
                const action = el('a', tutor ? '待批 ›' : '章节 ›');
                action.href = tutor ? url(c, 'grades') + '#queue' : name.href;
                classes.append(
                  deskItem(
                    el('div'),
                    name,
                    [
                      c.name,
                      c.teacher_role === 'RESPONSIBLE'
                        ? '责任教师'
                        : tutor
                          ? '辅导教师'
                          : '授课教师',
                    ],
                    action,
                  ),
                );
              }
              if (!visible.length) classes.append(el('p', '暂无任教课程。'));
              listPreview.append(el('p', '正在读取待批作品…'));
              void request('reviews', { limit: '10' })
                .then((data) => {
                  if (dead || !listPreview.isConnected) return;
                  listPreview.replaceChildren();
                  if (!data.rows.length) listPreview.append(el('p', '暂无待批作品。'));
                  for (const r of data.rows.slice(0, 3)) {
                    const a = el('a');
                    a.href = url(r, 'grades') + '#hub-review-' + r.id + '-home';
                    if (icon) a.append(icon('document', 'zb-line'));
                    listPreview.append(
                      deskItem(
                        a,
                        el('strong', r.title),
                        [
                          r.student_name || '学员',
                          r.course_name,
                          r.name,
                          r.submitted > 1 ? '第 ' + r.submitted + ' 版' : '首次提交',
                        ],
                        el('span', '批改 ›'),
                      ),
                    );
                  }
                })
                .catch(() =>
                  listPreview.replaceChildren(
                    el('p', '待批作品暂时无法读取，请进入全部列表重试。'),
                  ),
                );
            }
          } else {
            const current = focusTask;
            const caption = intro.querySelector('strong');
            caption.textContent = current?.draft
              ? '接着写草稿'
              : current?.started
                ? '正在学习'
                : '今天学什么';
            if (icon) caption.prepend(icon('book', 'zb-line'));
            main.append(intro);
            const tabs = el('div', undefined, 'desk-tabs');
            ['全部', '待完成', '已提交'].forEach((text, i) => {
              const tab = button(text, () => {
                for (const item of tabs.children)
                  item.setAttribute('aria-pressed', String(item === tab));
                previewItems(i);
              });
              tab.className = 'desk-link';
              tab.setAttribute('aria-pressed', String(!i));
              tabs.append(tab);
            });
            tasks.append(tabs);
            side.append(weekView());
            const reply = section('教师反馈');
            const bar = el('div', undefined, 'desk-bar');
            bar.append(reply.firstChild, deskLink('全部 ›', 'feedback'));
            reply.append(bar);
            if (feedback.length) {
              const item = feedback[0];
              const read = el('a', undefined, 'desk-recent-feedback');
              read.append(
                el('strong', item.title),
                el('small', item.course_name),
                el('span', '查看反馈 ›'),
              );
              read.href = feedbackLink(item);
              reply.append(read);
            } else reply.append(el('p', '暂无已公开的教师反馈。'));
          }
          if (!teaching) previewItems(0);
          tasks.append(listPreview);
          main.append(tasks);
          if (home) {
            listPreview.addEventListener('click', () => {
              try {
                sessionStorage.removeItem(key + '-return');
              } catch {
                /* optional */
              }
            });
            const follow = el('section', undefined, 'desk-box teacher-inbox');
            const bar = el('div', undefined, 'desk-bar');
            bar.append(el('h2', '学生求助'), deskLink('查看求助 ›', 'support'));
            follow.append(bar, compact, help);
            main.append(follow);
          }
          hub.replaceChildren(banner, grid, controls, panel);
          // Keep the shortcut scoped to editable offerings on this page. No extra
          // course reads, no student details and no assumption of a last-opened course.
          if (teaching) {
            const editable = courses.filter(
              (course) =>
                course.mode === 'TEACHER' &&
                course.can_manage_content &&
                course.status === 'OPEN' &&
                rows.some((row) => row.id === course.id),
            );
            if (editable.length) {
              const preparation = el('section', undefined, 'hub-preparation');
              const title = el('strong');
              const meta = el('span');
              const edit = el('a', '备课与编排');
              const choose = (course) => {
                title.textContent = course.course_name;
                meta.textContent = [course.term_name, course.name].filter(Boolean).join(' · ');
                edit.href =
                  courseHref('teacher', course.course_id, tenant, course.id) + '#edit-outline';
              };
              choose(editable[0]);
              preparation.append(el('span', '章节备课'));
              if (editable.length > 1) {
                const picker = select(
                  '本页备课课程',
                  editable.map((c) => [
                    c.id,
                    [c.course_name, c.term_name, c.name].filter(Boolean).join(' · '),
                  ]),
                );
                picker.onchange = () => choose(editable[picker.selectedIndex]);
                preparation.append(picker);
              } else preparation.append(title, meta);
              preparation.append(edit);
              side.prepend(preparation);
            }
          }

          const focused = teaching ? view === 'reviews' : view === 'week' || view === 'feedback';
          if (inbox) {
            banner.replaceChildren(el('h1', '学生求助'));
            const body = el('section', undefined, 'desk-box teacher-inbox');
            body.append(help);
            hub.replaceChildren(banner, body);
          } else if (focused) {
            const title = teaching ? '待批作业' : view === 'week' ? '学习计划' : '教师反馈';
            const detail = teaching
              ? ''
              : view === 'week'
                ? clock(monday).slice(5, 10).replace('-', '月') +
                  '日 – ' +
                  clock(monday + 6 * day)
                    .slice(5, 10)
                    .replace('-', '月') +
                  '日 · 北京时间'
                : '查看评语和原作品，允许重交时可继续修改。';
            const intro = el('div');
            intro.append(el('h1', title));
            if (!teaching) intro.append(el('p', detail));
            banner.replaceChildren(intro);
            const body = el('div', undefined, 'desk-focused');
            const results = el('section', undefined, 'desk-box');
            results.append(
              el(
                'h2',
                teaching ? '作品列表' : view === 'week' ? '本周任务' : '我的作品',
                'desk-results-title',
              ),
              panel,
            );
            body.append(results);
            if (view === 'week') {
              const schedule = el('div', undefined, 'desk-stack');
              schedule.append(side.querySelector('.hub-week'));
              body.prepend(schedule);
              const options = available
                .filter((r) => r.scheduleAvailable && !r.plan)
                .sort((a, b) => Number(!!a.submitted) - Number(!!b.submitted));
              if (options.length) {
                const suggested = el('section', undefined, 'desk-box');
                suggested.append(el('h2', '可加入计划'), el('p', '个人安排不会改变课程截止时间。'));
                for (const r of options.slice(0, 3)) {
                  const row = el('div', undefined, 'desk-option');
                  const add = button('安排时间', () => arrange(r));
                  row.append(el('strong', r.title), el('small', r.course_name), add);
                  suggested.append(row);
                }
                schedule.append(suggested);
              }
            }
            if (teaching) {
              results.querySelector('h2').remove();
              hint.remove();
              filter.querySelector('[value=reviews]').defaultSelected = true;
            }
            toggle.remove();
            const secondary = el('details', undefined, 'desk-tools');
            secondary.append(
              el('summary', teaching ? '更多教学工具' : '筛选任务与学习工具'),
              tools,
            );
            for (const extra of panel.querySelectorAll(':scope > details')) secondary.append(extra);
            panel.append(secondary);
            if (teaching) panel.prepend(tools);
            else secondary.append(controls);

            hub.replaceChildren(banner, body);
          }
          return {
            panel,
            updateBar,
            renderList,
            returning,
            restorePage,
            filter,
            query,
            time,
            flash,
          };
        };
        async function refresh(open = false, restore = null) {
          const ticket = ++run,
            known = new Set(),
            rows = [];
          let cursor = null,
            scope,
            asOf;
          hub.setAttribute('aria-busy', 'true');
          hub.replaceChildren(el('span', '正在核对' + heading + '…'));
          try {
            do {
              const data = await request(kind, { limit: '50', cursor });
              if (dead || ticket !== run) return;
              if (!data.scope || (scope && data.scope !== scope))
                throw new Error('身份已变化，请刷新空间。');
              scope = data.scope;
              asOf = data.asOf;
              for (const row of data.rows) {
                if (known.has(row.id)) throw Error('任务列表正在变化，请刷新重试。');
                known.add(row.id);
                rows.push(row);
              }
              cursor = data.nextCursor;
            } while (cursor);
            const result = show(rows, scope, asOf);
            const view = new URLSearchParams(location.search).get('view');
            const selected =
              (!result.returning || (teaching && view === 'reviews')) &&
              !restore &&
              (teaching ? view === 'reviews' : view === 'week' || view === 'feedback');
            result.panel.hidden = !(open || result.returning || selected);
            if (selected && !(teaching && result.returning && result.filter.value === 'pending'))
              result.filter.value = view;
            if (restore?.filter) {
              result.filter.value = restore.filter;
              result.query.value = restore.term;
              result.time.value = restore.time;
            }
            result.renderList(result.restorePage);
            if (ticket === 1 && selected && !teaching) {
              if (!result.filter.closest('details:not([open])'))
                result.filter.focus({ preventScroll: true });
              if (!result.panel.closest('.desk-focused'))
                result.panel.scrollIntoView({ block: 'start' });
            }
            if (restore?.notice) result.flash.textContent = restore.notice;
          } catch (e) {
            if (!dead && ticket === run)
              hub.replaceChildren(
                el('span', e.message || '待办暂时无法读取，课程仍可使用。'),
                button('重新读取', () => refresh(open)),
                ...(teaching ? [deskLink('我的课程', 'courses')] : []),
              );
          } finally {
            if (ticket === run) hub.removeAttribute('aria-busy');
          }
        }
        const recheck = () => {
          if (
            document.visibilityState === 'visible' &&
            !dead &&
            !hub.querySelector('dialog[open]') &&
            !document.querySelector('.zb-support[open]') &&
            !hub.querySelector('.hub-support[open]')
          )
            void refresh(hub.querySelector('.hub-panel')?.hidden === false);
        };
        document.addEventListener('visibilitychange', recheck);
        children.add(() => document.removeEventListener('visibilitychange', recheck));
        void refresh();
      }
      function advisingPanel() {
        const box = el('section', undefined, 'advisor-panel'),
          status = el('p'),
          body = el('div');
        status.setAttribute('role', 'status');
        box.hidden = true;
        box.append(status, body);
        root.append(box);
        let version = 0,
          group = '',
          person = '',
          warnings = false,
          recoveryOnly = false,
          busy = false;
        const names = {
          REMIND: '已发学习提醒',
          RECOVER: '已发恢复建议',
          ACK: '学生已确认收到',
          CONTACT: '已联系',
          FOLLOW: '持续跟进',
          DONE: '结束跟进',
          PENDING: '等待处理',
          WAITING: '等待回应',
          MORE: '继续支持',
          REVIEW: '等待复核',
          CLOSED: '已结案',
          OPEN: '跟进中',
        };
        const call = (payload) => request('advising', {}, payload);
        const reload = async (note = '') => {
          const tick = ++version;
          body.replaceChildren();
          status.textContent = '正在核对学习支持权限…';
          try {
            const rows = [];
            let after = null;
            do {
              const page = await call({ action: 'LIST', after });
              if (tick !== version || !box.isConnected) return;
              rows.push(...page.rows);
              after = page.next;
            } while (after);
            box.hidden = !rows.length;
            status.textContent = note;
            async function act(action, selected) {
              if (busy || tick !== version || !selected.length) return;
              busy = true;
              let ok = 0;
              for (const r of selected) {
                if (tick !== version) break;
                try {
                  await call({ action, id: r.id, seq: r.seq });
                  ok++;
                } catch {
                  /* show verified count below */
                }
              }
              busy = false;
              if (tick === version)
                await reload(
                  '已处理 ' +
                    ok +
                    ' 项，未处理 ' +
                    (selected.length - ok) +
                    ' 项。' +
                    (ok < selected.length ? '请核对最新授权和联系记录。' : ''),
                );
            }
            for (const r of rows.filter((r) => r.self)) {
              const line = el('div');
              line.append(
                el('strong', r.course + ' · 学习支持'),
                el(
                  'p',
                  r.message === 'RECOVER'
                    ? '建议先回到原课程，选择一件未完成的任务，遇到逾期请联系任课教师确认补学安排。'
                    : r.pending
                      ? '请查看课程任务和教师反馈，按实际情况安排学习。'
                      : '已确认收到学习支持消息。',
                ),
                link(
                  '回到课程',
                  '/zhiban/student/courses/' +
                    r.courseId +
                    '?space=' +
                    tenant +
                    '&offering=' +
                    r.offering,
                ),
              );
              if (r.activities.length) {
                const activity = el('select');
                activity.setAttribute('aria-label', r.course + ' · 选择求助任务');
                for (const task of r.activities) activity.add(new Option(task.title, task.id));
                line.append(
                  activity,
                  button('向任课教师求助', () => {
                    const task = r.activities.find((x) => x.id === activity.value);
                    if (task) activitySupport(tenant, { ...task, offering_id: r.offering });
                  }),
                );
              }
              if (r.pending) line.append(button('确认收到', () => act('ACK', [r])));
              body.append(line);
            }
            const all = rows.filter((r) => !r.self);
            if (!all.length) return;
            const view = el('details'),
              content = el('div');
            view.open = !!group;
            view.append(el('summary', '班级学习支持'), content);
            body.append(view);
            const groups = new Map(all.map((r) => [r.group, r.className]));
            if (!groups.has(group)) {
              group = all[0].group;
              person = '';
            }
            const warn = (r) =>
              r.tasks.some((t) => t.overdue) || r.issues.some((i) => i.state !== 'CLOSED');
            function paint() {
              content.replaceChildren(button('刷新学情', () => reload()));
              const select = el('select');
              select.setAttribute('aria-label', '选择行政班');
              for (const [id, name] of groups)
                select.add(new Option(name, id, false, id === group));
              select.onchange = () => {
                recoveryOnly = false;
                group = select.value;
                person = '';
                paint();
              };
              const courseRows = all.filter((r) => r.group === group);
              const people = new Set(courseRows.map((r) => r.person));
              const alerts = new Set(courseRows.filter(warn).map((r) => r.person));
              content.append(
                select,
                el(
                  'p',
                  '仅统计授权范围 · ' +
                    people.size +
                    ' 人 · ' +
                    courseRows.length +
                    ' 条选课 · ' +
                    alerts.size +
                    ' 人有逾期未交或未结支持事项',
                ),
                button(warnings ? '全部学生' : '仅看预警', () => {
                  recoveryOnly = false;
                  warnings = !warnings;
                  person = '';
                  paint();
                }),
              );
              if (person)
                content.append(
                  button('返回班级学情', () => {
                    person = '';
                    paint();
                  }),
                );
              const recovering = (r) =>
                r.outreach &&
                r.history.find((h) => ['RECOVER', 'DONE'].includes(h.action))?.action === 'RECOVER';
              const recoveries = courseRows.filter(recovering);
              if (!recoveries.length) recoveryOnly = false;
              if (recoveries.length)
                content.append(
                  button(
                    recoveryOnly ? '退出恢复复核' : '恢复待复核 · ' + recoveries.length,
                    () => {
                      recoveryOnly = !recoveryOnly;
                      warnings = false;
                      person = '';
                      paint();
                    },
                  ),
                );
              const chosen = new Set();
              const send = button('批量提醒', () => {
                if (
                  chosen.size &&
                  window.confirm(
                    '向选中的 ' +
                      chosen.size +
                      ' 条选课发送站内提醒？请查看课程任务和教师反馈，按实际情况安排学习。',
                  )
                )
                  void act('REMIND', [...chosen]);
              });
              send.disabled = true;
              if (courseRows.some((r) => r.outreach)) content.append(send);
              for (const r of courseRows.filter((r) =>
                person ? r.person === person : recoveryOnly ? recovering(r) : !warnings || warn(r),
              )) {
                const line = el('article'),
                  title = r.name + ' · ' + r.course + ' · ' + r.offeringName;
                line.dataset.scope = r.id;
                if (r.outreach && !r.pending) {
                  const check = el('input');
                  check.type = 'checkbox';
                  check.setAttribute('aria-label', '提醒 ' + title);
                  check.onchange = () => {
                    if (check.checked) chosen.add(r);
                    else chosen.delete(r);
                    send.disabled = !chosen.size;
                    send.textContent = '批量提醒（' + chosen.size + '）';
                  };
                  line.append(check);
                }
                line.append(
                  button(title, () => {
                    person = r.person;
                    paint();
                  }),
                  el(
                    'span',
                    ' 已提交 ' +
                      r.tasks.filter((t) => t.submitted).length +
                      ' / ' +
                      r.tasks.length +
                      (r.progress
                        ? ' · 必修达标 ' + r.progress.satisfied + ' / ' + r.progress.required
                        : '') +
                      (r.finalPoints != null ? ' · 已公布总评 ' + r.finalPoints / 100 : '') +
                      (warn(r) ? ' · 需关注' : '') +
                      (r.pending ? ' · 待确认' : ''),
                  ),
                );
                if (recovering(r))
                  line.append(
                    el(
                      'p',
                      r.pending
                        ? '恢复建议待确认，请先核对联系记录。'
                        : '请核对联系记录、当前提交与未结事项。收到提醒不代表已恢复。',
                    ),
                  );
                if (person) {
                  for (const t of r.tasks)
                    line.append(
                      el(
                        'p',
                        t.title +
                          ' · ' +
                          (t.submitted
                            ? '已提交'
                            : t.overdue
                              ? '逾期未交'
                              : t.started
                                ? '进行中'
                                : '未开始') +
                          (t.complete === undefined ? '' : t.complete ? ' · 已达标' : ' · 未达标') +
                          (t.points != null
                            ? ' · 已公布 ' + t.points / 100 + ' / ' + t.maximum / 100
                            : ''),
                      ),
                    );
                  for (const i of r.issues)
                    line.append(
                      el(
                        'p',
                        (i.kind === 'HELP' ? '求助' : '任课教师跟进') +
                          ' · ' +
                          names[i.state] +
                          ' · ' +
                          new Date(+i.updated_at).toLocaleString(),
                      ),
                    );
                  for (const item of r.history)
                    line.append(
                      el('p', names[item.action] + ' · ' + new Date(+item.at_ms).toLocaleString()),
                    );
                  if (r.outreach)
                    for (const [action, label] of Object.entries({
                      CONTACT: '记录已联系',
                      FOLLOW: '标记跟进',
                      RECOVER: '发送恢复建议',
                      DONE: '结束跟进',
                    })) {
                      if (action === 'RECOVER' && r.pending) continue;
                      line.append(
                        button(label, () => {
                          if (
                            window.confirm(
                              title +
                                ' · ' +
                                label +
                                '？' +
                                (action === 'RECOVER'
                                  ? '建议从一件未完成任务开始，逾期先咨询任课教师。'
                                  : ''),
                            )
                          )
                            void act(action, [r]);
                        }),
                      );
                    }
                  if (r.assist)
                    line.append(
                      button('AI 跟进建议', async () => {
                        status.textContent = '正在整理建议…';
                        try {
                          const result = await call({ action: 'ASSIST', id: r.id });
                          if (tick === version && line.isConnected) {
                            line.append(
                              el(
                                'p',
                                (result.mode === 'MODEL' ? 'AI 建议' : '规则建议') +
                                  ' · ' +
                                  result.text +
                                  '（仅供参考，未发送）',
                              ),
                            );
                            status.textContent = '';
                          }
                        } catch {
                          if (tick === version) await reload('建议不可用，请重新核对权限。');
                        }
                      }),
                    );
                }
                content.append(line);
              }
            }
            paint();
          } catch {
            if (tick === version) {
              body.replaceChildren(button('重新读取', () => reload()));
              status.textContent = '无法核对学习支持权限。';
            }
          }
        };
        const change = () => {
          if (document.hidden) {
            version++;
            body.replaceChildren();
            status.textContent = '';
          } else void reload();
        };
        document.addEventListener('visibilitychange', change);
        children.add(() => {
          version++;
          document.removeEventListener('visibilitychange', change);
        });
        void reload();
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
        const destination = new URLSearchParams(location.search).get('view');
        const direct =
          teacher && ['reviews', 'support'].includes(destination)
            ? 'work'
            : data.roles?.includes('STUDENT') && ['week', 'feedback'].includes(destination)
              ? 'tasks'
              : null;
        if (!globalClassroom && direct) {
          root.classList.add(direct === 'work' ? 'teacher-catalog' : 'student-catalog');
          taskHub(direct, data.rows);
          return;
        }
        if (!globalClassroom && destination !== 'courses') {
          if (data.roles?.includes('STUDENT')) taskHub('tasks');
          if (teacher) taskHub('work', data.rows);
          advisingPanel();
          if (teacher && !data.roles.includes('STUDENT')) {
            root.classList.add('teacher-catalog');
            return;
          }
        }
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
        if (!globalClassroom) {
          const count = el(
            'span',
            (index || data.nextCursor ? '本页 ' : '') + data.rows.length + ' 门',
            'zb-count',
          );
          header.append(count);
        }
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
          if (window.zhibanDesign) cover.append(window.zhibanDesign.landscape());
          else if (icon) cover.append(icon('book', 'course-cover-icon'));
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
          if (!globalClassroom && o.mode === 'STUDENT') {
            const work = link(
              '学习任务',
              courseHref('student', o.course_id, tenant, o.id, 'coursework'),
            );
            const feedback = link(
              '成绩与反馈',
              courseHref('student', o.course_id, tenant, o.id, 'grades'),
            );
            actions.append(work, feedback);
            if (shortcut) shortcut.classList.add('zb-resume');
          }
          if (shortcut?.classList.contains('zb-resume')) actions.append(enter);
          else actions.prepend(enter);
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
            advisingPanel();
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

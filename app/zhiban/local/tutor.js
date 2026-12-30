(async () => {
  if (window.zhibanCoursePage && !(await window.zhibanCoursePage.ready)) return;
  const root = document.getElementById('tutor'),
    params = new URLSearchParams(window.zhibanCoursePage?.query ?? location.search),
    tenant = params.get('tenant'),
    offering = params.get('offering'),
    role = params.get('role'),
    mode = role === 'teacher' ? 'TEACHER' : 'STUDENT';
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  if (
    ![tenant, offering, params.get('course')].every((x) => uuid.test(x ?? '')) ||
    !['teacher', 'student'].includes(role)
  ) {
    root.textContent = '课程地址无效，请从工作台进入。';
    return;
  }
  const base = `/api/zhiban/tutor/${tenant}/offerings/${offering}`;
  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const button = (text, fn) => {
    const b = el('button', text);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  };
  const label = (text, input) => {
    const l = el('label', text);
    l.append(input);
    return l;
  };
  const dirty = (key, value) => window.zhibanCoursePage?.setDirty('tutor-' + key, value, root);
  let policy = { enabled: false, revision: '0', guidance: '' },
    capability = { ready: false },
    session = null,
    selected = null,
    after = null,
    cursors = [null],
    page = 0,
    stopped = false,
    reading = false,
    pending = null,
    policyDirty = false,
    policyBase = null,
    commandBusy = false;
  const abort = new AbortController();
  const intro = el('header', undefined, 'tutor-heading');
  intro.append(el(root.classList.contains('course-surface') ? 'h2' : 'h1', 'AI 辅导与学习伙伴'));
  const privacy = el('details', undefined, 'tutor-help');
  privacy.append(
    el('summary', '使用说明与隐私'),
    el(
      'p',
      'AI 回答仅供学习参考，不计入成绩。对话仅本人可见，教师无法查看学生的私人对话。请勿发送密码或不必要的个人信息。',
    ),
  );
  intro.append(privacy);
  root.append(intro);
  const status = el('p', '', 'tutor-meta'),
    alert = el('p', '', 'tutor-alert');
  alert.setAttribute('role', 'alert');
  status.setAttribute('role', 'status');
  root.append(status, alert);
  const policyBox = el('details', undefined, 'tutor-policy'),
    summary = el('summary', '教师设置'),
    enabled = el('input'),
    peerEnabled = el('input'),
    guidance = el('textarea');
  enabled.type = peerEnabled.type = 'checkbox';
  guidance.maxLength = 2000;
  guidance.setAttribute('aria-label', '教师学习提示');
  const policySave = button('保存辅导设置', async () => {
    await act(policySave, async () => {
      await post({
        type: 'SET_POLICY',
        mode,
        revision: policyBase ?? policy.revision,
        enabled: enabled.checked,
        ...(policy.peer_enabled !== undefined ? { peerEnabled: peerEnabled.checked } : {}),
        guidance: guidance.value,
      });
      policyDirty = false;
      policyBase = null;
      dirty('policy', false);
      await refresh();
    });
  });
  const policyConflict = el('p', '', 'tutor-alert');
  const reloadPolicy = button('重新载入辅导设置', async () => {
    if (policyDirty && !confirm('重新载入会放弃尚未保存的辅导设置，是否继续？')) return;
    policyDirty = false;
    policyBase = null;
    dirty('policy', false);
    try {
      await refresh();
    } catch (e) {
      fail(e);
    }
  });
  policyBox.append(
    summary,
    label('为本教学班启用 AI 辅导', enabled),
    label('另行启用 AI 学习伙伴（私人学习讨论，不是真实同学）', peerEnabled),
    label('教师学习提示（师生可见）', guidance),
    el(
      'p',
      '关闭后不能新建或继续提问；生成中的回答也不会交付。已有私人历史仍可由本人查看。',
      'tutor-meta',
    ),
    policySave,
    reloadPolicy,
    policyConflict,
  );
  if (mode === 'TEACHER') root.append(policyBox);
  for (const n of [enabled, peerEnabled, guidance])
    n.addEventListener('input', () => {
      if (!policyDirty) policyBase = policy.revision;
      policyDirty = true;
      dirty('policy', true);
    });
  function courseKnowledge() {
    const box = el('section', undefined, 'kb-panel'),
      bar = el('div', undefined, 'kb-bar'),
      q = el('input'),
      style = el('select'),
      info = el('div', undefined, 'tutor-meta'),
      results = el('div', undefined, 'kb-results'),
      catalog = el('details', undefined, 'kb-catalog'),
      body = el('div');
    q.type = 'search';
    q.maxLength = 240;
    q.placeholder = '查找知识点，或输入具体问题';
    q.setAttribute('aria-label', '课程问题');
    style.setAttribute('aria-label', '讲解方式');
    for (const s of [
      '基础讲解',
      '专业讲解',
      '生活案例',
      '岗位情境',
      '分层提示',
      '考前复习',
      '实践应用',
      '进一步学习',
    ])
      style.add(new Option(s, s));
    info.setAttribute('role', 'status');
    let busy = false,
      modified = false;
    const mark = (value) => {
      modified = value;
      dirty('faq', value);
    };
    const fresh = () => !modified || window.confirm('放弃未保存的答疑编辑？');
    const query = (action, text = '') =>
      api(
        base,
        { type: 'KNOWLEDGE', mode, action, query: text, style: style.value },
        crypto.randomUUID(),
      );
    async function run(fn) {
      if (busy || stopped) return;
      busy = true;
      panel.disabled = true;
      box.setAttribute('aria-busy', 'true');
      const controls = Array.from(box.querySelectorAll('input,button,textarea,select')).filter(
        (c) => !c.disabled,
      );
      controls.forEach((c) => (c.disabled = true));
      info.textContent = '正在核对资料与发布版本…';
      try {
        await fn();
        if (info.textContent === '正在核对资料与发布版本…') info.textContent = '';
      } catch (e) {
        if (e.status === 409)
          panel.replaceChildren(el('p', '练习、关联或资料已变更，请刷新练习。'));
        if (e.blocked) {
          body.replaceChildren();
          box.querySelector('.kb-practice')?.remove();
          results.replaceChildren();
          mark(false);
          fail(e);
        }
        info.textContent =
          e.status === 409
            ? '资料或答疑已变化，请刷新答疑并重新核对引用。'
            : e.status === 400
              ? '请检查问题、解释和引用范围，避免包含敏感信息。'
              : e.message;
      } finally {
        controls.forEach((c) => (c.disabled = false));
        panel.disabled = false;
        box.removeAttribute('aria-busy');
        busy = false;
      }
    }
    function sourceLink(s) {
      const a = el(
        'a',
        s.title + ' · v' + s.version + (s.location ? ' · ' + s.location : ' · 核对原文'),
      );
      const args = new URLSearchParams({ tenant, offering });
      a.href =
        s.kind === 'MATERIAL'
          ? '/api/zhiban/materials/' +
            tenant +
            '/offerings/' +
            offering +
            '/' +
            s.id +
            '/download?source=published&version=' +
            s.version
          : s.kind === 'NATIVE'
            ? '/zhiban/native-published?' +
              args +
              '&resource=' +
              s.id +
              '&publication=' +
              s.publication +
              (Number.isSafeInteger(s.page) && s.page > 0 ? '#scene-' + s.page : '')
            : '/zhiban/content?' + args + '#lecture-' + s.id + '-' + s.publication + '-p' + s.page;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      return a;
    }
    const count = (data) =>
      '本班可检索 ' +
      data.total +
      ' 份' +
      (data.skipped
        ? '，另有 ' + data.skipped + ' 份未纳入。仅支持已发布、可安全读取的文字。'
        : '');
    async function load(seed) {
      const data = await query('CATALOG');
      body.replaceChildren();
      mark(false);
      info.textContent = count(data);
      const list = el('div'),
        editor = el('div', undefined, 'kb-editor');
      const reset = button('刷新答疑', () => {
        if (fresh()) run(() => load());
      });
      body.append(reset, list, editor);
      function edit(f) {
        editor.replaceChildren();
        const title = el('input'),
          topic = el('input'),
          text = el('textarea'),
          checks = el('fieldset');
        title.maxLength = 240;
        topic.maxLength = 100;
        text.maxLength = 3000;
        text.rows = 4;
        title.value = f?.question || '';
        topic.value = f?.topic || '';
        text.value = f?.explanation || '';
        checks.append(el('legend', '引用本班资料（1 至 4 份）'));
        for (const d of data.documents) {
          const c = el('input');
          c.type = 'checkbox';
          c.value = d.pin;
          c.checked = !!f?.pins.includes(d.pin);
          checks.append(label(d.chapter + ' / ' + d.title + ' · v' + d.version, c));
        }
        const save = button('保存答疑草稿', () => {
          const pins = Array.from(checks.querySelectorAll('input:checked'), (c) => c.value);
          if (!title.value.trim() || !text.value.trim() || !pins.length || pins.length > 4) {
            info.textContent = '请填写问题与解释，并勾选 1 至 4 份可核对的资料。';
            return;
          }
          write('SAVE', {
            id: f?.id || null,
            revision: f?.revision || 0,
            question: title.value.trim(),
            topic: topic.value.trim(),
            explanation: text.value.trim(),
            pins,
          });
        });
        editor.append(
          el('h3', f?.id ? '修改答疑' : '新增答疑'),
          label('常见问题', title),
          label('知识点（选填）', topic),
          label('标准解释', text),
          checks,
          save,
        );
        if (f)
          editor.append(
            button('取消编辑', () => {
              if (fresh()) {
                mark(false);
                edit();
              }
            }),
          );
        editor.oninput = () => mark(true);
      }
      function write(action, { id, revision, question, topic, explanation, pins }) {
        run(async () => {
          await post({
            type: 'KNOWLEDGE',
            mode,
            action,
            id,
            revision,
            question,
            topic,
            explanation,
            pins,
          });
          mark(false);
          results.replaceChildren();
          body.replaceChildren();
          await load();
          info.textContent =
            action === 'SAVE'
              ? '草稿已保存，核对引用后再发布。'
              : action === 'PUBLISH'
                ? '本班答疑已发布。'
                : '答疑已撤销。';
        });
      }
      const entries = data.manage ? data.edits : data.published;
      if (!entries.length) list.append(el('p', '暂无课程答疑。'));
      for (const f of entries) {
        const row = el('article'),
          state =
            f.state === 'WITHDRAWN'
              ? '已撤销'
              : f.stale
                ? '待复核'
                : { DRAFT: '草稿', WITHDRAWN: '已撤销', PUBLISHED: '已发布' }[f.state];
        row.append(
          el('strong', f.question),
          el(
            'small',
            state +
              ' · v' +
              f.revision +
              (f.live && f.live !== f.revision ? ' · 当前公开 v' + f.live : ''),
          ),
          el('p', f.explanation),
        );
        if (f.topic) row.append(el('small', '知识点 · ' + f.topic));
        for (const d of data.documents.filter((d) => f.pins.includes(d.pin)))
          row.append(el('small', d.chapter), sourceLink({ ...d, page: 1 }));
        if (data.manage) {
          row.append(
            button(f.stale ? '重新核对' : '修改答疑', () => {
              if (fresh()) {
                edit(f);
                editor.querySelector('input').focus();
              }
            }),
          );
          if (f.state === 'DRAFT' && f.pins.every((p) => data.documents.some((d) => d.pin === p)))
            row.append(
              button('审核并发布', () => {
                if (fresh()) write('PUBLISH', f);
              }),
            );
          if (f.live || f.state === 'PUBLISHED')
            row.append(
              button('撤销发布', () => {
                if (fresh() && window.confirm('停止向本班展示这条答疑？')) write('WITHDRAW', f);
              }),
            );
        }
        list.append(row);
      }
      if (data.manage) {
        edit(seed);
        if (seed) {
          mark(true);
          editor.querySelector('textarea').focus();
        }
      }
    }
    function search(action) {
      const text = q.value.trim();
      if (!text) {
        q.focus();
        return;
      }
      run(async () => {
        results.replaceChildren();
        const r = await query(action, text);
        info.textContent =
          count(r) +
          ' · ' +
          {
            AI: 'AI 讲解仅供学习参考，请核对原文。',
            SEARCH: '以下为课程原文',
            REVIEWED: '教师已审定',
            NO_SOURCE: '无法依据现有课程材料确认。请换个关键词或联系教师。',
            SEARCH_ONLY: '仅显示资料，当前不提供 AI 代答。',
            LIMIT: Number.isInteger(r.retryMinutes)
              ? '本小时问答额度已用完，约 ' +
                r.retryMinutes +
                ' 分钟后可重试。仍可检索原文或联系教师。'
              : '请求较多，请先阅读原文。',
            UNAVAILABLE: '暂时无法生成可靠讲解，先查看原文。',
            CONFLICTING: '请核对各份资料。',
          }[r.status];
        if (r.conflict)
          results.append(
            el(
              'p',
              '资料中的数值有差异。' + (r.approved ? '优先参考教师审定解释。' : '请向教师确认。'),
              'tutor-alert',
            ),
          );
        if (r.approved)
          results.append(el('h3', r.approved.question), el('p', r.approved.explanation));
        if (r.answer) {
          results.append(el('p', r.answer));
          if (r.manage && r.observation && Number.isInteger(r.observation.steps)) {
            const stats = el('details');
            stats.append(
              el('summary', '查看本次调用'),
              el(
                'p',
                '模型步骤 ' +
                  r.observation.steps +
                  ' · 工具执行 ' +
                  r.observation.tools +
                  ' · 请求 ' +
                  r.calls +
                  ' · 用时 ' +
                  (r.elapsed / 1000).toFixed(1) +
                  ' 秒。当前服务进程近一小时知识问答额度剩余 ' +
                  r.observation.remaining +
                  ' 次。',
              ),
            );
            results.append(stats);
          }
          if (r.manage)
            results.append(
              button('转为答疑草稿', () => {
                if (fresh())
                  run(async () => {
                    catalog.open = true;
                    await load({
                      question: text,
                      explanation: r.answer,
                      pins: r.sources.slice(0, 4).map((s) => s.pin),
                    });
                  });
              }),
            );
        }
        for (const s of r.sources) {
          const row = el('article');
          if (!teacher)
            row.append(
              button('收藏并记笔记', () => {
                if (discard()) {
                  library.open = true;
                  run(() => libraryView(s.pin));
                }
              }),
            );
          row.append(
            sourceLink(s),
            el(
              'small',
              s.chapter +
                (r.approved?.pins.includes(s.pin)
                  ? ' · 审定引用'
                  : r.answer
                    ? r.sources.indexOf(s) < 4
                      ? ' · 讲解依据'
                      : ' · 更多资料'
                    : ''),
            ),
            el('p', s.text),
          );
          results.append(row);
        }
        if (mode === 'STUDENT') {
          const link = el('a', '返回学习任务，选择「学习求助」联系教师');
          link.href = '/zhiban?space=' + tenant;
          results.append(link);
        }
      });
    }
    const lookup = button('检索课程资料', () => search('SEARCH'));
    lookup.className = 'secondary';
    q.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) search('SEARCH');
    });
    bar.append(
      q,
      style,
      lookup,
      button('AI 讲解', () => search('ANSWER')),
    );
    catalog.append(el('summary', '课程答疑'), body);
    catalog.ontoggle = () => {
      if (catalog.open && busy && !body.childElementCount)
        body.append(button('读取本班答疑', () => run(() => load())));
      else if (catalog.open && !body.childElementCount && !busy) run(() => load());
    };
    box.append(el('h2', '课程知识'), bar, info, results, catalog);
    // Private self-assessment. Never submit a response, score or learner label.
    if (mode === 'STUDENT') {
      const practice = el('details', undefined, 'kb-practice'),
        stage = el('div');
      const start = button('选择课程学习目标', () =>
        run(async () => {
          stage.replaceChildren();
          const record = await query('CATALOG');
          const goals = new Map();
          for (const d of record.documents) {
            if (!d.objective?.trim()) continue;
            const label = d.chapter + ' · ' + d.objective;
            if (!goals.has(label)) goals.set(label, []);
            goals.get(label).push(d);
          }
          info.textContent = count(record);
          if (!goals.size) {
            stage.textContent = '暂无已关联资料的学习目标，可直接检索课程资料。';
            return;
          }
          const select = el('select'),
            activity = el('div');
          select.setAttribute('aria-label', '选择学习目标');
          for (const title of goals.keys()) select.add(new Option(title, title));

          const reset = () => {
            const docs = goals.get(select.value);
            const topic = docs[0].objective;
            const recall = el(
              'p',
              '先不看资料，尝试说出「' + topic + '」的关键步骤、理由和一个应用情境。',
            );
            activity.replaceChildren(recall);
            for (const [choice, level, prompt] of [
              [
                '概念还不清楚',
                '基础讲解',
                '找出一个关键概念，用自己的话解释，再检查是否遗漏适用条件。',
              ],
              ['步骤容易混淆', '分层提示', '对照原文找出遗漏的步骤，合上资料后重新排一次顺序。'],
              [
                '想试着应用',
                '岗位情境',
                '换一个熟悉的工作或生活场景，说明哪些步骤需要调整，如何检验结果。',
              ],
            ])
              activity.append(
                button(choice, () =>
                  run(async () => {
                    const data = await query('PLAN', topic);
                    const ref = data.sources.find((s) =>
                      docs.some(
                        (d) =>
                          d.pin === s.pin &&
                          d.version === s.version &&
                          d.publication === s.publication,
                      ),
                    );
                    info.textContent = count(data);
                    if (!ref || data.conflict) {
                      activity.textContent = data.conflict
                        ? '资料之间存在差异，请联系教师核对。'
                        : '没有匹配的当前版本原文，请重选学习目标或手动检索。';
                      return;
                    }
                    const check = el('details');
                    check.append(el('summary', '查看依据'), el('p', ref.text), sourceLink(ref));
                    const again = button('合上资料再练一次', () => {
                      activity.replaceChildren(
                        el(
                          'p',
                          '不看资料，围绕「' +
                            topic +
                            '」换个例子讲给同事听。哪一步最容易出错？你会如何检查？',
                        ),
                        button('仍有困难，换一种提示', reset),
                        button('完成自检', () => {
                          activity.textContent = '本次自检结束。建议下次学习前再回想一次。';
                        }),
                      );
                    });
                    activity.replaceChildren(
                      el('p', prompt),
                      check,
                      button('用「' + level + '」继续辅导', () => {
                        q.value = topic;
                        style.value = level;
                        q.focus();
                        info.textContent = '可调整问题，点击 AI 讲解后才会请求辅导。';
                      }),
                      again,
                    );
                  }),
                ),
              );
          };
          select.onchange = reset;
          stage.append(select, activity);
          reset();
        }),
      );
      practice.append(
        el('summary', '按目标自检与补学'),
        el('p', '只供自己练习，不计入成绩，不记录自评选择。'),
        start,
        stage,
      );
      bar.before(practice);
    }

    const pathBox = el('details', undefined, 'kb-path'),
      panel = el('fieldset');
    const teacher = mode === 'TEACHER';
    pathBox.hidden = teacher;
    const pathCmd = (action, fields = {}) => ({ type: 'PRACTICE_PATH', mode, action, ...fields });
    const listPaths = (withTags = false) =>
      api(base, pathCmd('LIST', withTags ? { withTags: true } : {}), crypto.randomUUID());
    const selectFrom = (choices, value) => {
      const s = el('select');
      for (const c of choices) s.append(new Option(c, c, false, c === value));
      return s;
    };
    // Reuse only the current learner's released practice paths. No grade or answer-key access.
    function mistakes(paths, phases, categories) {
      const rows = paths.flatMap((p) =>
        p.mistakes
          ? p.mistakes.map((step) => ({ p, step }))
          : p.evidence.steps.flatMap((step, j) =>
              step.correct === false && p.history[j] ? [{ p, step, j }] : [],
            ),
      );
      if (!rows.length) return;
      const review = el('details', undefined, 'kb-review');
      const term = el('input');
      term.type = 'search';
      term.placeholder = '题干、课程目标或选择';
      const order = selectFrom(['最近作答', '已到复习时间', '已暂停']);
      const all = '全部困难',
        causes = selectFrom([all, ...new Set(rows.map((r) => r.step.recordedCause || '尚未记录'))]);
      const style = selectFrom(['通用复盘', '通用英语', '学位英语']);
      const list = el('div'),
        count = el('p');
      count.setAttribute('role', 'status');
      review.append(
        el('summary', '本课错题回看 · ' + rows.length + ' 题'),
        el(
          'p',
          '每项练习显示当前关联版本最近 100 次错答，含重新练习前的记录。按每次错答的本人标记筛选，未标记的记录单列。',
        ),
        label('搜索错题', term),
        label('复习范围', order),
        label('本人记录', causes),
        label('复盘方法', style),
        count,
        list,
      );
      function show() {
        list.replaceChildren();
        const visible = rows
          .filter(({ p, step, j }) => {
            const hit = step.seq ? step : p.history[j];
            if (
              ![p.objective, p.title, p.chapter, hit.text, hit.choice, step.recordedCause]
                .join(' ')
                .toLowerCase()
                .includes(term.value.trim().toLowerCase())
            )
              return false;
            const e = p.evidence;
            return (
              (causes.value === all || causes.value === (step.recordedCause || '尚未记录')) &&
              (order.selectedIndex === 0 ||
                (order.selectedIndex === 1
                  ? e.steps.length >= 3 && e.reviewAt && !e.paused && p.question
                  : e.paused))
            );
          })
          .sort((a, b) => b.step.at - a.step.at);
        count.textContent = visible.length
          ? '共 ' + visible.length + ' 题。先尝试，再展开原选择。'
          : '这个范围暂无错题。';
        if (style.selectedIndex === 2)
          list.append(el('p', '仅供阅读与辨析练习，不代表学校考试范围或通过标准。'));
        for (const { p, step, j } of visible) {
          const row = el('details'),
            prior = el('details');
          const history = step.seq ? step : p.history[j];
          if (step.seq) {
            const region = el('div');
            region.setAttribute('aria-live', 'polite');
            const updateCause = async () => {
              const key = [p.id, p.link, step.seq].join('/');
              const match = (await loadItems()).records.find(
                (r) => r.kind === 'CORRECTION' && r.data.attemptKey === key,
              );
              region.replaceChildren();
              if (match?.stale) {
                region.textContent = '关联已更新，请刷新练习。';
                return;
              }
              step.recordedCause = match?.data.tag ?? null;
              if (
                step.recordedCause &&
                !Array.from(causes.options).some((o) => o.value === step.recordedCause)
              )
                causes.add(new Option(step.recordedCause, step.recordedCause));
              const change = (action, extra = {}) =>
                run(async () => {
                  await post(
                    collection(action, {
                      id: match?.id ?? null,
                      revision: match?.revision ?? 0,
                      ...extra,
                    }),
                  );
                  await updateCause();
                });
              if (match)
                region.append(
                  el('p', '本次错因 · ' + match.data.tag + ' · ' + states[match.state]),
                );
              if (!match || match.state === 'PRIVATE') {
                const cause = selectFrom(
                  categories,
                  match?.data.tag || p.evidence.cause || categories.at(-1),
                );
                region.append(
                  label('只标记这次错答', cause),
                  button('保存这次错因', () =>
                    change('ANNOTATE', {
                      activity: p.id,
                      anchor: p.pin,
                      link: p.link,
                      seq: step.seq,
                      cause: cause.value,
                    }),
                  ),
                );
                if (match)
                  region.append(
                    button('请任课教师核对错因', () => {
                      if (confirm('向本班任课教师展示本题、当时选择和错因，不包含私人笔记。'))
                        change('SHARE');
                    }),
                  );
              } else {
                if (match.data.comment) region.append(el('p', '教师建议 · ' + match.data.comment));
                region.append(button('撤回并自行修正', () => change('WITHDRAW')));
              }
            };
            prior.append(
              button('核对单次错因', () => run(updateCause)),
              region,
            );
          }
          prior.append(
            el('summary', '核对我的原选择'),
            el('p', history.choice + ' · ' + new Date(step.at).toLocaleString('zh-CN')),
          );
          row.append(
            el(
              'summary',
              p.chapter +
                ' · ' +
                p.title +
                ' · ' +
                (step.phase || phases[j]) +
                (step.seq ? ' · 记录 ' + step.seq : ''),
            ),
            el('p', history.text),
            el(
              'p',
              [
                '回忆题目条件，指出上次判断需要核对的一个依据，再对照课程资料。',
                '先用中文说出句意。圈出动词和时间词，再把句子改写成一个日常工作场景。',
                '先找题干的限定词，再找原文中含义相近的表达。比较范围、否定和转折，说明排除一个选项的依据。',
              ][style.selectedIndex],
            ),
            prior,
            button('回到这项练习', () => {
              selectedPath = p.id;
              run(async () => {
                await renderPath();
                pathBox.querySelector('summary')?.focus();
              });
            }),
          );
          list.append(row);
        }
      }
      term.oninput = show;
      for (const select of [order, causes, style]) select.onchange = show;
      review.ontoggle = () => {
        if (review.open) show();
      };
      panel.append(review);
      if (location.hash.startsWith('#mistakes-') && !openedReview) {
        openedReview = true;
        review.open = true;
      }
    }
    let openedReview = false,
      selectedPath = location.hash.replace(/^#(practice|mistakes)-/, '');
    async function renderPath(message = '') {
      panel.replaceChildren();
      const { paths, causes, phases } = await listPaths(!teacher);
      info.textContent = message;
      if (!paths.length) {
        panel.append(
          el(
            'p',
            teacher
              ? '需先发布章节目标、资料与无截止时间、无先修限制的练习测验。'
              : '尚无可用的目标练习，证据不足。可直接学习或使用自检。',
          ),
        );
        return;
      }
      const p = paths.find((x) => x.id === selectedPath) ?? paths[0];
      selectedPath = p.id;
      const picker = el('select');
      for (const x of paths)
        picker.append(new Option(x.chapter + ' · ' + x.title, x.id, false, x.id === p.id));
      picker.onchange = () => {
        selectedPath = picker.value;
        run(() => renderPath());
      };
      if (!teacher) mistakes(paths, phases, causes);
      panel.append(label('选择练习', picker), el('strong', p.objective || '未设置学习目标'));
      const baseFields = { id: p.id, version: p.version, link: p.link, pin: p.pin };
      if (teacher) {
        if (!p.ready) {
          panel.append(el('p', '需要同章公开资料及前四道不同的单选题，暂不能关联。'));
          return;
        }
        const ref = el('select'),
          cause = selectFrom(causes, p.cause ?? causes.at(-1));
        const catalog = await query('CATALOG');
        for (const d of catalog.documents.filter((d) => p.refs.some((x) => x.pin === d.pin)))
          ref.append(new Option(d.title + ' · v' + d.version, d.pin, false, d.pin === p.pin));
        const save = (enabled) =>
          run(async () => {
            await post(
              pathCmd('LINK', {
                ...baseFields,
                pin: enabled ? ref.value : p.pin,
                enabled,
                cause: cause.value,
              }),
            );
            await renderPath(enabled ? '已确认关联。' : '已解除关联，历史证据保留。');
          });
        panel.append(
          el(
            'p',
            '请确认四题可用于不计分自测，学习目标一致、情境不同。重新关联会开始新一轮证据记录。',
          ),
        );
        p.prompts.forEach((q, i) => panel.append(el('p', phases[i] + ' · ' + q)));
        panel.append(label('补学依据', ref), label('首题答错时的可能原因（由学生核对）', cause));
        if (ref.options.length)
          panel.append(button(p.enabled ? '更新关联' : '确认关联', () => save(true)));
        else panel.append(el('p', '暂无可检索资料，请核对版本。'));
        if (p.enabled) panel.append(button('解除关联', () => save(false)));
        return;
      }
      const e = p.evidence,
        i = e.steps.length;
      const change = async (action, value) =>
        post(pathCmd(action, { ...baseFields, revision: p.revision, value }));
      const act = (a, v) =>
        run(async () => {
          await change(a, v);
          await renderPath('已保存，仅本人可见。');
        });
      panel.append(
        el('p', p.summary.status + ' · 练习记录仅供自己参考，不代表能力等级或操作资格。'),
      );
      if (p.summary.route) panel.append(el('p', p.summary.route));
      const journal = el('details', undefined, 'kb-journal');
      journal.append(
        el('summary', '我的学习策略与复盘（可跳过）'),
        el(
          'p',
          '仅本人可见，不发送给 AI。保存后可跨设备查看，清空后保存可移除当前内容。重新练习将开始新一轮记录。',
        ),
      );
      function note(title, action, value) {
        const box = el('input');
        box.type = 'text';
        box.maxLength = 300;
        box.value = value ?? '';
        journal.append(
          label(title, box),
          button('保存' + title, () => act(action, box.value)),
        );
      }
      note('学习策略', 'STRATEGY', e.strategy);
      if (i >= 3) note('本轮复盘', 'REFLECT', e.reflection);
      panel.append(journal);
      e.steps.forEach((s, j) => {
        const d = el('details');
        d.append(
          el(
            'summary',
            phases[j] +
              ' · ' +
              (s.correct ? '答对' : '需复习') +
              (s.support ? ' · ' + s.support : ''),
          ),
          el(
            'p',
            p.history[j].text +
              ' 你的选择：' +
              p.history[j].choice +
              ' · ' +
              new Date(s.at).toLocaleString('zh-CN'),
          ),
        );
        panel.append(d);
      });
      if (i) {
        const cause = selectFrom(causes, e.cause ?? p.cause ?? causes.at(-1));
        panel.append(
          el(
            'p',
            e.cause
              ? '本人记录：' + e.cause
              : p.cause
                ? '首题选择了「' +
                  p.history[0].choice +
                  '」。教师提示可能涉及' +
                  p.cause +
                  '，请自行核对。'
                : '可选择需要帮助的地方。',
          ),
          label('我遇到的困难', cause),
          button('确认或修正', () => act('CORRECT', cause.value)),
          button('暂不判断', () => act('CORRECT', causes.at(-1))),
        );
      }
      if (i === 1) {
        const advice = [
          '先用自己的话解释关键词。',
          '并列比较相似概念的区别。',
          '圈出题目要求和已知条件。',
          '按顺序写出每个步骤。',
          '核对单位与计算方向。',
          '先对照示例检查工具设置。',
          '找出新场景中改变的条件。',
          '先读原文，再尝试一道变式。',
        ];
        // Private, transient reasoning. Never send it to the provider, history or teacher.
        const scaffold = el('details', undefined, 'kb-scaffold');
        const thought = el('textarea');
        thought.maxLength = 500;
        thought.rows = 2;
        const step = el('div');
        step.setAttribute('aria-live', 'polite');
        const closeHint = button('收起提示，独立练习', () => {
          scaffold.open = false;
          scaffold.querySelector('summary').focus();
        });
        const clearHint = () => {
          thought.value = '';
          step.replaceChildren();
        };
        scaffold.ontoggle = () => {
          if (!scaffold.open) clearHint();
        };
        scaffold.append(
          el('summary', '先想一想，再看提示'),
          label('你的判断依据是什么？可在这里试写，收起即清空，不会发送。', thought),
          button('给我一条线索', () => {
            step.replaceChildren(
              el('p', advice[causes.indexOf(e.cause)] ?? advice[7]),
              button('对照课程依据', () =>
                run(async () => {
                  step.replaceChildren();
                  const data = await query('PLAN', p.objective);
                  const source = data.sources.find((x) => x.pin === p.pin);
                  if (!scaffold.open || !scaffold.isConnected) return;
                  if (!source || data.conflict) {
                    step.append(el('p', '依据不可用或存在冲突，请联系教师。'));
                    return;
                  }
                  step.append(
                    el('p', source.text),
                    sourceLink(source),
                    el('p', '原文中哪一处支持你的判断？换一个条件，结论还成立吗？'),
                    button('试试新的情境', () => {
                      clearHint();
                      scaffold.open = false;
                      panel.querySelector('.kb-question')?.focus();
                    }),
                  );
                }),
              ),
            );
          }),
          step,
          closeHint,
        );
        if (e.steps[0].correct || e.cause) panel.append(scaffold);
        const options = [
          '基础讲解',
          '专业讲解',
          '生活案例',
          '岗位情境',
          '分层提示',
          '完整示例',
          '独立练习',
          '进阶挑战',
        ];
        const support = selectFrom(
          options,
          e.support ?? options[[0, 2, 4, 4, 5, 5, 3, 0][causes.indexOf(e.cause)] ?? 0],
        );
        const out = el('div');
        panel.append(
          el('p', '可直接独立练习，也可以选择一种讲解方式。'),
          label('选择支持方式', support),
          button('查看学习建议', () =>
            run(async () => {
              const choice = support.value;
              if (choice === '独立练习') {
                await change('SUPPORT', choice);
                await renderPath('请独立尝试。');
                return;
              }
              const r = await api(
                base,
                {
                  type: 'KNOWLEDGE',
                  mode,
                  action: 'ANSWER',
                  query: p.objective,
                  style: { 完整示例: '实践应用', 进阶挑战: '进一步学习' }[choice] ?? choice,
                },
                crypto.randomUUID(),
              );
              const ref = r.sources.find((x) => x.pin === p.pin);
              if (!ref || r.conflict) {
                out.replaceChildren(el('p', '资料有变化或依据不足，请重新核对或向教师求助。'));
                return;
              }
              await change('SUPPORT', choice);
              await renderPath('已记录本次支持方式。');
              const msg = el('aside', undefined, 'kb-guidance');
              msg.append(
                el(
                  'strong',
                  r.approved ? '教师审定' : r.answer ? 'AI 讲解 · ' + r.model : '课程原文',
                ),
                el('p', r.approved?.explanation || r.answer || ref.text),
              );
              for (const s of r.sources) msg.append(sourceLink(s));
              msg.append(
                button('收起讲解，继续练习', () => {
                  msg.remove();
                  panel.querySelector('.kb-question')?.focus();
                }),
              );
              panel.querySelector('.kb-aid')?.append(msg);
            }),
          ),
          out,
        );
        out.className = 'kb-aid';
        out.append(
          button('直接查看课程原文', () =>
            run(async () => {
              const r = await query('PLAN', p.objective);
              const ref = r.sources.find((x) => x.pin === p.pin);
              if (ref && !r.conflict) out.replaceChildren(el('p', ref.text), sourceLink(ref));
              else out.replaceChildren(el('p', '原文暂不可用，请核对资料或寻求教师帮助。'));
            }),
          ),
        );
      }
      if (p.question && (i !== 1 || e.steps[0].correct || e.cause)) {
        const questionHeading = el('h3', phases[i] || '延迟复练 · 已练题轮换', 'kb-question');
        questionHeading.tabIndex = -1;
        panel.append(questionHeading, el('p', p.question.text));
        p.question.options.forEach((text, j) => panel.append(button(text, () => act('ANSWER', j))));
      }
      if (i >= 3) {
        const last = e.steps.at(-1);
        if (!last.correct) {
          const retry = el('div');
          panel.append(
            button('回看本轮课程依据', () =>
              run(async () => {
                retry.replaceChildren();
                const data = await query('PLAN', p.objective);
                const ref = data.sources.find((x) => x.pin === p.pin);
                if (!ref || data.conflict) retry.append(el('p', '暂无可靠依据，请联系教师。'));
                else
                  retry.append(
                    el('p', ref.text),
                    sourceLink(ref),
                    button('收起原文', () => retry.replaceChildren()),
                  );
              }),
            ),
            retry,
          );
        }
        const days = e.steps.at(-1).correct ? 7 : 1;
        panel.append(
          el(
            'p',
            '最近一题' +
              (days === 7 ? '答对' : '需巩固') +
              '，可在 ' +
              days +
              ' 天后复习。可自行改期，首次延迟题后轮换原题，不计成绩。',
          ),
        );
        const date = el('input');
        date.type = 'datetime-local';
        date.value = new Date((e.reviewAt || Date.now() + days * 86400000) + 28800000)
          .toISOString()
          .slice(0, 16);
        panel.append(
          label('延迟自测 · 北京时间', date),
          button(e.reviewAt ? '调整复习时间' : '加入个人计划', () => {
            const t = Date.parse(date.value + ':00+08:00');
            if (!Number.isFinite(t) || t <= Date.now()) {
              info.textContent = '请选择未来的复习时间。';
              return;
            }
            act('SCHEDULE', t);
          }),
        );
        if (e.reviewAt)
          panel.append(
            button(e.paused ? '恢复复习' : '暂停复习', () => act('PAUSE', !e.paused)),
            button('取消复习', () => act('CANCEL', null)),
          );
      }
      if (i >= 3 && !e.reviewAt) panel.append(button('重新练习', () => act('RESTART', null)));
      const back = el('a', '回到学习中心 · 可在本任务选择学习求助');
      back.href = '/zhiban?space=' + encodeURIComponent(tenant);
      panel.append(back);
    }
    pathBox.append(
      el('summary', teacher ? '目标自测关联' : '目标练习与复习'),
      el(
        'p',
        teacher ? '仅限课程责任教师管理。' : '自愿参加，可随时跳过，不影响正式成绩和学习进度。',
      ),
      button('刷新练习', () => run(() => renderPath())),
      panel,
    );
    pathBox.ontoggle = () => {
      if (pathBox.open && !panel.childElementCount) run(() => renderPath());
    };
    bar.before(pathBox);
    const library = el('details', undefined, 'kb-library');
    const shelf = el('div'),
      notice = el('p');
    notice.setAttribute('role', 'status');
    const names = {
      NOTE: '笔记与收藏',
      CORRECTION: '逐题错因',
      WORK: '作品与成长',
      PRIOR: '先前成果申请（演练）',
      UNIT: '异步补学',
      ENGLISH: '英语专项',
      MAP: '课程实践能力',
      MICRO: '微证书模板（演练）',
    };
    const states = {
      PRIVATE: '仅本人',
      SUBMITTED: '已交任课教师',
      REVIEWED: '教师已核对',
      ACCEPTED: '模拟同意',
      RETURNED: '模拟退回',
      DRAFT: '草稿',
      LIVE: '已发布',
    };
    const sections = [
      '基础诊断',
      '词汇',
      '语法',
      '阅读理解',
      '长难句',
      '写作修订',
      '翻译',
      '综合模拟',
    ];
    const collection = (action, fields = {}) => ({ type: 'COLLECTION', mode, action, ...fields });
    const loadItems = (params = {}) => api(base, collection('LIST', params), crypto.randomUUID());
    let editing = false;
    function discard() {
      if (editing && !confirm('放弃未保存的内容？')) return false;
      editing = false;
      dirty('collection', false);
      return true;
    }
    // Render the approved transcript on device. No screen capture, upload or media grant.
    function captionLesson(item, record) {
      const lines = record.data.text.split(/\r?\n/);
      const status = el('p'),
        host = el('div');
      status.setAttribute('role', 'status');
      const transcript = el('details');
      transcript.append(el('summary', '分段字幕 · ' + lines.length + ' 段'));
      for (const line of lines) transcript.append(el('p', line));
      item.append(transcript);
      if (teacher) return;
      let serial = 0,
        timer,
        stream;
      function stop() {
        serial++;
        clearInterval(timer);
        stream?.getTracks().forEach((t) => t.stop());
        stream = null;
        host.replaceChildren();
        start.disabled = false;
      }
      const start = button('播放字幕短片', async () => {
        stop();
        start.disabled = true;
        const token = serial;
        status.textContent = '正在核对发布版本…';
        try {
          const fresh = (await loadItems()).records.find(
            (t) =>
              t.id === record.id &&
              !t.stale &&
              t.state === 'LIVE' &&
              t.revision === record.revision &&
              t.anchor === record.anchor &&
              t.data.clip === 'CAPTION_V1',
          );
          if (token !== serial || !item.isConnected) return;
          if (!fresh) {
            stop();
            status.textContent = '补学版本已变化，请刷新记录。';
            return;
          }
          const canvas = el('canvas'),
            video = el('video');
          canvas.width = 896;
          canvas.height = 504;
          const ctx = canvas.getContext('2d');
          if (!ctx || !canvas.captureStream) throw Error();
          stream = canvas.captureStream(8);
          video.muted = true;
          video.playsInline = true;
          video.width = 300;
          video.setAttribute('aria-label', '无声字幕短片 · ' + record.data.title);
          video.srcObject = stream;
          let index = 0,
            elapsed = 0,
            paused = false,
            last = performance.now();
          const draw = () => {
            const chars = Array.from(lines[index]);
            ctx.fillStyle = '#103846';
            ctx.fillRect(0, 0, 896, 504);
            ctx.fillStyle = '#a2e1d6';
            ctx.font = '32px sans-serif';
            ctx.fillText('分段讲解     ' + (index + 1) + ' / ' + lines.length, 46, 72);
            ctx.fillStyle = '#fff';
            ctx.font = '52px sans-serif';
            for (let j = 0; j < chars.length; j += 14)
              ctx.fillText(chars.slice(j, j + 14).join(''), 46, 182 + Math.floor(j / 14) * 87, 804);
            ctx.fillStyle = '#58d3b6';
            ctx.fillRect(0, 494, (896 * (index + 1)) / lines.length, 10);
            status.textContent = '第 ' + (index + 1) + ' 段 · ' + lines[index];
          };
          const pause = button('暂停短片', () => {
            paused = !paused;
            last = performance.now();
            pause.textContent = paused ? '继续短片' : '暂停短片';
          });
          const change = (n) => {
            index = n;
            elapsed = 0;
            last = performance.now();
            draw();
          };
          host.append(
            video,
            el('br'),
            button('前一段', () => change(Math.max(0, index - 1))),
            pause,
            button('后一段', () => change(Math.min(lines.length - 1, index + 1))),
            button('结束播放', () => {
              stop();
              status.textContent = '已结束，可继续原任务。';
            }),
          );
          draw();
          const playing = video.play();
          timer = setInterval(() => {
            if (!item.open || !item.isConnected || stopped || abort.signal.aborted) {
              stop();
              return;
            }
            const now = performance.now();
            if (!paused && !document.hidden) elapsed += Math.min(now - last, 500);
            last = now;
            if (!paused && video.readyState < 2) draw();
            if (elapsed >= Math.max(4000, Array.from(lines[index]).length * 260)) {
              if (index + 1 === lines.length) {
                stop();
                status.textContent = '播放结束，请按原任务要求练习。';
                return;
              }
              change(index + 1);
            }
          }, 200);
          await playing;
        } catch {
          if (token === serial) {
            stop();
            status.textContent = '当前设备无法播放，请阅读分段字幕并继续原任务。';
          }
        }
      });
      item.addEventListener('toggle', () => {
        if (!item.open) {
          stop();
          status.textContent = '';
        }
      });
      item.append(start, host, status);
    }
    async function libraryView(seed, success = '', cursors = []) {
      const { records, proofs, tasks, manage, nextProof } = await loadItems(
        cursors.length ? { before: cursors.at(-1) } : {},
      );
      const { documents } = await query('CATALOG');
      const select = (rows, value) => {
        const node = el('select');
        for (const [k, s] of rows) node.add(new Option(s, k, false, k === value));
        return node;
      };
      const source = (d) => documents.find((x) => x.pin === d.anchor);
      const next = async (action, r, extra = {}) => {
        await post(collection(action, { id: r?.id ?? null, revision: r?.revision ?? 0, ...extra }));
        editing = false;
        dirty('collection', false);
        await libraryView(null, '已保存。');
      };
      notice.textContent = success;
      shelf.replaceChildren();
      function editor(kind, r, anchor) {
        const d = r?.data || {};
        const form = el('form');
        form.append(el('h3', names[kind]));
        const ref = select(
          documents.map((s) => [s.pin, s.chapter + ' · ' + s.title + ' v' + s.version]),
          r?.anchor || anchor,
        );
        const criterion = el('select');
        const task = el('select'),
          proof = el('select');
        const input = (name, val = '', multi = false) => {
          const i = el(multi ? 'textarea' : 'input');
          i.value = val;
          i.required = true;
          form.append(label(name, i));
          return i;
        };
        const title = input('标题', d.title);
        title.maxLength = 120;
        form.append(label('已发布依据', ref));
        ref.required = true;
        const page = input('页码或课件页', d.page || 1);
        page.type = 'number';
        page.min = '1';
        function refreshProof() {
          criterion.replaceChildren(new Option('仅关联学习目标', ''));
          for (const c of records.filter(
            (c) =>
              ['MAP', 'MICRO'].includes(c.kind) &&
              c.anchor === ref.value &&
              c.data.task === task.value &&
              c.state === 'LIVE' &&
              !c.stale,
          )) {
            const k = c.id + '@' + c.revision;
            criterion.add(
              new Option(
                names[c.kind] + ' · ' + c.data.title + ' v' + c.revision,
                k,
                false,
                d.criterion === k,
              ),
            );
          }
          proof.replaceChildren();
          for (const s of proofs.filter(
            (s) => s.activity_id + '@' + s.activity_version === task.value,
          ))
            proof.add(
              new Option(
                '作品 v' +
                  s.version +
                  ' · ' +
                  new Date(Number(s.submitted_at)).toLocaleString('zh-CN'),
                s.id,
                false,
                d.proof === s.id,
              ),
            );
        }
        function refreshTasks() {
          const ch = documents.find((s) => s.pin === ref.value)?.chapterId;
          task.replaceChildren();
          for (const t of tasks.filter(
            (t) =>
              t.chapter === ch &&
              (kind !== 'WORK' ||
                proofs.some((p) => p.activity_id + '@' + p.activity_version === t.key)),
          ))
            task.add(new Option(t.title + ' v' + t.version, t.key, false, d.task === t.key));
          if (!task.childElementCount && kind === 'WORK')
            task.add(new Option('本章还没有可引用的本人文字提交', ''));
          refreshProof();
        }
        task.onchange = refreshProof;
        ref.onchange = refreshTasks;
        refreshTasks();
        if (!['NOTE', 'PRIOR'].includes(kind)) {
          form.append(label('同章任务', task));
          task.required = true;
        }
        if (kind === 'WORK') {
          form.append(
            label('本人文字作品', proof),
            label('能力要求或模拟标准（可选）', criterion),
            el('p', '只引用本人提交版本。分享前清除企业信息和他人内容，原文与评语不会自动分享。'),
          );
          proof.required = true;
        }
        if (kind === 'PRIOR')
          form.append(
            el('p', '仅限合成材料。送审后任课教师和本机构审核人员可见，不产生学分或正式认定。'),
          );
        if (kind === 'ENGLISH')
          form.append(
            el('p', '通用英语练习模板。题目、翻译和写作沿用原课程任务，不代表官方考试。'),
          );
        const tag =
          kind === 'ENGLISH'
            ? select(
                sections.map((s) => [s, s]),
                d.tag,
              )
            : input(
                { PRIOR: '证明类型与出处', MICRO: '拟签发单位', MAP: '岗位情境', UNIT: '补学类型' }[
                  kind
                ] || '分类或知识点',
                d.tag,
              );
        if (kind === 'ENGLISH') form.append(label('专项类型', tag));
        else tag.required = ['PRIOR', 'MICRO', 'MAP'].includes(kind);
        const place = input(
          {
            PRIOR: '合成证明编号与范围',
            MICRO: '成果证明与审核标准',
            MAP: '能力要求与核验方法',
            WORK: '个人贡献及前后变化',
            UNIT: '建议用时与下一步',
          }[kind] || '原文位置与关键词',
          d.place,
        );
        place.required = ['PRIOR', 'MICRO', 'MAP'].includes(kind);
        const text = input(
          {
            NOTE: '私人笔记或收藏理由',
            UNIT: '短讲义、示例和练习提示',
            ENGLISH: '练习说明和错因提示',
            WORK: '作品说明与反思',
            PRIOR: '申请依据与证明摘要',
          }[kind] || '学习目标与说明',
          d.text,
          true,
        );
        text.maxLength = 3000;
        if (kind === 'NOTE') {
          text.required = false;
          text.placeholder = '可留空，仅收藏原文位置';
        }
        const reviewed = el('input');
        reviewed.type = 'checkbox';
        if (kind === 'UNIT') {
          const preview = el('ol');
          reviewed.disabled = true;
          const invalidate = () => {
            preview.replaceChildren();
            reviewed.checked = false;
            reviewed.disabled = true;
          };
          text.addEventListener('input', invalidate);
          ref.addEventListener('change', invalidate);
          form.append(
            button('分段并预览字幕', () => {
              invalidate();
              const lines = [];
              for (const paragraph of text.value.trim().split(/\r?\n/)) {
                let rest = Array.from(paragraph.trim());
                while (rest.length) {
                  let n = Math.min(42, rest.length);
                  if (rest.length > 42) {
                    const stop = rest
                      .slice(0, 42)
                      .findLastIndex((ch) => /[。！？；，,.!?; ]/.test(ch));
                    if (stop >= 12) n = stop + 1;
                  }
                  const row = rest.splice(0, n).join('').trim();
                  if (row) lines.push(row);
                }
              }
              if (!lines.length || lines.length > 16) {
                notice.textContent = '请将短讲义调整为 1 至 16 段，每段最多 42 字。';
                return;
              }
              text.value = lines.join('\n');
              markChange();
              for (const line of lines) preview.append(el('li', line));
              reviewed.disabled = false;
              notice.textContent = '逐段核对字幕。可在讲义中换行调整，再次预览后确认。';
            }),
            preview,
            label('已核对分段字幕，允许本班在线播放无声短片', reviewed),
          );
        }
        const offline = el('input');
        offline.type = 'checkbox';
        offline.checked = d.offline === 'ALLOW_TEXT';
        if (['UNIT', 'ENGLISH'].includes(kind))
          form.append(
            label(
              '已获转载许可，允许本班下载所选版本的静态文字（不含图片、音视频和交互）',
              offline,
            ),
          );
        ref.addEventListener('change', () => {
          offline.checked = false;
        });
        const rank = input('顺序', d.rank ?? 0);
        rank.type = 'number';
        rank.min = '0';
        rank.max = '9999';
        const markChange = () => {
          editing = true;
          dirty('collection', true);
        };
        form.oninput = markChange;
        if (['MAP', 'UNIT', 'ENGLISH'].includes(kind))
          form.append(
            button('根据依据起草讲解', () =>
              run(async () => {
                const pin = ref.value;
                const doc = documents.find((x) => x.pin === pin);
                if (!doc) return;
                const answer = await api(
                  base,
                  { type: 'UNIT_DRAFT', pin, query: (doc.objective || doc.title).slice(0, 120) },
                  crypto.randomUUID(),
                );
                if (
                  !answer.answer ||
                  answer.conflict ||
                  !answer.sources.length ||
                  answer.sources.some((s) => s.pin !== pin)
                ) {
                  notice.textContent = '未取得仅依据所选资料的 AI 草稿，请核对原文后手工编写。';
                  return;
                }
                if (!text.value || confirm('用 AI 建议替换当前内容？')) {
                  text.value = answer.answer;
                  reviewed.checked = false;
                  reviewed.disabled = true;
                  markChange();
                  notice.textContent = '请核对 AI 内容及来源，保存后另行审核发布。';
                }
              }),
            ),
          );
        form.append(
          button(teacher ? '保存草稿' : '保存到本人档案', () => {
            if (!form.reportValidity()) return;
            run(() =>
              next('SAVE', r?.id ? r : null, {
                kind,
                anchor: ref.value,
                data: {
                  title: title.value,
                  tag: tag.value,
                  text: kind === 'NOTE' && !text.value.trim() ? '仅收藏' : text.value,
                  place: place.value,
                  rank: Number(rank.value),
                  ...(kind === 'UNIT' && reviewed.checked ? { clip: 'CAPTION_V1' } : {}),
                  ...(offline.checked ? { offline: 'ALLOW_TEXT' } : {}),
                  page: Number(page.value),
                  task: ['NOTE', 'PRIOR'].includes(kind) ? '' : task.value,
                  proof: kind === 'WORK' ? proof.value : '',
                  ...(kind === 'WORK' && criterion.value ? { criterion: criterion.value } : {}),
                },
              }),
            );
          }),
          button('取消', () => {
            if (discard()) run(() => libraryView());
          }),
        );
        form.onsubmit = (e) => e.preventDefault();
        shelf.replaceChildren(form);
        title.focus();
      }
      const kinds = teacher
        ? manage
          ? ['UNIT', 'ENGLISH', 'MAP', 'MICRO']
          : []
        : ['NOTE', 'WORK', 'PRIOR'];
      if (kinds.length && documents.length) {
        const create = select(kinds.map((k) => [k, names[k]]));
        shelf.append(
          label('新建类型', create),
          button('新建记录', () => editor(create.value)),
        );
      } else if (!documents.length) shelf.append(el('p', '暂无可定位的已发布讲义、课件或文档。'));
      if (teacher && manage && documents.length) {
        const reuse = el('details'),
          pane = el('div');
        reuse.append(el('summary', '从其他任教班复用补学说明'), pane);
        shelf.append(reuse);
        async function loadCourses(cursor) {
          const page = await api(
            '/api/zhiban/workspace/' +
              tenant +
              '/courses?' +
              new URLSearchParams({ state: 'OPEN', limit: '50', ...(cursor ? { cursor } : {}) }),
          );
          pane.replaceChildren(
            el('p', '仅复制审核过的说明。请选择本班资料和配套任务，再保存为独立草稿。'),
          );
          for (const c of page.rows.filter((c) => c.mode === 'TEACHER' && c.id !== offering)) {
            const row = el('div'),
              choices = el('div');
            pane.append(row);
            row.append(
              button(c.course_name + ' · ' + c.name, () =>
                run(async () => {
                  choices.replaceChildren();
                  const source = await api(
                    '/api/zhiban/tutor/' + tenant + '/offerings/' + c.id,
                    collection('LIST'),
                    crypto.randomUUID(),
                  );
                  if (source.manage)
                    for (const s of source.records.filter(
                      (s) => !s.stale && s.state === 'LIVE' && ['UNIT', 'ENGLISH'].includes(s.kind),
                    )) {
                      const section = el('details');
                      section.append(
                        el('summary', s.data.title + ' v' + s.revision),
                        el('p', s.data.text),
                      );
                      const pairs = documents.flatMap((doc) =>
                        tasks.filter((t) => t.chapter === doc.chapterId).map((t) => ({ doc, t })),
                      );
                      if (pairs.length) {
                        const target = select(
                          pairs.map(({ doc, t }, i) => [
                            String(i),
                            doc.chapter + ' · ' + doc.title + ' → ' + t.title,
                          ]),
                        );
                        section.append(
                          label('本班资料与任务', target),
                          button('复用为草稿', () =>
                            run(async () => {
                              const { doc, t } = pairs[Number(target.value)];
                              await next('IMPORT', s, { from: c.id, anchor: doc.pin, task: t.key });
                            }),
                          ),
                        );
                      } else section.append(el('p', '请先在目标章节发布资料和练习。'));
                      choices.append(section);
                    }
                  if (!choices.childElementCount)
                    choices.append(el('p', '无可复用的已发布说明或无课程管理权限。'));
                }),
              ),
              choices,
            );
          }
          if (page.nextCursor)
            pane.append(button('下一页', () => run(() => loadCourses(page.nextCursor))));
          if (pane.childElementCount === 1) pane.append(el('p', '没有其他可用教学班。'));
        }
        reuse.ontoggle = () => {
          if (reuse.open) run(() => loadCourses());
        };
      }
      if (!teacher) {
        const editions = el('details');
        editions.append(el('summary', '我的文字作品与教师反馈 · ' + proofs.length));
        const when = (s) =>
          new Date(Number(s.submitted_at)).toLocaleString('zh-CN') + ' · v' + s.version;
        for (const task of tasks) {
          const sequence = proofs.filter(
            (s) => s.activity_id + '@' + s.activity_version === task.key,
          );
          if (!sequence.length) continue;
          const group = el('details');
          group.append(
            el(
              'summary',
              task.title + ' · 任务 v' + task.version + ' · ' + sequence.length + ' 份',
            ),
          );
          if (sequence.length > 1) {
            const versions = sequence.map((s) => [s.id, when(s)]);
            const first = select(versions, sequence.at(-1).id),
              second = select(versions, sequence[0].id),
              comparison = el('div');
            comparison.setAttribute('aria-live', 'polite');
            const compare = () => {
              const a = sequence.find((s) => s.id === first.value),
                b = sequence.find((s) => s.id === second.value);
              comparison.replaceChildren();
              if (Number(a.submitted_at) >= Number(b.submitted_at)) {
                comparison.append(el('p', '请选择先后提交的两份作品。'));
                return;
              }
              for (const [item, heading] of [
                [a, '此前提交'],
                [b, '后来提交'],
              ])
                comparison.append(
                  el('h4', heading + ' · ' + when(item)),
                  el('p', item.answer),
                  el('p', '公开反馈 · ' + (item.feedback || '暂无')),
                );
              comparison.append(
                el(
                  'p',
                  a.answer === b.answer
                    ? '两次正文一致，请核对反馈。'
                    : '正文已有变化。哪条反馈改变了你的做法？还有什么需要再验证？',
                ),
              );
              const ref = documents.find((doc) => doc.chapterId === task.chapter);
              if (ref)
                comparison.append(
                  button('以后一份作品写反思', () =>
                    editor('WORK', {
                      data: { title: task.title + ' · 修订反思', task: task.key, proof: b.id },
                      anchor: ref.pin,
                    }),
                  ),
                );
            };
            first.onchange = second.onchange = compare;
            group.append(label('对照起点', first), label('对照终点', second), comparison);
            compare();
          } else
            group.append(
              el('h4', when(sequence[0])),
              el('p', sequence[0].answer),
              el('p', sequence[0].feedback || '暂无公开反馈'),
            );
          editions.append(group);
        }
        if (nextProof || cursors.length) {
          const nav = el('nav');
          nav.setAttribute('aria-label', '本人文字提交翻页');
          const jump = (pages) => {
            if (discard()) run(() => libraryView(null, '已切换可选作品范围。', pages));
          };
          nav.append(
            el(
              'p',
              '当前可选第 ' +
                (cursors.length * 100 + 1) +
                ' 至 ' +
                (cursors.length * 100 + proofs.length) +
                ' 份提交。翻页可选择其他版本。',
            ),
          );
          if (cursors.length) nav.append(button('较新的提交', () => jump(cursors.slice(0, -1))));
          if (nextProof) nav.append(button('更早的提交', () => jump([...cursors, nextProof])));
          shelf.append(nav);
        }
        shelf.append(editions);
      }
      const english = records.filter((r) => r.kind === 'ENGLISH' && r.state === 'LIVE' && !r.stale);
      if (!teacher && english.length) {
        const course = el('details'),
          outline = el('div');
        course.append(
          el('summary', '英语专项学习路径'),
          el(
            'p',
            '通用英语与学位英语备考训练。按本班已发布的任务学习，不代表官方题型、成绩或考试要求。',
          ),
          outline,
        );
        shelf.append(course);
        course.ontoggle = () => {
          if (course.open)
            run(async () => {
              outline.textContent = '正在核对任务…';
              const { paths } = await listPaths();
              outline.replaceChildren();
              for (const part of sections) {
                const units = english.filter((r) => r.data.tag === part);
                if (!units.length) {
                  outline.append(el('p', part + ' · 本班暂未发布'));
                  continue;
                }
                for (const unit of units) {
                  const key = unit.data.task;
                  const path = paths.find(
                    (p) => p.id + '@' + p.version === key && p.pin === unit.anchor,
                  );
                  const submitted = proofs.filter(
                    (p) => p.activity_id + '@' + p.activity_version === key,
                  );
                  const line = el('div');
                  line.append(
                    el('p', part + ' · ' + unit.data.title),
                    el(
                      'p',
                      path
                        ? path.summary.status +
                            ' · 历次错答 ' +
                            path.summary.errors +
                            ' 次' +
                            (path.evidence.reviewAt ? ' · 已预约复习' : '')
                        : submitted.length
                          ? '已提交 ' +
                            submitted.length +
                            ' 版' +
                            (submitted[0].feedback ? ' · 已有教师反馈' : '')
                          : '进入原任务核对进度',
                    ),
                  );
                  line.append(
                    button('进入' + part, () => {
                      filter.value = 'ENGLISH';
                      search.value = '';
                      draw();
                      const item = list.querySelector('[data-unit-id="' + unit.id + '"]');
                      if (item) {
                        item.open = true;
                        item.querySelector('summary').focus();
                      }
                    }),
                  );
                  outline.append(line);
                }
              }
              outline.append(el('a', '到学习中心安排专项练习或请求管家建议'));
              outline.lastChild.href = '/zhiban?space=' + tenant;
            });
        };
      }
      const search = el('input'),
        filter = select([['', '所有类型'], ...Object.entries(names)]);
      search.type = 'search';
      const list = el('div');
      shelf.append(label('搜索标题、分类或内容', search), label('筛选类型', filter), list);
      function draw() {
        list.replaceChildren();
        for (const r of records.sort((a, b) => a.data.rank - b.data.rank)) {
          const d = r.data,
            doc = source(r),
            task = tasks.find((t) => t.key === d.task);
          if (
            (filter.value && r.kind !== filter.value) ||
            ![d.title, d.text, d.tag, d.place, doc?.objective]
              .join(' ')
              .toLowerCase()
              .includes(search.value.trim().toLowerCase())
          )
            continue;
          const item = el('details');
          item.dataset.unitId = r.id;
          list.append(item);
          item.append(
            el(
              'summary',
              names[r.kind] + ' · ' + d.title + ' · ' + states[r.state] + ' v' + r.revision,
            ),
            el('p', [d.tag, d.place].filter(Boolean).join(' · ')),
            el('p', d.text),
          );
          if (d.offline === 'ALLOW_TEXT')
            item.append(el('p', '本版已允许下载静态文字，限个人学习。'));
          if (teacher && d.origin)
            item.append(
              el('p', '复用来源 v' + d.origin.revision + ' · 请重新核对本班依据及练习。'),
            );
          const standard = records.find(
            (t) => t.id + '@' + t.revision === d.criterion && t.state === 'LIVE' && !t.stale,
          );
          if (d.criterion) {
            item.append(
              el(
                'p',
                standard
                  ? standard.data.title + ' v' + standard.revision + ' · ' + standard.data.place
                  : '所选标准已变化，请重新核对。',
              ),
            );
            if (d.endorsement)
              item.append(
                el(
                  'p',
                  '微证书预审演练 · ' +
                    (d.endorsement === 'REVOKED' ? '已撤销' : r.stale ? '需复核' : '教师已核对') +
                    ' · 核验号 ' +
                    r.id +
                    ' v' +
                    r.revision +
                    '。仅供模拟，正式证书请到校内证书查询。',
                ),
              );
          }
          if (d.comment) item.append(el('p', '教师意见 · ' + d.comment));
          if (d.decision) item.append(el('p', '模拟审批 · ' + d.decision + '。不产生正式学分。'));
          if (!doc || r.stale) item.append(el('p', '依据或任务已变化，需重新核对。'));
          else {
            item.append(
              el('p', doc.chapter + ' · ' + doc.objective),
              sourceLink({ ...doc, page: d.page, location: '定位 ' + d.page }),
            );
            if (r.kind === 'WORK' && !teacher) {
              const s = proofs.find((s) => s.id === d.proof);
              if (s)
                item.append(
                  el('p', '本人作品 v' + s.version + ' · ' + s.answer),
                  el('p', s.feedback || '暂无公开反馈'),
                );
            }
            if (r.kind === 'MAP' || r.kind === 'MICRO')
              item.append(el('p', '课程实践参考，不代表正式证书、职业资格或设备操作资质。'));
            if (r.kind === 'ENGLISH') {
              const cues = [
                '先不看讲解完成一次自测，再标出不确定的词句。',
                '遮住释义回忆词义，用工作中的一件事造句。',
                '先圈动词和时间标记，再用另一种时态改写。',
                '定位原文中的依据，核对选项是否扩大范围。',
                '找主谓宾，括出从句，再复述整句含义。',
                '写第一稿，按反馈检查结构、用词和语法，再提交修订版。',
                '分句翻译，反查时间、主语和遗漏信息。',
                '独立完成综合练习，再比较首测与本次错因。',
              ];
              item.append(
                el('p', '通用练习，不代表官方题型或考试标准。'),
                el('p', cues[sections.indexOf(d.tag)] || '请按课程要求练习。'),
              );
            }
            if (task && r.kind === 'UNIT' && d.clip === 'CAPTION_V1') captionLesson(item, r);
            if (!teacher && task && ['UNIT', 'ENGLISH'].includes(r.kind)) {
              const href =
                '/zhiban/student/courses/' +
                params.get('course') +
                '/coursework?space=' +
                tenant +
                '&offering=' +
                offering +
                '#activity-' +
                task.id;
              if (r.kind === 'ENGLISH' || r.kind === 'UNIT')
                item.append(
                  button('检查配套自测与复习', () =>
                    run(async () => {
                      const linked = (await listPaths()).paths.find(
                        (p) => p.id === task.id && p.version === task.version && p.pin === r.anchor,
                      );
                      if (!linked) {
                        notice.textContent = '本项未开放配套自测，请使用原任务。';
                        item.append(el('p', notice.textContent));
                        return;
                      }
                      selectedPath = linked.id;
                      pathBox.open = true;
                      await renderPath();
                      pathBox.querySelector('summary').focus();
                    }),
                  ),
                );
              if (d.offline === 'ALLOW_TEXT')
                item.append(
                  button('下载讲义与课件文字版', () =>
                    run(async () => {
                      const file = await api(
                        base,
                        { type: 'OFFLINE_READING', id: r.id, revision: r.revision },
                        crypto.randomUUID(),
                      );
                      download(
                        [
                          file.title + ' v' + file.version,
                          file.chapter,
                          '发布标识 ' + file.publication,
                          d.title + ' v' + r.revision,
                          d.text,
                          '个人学习用静态文字。不含图片、音视频和交互。AI、提交与最新版本核对需要联网。',
                          file.text,
                        ].join('\n\n'),
                        '离线讲义.txt',
                      );
                    }),
                  ),
                );
              if (doc.unitId && doc.kind !== 'NATIVE' && d.offline === 'ALLOW_TEXT') {
                const exports = el('a', '到原单元查看下载与导出选项');
                exports.href =
                  '/zhiban/student/courses/' +
                  params.get('course') +
                  '/learning-center/' +
                  doc.unitId +
                  '?space=' +
                  tenant +
                  '&offering=' +
                  offering;
                item.append(exports);
              }
              const work = el('a', '打开原任务 · ' + task.title);
              work.href = href;
              const schedule = el('a', '到学习中心安排时间、查看反馈或求助');
              schedule.href = '/zhiban?space=' + tenant;
              item.append(
                el(
                  'p',
                  '短文可低带宽阅读。原附件依授权下载。AI、提交与预约需联网，补学不替代出勤，原任务规则仍适用。',
                ),
                work,
                schedule,
                button('就目标提问', () => {
                  q.value = doc.objective || doc.title;
                  q.focus();
                }),
                button('下载本版补学说明', () =>
                  run(async () => {
                    const fresh = (await loadItems()).records.find(
                      (t) => t.id === r.id && t.revision === r.revision && !t.stale,
                    );
                    if (!fresh) throw Error('版本已变化，请刷新。');
                    download(
                      d.title +
                        ' v' +
                        r.revision +
                        '\n' +
                        doc.title +
                        ' v' +
                        doc.version +
                        ' · ' +
                        doc.chapter +
                        '\n' +
                        d.text +
                        '\n仅供个人离线阅读。提交、AI 与最新版本需联网核对。',
                      '补学说明.txt',
                    );
                  }),
                ),
              );
            }
          }
          const action = (caption, cmd) =>
            button(caption, () => {
              if (confirm('确认' + caption + '？')) run(() => next(cmd, r));
            });
          if (r.kind === 'PRIOR' && r.mine && !teacher && r.state === 'RETURNED')
            item.append(button('补充材料并转为私人草稿', () => editor('PRIOR', r)));
          if ((r.mine && !teacher && r.state === 'PRIVATE') || (manage && r.state === 'DRAFT')) {
            item.append(
              r.kind === 'CORRECTION'
                ? el('p', '请在错题回看中修正本次错因。')
                : button('修改', () => {
                    if (r.kind !== 'WORK' || proofs.some((p) => p.id === r.data.proof))
                      return editor(r.kind, r);
                    run(async () => {
                      const fresh = await loadItems({ proofId: r.data.proof });
                      const latest = fresh.records.find((x) => x.id === r.id);
                      if (!latest || latest.stale || latest.revision !== r.revision) {
                        notice.textContent = '作品已变化，请刷新后再编辑。';
                        return;
                      }
                      proofs.push(fresh.proofs[0]);
                      editor(r.kind, latest);
                    });
                  }),
              action('删除', 'REMOVE'),
            );
            if (!r.stale && doc) {
              if (teacher) item.append(action('审核并发布', 'PUBLISH'));
              else if (['WORK', 'PRIOR'].includes(r.kind))
                item.append(
                  action(r.kind === 'WORK' ? '仅向本班教师分享说明' : '提交模拟申请', 'SHARE'),
                );
            }
          }
          if (manage && r.state === 'LIVE') item.append(action('撤下并转草稿', 'UNPUBLISH'));
          if (!teacher && ['SUBMITTED', 'REVIEWED'].includes(r.state))
            item.append(action('撤回授权', 'WITHDRAW'));
          if (teacher && r.state === 'SUBMITTED' && !r.stale) {
            const comment = el('textarea');
            item.append(
              label(
                r.kind === 'CORRECTION'
                  ? '建议修正的错因与复练方法'
                  : '说明核对意见或建议补充的证据',
                comment,
              ),
              button('提交教师意见', () =>
                run(() => next('REVIEW', r, { comment: comment.value })),
              ),
            );
          }
          if (
            teacher &&
            manage &&
            standard?.kind === 'MICRO' &&
            r.kind === 'WORK' &&
            !r.stale &&
            (r.state === 'SUBMITTED' || r.data.endorsement === 'TRIAL')
          ) {
            const msg = el('textarea'),
              retract = r.state === 'REVIEWED';
            item.append(
              label('模拟核验依据或撤销原因', msg),
              button(retract ? '撤销模拟核验' : '按模板核对（演练，不签发）', () => {
                if (!msg.value.trim()) {
                  msg.focus();
                  return;
                }
                if (confirm('仅记录技术演练结果，不产生正式学分或证书。'))
                  run(() => next(retract ? 'RETRACT' : 'ENDORSE', r, { comment: msg.value }));
              }),
            );
          }
          if (!teacher && r.kind === 'WORK' && !r.stale && doc)
            item.append(
              button('导出此项说明', () =>
                run(async () => {
                  const current = (await loadItems()).records.find(
                    (t) => t.id === r.id && t.revision === r.revision && !t.stale,
                  );
                  if (!current) throw Error('资料已变化，请刷新。');
                  download(
                    JSON.stringify(
                      {
                        scope: '本人整理，非认证',
                        title: d.title,
                        text: d.text,
                        contribution: d.place,
                        course: params.get('course'),
                        chapter: doc.chapter,
                        objective: doc.objective,
                        resource: doc.title,
                        version: doc.version,
                        submission: d.proof,
                        criterion: standard
                          ? {
                              title: standard.data.title,
                              version: standard.revision,
                              scope: '课程实践参考，不代表职业资质',
                            }
                          : null,
                        revision: r.revision,
                        checkedAt: Date.now(),
                      },
                      null,
                      2,
                    ),
                    '作品说明.json',
                  );
                }),
              ),
            );
        }
        if (!list.childElementCount) list.append(el('p', '没有符合条件的记录。'));
      }
      search.oninput = draw;
      filter.onchange = draw;
      draw();
      if (seed && !teacher && documents.some((s) => s.pin === seed)) editor('NOTE', null, seed);
    }
    function download(text, name) {
      const a = el('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
    library.append(
      el('summary', teacher ? '补学编排与成果审核' : '补学、笔记与作品'),
      notice,
      button('刷新记录', () => {
        if (discard()) run(() => libraryView());
      }),
      shelf,
    );
    library.ontoggle = () => {
      if (library.open && !shelf.childElementCount) run(() => libraryView());
    };
    bar.before(library);
    if (!teacher && location.hash.startsWith('#note-')) {
      const target = location.hash.slice(6);
      library.open = true;
      run(async () => {
        const { documents } = await query('CATALOG');
        const match = documents.find((d) => d.id + '_' + d.publication === target);
        await libraryView(match?.pin, match ? '' : '资料已换版或无法定位，请重新核对。');
      });
    } else if (location.hash === '#collection') library.open = true;

    if (!teacher && /^#(practice|mistakes)-/.test(location.hash)) pathBox.open = true;
    root.append(box);
    if (!teacher)
      window.addEventListener(
        'hashchange',
        () => {
          if (stopped || busy) return;
          const anchor = /^#(practice|mistakes)-([a-f0-9-]{36})$/.exec(location.hash);
          if (anchor) {
            selectedPath = anchor[2];
            openedReview = false;
            pathBox.open = true;
            run(async () => {
              await renderPath();
              pathBox.querySelector('summary').focus();
            });
          } else if (location.hash === '#collection' && discard()) {
            library.open = true;
            run(async () => {
              await libraryView();
              library.querySelector('summary').focus();
            });
          }
        },
        { signal: abort.signal },
      );
  }
  courseKnowledge();
  const layout = el('div', undefined, 'tutor-layout'),
    left = el('section', undefined, 'tutor-panel'),
    right = el('section', undefined, 'tutor-panel');
  layout.append(left, right);
  root.append(layout);
  const title = el('input'),
    source = el('select'),
    style = el('select');
  style.append(new Option('AI 辅导', 'TUTOR'), new Option('AI 学习伙伴', 'PEER'));
  style.setAttribute('aria-label', '对话方式');
  title.maxLength = 120;
  title.placeholder = '例如：复习串联电路';
  title.setAttribute('aria-label', '新对话标题');
  source.setAttribute('aria-label', '引用已发布讲义');
  source.append(new Option('不引用讲义，进行概念辅导', ''));
  for (const n of [title, source, style])
    n.addEventListener('input', () => dirty('new', !!title.value || !!source.value));
  const lookup = el('section', undefined, 'tutor-lookup'),
    keyword = el('input'),
    results = el('div');
  keyword.type = 'search';
  keyword.maxLength = 80;
  keyword.placeholder = '输入讲义中的关键词';
  keyword.setAttribute('aria-label', '检索所选讲义');
  results.setAttribute('role', 'status');
  let searchSeq = 0;
  const resetLookup = () => {
    searchSeq++;
    lookup.hidden = !source.value;
    keyword.value = '';
    find.disabled = false;
    results.replaceChildren();
  };
  const find = button('查找', async () => {
    if (!keyword.value.trim()) {
      keyword.focus();
      return;
    }
    const seq = ++searchSeq;
    const selected = source.selectedOptions[0];
    find.disabled = true;
    results.textContent = '正在核对发布版本…';
    try {
      const data = await api(
        base,
        {
          type: 'FIND_SOURCE',
          mode,
          resourceId: selected.value,
          publicationId: selected.dataset.version,
          query: keyword.value.trim(),
        },
        crypto.randomUUID(),
      );
      if (seq !== searchSeq || stopped) return;
      results.replaceChildren(
        el(
          'p',
          data.matches.length
            ? '第 ' + data.publicationNo + ' 版 · 最多展示 6 处'
            : '本版没有匹配的文字。',
          'tutor-meta',
        ),
      );
      for (const m of data.matches) {
        const a = el('a', data.native ? '打开原生课件' : '查看原文 · 第 ' + m.page + ' 页');
        const args = new URLSearchParams({ tenant, offering });
        a.href = data.native
          ? '/zhiban/native-published?' +
            args +
            '&resource=' +
            data.resourceId +
            '&publication=' +
            data.publicationId +
            (Number.isSafeInteger(m.page) && m.page > 0 ? '#scene-' + m.page : '')
          : '/zhiban/content?' +
            args +
            '#lecture-' +
            data.resourceId +
            '-' +
            data.publicationId +
            '-p' +
            m.page;
        a.target = '_blank';
        a.rel = 'noopener';
        const excerpt = el('p');
        const start = Math.min(120, m.offset);
        excerpt.append(
          m.text.slice(Math.max(0, start - 36), start),
          el('mark', m.text.slice(start, start + keyword.value.trim().length)),
          m.text.slice(
            start + keyword.value.trim().length,
            start + keyword.value.trim().length + 62,
          ),
        );
        results.append(excerpt, a);
      }
    } catch (e) {
      if (seq !== searchSeq) return;
      results.textContent = '资料不可用或版本已变化，请刷新后重新选择。';
      if (e.blocked) fail(e);
    } finally {
      if (seq === searchSeq) find.disabled = false;
    }
  });
  keyword.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      find.click();
    }
  };
  keyword.oninput = () => {
    searchSeq++;
    results.replaceChildren();
    find.disabled = false;
  };
  source.addEventListener('change', resetLookup);
  lookup.append(keyword, find, results);
  resetLookup();
  let supportDraft = null,
    supportContextCard = null;
  const create = button('新建私人对话', async () =>
    act(create, async () => {
      const result = await post({
        type: 'CREATE_SESSION',
        mode,
        title: title.value,
        resourceId: source.value || null,
        ...(policy.peer_enabled !== undefined ? { style: style.value } : {}),
      });
      dirty('new', false);
      title.value = '';
      source.value = '';
      resetLookup();
      await select(result.id);
      if (supportDraft) {
        question.value = supportDraft;
        supportDraft = null;
        dirty('question', true);
      }
    }),
  );
  create.classList.add('tutor-primary');
  const sessions = el('div', undefined, 'tutor-sessions'),
    pager = el('div', undefined, 'tutor-actions');
  const prev = button('上一页', async () => {
      if (page) {
        page--;
        after = cursors[page];
        await refreshList();
      }
    }),
    next = button('下一页', async () => {
      page++;
      after = cursors[page];
      await refreshList();
    });
  pager.append(prev, next);
  left.append(
    el('h2', '我的课程对话'),
    label('对话方式', style),
    label('对话主题', title),
    label('讲义上下文', source),
    lookup,
    el('p', '只引用可访问的已发布文字。图片、互动页和超长讲义暂不作为辅导上下文。', 'tutor-meta'),
    create,
    sessions,
    pager,
  );
  const heading = el('h2', '选择或新建对话'),
    reference = el('p', '', 'tutor-meta'),
    messages = el('div'),
    question = el('textarea');
  question.maxLength = 2000;
  question.setAttribute('aria-label', '向 AI 提问');
  question.placeholder = '写下你的疑问，也可以说明已经尝试过的思路。';
  question.addEventListener('input', () => dirty('question', !!question.value || !!pending));
  const send = button('发送问题', async () =>
    act(send, async () => {
      if (!pending)
        pending = {
          key: crypto.randomUUID(),
          payload: {
            type: 'ASK',
            mode,
            id: selected,
            revision: session.revision,
            message: question.value,
          },
        };
      dirty('question', true);
      await post(pending.payload, pending.key);
      pending = null;
      question.value = '';
      dirty('question', false);
      await refreshSession();
    }),
  );
  send.classList.add('tutor-primary');
  const cancel = button('停止生成', async () =>
    act(cancel, async () => {
      const run = messages.dataset.running;
      if (run) await post({ type: 'CANCEL', mode, id: selected, turnId: run });
      await refreshSession();
    }),
  );
  const close = button('结束此对话', async () =>
    act(close, async () => {
      if (pending) {
        alert.textContent = '请先重试确认上一条提交结果。';
        return;
      }
      if (question.value && !confirm('结束对话会放弃尚未发送的问题，是否继续？')) return;
      await post({ type: 'CLOSE_SESSION', mode, id: selected, revision: session.revision });
      question.value = '';
      dirty('question', false);
      await refreshSession();
      await refreshList();
    }),
  );
  const compose = el('div', undefined, 'tutor-compose');
  const composeActions = el('div', undefined, 'tutor-actions');
  composeActions.append(send, cancel, close);
  compose.append(
    label('问题（最多 2000 字）', question),
    composeActions,
    el(
      'p',
      '每个对话最多 30 次提问；每人每教学班同时生成一条。停止或网络中断不保证供应商侧不计费。',
      'tutor-meta',
    ),
  );
  right.append(heading, reference, messages, compose);
  compose.hidden = true;
  async function api(path, payload, key) {
    const headers = { 'x-zhiban-request': 'identity-v1' },
      signal = AbortSignal.any([
        abort.signal,
        AbortSignal.timeout(['KNOWLEDGE', 'UNIT_DRAFT'].includes(payload?.type) ? 70000 : 12000),
      ]);
    if (payload) {
      // Retry only a transient token read, never replay a write or treat a 503 as revocation.
      const token = () =>
        fetch('/api/zhiban/identity/csrf', { headers, cache: 'no-store', signal });
      let r = await token();
      if (r.status === 503) {
        const delay = Number(r.headers.get('Retry-After') || '1');
        if (delay >= 0 && delay <= 3) {
          await new Promise((resolve) => setTimeout(resolve, Math.max(500, delay * 1000)));
          r = await token();
        }
      }
      if (!r.ok) {
        const blocked = [401, 403].includes(r.status);
        throw Object.assign(
          Error(blocked ? '登录已失效。' : '暂时无法核验登录状态，本次未提交，请稍后重试。'),
          { blocked, status: r.status, definitive: true },
        );
      }
      headers['x-zhiban-csrf'] = (await r.json()).csrfToken;
      headers['content-type'] = 'application/json';
      headers['x-zhiban-command'] = key;
    }
    const r = await fetch(path, {
        method: payload ? 'POST' : 'GET',
        headers,
        cache: 'no-store',
        signal,
        ...(payload ? { body: JSON.stringify(payload) } : {}),
      }),
      data = await r.json();
    if (!r.ok)
      throw Object.assign(
        Error(
          [401, 403].includes(r.status)
            ? '账户、角色或课程关系已变化，请返回工作台。'
            : r.status === 404
              ? '此私人对话不可访问。'
              : r.status === 409
                ? '辅导设置、讲义或对话已变化，或已有问题正在生成。请核对最新状态；讲义更新后请新建对话。'
                : r.status === 400
                  ? '请检查必填文字；只支持最多 12000 字的已发布文字讲义。'
                  : '服务或模型暂不可用。提交结果不确定时请重试同一提交。',
        ),
        {
          status: r.status,
          blocked: [401, 403, 404].includes(r.status),
          definitive: r.status >= 400 && r.status < 500,
        },
      );
    if (mode === 'TEACHER' && typeof data.canManageContent === 'boolean') {
      policyBox.hidden = !data.canManageContent;
      const path = root.querySelector('.kb-path');
      if (path) path.hidden = policyBox.hidden;
    }
    return data;
  }
  const uncertainKeys = new Map();
  async function post(payload, key) {
    const intent = JSON.stringify(payload);
    key ??= uncertainKeys.get(intent) ?? crypto.randomUUID();
    uncertainKeys.set(intent, key);
    try {
      const result = await api(base, payload, key);
      uncertainKeys.delete(intent);
      return result;
    } catch (e) {
      if (e.definitive) uncertainKeys.delete(intent);
      if (e.definitive && payload === pending?.payload) {
        pending = null;
        dirty('question', !!question.value);
      }
      throw e;
    }
  }
  function fail(e) {
    alert.textContent = e.message;
    if (e.blocked) {
      stopped = true;
      root.querySelectorAll('.kb-practice,.kb-path,.kb-library').forEach((n) => n.remove());
      resetLookup();
      lookup.hidden = true;
      supportContextCard?.remove();
      supportDraft = null;
      question.value = '';
      messages.replaceChildren();
      sessions.replaceChildren();
      compose.hidden = true;
      create.disabled = true;
      policyBox.hidden = true;
    }
  }
  async function act(b, fn) {
    if (commandBusy) return;
    commandBusy = true;
    b.disabled = true;
    alert.textContent = '';
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      commandBusy = false;
      controls();
      if (!stopped && b !== send && b !== create && b !== cancel && b !== close) b.disabled = false;
    }
  }
  function updatePolicy(data) {
    policy = data.policy;
    capability = data.capability;
    status.textContent =
      (!policy.enabled
        ? '本班尚未开启 AI 辅导。'
        : !capability.ready
          ? 'AI 辅导暂不可用。'
          : [
              'AI 辅导已开启',
              capability.tools ? '讲义检索' : '文字辅导',
              capability.vision ? '图片解读' : '',
            ]
              .filter(Boolean)
              .join(' · ')) + (policy.guidance ? ' 教师提示：' + policy.guidance : '');
    policyConflict.textContent =
      policyDirty && policyBase !== policy.revision
        ? '辅导设置已被其他操作更新。输入已保留，请先核对或重新载入；保存不会静默覆盖新版本。'
        : '';
    peerEnabled.disabled = policy.peer_enabled === undefined;
    style.options[1].disabled = !policy.peer_enabled;
    if (!policy.peer_enabled) style.value = 'TUTOR';
    if (!policyDirty) {
      enabled.checked = policy.enabled;
      peerEnabled.checked = policy.peer_enabled === true;
      guidance.value = policy.guidance;
    }
    controls();
  }
  function controls() {
    const running = !!messages.dataset.running,
      open = session?.state === 'OPEN';
    create.disabled = stopped || commandBusy || !policy.enabled;
    send.disabled =
      stopped ||
      commandBusy ||
      !open ||
      running ||
      !policy.enabled ||
      (session?.style === 'PEER' && !policy.peer_enabled) ||
      !capability.ready;
    send.textContent = pending ? '重试同一提交' : '发送问题';
    question.disabled = stopped || !!pending || !open;
    cancel.hidden = !running;
    cancel.disabled = stopped || commandBusy;
    close.disabled = stopped || commandBusy || !open;
  }
  async function refreshList() {
    const data = await api(
      base + '?' + new URLSearchParams({ mode, ...(after ? { cursor: after } : {}) }),
    );
    updatePolicy(data);
    sessions.replaceChildren();
    for (const s of data.rows) {
      const b = button(
        s.title +
          (s.style === 'PEER' ? ' · AI 学习伙伴' : ' · AI 辅导') +
          (s.state === 'CLOSED' ? ' · 已结束' : ''),
        () => select(s.id),
      );
      b.setAttribute('aria-current', String(s.id === selected));
      sessions.append(b);
    }
    if (!data.rows.length) sessions.append(el('p', '还没有对话。', 'tutor-meta'));
    cursors[page + 1] = data.next;
    prev.disabled = page === 0;
    next.disabled = !data.next;
    const old = source.value;
    source.replaceChildren(new Option('不引用讲义，进行概念辅导', ''));
    for (const r of data.resources) {
      const option = new Option(`${r.title} · 发布第 ${r.publicationNo} 版`, r.id);
      option.dataset.version = r.publicationId;
      source.append(option);
    }
    source.value = old;
    resetLookup();
  }
  async function refreshSession() {
    if (!selected) return;
    const expected = selected,
      data = await api(base + '?' + new URLSearchParams({ mode, id: selected }));
    if (expected !== selected) return;
    session = data.session;
    updatePolicy(data);
    heading.textContent =
      session.title +
      (session.style === 'PEER' ? ' · AI 学习伙伴' : ' · AI 辅导') +
      (session.state === 'CLOSED' ? ' · 已结束' : '');
    reference.textContent = session.source
      ? `固定讲义：${session.source.title} · 发布第 ${session.source.publicationNo} 版。更换或重新发布讲义后，请新建对话。`
      : '未引用讲义；回答不会读取其他课程数据。';
    messages.replaceChildren();
    delete messages.dataset.running;
    const states = {
      RUNNING: '正在生成…',
      FAILED: '生成失败，可重新提问。',
      CANCELLED: '已停止，未交付回答。',
      BLOCKED: '权限、讲义或教师设置变化，回答未交付。请核对后新建对话。',
      EXPIRED: '生成已过期；服务不会自动重发。',
    };
    for (const t of data.rows) {
      const block = el('article', undefined, 'tutor-turn');
      block.append(el('p', '我：' + t.question, 'tutor-text tutor-question'));
      if (t.state === 'COMPLETED') {
        block.append(
          el('p', 'AI 学习建议', 'tutor-meta'),
          el('div', t.answer, 'tutor-text tutor-answer'),
        );
      } else block.append(el('p', states[t.state] ?? '未完成', 'tutor-meta'));
      if (t.model && t.state === 'COMPLETED')
        block.append(el('p', `${t.model.provider} / ${t.model.model}`, 'tutor-meta'));
      if (t.state === 'RUNNING') messages.dataset.running = t.id;
      messages.append(block);
    }
    if (!data.rows.length) messages.append(el('p', '从一个具体疑问开始。', 'tutor-meta'));
    compose.hidden = false;
    controls();
  }
  async function select(id) {
    if (id === selected) return;
    if (pending) {
      alert.textContent = '请先重试确认上一条提交结果。';
      return;
    }
    if (question.value && !confirm('切换对话会放弃尚未发送的问题，是否继续？')) return;
    selected = id;
    question.value = '';
    dirty('question', false);
    history.replaceState(null, '', '#session-' + id);
    await refreshSession();
    await refreshList();
  }
  async function refresh() {
    await refreshList();
    await refreshSession();
  }
  async function loadProjectSupport() {
    const match = /^#pbl-support-([0-9a-f-]{36}):([0-9a-f-]{36}):(PEER|TUTOR)$/.exec(location.hash);
    if (!match || mode !== 'STUDENT') return;
    const data = await api(
      `/api/zhiban/pbl/${tenant}/offerings/${offering}?` +
        new URLSearchParams({ group: match[1], request: match[2], kind: 'SUPPORT' }),
    );
    const record = data.rows[0];
    if (!record) throw Error('这条项目求助当前不可访问。');
    const context = el('section', undefined, 'tutor-panel');
    supportContextCard = context;
    context.append(el('h2', '本次项目学习困难'), el('p', record.facts.difficulty));
    const explanation = el('p', '可自行决定是否将这段困难带入私人对话。', 'tutor-meta');
    context.append(explanation);
    const prepare = button('带入本次困难', () => {
      if (!policy.enabled || (match[3] === 'PEER' && !policy.peer_enabled)) {
        explanation.textContent = '本班对应 AI 服务当前未开启，请返回项目联系教师。';
        return;
      }
      const text =
        record.facts.difficulty + '\n请结合我已尝试的方法，帮助我确定一个可执行的下一步。';
      if (selected) {
        if (question.value) {
          explanation.textContent = '请先处理当前尚未发送的问题。';
          return;
        }
        question.value = text;
        dirty('question', true);
      } else {
        supportDraft = text;
        title.value = '项目学习支持';
        style.value = match[3];
        dirty('new', true);
      }
      explanation.textContent = selected
        ? '困难已带入问题草稿，核对后可发送。'
        : '已准备对话主题和困难草稿，创建私人对话后可核对发送。';
    });
    context.append(prepare);
    const back = el('a', '返回项目学习支持');
    back.href =
      `/zhiban/student/courses/${params.get('course')}/pbl?` +
      new URLSearchParams({ space: tenant, offering }) +
      '#group-' +
      match[1];
    context.append(back);
    layout.before(context);
  }
  try {
    const match = /^#session-([0-9a-f-]{36})$/.exec(location.hash);
    selected = match ? match[1] : null;
    await refresh();
    await loadProjectSupport();
    root.setAttribute('aria-busy', 'false');
  } catch (e) {
    fail(e);
    root.setAttribute('aria-busy', 'false');
  }
  const timer = setInterval(async () => {
    if (stopped || reading || commandBusy) return;
    reading = true;
    try {
      if (selected) await refreshSession();
      else {
        const data = await api(base + '?mode=' + mode);
        updatePolicy(data);
      }
    } catch (e) {
      fail(e);
    } finally {
      reading = false;
    }
  }, 2500);
  window.addEventListener(
    'pagehide',
    () => {
      stopped = true;
      root.querySelectorAll('.kb-practice,.kb-path,.kb-library').forEach((n) => n.remove());
      resetLookup();
      lookup.hidden = true;
      clearInterval(timer);
      abort.abort();
    },
    { once: true },
  );
})();

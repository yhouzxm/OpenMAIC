/* Course-scoped native generation; output remains private until explicitly adopted and published. */
(async () => {
  const course = window.zhibanCoursePage;
  if (!course || !(await course.ready) || document.body.dataset.courseSurface !== 'content') return;
  if (/^\/zhiban\/teacher\/courses\/[^/]+\/resources$/.test(location.pathname)) return;
  const p = new URLSearchParams(course.query);
  if (p.get('role') !== 'teacher') return;
  const base = `/api/zhiban/content/${p.get('tenant')}/offerings/${p.get('offering')}/ai`;
  const chapterId = course.authoringEntry
    ? new URLSearchParams(location.search).get('chapter')
    : null;
  let quizMode = false;
  const el = (tag, text) => {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    return n;
  };
  const panel = el('section');
  panel.className = 'lesson-panel';
  panel.setAttribute('aria-label', '教师 AI 备课');
  const nativeEntry = el('a', '打开原生备课工作台');
  nativeEntry.className = 'button secondary';
  nativeEntry.href = `/zhiban/native-workbench?tenant=${p.get('tenant')}&offering=${p.get('offering')}${p.get('course') ? '&returnCourse=' + p.get('course') : ''}`;
  if (chapterId) nativeEntry.href += '&returnChapter=' + chapterId;
  const heading = el('header');
  heading.className = 'lesson-heading';
  const intro = el('div');
  intro.append(el('h2', 'AI 备课'));
  const chapterContext = el('p');
  if (chapterId) {
    const back = el('a', '← 返回原章');
    back.href = course.href() + '#chapter-' + chapterId;
    intro.replaceChildren(back, el('h2', '章节 AI 备课'), chapterContext);
    chapterContext.textContent = '正在读取章节…';
  }
  heading.append(intro, nativeEntry);
  const root = document.querySelector('#root');
  const workspace = el('div');
  workspace.className = 'course-panel lesson-workspace';
  workspace.setAttribute('role', 'main');
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', '课程资源编辑区');
  root.before(workspace);
  if (course.authoringEntry) {
    const library = el('details');
    library.className = 'lesson-library';
    library.open = /^#(?:resource|material|lecture)-/.test(location.hash);
    library.append(el('summary', '手工编辑与课程资源'), root);
    window.addEventListener(
      'zhiban:open-content-draft',
      () => {
        library.open = true;
      },
      true,
    );
    workspace.classList.add('lesson-workspace-dedicated');
    workspace.append(panel, library);
    panel.append(heading);
  } else {
    const disclosure = el('details');
    disclosure.append(el('summary', '使用 AI 备课'), heading);
    workspace.append(root, panel);
    panel.append(disclosure);
  }
  const notice = el('p'),
    status = el('p');
  notice.className = 'lesson-model-note';
  notice.setAttribute('role', 'status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.setAttribute('aria-atomic', 'true');
  const label = el('label', '备课要求'),
    brief = el('textarea');
  brief.setAttribute('aria-label', '备课要求');
  brief.required = true;
  brief.minLength = 5;
  brief.maxLength = 8000;
  brief.rows = 6;
  const handoutExample = '例如：围绕传感器读数和交接记录，讲清如何比较数据并写出复核建议。';
  brief.placeholder = handoutExample;
  const lengthHint = el('span');
  lengthHint.className = 'zb-brief-count';
  lengthHint.id = 'lesson-brief-length';
  brief.setAttribute('aria-describedby', lengthHint.id);
  const updateLength = () => {
    lengthHint.textContent = brief.value.length + ' / ' + brief.maxLength;
  };
  brief.addEventListener('input', updateLength);
  updateLength();
  label.append(brief, lengthHint);
  const start = el('button', '生成讲义草稿'),
    refresh = el('button', '刷新生成任务');
  start.className = 'button primary';
  refresh.className = 'button secondary';
  const kindLabel = el('label', '生成内容类型'),
    kind = el('select');
  kind.setAttribute('aria-label', '生成内容类型');
  for (const [value, title] of [
    ['handout', '文字讲义'],
    ['quiz', '课程测验'],
  ]) {
    const option = el('option', title);
    option.value = value;
    kind.append(option);
  }
  kindLabel.append(kind);
  kind.onchange = () => {
    if (busy || pending) {
      kind.value = quizMode ? 'quiz' : 'handout';
      return;
    }
    quizMode = kind.value === 'quiz';
    start.textContent = quizMode ? '生成测验草稿' : '生成讲义草稿';
    brief.placeholder = quizMode
      ? '例如：围绕传感器读数设计 5 道题，考查数据比较和故障复核。'
      : handoutExample;
    void act(load);
  };
  const list = el('div');
  const adoptedEditors = el('section'),
    openedQuizzes = new Map();
  const controls = el('form');
  controls.className = 'lesson-generation-controls';
  const actions = el('div');
  actions.className = 'lesson-generation-actions';
  start.type = 'submit';
  start.disabled = true;
  refresh.type = 'button';
  const manual = el('button', '手工编辑讲义');
  manual.type = 'button';
  manual.className = 'button secondary';
  manual.onclick = () => {
    const library = workspace.querySelector('.lesson-library');
    if (library) library.open = true;
    root.scrollIntoView({ block: 'start' });
    root.querySelector('input,button')?.focus({ preventScroll: true });
  };
  actions.append(start);

  const kb = el('details'),
    keyInput = el('input'),
    search = el('button', '检索备课资料'),
    output = el('div');
  kb.className = 'lesson-sources';
  search.type = 'button';
  keyInput.maxLength = 240;
  keyInput.placeholder = '输入知识点';
  keyInput.setAttribute('aria-label', '备课知识点');
  output.setAttribute('role', 'status');
  kb.append(el('summary', '引用本班知识'), keyInput, search, output);
  const lookup = (query) =>
    api(
      { type: 'KNOWLEDGE', mode: 'TEACHER', action: 'PREPARE', query, style: '专业讲解' },
      crypto.randomUUID(),
    );
  const selectedSources = new Map();
  const citations = el('div');
  const syncSelected = () => {
    citations.replaceChildren();
    for (const [pin, ref] of selectedSources) {
      const remove = el('button', '移除引用');
      remove.type = 'button';
      remove.onclick = () => {
        if (!busy) {
          selectedSources.delete(pin);
          syncSelected();
        }
      };
      const row = el('p', ref.label + ' ');
      row.append(remove);
      citations.append(row);
    }
    course.setDirty('lesson-brief', !!brief.value || selectedSources.size > 0, panel);
  };
  search.onclick = async () => {
    const query = keyInput.value.trim();
    if (!query) {
      keyInput.focus();
      return;
    }
    output.textContent = '正在核对已发布资料…';
    search.disabled = true;
    try {
      const data = await lookup(query);
      output.textContent = data.conflict
        ? '资料数值存在差异，核实前请勿采用。'
        : data.sources.length
          ? '请选择要加入备课要求的原文。'
          : '本班暂无匹配原文。';
      if (data.approved) output.append(el('p', '教师审定 · ' + data.approved.explanation));
      for (const s of data.sources) {
        const ref = s.title + ' · v' + s.version + ' · ' + s.location;
        const adopt = el('button', '加入备课要求');
        adopt.type = 'button';
        adopt.disabled = data.conflict;
        adopt.onclick = () => {
          if (busy) return;
          if (selectedSources.size >= 3 && !selectedSources.has(s.pin)) {
            output.textContent = '最多选择 3 份资料，请先移除一份。';
            return;
          }
          selectedSources.set(s.pin, { query, location: s.location, label: ref });
          syncSelected();
        };
        output.append(el('strong', ref), el('p', s.text), adopt);
        if (Number.isSafeInteger(s.page) && s.page > 0 && ['LECTURE', 'NATIVE'].includes(s.kind)) {
          const link = el('a', '核对第 ' + s.page + ' 页');
          const args = new URLSearchParams({
            tenant: p.get('tenant'),
            offering: p.get('offering'),
          });
          if (s.kind === 'NATIVE') {
            args.set('resource', s.id);
            args.set('publication', s.publication);
            link.href = '/zhiban/native-published?' + args + '#scene-' + s.page;
          } else
            link.href =
              '/zhiban/content?' + args + '#lecture-' + s.id + '-' + s.publication + '-p' + s.page;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          output.append(link);
        }
      }
    } catch {
      output.textContent = '资料读取失败，请核对任教权限后重试。';
    } finally {
      search.disabled = false;
    }
  };
  keyInput.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      search.click();
    }
  };
  const usePlan = el('button', '引用本章学习安排');
  usePlan.type = 'button';
  usePlan.className = 'button secondary';
  usePlan.hidden = true;
  controls.append(kindLabel, usePlan, label, kb, citations, actions);
  const studio = el('details');
  studio.className = 'lesson-design';
  const legend = el('summary', '教学设计 · 从课程材料起草');
  const field = (name, options) => {
    const wrap = el('label', name);
    const input = el(options ? 'select' : 'input');
    if (options) for (const title of options) input.append(el('option', title));
    else input.maxLength = 100;
    input.setAttribute('aria-label', name);
    wrap.append(input);
    return [wrap, input];
  };
  const [modeLabel, mode] = field('设计模式', [
    '快速备课',
    '完整教学设计',
    '项目式教学',
    '智能交互课堂',
    '碎片化微课',
  ]);
  const hints = [
    '核心讲义、案例、自测',
    '目标、教学流程、实践、评价和支持',
    '项目情境、分阶段任务、成果及量规',
    '角色提问、互动场景、即时练习',
    '短单元、异步自测和续学',
  ];
  const conditions = el('details');
  conditions.append(el('summary', '学情与教学条件（选填）'));
  const inputs = [
    '学习者类型与基础',
    '工作经验与应用情境',
    '可用分钟数',
    '教学课时',
    '授课方式',
    '终端与实践设备',
    '支持需求',
    '评价方式',
  ].map((name) => {
    const [wrap, input] = field(
      name,
      name === '授课方式' ? ['未指定', '在线', '面授', '混合'] : null,
    );
    if (name === '可用分钟数') {
      input.type = 'number';
      input.min = 1;
      input.max = 1440;
    }
    conditions.append(wrap);
    return input;
  });
  const designNames = {
    analysis: '教材分析与重难点',
    objective: '教学目标',
    steps: '活动与时间安排',
    example: '讲义要点与案例',
    task: '文字实践任务',
    criteria: '评价依据',
    support: '学习支架',
    review: '改进建议',
  };
  const designButton = (name, fn) => {
    const b = el('button', name);
    b.type = 'button';
    b.className = 'button secondary';
    b.onclick = fn;
    return b;
  };
  const designNotice = el('p'),
    candidate = el('section'),
    editor = el('section'),
    findings = el('p');
  designNotice.setAttribute('role', 'status');
  findings.setAttribute('role', 'status');
  const scope = el('select');
  scope.setAttribute('aria-label', '起草范围');
  scope.append(el('option', '完整方案'));
  const editors = {};
  let accepted = '',
    bound = '',
    baseline = '',
    job = null;
  const chosen = () =>
    Array.from(selectedSources, ([pin, { query, location }]) => ({ pin, query, location }));
  const values = () =>
    Object.fromEntries(Object.entries(editors).map(([k, n]) => [k, n.value.trim()]));
  const context = () =>
    [
      mode.value,
      hints[mode.selectedIndex],
      ...inputs
        .filter((n) => n.value && n.value !== '未指定')
        .map((n) => n.getAttribute('aria-label') + '：' + n.value),
    ].join(' · ');
  const stamp = () => JSON.stringify([values(), context(), brief.value, chosen()]);
  const check = () => {
    const d = values(),
      warnings = [];
    const missing = Object.keys(d).filter((k) => !d[k]);
    if (missing.length) warnings.push('待补充：' + missing.map((k) => designNames[k]).join('、'));
    if (!selectedSources.size || bound !== JSON.stringify(chosen()))
      warnings.push('引用已变动，请按当前材料重新起草');
    if (
      !/列出|写出|比较|核对|说明|分析|判断|设计|识别|计算|完成|记录|复核|解释|区分|描述|操作|诊断/.test(
        d.objective,
      )
    )
      warnings.push('目标建议使用可观察的动作');
    if (baseline && baseline !== d.objective)
      warnings.push('已修改目标，请复核讲义、活动、评价和学习支架');
    for (const k of ['example', 'task', 'criteria']) {
      if (
        !Array.from(d.objective.matchAll(/[\u4e00-\u9fff]{2,}/g)).some(([word]) =>
          Array.from(word).some((_, i) => i > 0 && d[k].includes(word.slice(i - 1, i + 1))),
        )
      )
        warnings.push(designNames[k] + '与目标缺少共同关键词，请人工核对');
    }
    const mins = [...d.steps.matchAll(/(\d+)\s*分钟/g)].reduce((s, m) => s + Number(m[1]), 0);
    if (inputs[2].value && (!mins || mins > Number(inputs[2].value)))
      warnings.push('核对活动分段与可用时间');
    if (/手机|无设备/.test(inputs[5].value) && /电脑|设备|实物/.test(d.task))
      warnings.push('请核对手机或无设备替代路径');
    findings.textContent =
      warnings.join('。') || '字段齐全。请人工核对教学内容、资源依赖与评价要求。';
    return (
      !missing.length &&
      selectedSources.size &&
      bound === JSON.stringify(chosen()) &&
      inputs.every((n) => n.checkValidity())
    );
  };
  const invalidate = () => {
    accepted = '';
    course.setDirty('lesson-design', true, panel);
    if (!editor.hidden) check();
  };
  for (const [key, title] of Object.entries(designNames)) {
    const option = el('option', title);
    option.value = key;
    scope.append(option);
    const wrap = el('label', title),
      area = el('textarea');
    area.rows = 3;
    area.maxLength = 600;
    area.setAttribute('aria-label', title);
    editors[key] = area;
    wrap.append(area);
    editor.append(wrap);
  }
  editor.hidden = true;
  brief.required = true;
  brief.minLength = 5;
  const openDesign = (data, refs) => {
    for (const [k, v] of Object.entries(data)) editors[k].value = v;
    baseline = data.objective;
    bound = JSON.stringify(refs);
    editor.hidden = false;
    kb.open = false;
    conditions.open = false;
    studio.open = true;
    brief.required = false;
    brief.minLength = 0;
    brief.setCustomValidity('');
    invalidate();
  };
  const approve = designButton('检查并确认设计', () => {
    if (!check()) {
      designNotice.textContent = '请补齐字段、核对引用和可用时长。';
      return;
    }
    if (
      !confirm('已核对教学目标、活动、评价及学习条件？确认后可生成讲义或测验，仍需单独审核发布。')
    )
      return;
    accepted = stamp();
    designNotice.textContent =
      '已确认。请选择讲义或测验生成草稿。生成任务将保存这份设计，可从任务恢复或创建作业。';
  });
  editor.append(
    findings,
    approve,
    designButton('暂不使用设计', () => {
      if (!confirm('本次仅用备课要求和选定资料。尚未随任务保存的设计将丢失，继续吗？')) return;
      editor.hidden = true;
      brief.required = true;
      brief.minLength = 5;
      accepted = '';
      candidate.replaceChildren();
      designNotice.textContent = '';
      course.setDirty('lesson-design', false, panel);
    }),
  );
  const cancelDesign = designButton('取消起草', async () => {
    if (!job) return;
    try {
      await api({ ...job.body, type: 'CANCEL_DESIGN' }, job.key);
      job = null;
      designNotice.textContent = '已停止起草，原设计未改动。';
    } catch {
      designNotice.textContent = '取消未确认，请稍后重试。';
    }
  });
  cancelDesign.hidden = true;
  const draft = designButton('起草教学设计', async () => {
    if (job || busy || pending) return;
    if (!selectedSources.size) {
      kb.open = true;
      keyInput.focus();
      designNotice.textContent = '请先检索并选择本班已发布资料。';
      return;
    }
    if (!inputs.every((n) => n.reportValidity())) return;
    const part = scope.selectedIndex ? scope.value : null;
    if (part && (editor.hidden || bound !== JSON.stringify(chosen()))) {
      designNotice.textContent = '请先根据当前引用起草完整方案。';
      return;
    }
    const sources = chosen();
    const body = {
      type: 'DESIGN',
      requirement: [
        context(),
        brief.value,
        part
          ? '重点改进' +
            designNames[part] +
            '，保持其余内容一致。已有方案：' +
            JSON.stringify(values())
          : '',
      ].join('\n'),
      sources,
      ...(chapterId ? { chapterId } : {}),
    };
    const whenStarted = stamp();
    const current = { key: crypto.randomUUID(), body };
    job = current;
    draft.disabled = true;
    cancelDesign.hidden = false;
    designNotice.textContent = '正在分析已选材料，候选结果会单独显示…';
    candidate.replaceChildren();
    try {
      let r = await api(body, current.key);
      while (job === current && r.state === 'running') {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        if (job !== current) return;
        r = await api({ ...body, type: 'READ_DESIGN' }, current.key);
      }
      if (job !== current) return;
      if (r.state !== 'ready') throw Error('起草未完成，请重试或继续手工备课。原设计未改动。');
      candidate.append(el('h4', '待审核 · ' + r.model));
      const keys = part ? [part] : Object.keys(designNames);
      for (const k of keys) candidate.append(el('strong', designNames[k]), el('p', r.design[k]));
      candidate.append(
        designButton(part ? '仅替换' + designNames[part] : '采用候选设计', () => {
          if (whenStarted !== stamp()) {
            designNotice.textContent = '编辑区或引用已变化，请按当前内容重新起草。';
            return;
          }
          if (!editor.hidden && !confirm('替换选定内容并重新审核？已创建的任务不受影响。')) return;
          if (part) {
            editors[part].value = r.design[part];
            invalidate();
          } else openDesign(r.design, sources);
          candidate.replaceChildren();
          designNotice.textContent = '可逐项调整，核对后确认。';
        }),
      );
      designNotice.textContent = '候选内容尚未写入设计。请核对引用、时间及目标。';
    } catch (e) {
      designNotice.textContent = e.message;
    } finally {
      if (job === current) job = null;
      draft.disabled = false;
      cancelDesign.hidden = true;
    }
  });
  studio.addEventListener('input', (e) => {
    if (e.target !== scope) invalidate();
  });
  brief.addEventListener('input', () => {
    if (!editor.hidden) invalidate();
  });
  studio.append(
    legend,
    el(
      'p',
      '只填群体条件。请先引用本班资料，复杂图表、公式和音视频须人工核对。候选设计随生成任务保存。',
    ),
    modeLabel,
    conditions,
    scope,
    draft,
    cancelDesign,
    designNotice,
    candidate,
    editor,
  );
  controls.insertBefore(studio, actions);
  const launch = el('div');
  launch.className = 'lesson-launch';
  const destination = el('div');
  destination.className = 'lesson-destination';
  if (chapterId) destination.append(chapterContext);
  else {
    const choose = el('a', '选择章节');
    choose.href = course.href() + '#edit-outline';
    destination.append(el('strong', '保存到课程资源'), choose);
  }
  const create = el('button', '新建备课任务');
  create.className = 'button secondary';
  create.type = 'button';
  launch.append(create, manual);
  if (chapterId) manual.title = '手工讲义保存在课程资源，可从原章选用';

  const columns = el('div');
  columns.className = 'lesson-columns';
  const composer = el('section');
  composer.className = 'lesson-composer';
  composer.id = 'lesson-create';
  create.setAttribute('aria-controls', composer.id);
  function showComposer(open) {
    composer.hidden = !open;
    create.setAttribute('aria-expanded', String(open));
    create.textContent = open ? '收起备课表单' : '新建备课任务';
  }
  showComposer(!course.authoringEntry);
  create.onclick = () => {
    initial = false;
    showComposer(composer.hidden);
    if (!composer.hidden) brief.focus();
  };
  composer.append(controls);
  const queue = el('section');
  queue.className = 'lesson-queue';
  const queueHeader = el('header');
  queueHeader.append(el('h3', '备课任务'), refresh);
  const empty = el('p', '暂无备课任务。');
  empty.className = 'lesson-empty';
  empty.hidden = true;
  queue.append(queueHeader, status, empty, list);
  columns.append(composer, queue);
  heading.after(destination, launch, notice, columns, adoptedEditors);
  let initial = true;
  let busy = false,
    pending = null;
  const errors = {
    DESIGN_TOO_LONG: '设计与引用过长，请精简设计或减少引用。',
    DESIGN_LIMIT: '设计调用已达上限，请稍后再试。可继续编辑已有方案。',
    MODEL_CONFIGURATION_REQUIRED: 'AI 生成暂不可用，可继续手工编辑。',
    CHAPTER_REMOVED: '原章节已移除。请返回课程目录选择章节，已生成的任务可在课程 AI 备课中查看。',
    FORBIDDEN: '任教资格或登录状态已变化，请重新进入课程。',
    UNAUTHENTICATED: '登录已失效，请返回工作台。',
    GENERATION_NOT_COMPLETE: '生成尚未完成，暂不能采用。',
    UNSUPPORTED_GENERATED_CONTENT: '结果含未支持的场景或无效内容，不能采用。',
    QUIZ_OUTLINE_REQUIRED: '测验大纲须全部为quiz场景，请取消并重新生成。',
    CONFLICT: '源内容已变更或采用发生冲突，请重新审核当前结果。',
    GENERATED_PAGE_TOO_LONG: '生成页面文字过长，不能直接采用。请调整备课要求重新生成。',
  };
  async function api(body, key) {
    const headers = { 'x-zhiban-request': 'identity-v1' };
    if (body) {
      const csrf = await fetch('/api/zhiban/identity/csrf', { headers, cache: 'no-store' });
      if (!csrf.ok) throw Error(errors.UNAUTHENTICATED);
      headers['x-zhiban-csrf'] = (await csrf.json()).csrfToken;
      headers['Content-Type'] = 'application/json';
      headers['x-zhiban-command'] = key;
    }
    const params = new URLSearchParams();
    if (quizMode) params.set('kind', 'quiz');
    if (chapterId && !body) params.set('chapter', chapterId);
    const r = await fetch(
      body?.type === 'KNOWLEDGE'
        ? `/api/zhiban/tutor/${p.get('tenant')}/offerings/${p.get('offering')}`
        : base + (params.size ? '?' + params : ''),
      {
        headers,
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      },
    );
    const v = await r.json();
    if (!r.ok)
      throw Object.assign(
        Error(errors[v.error?.code] ?? '生成服务暂不可用，请保留要求并刷新任务。'),
        { definitive: r.status >= 400 && r.status < 500 },
      );
    return v;
  }
  const states = {
    preparing: '准备中',
    outlining: '生成大纲',
    awaiting_outline_confirmation: '待教师确认大纲',
    generating: '生成正文',
    paused: '已暂停，可重试',
    completed: '已生成，待审核采用',
    ended: '已取消',
  };
  function button(parent, text, work) {
    const b = el('button', text);
    b.type = 'button';
    b.className = 'button secondary';
    b.onclick = () => act(work);
    parent.append(b);
    return b;
  }
  async function act(work) {
    if (busy) return;
    busy = true;
    list.inert = true;
    panel.setAttribute('aria-busy', 'true');
    status.textContent = '处理中…';
    try {
      await work();
    } catch (e) {
      status.textContent = e.message;
    } finally {
      busy = false;
      list.inert = false;
      panel.removeAttribute('aria-busy');
    }
  }
  async function send(body) {
    const intent = JSON.stringify(body);
    if (pending && pending.intent !== intent)
      throw Error('上次操作结果尚未确认，请先重试原操作并刷新任务。');
    pending ??= { intent, key: crypto.randomUUID().replaceAll('-', '') };
    try {
      const result = await api(body, pending.key);
      pending = null;
      return result;
    } catch (e) {
      if (e.definitive || e.message === errors.MODEL_CONFIGURATION_REQUIRED) pending = null;
      throw e;
    }
  }
  async function load() {
    start.disabled = true;
    const v = await api();
    const plan = v.chapter?.plan;
    usePlan.hidden = !plan?.objective;
    if (plan?.objective) {
      usePlan.onclick = () => {
        if (busy || pending) return;
        const block = [
          '学习目标 · ' + plan.objective,
          plan.minutes ? '预计 ' + plan.minutes + ' 分钟' : '',
          plan.deliverable ? '学习成果 · ' + plan.deliverable : '',
          plan.criteria ? '评价依据 · ' + plan.criteria : '',
          quizMode
            ? '按目标设计由浅入深的练习，分别给出解析和常见错误提示。'
            : '先给出岗位情境，再分步示范，最后安排一次可以独立完成的练习和自检。',
        ]
          .filter(Boolean)
          .join('\n');
        if (!brief.value.includes(block)) {
          const next = [brief.value, block].filter(Boolean).join('\n');
          if (next.length > brief.maxLength) {
            status.textContent = '请先精简备课要求。';
            return;
          }
          brief.value = next;
          brief.dispatchEvent(new Event('input'));
        }
        brief.focus();
      };
    }
    if (v.chapter)
      chapterContext.textContent = `目标章节 · ${v.chapter.title}　｜　${v.publicationNo ? '学生当前可见目录 v' + v.publicationNo : '课程目录尚未发布'}`;
    list.replaceChildren();
    notice.dataset.modelReady = String(v.capability.ready);
    notice.textContent = v.capability.ready
      ? '生成内容将使用模型额度，可能产生费用。'
      : 'AI 生成暂不可用，可继续手工编辑。';
    start.disabled = !v.capability.ready;
    manual.classList.toggle('primary', !v.capability.ready);
    manual.classList.toggle('secondary', v.capability.ready);
    start.classList.toggle('primary', v.capability.ready);
    start.classList.toggle('secondary', !v.capability.ready);
    start.title = v.capability.ready ? '' : errors.MODEL_CONFIGURATION_REQUIRED;
    const needsReview = (run) => ['awaiting_outline_confirmation', 'completed'].includes(run.state);
    const reviewCount = v.runs.filter(needsReview).length;
    if (initial) {
      showComposer(!course.authoringEntry || (v.capability.ready && !reviewCount));
      initial = false;
    }
    queueHeader.firstChild.textContent = reviewCount
      ? '备课任务 · ' + reviewCount + ' 项待审核'
      : '备课任务';
    for (const run of [...v.runs].sort((a, b) => Number(needsReview(b)) - Number(needsReview(a)))) {
      const item = el('article');
      item.append(
        el(
          'h3',
          run.outline?.courseTitle ??
            run.input.requirement.split('教师要求：\n')[1]?.slice(0, 60) ??
            '备课任务',
        ),
      );
      item.append(
        el(
          'p',
          `${states[run.state] ?? run.state} · ${run.progress.scenesCompleted}/${run.progress.scenesTotal} 页`,
        ),
      );
      if (!run.chapterId) item.append(el('p', '保存到课程资源'));
      if (run.chapterId)
        item.append(el('p', run.chapterTitle ? '目标章节 · ' + run.chapterTitle : '原章节已移除'));
      for (const s of run.courseSources || [])
        item.append(el('p', '生成依据 · ' + s.title + ' · v' + s.version + ' · ' + s.location));
      if (run.design) {
        const summary = el('details');
        summary.append(el('summary', '已确认的教学设计'));
        for (const [k, title] of Object.entries(designNames))
          summary.append(el('strong', title), el('p', run.design[k]));
        button(summary, '从此设计继续备课', async () => {
          if (
            (!editor.hidden || selectedSources.size || brief.value) &&
            !confirm('用这份设计替换当前编辑区？')
          )
            return;
          selectedSources.clear();
          for (const ref of run.courseSources)
            selectedSources.set(ref.pin, {
              ...ref,
              label: ref.title + ' · v' + ref.version + ' · ' + ref.location,
            });
          syncSelected();
          brief.value =
            run.input.requirement.split('教师要求：\n')[1]?.split('\n教师核定的设计')[0] ||
            '请根据已有方案继续备课。';
          updateLength();
          showComposer(true);
          openDesign(run.design, chosen());
          studio.scrollIntoView({ block: 'start' });
        });
        button(summary, '创建文字作业草稿', async () => {
          const result = await send({ type: 'DESIGN_ACTIVITY', runId: run.id });
          const link = el('a', '编辑作业并核对发布');
          link.href =
            course.href('classrooms') +
            (run.chapterId ? '#review-' + run.chapterId + '-ACTIVITY-' + result.id : '');
          status.replaceChildren('已创建独立草稿。', link);
        });
        item.append(summary);
      }
      if (run.error) item.append(el('p', `原因：${run.error.errorCode}。重试将继续原生检查点。`));
      if (run.outline) {
        const outlines = el('ol');
        for (const o of run.outline.outlines) outlines.append(el('li', o.title ?? o.id));
        const outline = el('details');
        outline.open = run.state === 'awaiting_outline_confirmation';
        outline.append(el('summary', '查看大纲'), outlines);
        item.append(outline);
      }
      if (run.state === 'awaiting_outline_confirmation')
        button(item, '确认大纲并生成正文', async () => {
          await send({ type: 'CONFIRM', runId: run.id, outlineRevision: run.outline.revision });
          await load();
          status.textContent = '已确认大纲，请稍后刷新。';
        });
      if (run.state === 'paused')
        button(item, '重试生成', async () => {
          await send({ type: 'RETRY', runId: run.id });
          await load();
          status.textContent = '已提交重试。';
        });
      if (quizMode && run.state === 'completed')
        button(item, '审核生成测验', async () => {
          const preview = await send({ type: 'PREVIEW', runId: run.id });
          const box = el('section');
          box.append(
            el(
              'p',
              '仅采用为当前教学班正式测验草稿，使用原生单选／多选／简答。请核对题干、正确答案和分值；不会自动发布或替学生评分。',
            ),
          );
          box.append(el('h3', preview.title));
          for (const [index, question] of preview.content.questions.entries()) {
            const item = el('section');
            const type = { single: '单选', multiple: '多选', short_answer: '简答' }[question.type];
            item.append(el('h4', `${index + 1}. ${question.question}`));
            item.append(el('p', `${type} · ${question.points ?? 1} 分`));
            if (question.options) {
              const options = el('ul');
              for (const option of question.options)
                options.append(el('li', `${option.value}：${option.label}`));
              item.append(options);
            }
            item.append(
              el('p', `参考答案：${(question.answer ?? []).join('；') || '请教师补充核对'}`),
            );
            if (question.analysis) item.append(el('p', `解析：${question.analysis}`));
            box.append(item);
          }

          button(box, '采用为可编辑测验草稿', async () => {
            const result = await send({
              type: 'ADOPT',
              runId: run.id,
              sourceHash: preview.sourceHash,
            });
            if (run.chapterTitle) {
              location.assign(
                course.href('classrooms') + '#review-' + run.chapterId + '-ACTIVITY-' + result.id,
              );
              return;
            }
            if (openedQuizzes.has(result.id)) {
              openedQuizzes.get(result.id).scrollIntoView();
              return;
            }
            const editor = el('div');
            adoptedEditors.append(editor);
            openedQuizzes.set(result.id, editor);
            window.zhibanQuiz.render(p.get('tenant'), p.get('offering'), editor, {
              activity: result.id,
            });
            status.textContent =
              '已采用为独立测验草稿；请在下方审核保存并显式发布，再通过课程目录编排供学生学习。';
          });
          item.append(box);
        });
      if (!quizMode && run.state === 'completed')
        button(item, '审核生成讲义', async () => {
          const preview = await send({ type: 'PREVIEW', runId: run.id });
          const box = el('section');
          box.append(
            el(
              'p',
              '将采用为文字草稿：布局、媒体及讲解动作不随之采用；公式保留为可编辑纯文本，复杂写法保留 LaTeX 原式；比较符号转为全角文本。发布前请逐页检查。',
            ),
          );
          if (preview.omitted.length)
            box.append(el('p', `未采用的元素：${preview.omitted.join('、')}`));
          for (const [i, s] of preview.draft.slides.entries()) {
            box.append(el('h4', `第 ${i + 1} 页`));
            for (const e of s.elements) box.append(el('pre', e.text));
          }
          const adoptButton = button(box, '采用为可编辑讲义草稿', async () => {
            const result = await send({ type: 'ADOPT', runId: run.id });
            if (run.chapterTitle) {
              location.assign(
                course.href('resources') + '#review-' + run.chapterId + '-LECTURE-' + result.id,
              );
              return;
            }
            status.textContent = '已采用。请在讲义编辑器审核并显式发布。';
            const link = el('a', '打开已采用草稿');
            link.href =
              course.href(course.authoringEntry ? 'agents' : 'resources') +
              '#resource-' +
              result.id +
              '-draft';
            link.onclick = (event) => {
              if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
                return;
              event.preventDefault();
              // Fallback after a cancelled automatic switch: shell leave protection runs first.
              location.assign(link.href);
              location.reload();
            };
            box.append(link);
            window.dispatchEvent(
              new CustomEvent('zhiban:open-content-draft', { detail: { id: result.id } }),
            );
          });
          adoptButton.dataset.courseInPlace = 'content-adoption';
          item.append(box);
          status.textContent = '请审核文字，再决定是否采用。';
        });
      if (!['ended', 'completed'].includes(run.state))
        button(item, '取消任务', async () => {
          if (!confirm('取消此生成任务？已发生的模型调用不会退款。')) return;
          await send({ type: 'CANCEL', runId: run.id });
          await load();
          status.textContent = '已取消任务。';
        });
      list.append(item);
    }
    empty.hidden = v.runs.length > 0;
    status.textContent = '';
  }
  brief.addEventListener('input', () => {
    brief.setCustomValidity('');
    course.setDirty('lesson-brief', !!brief.value || selectedSources.size > 0, panel);
  });
  controls.onsubmit = (event) => {
    event.preventDefault();
    if (start.disabled || job || busy) return;
    if (!editor.hidden && (!check() || stamp() !== accepted)) {
      studio.open = true;
      designNotice.textContent = '请先检查并确认当前设计。';
      approve.focus();
      return;
    }
    if (brief.value.trim().length < 5 && editor.hidden) {
      brief.setCustomValidity('请填写至少 5 个字符的备课要求。');
      brief.reportValidity();
      return;
    }
    void act(async () => {
      const requirement = editor.hidden ? brief.value : brief.value + '\n' + context();
      const previous = stamp();
      const sources = chosen();
      brief.readOnly = true;
      try {
        await send({
          type: 'START',
          ...(editor.hidden ? {} : { design: values() }),
          requirement,
          ...(sources.length ? { sources } : {}),
          ...(chapterId ? { chapterId } : {}),
        });
      } finally {
        brief.readOnly = false;
      }
      if (previous !== stamp()) {
        await load();
        status.textContent = '任务已创建，已保留后续编辑。';
        return;
      }
      editor.hidden = true;
      brief.required = true;
      brief.minLength = 5;
      candidate.replaceChildren();
      designNotice.textContent = '';
      accepted = '';
      course.setDirty('lesson-design', false, panel);
      selectedSources.clear();
      citations.replaceChildren();
      brief.value = '';
      updateLength();
      course.setDirty('lesson-brief', false, panel);
      await load();
      status.textContent = '任务已创建，请稍后刷新并确认大纲。';
    });
  };
  refresh.onclick = () =>
    act(async () => {
      await load();
      status.textContent = '任务已刷新。';
    });
  await act(load);
})();

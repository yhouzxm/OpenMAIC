(async () => {
  if (window.zhibanCoursePage && !(await window.zhibanCoursePage.ready)) return;
  const root = document.getElementById('pbl'),
    q = new URLSearchParams(window.zhibanCoursePage?.query ?? location.search);
  const tenant = q.get('tenant'),
    offering = q.get('offering'),
    role = q.get('role'),
    teacher = role === 'teacher';
  if (
    ![tenant, offering].every((x) => /^[0-9a-f-]{36}$/.test(x ?? '')) ||
    !['teacher', 'student'].includes(role)
  ) {
    root.textContent = '请从课程工作区进入。';
    return;
  }
  const base = `/api/zhiban/pbl/${tenant}/offerings/${offering}`;
  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const note = el('p', '', 'pbl-note'),
    error = el('p', '', 'pbl-error'),
    nav = el('div', undefined, 'pbl-row'),
    body = el('section');
  error.setAttribute('role', 'alert');
  root.append(
    el('h1', teacher ? 'PBL 项目' : 'PBL 小组协作项目'),
    ...(teacher
      ? []
      : [
          el(
            'p',
            '共同编辑成果，全员确认同一版本后提交，教师评价公开给该次提交的成员。',
            'pbl-note',
          ),
        ]),
    note,
    error,
    nav,
    body,
  );
  let busy = false,
    dirty = false,
    dead = false,
    pending = null,
    current = { kind: 'projects', id: null, after: null },
    csrf = null;
  const requests = new Set();
  let sampleTimer,
    poll,
    queuedHash = null,
    lastHash = location.hash;
  const field = (name, value = '', kind = 'text') => {
    const n = el(kind === 'textarea' ? 'textarea' : 'input');
    if (kind !== 'textarea') n.type = kind;
    n.value = value;
    n.setAttribute('aria-label', name);
    return n;
  };
  const labelled = (parent, name, input) => {
    const l = el('label', name);
    l.append(input);
    parent.append(l);
    return input;
  };
  const check = (parent, name, checked = false) => {
    const n = field(name, '', 'checkbox');
    n.checked = checked;
    return labelled(parent, name, n);
  };
  const button = (name, work, parent) => {
    const b = el('button', name);
    b.type = 'button';
    b.onclick = () => void run(work);
    parent?.append(b);
    return b;
  };
  const panel = (title, parent = body) => {
    const x = el('section', undefined, 'pbl-panel');
    if (title) x.append(el('h2', title));
    parent.append(x);
    return x;
  };
  const courseGuard = typeof window.zhibanCoursePage?.setDirty === 'function';
  const syncDirty = () => {
    if (courseGuard)
      window.zhibanCoursePage.setDirty('pbl-collaboration', dirty || !!pending, root);
  };
  let nonSupportDirty = false;
  const changed = (support = false) => {
    if (support !== true) nonSupportDirty = true;
    dirty = true;
    syncDirty();
    note.textContent = '有未保存内容；刷新或离开前请先保存。';
  };
  const discard = () => !dirty || confirm('有未保存内容，确定放弃并切换页面吗？');
  const api = async (path = '', command, key, endpoint = base) => {
    const ac = new AbortController();
    requests.add(ac);
    try {
      if (command && !csrf) {
        const r = await fetch('/api/zhiban/identity/csrf', {
          credentials: 'same-origin',
          headers: { 'x-zhiban-request': 'identity-v1' },
          signal: ac.signal,
        });
        csrf = (await r.json()).csrfToken;
        if (!r.ok) throw { status: r.status };
      }
      const r = await fetch(endpoint + path, {
        method: command ? 'POST' : 'GET',
        credentials: 'same-origin',
        signal: ac.signal,
        headers: {
          'x-zhiban-request': 'identity-v1',
          ...(command
            ? { 'content-type': 'application/json', 'x-zhiban-csrf': csrf, 'x-zhiban-command': key }
            : {}),
        },
        ...(command ? { body: JSON.stringify(command) } : {}),
      });
      const value = await r.json();
      if (!r.ok) throw { status: r.status, code: value.error?.code ?? value.code };
      if (dead) throw Error('session changed');
      return value;
    } finally {
      requests.delete(ac);
    }
  };
  const send = async (command) => {
    if (
      command.type !== 'PROJECT_STEP' &&
      root.querySelector('.pbl-exchange[data-editing]') &&
      !confirm('交接区有未提交的说明，继续会放弃这些输入。')
    )
      throw { code: 'EXCHANGE_RETAINED' };
    const studyEdit = root.querySelector('form[data-study-dirty]');
    const research = [
      'CREATE_STUDY',
      'SET_STUDY_PHASE',
      'SET_STUDY_ARM',
      'STUDY_CONSENT',
      'STUDY_DECLINE',
      'STUDY_SURVEY',
      'STUDY_MOMENT',
      'STUDY_WITHDRAW',
      'REVIEW_STUDY',
      'EXPORT_STUDY',
    ].includes(command.type);
    if (studyEdit && !research && !confirm('研究表单有未保存输入，继续会放弃这些输入。'))
      throw { code: 'STUDY_INPUT_RETAINED' };
    if (pending) throw { code: 'PENDING' };
    pending = { command, key: crypto.randomUUID() };
    syncDirty();
    return retry();
  };
  const retry = async () => {
    const p = pending;
    if (!p) return;
    try {
      const r = await api('', p.command, p.key);
      pending = null;
      dirty = false;
      syncDirty();
      note.textContent = '操作已保存。';
      return r;
    } catch (e) {
      if (e.status && e.status < 500) pending = null;
      syncDirty();
      throw e;
    }
  };
  const run = async (work) => {
    if (busy || dead) return;
    busy = true;
    root.inert = true;
    error.textContent = '';
    root.setAttribute('aria-busy', 'true');
    try {
      await work();
    } catch (e) {
      if (!dead)
        error.textContent =
          e.status === 401
            ? '会话已过期，请返回工作台重新登录。'
            : e.code === 'EXCHANGE_RETAINED'
              ? '交接输入已保留。'
              : e.code === 'STUDY_INPUT_RETAINED'
                ? '研究表单输入已保留。'
                : e.code === 'PENDING'
                  ? '上一操作结果尚未确认，请先重试同一操作。'
                  : e.status === 409
                    ? '版本或状态已变化，未覆盖服务器内容。请保留当前输入，刷新后核对；共同提交需全员确认当前版本。'
                    : e.status === 403
                      ? '当前成员、任教或小组权限已变化，请联系教师核对名单。'
                      : e.status === 404
                        ? '该项目或小组不可访问。'
                        : e.status === 400
                          ? '内容格式不符合要求，请核对项目、任务和评价字段。'
                          : e.message?.startsWith('JSON')
                            ? '原生项目JSON格式有误。'
                            : '结果尚未确认，可重试同一操作；不要重复创建新提交。';
    } finally {
      busy = false;
      retryAction.hidden = !pending;
      root.inert = false;
      root.setAttribute('aria-busy', 'false');
      if (queuedHash !== null && !dead) void adoptHash();
    }
  };
  const retryAction = button(
    '重试同一操作',
    async () => {
      if (pending) {
        await retry();
        await load();
      }
    },
    nav,
  );
  retryAction.classList.add('pbl-retry');
  retryAction.hidden = true;
  button(
    '刷新当前页',
    async () => {
      if (pending) {
        error.textContent = '请先重试同一操作，确认结果后再刷新。';
        return;
      }
      if (!discard()) return;
      dirty = false;
      await load();
    },
    nav,
  );
  const allProjects = button('全部项目', () => go('projects'), nav);
  const go = async (kind, id = null, after = null) => {
    if (pending) {
      error.textContent = '请先重试同一操作，确认结果后再切换。';
      return;
    }
    if (!discard()) return;
    dirty = false;
    current = { kind, id, after };
    history.replaceState(
      null,
      '',
      kind === 'projects' ? location.pathname + location.search : '#' + kind + '-' + id,
    );
    lastHash = location.hash;
    await load();
  };
  const pager = (next, work, parent = body) => {
    if (next) button('下一页', () => work(next), parent);
  };
  const tasks = (parent, design, answers) => {
    parent.append(el('p', design.description, 'pbl-note'));
    if (design.pathway) {
      const p = design.pathway;
      parent.append(
        el('p', p.topic + ' · 约 ' + p.minutes + ' 分钟'),
        el('p', p.cases),
        el('p', '核对依据 · ' + p.rubric),
      );
    }
    if (design.learningObjective)
      parent.append(el('p', '学习目标：' + design.learningObjective, 'pbl-note'));
    for (const m of design.milestones) {
      const stage = el('section', undefined, 'pbl-task');
      stage.append(el('h3', m.title));
      if (m.description) stage.append(el('p', m.description));
      for (const d of m.documents ?? []) {
        const doc = el('details');
        doc.append(el('summary', d.title), el('pre', d.content));
        stage.append(doc);
      }
      for (const t of m.microtasks) {
        stage.append(el('h4', t.title), el('p', t.description ?? ''));
        if (t.completionCriteria)
          stage.append(el('p', '交付要求：' + t.completionCriteria, 'pbl-note'));
        if (t.hints?.length) {
          const tips = el('details');
          tips.append(el('summary', '任务提示'), el('pre', t.hints.join('\n')));
          stage.append(tips);
        }
        if (answers) stage.append(el('pre', answers[t.id] ?? '未填写'));
      }
      parent.append(stage);
    }
  };
  const pick = (parent, title, options) => {
    const s = el('select');
    s.setAttribute('aria-label', title);
    for (const [v, t] of options) s.append(new Option(t, v));
    return labelled(parent, title, s);
  };
  const tutorBase = '/api/zhiban/tutor/' + tenant + '/offerings/' + offering;
  const tutorCommand = (c) => api('', c, crypto.randomUUID(), tutorBase);
  function teachingFields(form, p, inputs) {
    const d = el('details'),
      old = p?.design.pathway;
    d.append(el('summary', '情境、评价与指导设置'));
    d.open = !!old;
    form.append(d);
    const active = check(d, '使用阶段指导与迁移任务', !!old);
    const add = (name, value, kind = 'textarea') => labelled(d, name, field(name, value, kind));
    const goal = add('学习目标', p?.design.learningObjective ?? '');
    const topic = add('检索知识点', old?.topic ?? '', 'text');
    const time = add('建议投入（分钟）', old?.minutes ?? 20, 'number');
    const cases = add('等价情境与挑战选项', old?.cases ?? '');
    const rubric = add('评价依据', old?.rubric ?? '');
    const transfer = add('个人迁移任务', old?.transfer ?? '');
    let materials = [];
    const source = pick(d, '固定课程依据', [['', '仅人工指导']]);
    if (old?.pin) source.add(new Option('原绑定 · 请刷新核对', old.pin, true, true));
    button(
      '读取本班发布资料',
      async () => {
        const catalog = await tutorCommand({
          type: 'KNOWLEDGE',
          mode: 'TEACHER',
          action: 'CATALOG',
          query: '',
          style: '基础讲解',
        });
        const pin = source.value;
        source.length = 1;
        materials = catalog.documents;
        for (const doc of catalog.documents)
          source.add(new Option(doc.title + ' · v' + doc.version, doc.pin, false, pin === doc.pin));
        if (pin && !source.value) error.textContent = '原资料已变化，请重新选择或关闭 AI 指导。';
      },
      d,
    );
    if (!p) {
      const review = el('section', undefined, 'pbl-draft-review');
      review.setAttribute('aria-live', 'polite');
      source.addEventListener('change', () => review.replaceChildren());
      button(
        'AI 起草项目',
        async () => {
          const doc = materials.find((item) => item.pin === source.value);
          review.replaceChildren();
          if (!doc) {
            review.append(el('p', '请先读取本班资料，选择一份已发布的课程依据。'));
            return;
          }
          const query = (topic.value.trim() || doc.objective || doc.title).slice(0, 120);
          review.append(el('p', '正在依据选定版本起草项目…'));
          let result;
          try {
            result = await tutorCommand({ type: 'PBL_DRAFT', pin: doc.pin, query });
          } catch (e) {
            review.replaceChildren(el('p', '未生成草稿，原输入已保留。可直接手工设计。'));
            throw e;
          }
          if (
            result.status !== 'AI' ||
            !result.answer ||
            result.conflict ||
            !result.sources?.length ||
            result.sources.some((s) => s.pin !== doc.pin)
          ) {
            review.replaceChildren(
              el('p', '没有可核对的 AI 草稿。请检查资料、服务与调用额度，或手工设计。'),
            );
            return;
          }
          review.replaceChildren(el('h3', '待核对 · 未写入项目'), el('pre', result.answer));
          for (const ref of result.sources)
            review.append(
              el('p', ref.title + ' · v' + ref.version + ' · ' + ref.location),
              el('blockquote', ref.text),
            );
          const lines = result.answer
            .trim()
            .split(/\n+/)
            .map((x) => x.trim());
          const keys = ['名称', '情境', '目标', '选择', '决策', '计划', '实践', '标准', '迁移'];
          const values = keys.map((key, i) =>
            lines[i]?.match(new RegExp('^' + key + '[：:]\\s*(.+)$'))?.[1].trim(),
          );
          if (lines.length !== keys.length || values.some((x) => !x || x.length > 120)) {
            review.append(el('p', '结构不完整，请参考原文手工填写，不自动套用。'));
            return;
          }
          button(
            '核对后填入项目表单',
            async () => {
              if (
                source.value !== doc.pin ||
                !confirm('将替换当前项目设计和任务清单。请逐项编辑核对，保存草稿后再单独发布。')
              )
                return;
              const { title, description, outline, json } = inputs;
              json.value = '';
              title.required = description.required = true;
              [title.value, description.value, goal.value, cases.value] = values;
              outline.value = values.slice(4, 7).join('\n');
              rubric.value = values[7];
              transfer.value = values[8];
              topic.value = query;
              active.checked = true;
              changed();
              review.replaceChildren(
                el('p', '已填入表单，尚未创建或发布。请核对任务、引用版本与评价依据。'),
              );
            },
            review,
          );
        },
        d,
      );
      d.append(review);
    }
    const budget = pick(d, '单次指导上限', [
      ['0', '人工指导'],
      ['1', '单角色'],
      ['2', '最多两个角色接续'],
    ]);
    budget.value = String(old?.limit ?? 0);
    d.append(
      el(
        'p',
        '课程 AI 策略同时生效。仅发送本阶段任务要求与已核对资料，关闭指导仍可正常完成项目。',
        'pbl-note',
      ),
    );
    if (!p)
      button(
        '载入传感器模拟案例',
        async () => {
          const { title, description, outline, json } = inputs;
          if (
            [title.value, description.value, json.value, goal.value].some(Boolean) &&
            !confirm('替换当前项目设计输入？')
          )
            return;
          json.value = '';
          title.value = '智能生产线传感器故障诊断';
          description.value =
            '换班时发现相邻记录不一致。如何用模拟数据区分来源混淆与读数突变，给下一班留下可复核的依据？只用浏览器核对，不接触生产设备或企业资料。';
          outline.value = '核对记录来源与时间\n比较故障假设与反例\n交接并修订诊断报告';
          goal.value = '区分观察事实和待验证原因，能够解释传感器读数变化。';
          topic.value = '传感器读数';
          cases.value =
            '基础：同一编号 A 在 08:00、08:05、08:10 读数 18、22、18。挑战：中间读数来自编号 B。任选一种，比较两种假设并说明还需什么证据。';
          rubric.value =
            '说明现象和依据、给出可证伪假设、核对时间与编号、记录协作与修订、反思局限。个人迁移另行反馈。';
          transfer.value =
            '仓库同一位置两台温度计交替报数 16、27、16。独立说明还需核对什么，如何验证另一种可能。';
          active.checked = true;
          source.value = '';
          budget.value = '0';
          changed();
        },
        d,
      );
    return (design, simple) => {
      if (!active.checked) {
        if (old) delete design.pathway;
        return;
      }
      if (
        !goal.value.trim() ||
        !topic.value.trim() ||
        !cases.value.trim() ||
        !rubric.value.trim() ||
        !transfer.value.trim() ||
        (Number(budget.value) && !source.value)
      )
        throw { status: 400 };
      design.learningObjective = goal.value.trim();
      design.pathway = {
        topic: topic.value,
        pin: source.value || null,
        minutes: Number(time.value),
        limit: Number(budget.value),
        cases: cases.value,
        rubric: rubric.value,
        transfer: transfer.value,
      };
      if (simple)
        design.milestones = design.milestones[0].microtasks.map((t, i) => ({
          id: 'stage-' + (i + 1),
          title: '阶段 ' + (i + 1),
          status: i ? 'locked' : 'active',
          order: i,
          microtasks: [
            {
              ...t,
              order: 0,
              completionCriteria: rubric.value,
              hints: [
                '先说清观察和依据，再提出一个可验证的判断。',
                '用另一个情境核对判断的适用范围。',
              ],
            },
          ],
        }));
    };
  }
  function reuse(box, p, version) {
    const d = el('details'),
      result = el('div');
    d.append(
      el('summary', '跨班复用发布版 v' + version.version),
      el('p', '仅复用该版教学设计。目标草稿需重选资料、指导上限、期限与重交规则。'),
    );
    const search = labelled(d, '目标课程或教学班', field('目标课程或教学班'));
    const list = async (cursor) => {
      const r = await api(
        '?' +
          new URLSearchParams({
            q: search.value.trim(),
            limit: '20',
            state: 'OPEN',
            ...(cursor ? { cursor } : {}),
          }),
        null,
        null,
        '/api/zhiban/workspace/' + tenant + '/courses',
      );
      result.replaceChildren();
      for (const row of r.rows.filter((r) => r.can_manage_content && r.id !== offering)) {
        const label = row.course_name + ' · ' + row.name;
        button(
          '复制到 ' + label,
          async () => {
            if (!confirm('从发布版 v' + version.version + ' 创建独立草稿到 ' + label + '？'))
              return;
            const draft = await api(
              '',
              { type: 'COPY_PROJECT', source: offering, project: p.id, version: version.version },
              crypto.randomUUID(),
              '/api/zhiban/pbl/' + tenant + '/offerings/' + row.id,
            );
            const link = el('a', '打开目标草稿 · ' + label);
            link.href =
              '/zhiban/teacher/courses/' +
              row.course_id +
              '/pbl?space=' +
              tenant +
              '&offering=' +
              row.id +
              '#project-' +
              draft.id;
            result.replaceChildren(link);
          },
          result,
        );
      }
      if (!result.childElementCount) result.append(el('p', '本页没有可管理的其他教学班。'));
      pager(r.nextCursor, list, result);
    };
    button('查询可用教学班', () => list(null), d);
    d.append(result);
    box.append(d);
  }
  const selectedTasks = new Map();
  function handover(parent, data) {
    const g = data.group,
      v = data.version,
      cfg = v.design.pathway;
    const box = el('details', undefined, 'pbl-exchange');
    box.append(el('summary', '阶段任务 · 交接与个人迁移'));
    parent.append(box);
    const tasks = v.design.milestones.flatMap((m) =>
      m.microtasks.map((t) => [t.id, m.title + ' · ' + t.title]),
    );
    const task = pick(box, '当前阶段任务', tasks);
    if (selectedTasks.has(g.id)) task.value = selectedTasks.get(g.id);
    const labels = {
      WINDOW: '可接班时段与缺席安排',
      AMEND: '更正本人贡献',
      SHARE: '分享脱敏案例',
      COMPARE: '比较与互评',
      FEATURE: '教师精选',
      WITHDRAW: '撤回分享',
      REVISIT: '延迟迁移反思',
      CLAIM: '认领任务',
      RELEASE: '释放任务',
      RELIEF: '因缺席开放重新认领',
      HANDOFF: '提交交接',
      ACCEPT: '接受交接',
      OBJECT: '提出异议',
      ADD: '补充说明',
      TRANSFER: '独立迁移',
      COORDINATE: '教师协调',
    };
    const area = el('section'),
      history = el('section'),
      aid = el('aside');
    const level = pick(
      box,
      '支架强度',
      ['独立尝试', '轻提示', '分步指导', '相似示例'].map((s) => [s, s]),
    );
    if (teacher) level.parentElement.hidden = true;
    let reply = null;
    const input = (name, max = 800) => {
      const f = labelled(area, name, field(name, '', 'textarea'));
      f.maxLength = max;
      return f;
    };
    const noteField = input(teacher ? '协调或改进建议（全组可见）' : '交接、留言或个人解释');
    const basis = input('依据与验证方法', 500),
      issues = input('尚未解决的问题', 500),
      next = input('建议下一步', 500),
      contribution = input('本人贡献与修订说明', 500);
    let otherEdits = false;
    root.querySelector('.pbl-panel')?.addEventListener('input', (e) => {
      if (
        !box.contains(e.target) &&
        e.target.closest('form') &&
        !(e.target instanceof HTMLInputElement && e.target.type === 'checkbox')
      )
        otherEdits = true;
    });
    area.oninput = () => {
      if ([noteField, basis, issues, next, contribution, conditions].some((f) => f.value.trim()))
        box.dataset.editing = 'true';
      else delete box.dataset.editing;
      changed();
    };
    const conditions = input('案例适用条件（仅分享或互评时填写）', 300);
    const consent = field('同意在本组展示脱敏案例', '', 'checkbox');
    labelled(area, '已去除单位、姓名及敏感信息，同意在本组展示脱敏案例', consent);
    if (teacher || !data.canEdit) consent.parentElement.hidden = true;
    if (teacher) conditions.parentElement.hidden = true;
    const sendStep = async (action, parentId = null) => {
      if (sharedWorkDirty || root.querySelector('form[data-study-dirty]') || otherEdits) {
        error.textContent = '请先保存其他表单或共同成果，再操作交接。';
        return;
      }
      if (
        action !== 'HANDOFF' &&
        [
          issues,
          next,
          contribution,
          ...(['TRANSFER', 'REVISIT'].includes(action) ? [] : [basis]),
        ].some((f) => f.value.trim())
      ) {
        error.textContent = '当前还填写了其他交接内容，请先完成交接或清空不提交的字段。';
        return;
      }
      const record = {
        type: 'PROJECT_STEP',
        id: g.id,
        revision: g.revision,
        task: task.value,
        action,
        note:
          noteField.value.trim() ||
          (['CLAIM', 'RELEASE', 'ACCEPT'].includes(action) ? labels[action] : ''),
      };
      if (parentId) record.parent = parentId;
      if (action === 'SHARE' || action === 'COMPARE') {
        record.conditions = conditions.value.trim();
        if (!record.conditions || (action === 'SHARE' && !consent.checked)) {
          error.textContent = '请填写适用条件。分享前请确认已脱敏并同意展示。';
          return;
        }
      } else if (conditions.value.trim() || consent.checked) {
        error.textContent = '请先完成案例分享或清空案例条件并取消勾选。';
        return;
      }
      if (action === 'SHARE') record.consent = true;
      if (action === 'WITHDRAW') {
        if (noteField.value.trim()) {
          error.textContent = '请先保存或清空说明。';
          return;
        }
        if (!confirm('撤回后本组将无法继续查看这条内容及关联回复。确认撤回？')) return;
        record.note = '撤回';
      }
      if (['HANDOFF', 'TRANSFER', 'REVISIT'].includes(action))
        Object.assign(record, {
          basis: basis.value.trim(),
          level: area.querySelector('[data-support-level]').value,
        });
      if (action === 'HANDOFF')
        Object.assign(record, {
          issues: issues.value.trim(),
          next: next.value.trim(),
          contribution: contribution.value.trim(),
        });
      if (Object.values(record).includes('')) {
        error.textContent =
          '请填写说明、依据并选择实际使用的帮助。交接还需问题、下一步和个人贡献。';
        return;
      }
      if (
        ['SHARE', 'AMEND', 'COMPARE', 'FEATURE', 'WINDOW', 'RELIEF'].includes(action) &&
        !confirm(
          labels[action] +
            '将展示给本组成员和任课教师。请核对内容并去除个人或单位信息。\n' +
            [record.conditions, record.note].filter(Boolean).join('\n'),
        )
      )
        return;
      await send(record);
      await load();
      const updated = root.querySelector('.pbl-exchange');
      if (updated) {
        updated.open = true;
        await updated.loadHistory();
      }
      note.textContent = labels[action] + '已记录，不改变共同确认。';
    };
    const addAction = (a, to = area, id = null) => button(labels[a], () => sendStep(a, id), to);
    const actions = el('div', undefined, 'pbl-row');
    box.append(actions);
    if (teacher) {
      for (const f of [basis, issues, next, contribution]) f.parentElement.hidden = true;
      addAction('COORDINATE');
    } else {
      if (data.canEdit) {
        if (cfg) {
          const scenario = pick(box, '我选择的情境与挑战（可选）', [
            ['', '按项目说明自行选择'],
            ['基础', '基础情境'],
            ['挑战', '挑战情境'],
            ['另选', '自拟等价模拟情境'],
          ]);
          scenario.onchange = () => {
            if (scenario.value) {
              noteField.value =
                '情境：' +
                scenario.selectedOptions[0].text +
                '。' +
                noteField.value.replace(/^情境：[^。]*。/, '');
              area.oninput();
            }
          };
          actions.before(scenario.parentElement);
          scenario.parentElement.before(el('p', cfg.cases, 'pbl-note'));
        }
        area.append(
          el(
            'p',
            '在说明中填写可接班时段、缺席时的替代办法或脱敏案例。互评请比较适用条件和验证方法。',
            'pbl-note',
          ),
        );
        addAction('WINDOW');
        addAction('SHARE');
        addAction('CLAIM', actions);
        addAction('RELEASE', actions);
        addAction('HANDOFF');
        if (cfg?.limit) {
          const route = pick(box, '需要哪方面的帮助', [
            ['DIRECTION', '明确方向'],
            ['CONCEPT', '知识理解'],
            ['VERIFY', '模拟验证'],
            ['QUALITY', '成果自检'],
            ['TIME', '分配时间'],
            ['TEAM', '同伴协作'],
            ['HELP', '遇到困难'],
          ]);
          const people = {
            PROJECT: '项目导师',
            SUBJECT: '专业导师',
            COACH: '实践教练',
            REVIEW: '评价专家',
            PLANNER: '学习管家',
            PEER: '学习伙伴',
            SUPPORT: '学习支持助手',
          };
          const preview = el('p', '', 'pbl-note');
          const previewRoles = () => {
            const sequence = data.guideRoutes?.[route.value]?.slice(0, cfg.limit);
            preview.textContent = sequence
              ? '指导顺序 · ' +
                sequence.map((k) => people[k]).join(' → ') +
                '。仅请求单角色时使用第一位。协同只传递任务条件、授权资料与前一步建议，不传作品和交接记录。'
              : '';
          };
          route.addEventListener('change', previewRoles);
          previewRoles();
          box.append(preview);
          let linked;
          const context = el('p', '', 'pbl-note');
          box.append(context);
          box.resumeWith = async (record, selected) => {
            if (task.disabled) return;
            linked = { support: record.id, offer: record.recovery.proposal.version };
            task.value = selected;
            selectedTasks.set(g.id, selected);
            level.value = record.recovery.proposal.intensity;
            route.value = record.recovery.proposal.route;
            previewRoles();
            context.textContent =
              '按教师建议 · ' +
              record.recovery.proposal.name +
              '。调用结果和用时会关联本次求助，不保存讲解正文。更换设置可取消关联。';
            aid.replaceChildren();
            box.open = true;
            reply = null;
            await box.loadHistory();
            controls.scrollIntoView({ block: 'center' });
          };
          const guide = async (count, retry = false) => {
            if (level.value === '独立尝试') {
              aid.replaceChildren(el('p', '当前不请求提示。需要时可调整支架强度。'));
              return;
            }
            const status = el('p', '正在核对课程资料…');
            const cancel = el('button', '取消指导');
            cancel.type = 'button';
            aid.replaceChildren(status, cancel);
            const key = crypto.randomUUID(),
              start = Date.now();
            let cancelled = false;
            const progress = setInterval(() => {
              status.textContent =
                (count === 2 ? '正在进行两步指导' : '正在生成提示') +
                ' · ' +
                Math.floor((Date.now() - start) / 1000) +
                ' 秒，可继续处理作品。';
            }, 1000);
            cancel.onclick = async () => {
              clearInterval(progress);
              cancelled = true;
              aid.replaceChildren(el('p', '已停止等待。可独立完成或联系教师。'));
              try {
                await api('', { type: 'PBL_CANCEL' }, key, tutorBase);
              } catch {
                aid.append(el('p', '取消请求未确认，调用可能仍计入额度。'));
              }
            };
            try {
              const result = await api(
                '',
                {
                  ...linked,
                  type: 'PBL_GUIDE',
                  id: g.id,
                  revision: g.revision,
                  task: task.value,
                  route: route.value,
                  level: level.value,
                  count,
                },
                key,
                tutorBase,
              );
              if (cancelled || result.cancelled) return;
              aid.replaceChildren();
              for (const s of result.steps) {
                aid.append(
                  el(
                    'h4',
                    s.status === 'REVIEWED'
                      ? '教师审定答疑'
                      : people[s.role] + (s.continued ? ' · 接续上一步' : ''),
                  ),
                  el('p', s.explanation || '本次未生成讲解。可查看依据、独立完成或向教师求助。'),
                );
                for (const ref of s.sources)
                  aid.append(
                    el('small', ref.title + ' · v' + ref.version + ' · ' + ref.location),
                    el('blockquote', ref.text),
                  );
              }
              if (!retry && result.steps.at(-1)?.status === 'UNAVAILABLE') {
                const again = el('button', '重试一次（计入额度）');
                again.type = 'button';
                again.onclick = async () => {
                  for (const n of [task, level, route, ...controls.children]) n.disabled = true;
                  try {
                    await guide(count, true);
                  } catch {
                    /* Error is shown in the guide area. */
                  } finally {
                    for (const n of [task, level, route, ...controls.children]) n.disabled = false;
                  }
                };
                aid.append(again);
              }
              button(
                '撤去提示',
                async () => {
                  linked = null;
                  context.textContent = '';
                  level.value = '独立尝试';
                  aid.replaceChildren();
                },
                aid,
              );
            } catch (e) {
              if (cancelled) return;
              aid.replaceChildren(el('p', '指导暂不可用，请核对版本或在下方直接求助教师。'));
              throw e;
            } finally {
              clearInterval(progress);
            }
          };
          box.append(
            el(
              'p',
              '只使用教师选定资料和任务说明，不发送个人作答或交接记录。建议可忽略。',
              'pbl-note',
            ),
          );
          const controls = el('div', undefined, 'pbl-row');
          const addGuide = (name, count) => {
            const b = el('button', name);
            b.type = 'button';
            b.onclick = async () => {
              for (const f of [task, level, route, ...controls.children]) f.disabled = true;
              try {
                await guide(count);
              } catch {
                /* Fallback is displayed alongside the task. */
              } finally {
                for (const f of [task, level, route, ...controls.children]) f.disabled = false;
              }
            };
            controls.append(b);
          };
          box.append(controls);
          aid.setAttribute('aria-live', 'polite');
          addGuide('单角色提示', 1);
          if (cfg.limit === 2) addGuide('两步协同指导', 2);
          const reset = () => {
            linked = null;
            context.textContent = '';
            aid.replaceChildren();
          };
          route.onchange = level.onchange = reset;
          task.addEventListener('change', reset);
          box.append(aid);
        }
      }
      button(
        '直接向教师求助',
        async () => {
          const form = parent.querySelector('.pbl-support details');
          if (!form) return;
          form.open = true;
          const stage = v.design.milestones.find((m) =>
            m.microtasks.some((t) => t.id === task.value),
          );
          if (stage && !form.querySelector('textarea').value)
            form.querySelector('select').value = stage.id;
          form.querySelector('textarea').focus();
        },
        box,
      );
      if (data.rows.some((r) => r.id === g.latest_submission_id && r.score != null)) {
        area.append(
          el(
            'p',
            '新情境：' +
              (cfg?.transfer || '换一个情境，独立说明如何验证原假设。') +
              '。只提交个人解释、依据和支架自述，仅本人及任教教师可见。',
          ),
        );
        addAction('TRANSFER');
      } else if (!data.canEdit) {
        area.append(el('p', '可在说明中更正自己的贡献或互评案例。'));
      }
      if (!data.canEdit)
        for (const f of [issues, next, contribution]) f.parentElement.hidden = true;
    }
    if (!teacher && !area.hidden) {
      const actual = pick(area, '本次实际使用的帮助（交接或迁移时自述）', [
        ['', '请选择实际情况'],
        ...['独立尝试', '轻提示', '分步指导', '相似示例'].map((s) => [s, s]),
      ]);
      actual.dataset.supportLevel = 'true';
      area.prepend(actual.parentElement);
    }
    box.append(
      el(
        'p',
        '当前共同成果 v' +
          g.work_revision +
          '。保存对应任务后再交接。个人迁移及延迟反思仅本人和任课教师可见，其余全组可见，请勿填写敏感信息。认领仅协调分工，不锁定编辑。',
        'pbl-note',
      ),
      area,
      history,
    );
    const filter = pick(box, '查看贡献记录', [
      ['', '所有组内记录'],
      ...(teacher
        ? data.members.map((m, i) => [m.membership_id, i + 1 + ' · ' + m.display_name])
        : [['mine', '仅本人记录']]),
    ]);
    history.before(filter.parentElement);
    const filterHistory = () => {
      for (const row of history.querySelectorAll('article'))
        row.hidden = !!filter.value && row.dataset.contributor !== filter.value;
    };
    filter.onchange = filterHistory;
    const finished = new Set();
    let loaded = false;
    const read = async (after = null) => {
      const r = await api(
        '?' + new URLSearchParams({ kind: 'HANDOFF', group: g.id, ...(after ? { after } : {}) }),
      );
      if (r.revision !== g.revision) {
        history.replaceChildren(el('p', '小组已有变化。请保留输入，刷新后核对新版。'));
        return;
      }
      if (!after) {
        history.replaceChildren(el('h3', '交接记录'));
        finished.clear();
      }
      for (const row of r.rows) {
        const x = row.facts;
        const card = el('article');
        card.dataset.contributor = teacher ? row.contributor : row.mine ? 'mine' : '';
        card.append(
          el(
            'h4',
            row.author +
              ' · ' +
              labels[x.action] +
              ' · 作品 v' +
              x.workRevision +
              ' · ' +
              tasks.find((t) => t[0] === x.task)?.[1],
          ),
          el(
            'small',
            new Date(Number(row.created_at)).toLocaleString('zh-CN') +
              ' · 名单 v' +
              x.membershipRevision,
          ),
          el('p', x.note),
        );
        for (const [k, name] of Object.entries({
          conditions: '适用条件',
          basis: '依据',
          issues: '待核对',
          next: '下一步',
          contribution: '本人贡献',
          level: '支架自述',
        }))
          if (x[k]) card.append(el('p', name + ' · ' + x[k]));
        if (x.referencedWork) card.append(el('small', '对应原作 v' + x.referencedWork + ' · '));
        if (x.parent) card.append(el('small', '关联记录 ' + x.parent.slice(-6)));
        if (['FEATURE', 'REVISIT'].includes(x.action)) finished.add(x.parent);
        if (x.task === task.value && x.membershipRevision === g.membership_revision) {
          if (
            teacher &&
            data.project.state === 'OPEN' &&
            !finished.has('active') &&
            ['CLAIM', 'ACCEPT', 'RELEASE', 'HANDOFF', 'RELIEF'].includes(x.action)
          ) {
            finished.add('active');
            if (!['RELIEF', 'RELEASE'].includes(x.action)) {
              card.append(
                el('small', '请先在协调建议中填写原因。仅释放分工，不更改作品、成员或确认。'),
              );
              addAction('RELIEF', card, row.id);
            }
          }
          if (x.action === 'HANDOFF' && row.mine && data.project.state === 'OPEN')
            addAction('AMEND', card, row.id);
          if (x.action === 'SHARE' && data.project.state === 'OPEN') {
            if (teacher && !finished.has(row.id)) addAction('FEATURE', card, row.id);
            if (!teacher && !row.mine) addAction('COMPARE', card, row.id);
            if (finished.has(row.id)) card.append(el('strong', '教师精选'));
          }
          if (['SHARE', 'COMPARE'].includes(x.action) && row.mine)
            addAction('WITHDRAW', card, row.id);
          if (
            x.action === 'TRANSFER' &&
            row.mine &&
            x.submission === g.latest_submission_id &&
            !finished.has(row.id)
          ) {
            const due = Number(row.created_at) + r.revisitDelay;
            card.append(
              el(
                'p',
                '复练时间 ' +
                  new Date(due).toLocaleString('zh-CN') +
                  '。改变一组数据并交换观察顺序，在个人解释和依据中对照上次判断。',
              ),
            );
            if (Date.now() >= due) addAction('REVISIT', card, row.id);
          }
        }
        if (x.action === 'HANDOFF') {
          card.append(el('small', '交接 ' + row.id.slice(-6)));
          if (
            !teacher &&
            data.canEdit &&
            x.workRevision === g.work_revision &&
            task.value === x.task &&
            !reply
          ) {
            reply = row.id;
            if (!row.mine) {
              addAction('ACCEPT', card, row.id);
              addAction('OBJECT', card, row.id);
            }
            addAction('ADD', card, row.id);
          }
        } else if (
          ['ACCEPT', 'RELEASE', 'RELIEF', 'CLAIM'].includes(x.action) &&
          x.task === task.value
        )
          reply = true;
        if (['SHARE', 'TRANSFER'].includes(x.action))
          card.append(el('small', '记录 ' + row.id.slice(-6)));
        history.append(card);
      }
      filterHistory();
      if (!r.rows.length) history.append(el('p', '尚无交接记录。'));
      if (r.next) {
        const more = button(
          '更早交接',
          async () => {
            await read(r.next);
            more.remove();
          },
          history,
        );
      }
      loaded = true;
    };
    box.loadHistory = read;
    // Opening the handoff panel must not make a newly focused input inert.
    let reading = false;
    box.ontoggle = async () => {
      if (!box.open || loaded || busy || reading) return;
      reading = true;
      try {
        await read();
      } catch {
        if (box.isConnected)
          history.replaceChildren(el('p', '暂时无法读取交接，请点击“读取交接”重试。'));
      } finally {
        reading = false;
      }
    };
    task.onchange = () => {
      selectedTasks.set(g.id, task.value);
      aid.replaceChildren();
      reply = null;
      void run(() => read());
    };
    button(
      '读取交接',
      async () => {
        reply = null;
        await read();
      },
      box,
    );
  }
  const projectForm = (p = null, parent = body) => {
    const box = panel(p ? '编辑项目草稿' : '创建小组项目', parent),
      form = el('form');
    box.append(form);
    let title, description, outline, json;
    if (!p) {
      title = labelled(form, '项目名称', field('项目名称'));
      title.required = true;
      title.maxLength = 120;
      description = labelled(form, '项目说明', field('项目说明', '', 'textarea'));
      description.required = true;
      description.maxLength = 4000;
      outline = labelled(
        form,
        '任务清单（每行一个任务）',
        field('任务清单（每行一个任务）', '分析问题\n设计并验证方案\n整理成果与反思', 'textarea'),
      );
      const details = el('details');
      details.append(el('summary', '导入已有项目设计'));
      json = labelled(
        details,
        '项目设计 JSON（可选）',
        field('项目设计 JSON（可选）', '', 'textarea'),
      );
      details.append(
        el('p', '导入项目、里程碑和任务设计，聊天与 AI 评价不会导入为小组成果。', 'pbl-note'),
      );
      form.append(details);
    } else {
      json = labelled(
        form,
        '原生PBL项目JSON',
        field('原生PBL项目JSON', JSON.stringify(p.design, null, 2), 'textarea'),
      );
      json.className = 'pbl-json';
    }
    if (!p)
      json.addEventListener('input', () => {
        title.required = !json.value.trim();
        description.required = !json.value.trim();
      });
    const configure = teachingFields(form, p, { title, description, outline, json });
    const deadline = labelled(
      form,
      '截止时间（留空不限）',
      field(
        '截止时间（留空不限）',
        p?.deadline_at
          ? new Date(Number(p.deadline_at) - new Date().getTimezoneOffset() * 60000)
              .toISOString()
              .slice(0, 16)
          : '',
        'datetime-local',
      ),
    );
    const resubmit = check(form, '允许修改成果后重新全员确认并重交', p?.allow_resubmit ?? true);
    const submit = el('button', p ? '保存项目草稿' : '创建项目');
    submit.type = 'submit';
    form.append(submit);
    form.oninput = changed;
    form.onsubmit = (e) => {
      e.preventDefault();
      void run(async () => {
        let design;
        if (json.value.trim()) design = JSON.parse(json.value);
        else {
          const lines = outline.value
            .split('\n')
            .map((x) => x.trim())
            .filter(Boolean);
          if (!lines.length) throw { status: 400 };
          design = {
            uiPhase: 'hero',
            title: title.value,
            description: description.value,
            tags: [],
            language: 'zh-CN',
            proficiency: '',
            status: 'active',
            roles: [],
            milestones: [
              {
                id: 'milestone-1',
                title: '项目任务',
                status: 'active',
                order: 0,
                microtasks: lines.map((name, i) => ({
                  id: 'task-' + (i + 1),
                  title: name,
                  description: '',
                  status: 'todo',
                  assignee: 'user',
                  hints: [],
                  order: i,
                  completionCriteria: '提交本任务的共同成果',
                })),
              },
            ],
            submissions: [],
            evaluations: [],
            threads: [],
            engagementEvents: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
        }
        configure(design, !json.value.trim());
        const result = await send({
          type: p ? 'SAVE_PROJECT' : 'CREATE_PROJECT',
          ...(p ? { id: p.id, revision: p.revision } : {}),
          design,
          deadlineAt: deadline.value ? new Date(deadline.value).getTime() : null,
          allowResubmit: resubmit.checked,
        });
        await go('project', result.id);
      });
    };
  };
  const groupForm = async (p, g = null, members = [], parent = body) => {
    const box = panel(g ? '调整小组名单' : '创建小组', parent),
      form = el('form');
    box.append(form);
    box.append(
      el(
        'p',
        '同一项目每人只能加入一个组。调整名单会把共享草稿交给新名单，并使所有旧确认失效；可清空旧组以转移全部组员，历史提交的成员不变。',
        'pbl-note',
      ),
    );
    const name = labelled(form, '小组名称', field('小组名称', g?.name ?? ''));
    name.required = true;
    name.maxLength = 80;
    const selected = new Map(members.map((m) => [m.membership_id, m.display_name]));
    const picks = el('div'),
      roster = el('div', undefined, 'pbl-roster'),
      search = field('搜索本班学生'),
      searchBar = el('div', undefined, 'pbl-row');
    form.append(picks, searchBar, roster);
    searchBar.append(search);
    let cursor = null,
      query = '';
    const showPicks = () => {
      picks.replaceChildren(el('p', `已选 ${selected.size}/10 人`));
      for (const [id, n] of selected)
        button(
          '移除 ' + n,
          async () => {
            selected.delete(id);
            changed();
            showPicks();
            await candidates();
          },
          picks,
        );
    };
    const candidates = async () => {
      const url = new URL(`/api/zhiban/workspace/${tenant}/roster`, location.origin);
      url.search = new URLSearchParams({
        offering,
        q: query,
        limit: '20',
        ...(cursor ? { cursor } : {}),
      });
      const r = await fetch(url, {
          credentials: 'same-origin',
          headers: { 'x-zhiban-request': 'identity-v1' },
        }),
        value = await r.json();
      if (!r.ok) throw { status: r.status };
      if (dead) return;
      roster.replaceChildren();
      for (const x of value.rows) {
        const n = check(roster, x.name ?? '历史成员', selected.has(x.membership_id));
        n.onchange = () => {
          if (n.checked) {
            if (selected.size >= 10) {
              n.checked = false;
              error.textContent = '每组最多10人。';
              return;
            }
            selected.set(x.membership_id, x.name ?? '历史成员');
          } else selected.delete(x.membership_id);
          showPicks();
        };
      }
      if (!value.rows.length) roster.append(el('p', '没有匹配的在班学生。'));
      if (value.next)
        button(
          '下一页学生',
          async () => {
            cursor = value.next;
            await candidates();
          },
          roster,
        );
    };
    button(
      '搜索学生',
      async () => {
        query = search.value;
        cursor = null;
        await candidates();
      },
      searchBar,
    );
    const reason = g ? labelled(form, '调整原因', field('调整原因', '', 'textarea')) : null;
    if (reason) reason.required = true;
    const ack = check(form, '已核对小组名单及共享成果交接范围');
    ack.required = true;
    form.oninput = changed;
    const submit = el('button', g ? '保存小组名单' : '建立小组');
    submit.type = 'submit';
    form.append(submit);
    form.onsubmit = (e) => {
      e.preventDefault();
      void run(async () => {
        const result = await send({
          type: g ? 'SET_MEMBERS' : 'CREATE_GROUP',
          ...(g ? { id: g.id, revision: g.revision, reason: reason.value } : { projectId: p.id }),
          name: name.value,
          members: [...selected.keys()],
        });
        await go('group', result.id);
      });
    };
    showPicks();
    await candidates();
  };
  const loadProjects = async () => {
    const data = await api(current.after ? '?after=' + current.after : '');
    body.replaceChildren();
    const list = panel(teacher ? '' : '课程项目');
    if (teacher) list.classList.add('project-index');
    if (teacher && data.canManageContent === true) {
      const editor = el('details', undefined, 'project-editor');
      editor.append(el('summary', '新建项目'));
      body.prepend(editor);
      projectForm(null, editor);
    }
    for (const x of data.rows) {
      const card = panel('', list);
      card.append(
        el('h3', x.title),
        el(
          'p',
          `${x.state === 'OPEN' ? '开放' : x.state === 'CLOSED' ? '已关闭' : '草稿'} · 发布版本 ${x.published_version ?? '未发布'}`,
        ),
      );
      if (teacher) card.classList.add('practice-row');
      button('打开项目', () => go('project', x.id), card);
    }
    if (!data.rows.length) list.append(el('p', teacher ? '暂无项目' : '暂时没有已发布项目。'));
    pager(data.next, (n) => go('projects', null, n));
  };
  const loadProject = async () => {
    const data = await api(
      '?' +
        new URLSearchParams({
          project: current.id,
          ...(current.after ? { after: current.after } : {}),
        }),
    );
    body.replaceChildren();
    const p = data.project,
      box = panel(p.design?.title ?? data.version.design.title);
    const design = teacher ? p.design : data.version.design;
    if (teacher) {
      const plan = el('details');
      plan.append(el('summary', '项目任务与评价要求'));
      box.append(plan);
      tasks(plan, design);
    } else tasks(box, design);
    box.append(
      el(
        'p',
        `状态 ${{ DRAFT: '草稿', OPEN: '开放', CLOSED: '已关闭' }[p.state]} · ${p.published_version ? '发布 v' + p.published_version + ' · 已分组版本不变' : '未发布'}`,
        'pbl-note',
      ),
    );
    if (teacher && data.canManageContent === true) {
      if (data.version) reuse(box, p, data.version);
      const controls = el('div', undefined, 'pbl-row');
      box.append(controls);
      button(
        '发布项目版本',
        async () => {
          if (!discard()) return;
          await send({ type: 'PUBLISH_PROJECT', id: p.id, revision: p.revision });
          await load();
        },
        controls,
      );
      if (p.state !== 'DRAFT')
        button(
          p.state === 'OPEN' ? '关闭项目' : '重新开放',
          async () => {
            await send({
              type: p.state === 'OPEN' ? 'CLOSE_PROJECT' : 'REOPEN_PROJECT',
              id: p.id,
              revision: p.revision,
            });
            await load();
          },
          controls,
        );
      const edit = el('details');
      edit.append(el('summary', '编辑下一个发布草稿'));
      box.append(edit);
      projectForm(p, edit);
    }
    const groups = panel(teacher ? '项目小组' : '我的小组与共同提交');
    if (teacher) {
      if (data.rows.length) {
        const settings = el('details', undefined, 'project-settings');
        settings.append(
          el('summary', '项目设计与发布'),
          ...box.querySelectorAll(':scope > details,:scope > .pbl-row'),
        );
        box.append(settings);
      }
      if (data.canManageContent === true && p.state === 'OPEN') {
        const create = el('details', undefined, 'group-editor');
        create.append(el('summary', '建立小组'));
        groups.append(create);
        await groupForm(p, null, [], create);
      }
    }
    for (const x of data.rows) {
      const card = panel('', groups);
      card.append(
        el('h3', x.name),
        el(
          'p',
          `${x.member_count ? x.member_count + ' 人' : '空组，保留历史'} · 固定项目版本 ${x.project_version}`,
        ),
      );
      if (teacher) {
        card.classList.add('practice-row');
        if (x.member_count)
          card.append(
            el(
              'p',
              [
                '当前成果确认 ' + x.confirmed_count + '/' + x.member_count,
                x.latest_submission_id
                  ? x.reviewed
                    ? '最近提交已评价'
                    : '最近提交待评价'
                  : '尚未提交',
              ].join(' · '),
            ),
          );
      }
      if (x.support_count) card.append(el('p', `${x.support_count} 项学习求助待跟进`, 'pbl-note'));
      button('进入小组', () => go('group', x.id), card);
    }
    if (!data.rows.length)
      groups.append(el('p', teacher ? '尚无小组。' : '教师尚未分组，或当前只可回看历史共同提交。'));
    pager(data.next, (n) => go('project', p.id, n));
  };
  let sharedWorkDirty = false,
    supportMoment = 'START';
  const supportPanel = async (data, parent) => {
    const g = data.group;
    const section = panel(teacher ? '学习支持跟进' : '遇到困难，需要帮助？', parent);
    section.classList.add('pbl-support');
    section.append(
      el(
        'p',
        teacher
          ? '查看学员在项目中提出的具体困难，回应后对照后续作品。'
          : '可随时求助，也可以跳过继续完成项目。记录仅供本人和本班教师查看。',
        'pbl-note',
      ),
    );
    const choose = (parent, name, options) => {
      const select = el('select');
      select.setAttribute('aria-label', name);
      for (const [value, title] of options) {
        const option = el('option', title);
        option.value = value;
        select.append(option);
      }
      return labelled(parent, name, select);
    };
    const categories = {
      '': '暂不分类',
      KNOWLEDGE: '知识理解',
      TIME: '时间安排',
      METHOD: '学习方法',
      TOOLS: '数字工具使用',
      REQUIREMENTS: '任务要求理解',
      TEAM: '协作',
      RESOURCES: '学习资源不足',
      OTHER: '其他困难',
    };
    const moves = {
      OFFER: '教师提出建议',
      STOP: '教师停止支架',
      SEEN: '本人已阅读',
      ADOPT: '本人选择采用',
      SKIP: '本人暂不采用',
      CORRECT: '本人更正困难',
      PLAN: '本人恢复安排',
      PAUSE: '本人说明中断',
      TRY: '本人说明已尝试',
    };
    const submit = (form, title, command) => {
      form.oninput = () => changed(true);
      const b = el('button', title);
      b.type = 'submit';
      form.append(b);
      form.onsubmit = (event) => {
        event.preventDefault();
        void run(async () => {
          if (nonSupportDirty || sharedWorkDirty) {
            error.textContent = '请先保存本页其他修改，再提交学习支持记录。';
            return;
          }
          await send(command());
          await load();
          note.textContent = '学习支持记录已保存。';
        });
      };
    };
    if (!teacher && data.members.length) {
      const details = el('details');
      details.append(el('summary', '说明我遇到的困难'));
      section.append(details);
      const form = el('form');
      details.append(form);
      const milestone = choose(
        form,
        '所在里程碑',
        data.version.design.milestones.map((m) => [m.id, m.title]),
      );
      const moment = choose(form, '当前环节', [
        ['START', '开始任务'],
        ['FEEDBACK', '收到反馈'],
        ['RETRY', '准备重交'],
        ['OTHER', '学习过程中'],
      ]);
      moment.value = supportMoment;
      details.open = supportMoment === 'FEEDBACK';
      supportMoment = 'START';
      const kind = choose(form, '困难类别（可选）', Object.entries(categories));
      const difficulty = labelled(form, '哪一步卡住了', field('哪一步卡住了', '', 'textarea'));
      difficulty.maxLength = 1000;
      difficulty.required = true;
      const confidence = choose(form, '对下一步的把握', [
        ['UNSURE', '还不确定'],
        ['LOW', '需要帮助'],
        ['READY', '有把握，想再确认'],
      ]);
      const preference = choose(form, '希望获得的帮助', [
        ['EXAMPLE', '示例或更详细的说明'],
        ['TUTOR', 'AI 辅导'],
        ['TEACHER', '请教师帮助'],
      ]);
      submit(form, '提交求助', () => ({
        type: 'REQUEST_SUPPORT',
        id: g.id,
        milestone: milestone.value,
        moment: moment.value,
        difficulty: difficulty.value,
        category: kind.value || null,
        confidence: confidence.value,
        preference: preference.value,
      }));
    }
    const list = el('div');
    section.append(list);
    const render = async (after = null) => {
      const records = await api(
        '?' + new URLSearchParams({ group: g.id, kind: 'SUPPORT', ...(after ? { after } : {}) }),
      );
      list.replaceChildren();
      const tutorOption = parent.querySelector('.pbl-now [data-preference="TUTOR"]');
      if (tutorOption && !records.channels.tutor) {
        tutorOption.textContent = '选择示例帮助';
        tutorOption.dataset.preference = 'EXAMPLE';
      }
      const routes = {
        NONE: '等待核对',
        PEER: '一级 · 学习伙伴支持',
        TUTOR: '二级 · 知识辅导',
        TEACHER: '三级 · 教师接手',
      };
      const confidences = { LOW: '需要帮助', UNSURE: '还不确定', READY: '有把握' };
      const actions = {
        REPLY_SUPPORT: '教师回应',
        CHECK_SUPPORT: '学员反馈',
        REVIEW_SUPPORT: '作品复核',
        CHOOSE_SUPPORT: '学员选择支持',
        SET_SUPPORT_ROUTE: '教师审阅与接手',
      };
      const more = (parent, title) => {
        const details = el('details');
        details.append(el('summary', title));
        parent.append(details);
        return details;
      };
      if (teacher) {
        const trend = records.classTrend;
        if (trend) {
          if (!after) teamHeat(list, trend);
          const totals = trend.rows.reduce(
            (sum, day) => ({
              requests: sum.requests + day.requests,
              late: sum.late + day.late,
              resumed: sum.resumed + day.resumed,
              reviewed: sum.reviewed + day.reviewed,
            }),
            { requests: 0, late: 0, resumed: 0, reviewed: 0 },
          );
          const stats = el('section', undefined, 'pbl-support-stats');
          for (const [label, key] of [
            ['主动求助', 'requests'],
            ['小组晚交', 'late'],
            ['学员表示能继续', 'resumed'],
            ['教师确认作品改进', 'reviewed'],
          ]) {
            const stat = el('div');
            stat.append(el('span', label), el('strong', String(totals[key]) + ' 次'));
            stats.append(stat);
          }
          list.append(
            el('h3', '本教学班近 30 天的支持变化'),
            el(
              'p',
              '按事件次数统计。晚交仅计超过项目对应版本截止时间的实际小组提交，不含未交，不代表个人求助或困难。',
              'pbl-note',
            ),
            stats,
          );
          const detail = more(list, '查看每日支持记录');
          const table = el('table');
          table.className = 'pbl-trend-table';
          const head = el('thead'),
            heading = el('tr');
          for (const label of ['日期', '主动求助', '小组晚交', '表示能继续', '作品复核通过']) {
            const th = el('th', label);
            th.scope = 'col';
            heading.append(th);
          }
          head.append(heading);
          table.append(head);
          const tbody = el('tbody');
          for (const day of trend.rows) {
            const tr = el('tr');
            for (const value of [day.day, day.requests, day.late, day.resumed, day.reviewed])
              tr.append(el('td', String(value)));
            tbody.append(tr);
          }
          table.append(tbody);
          detail.append(table);
          if (!trend.rows.length) detail.append(el('p', '近 30 天暂无支持记录。', 'pbl-note'));
        }
        const settings = more(list, '本组分级支持设置');
        const form = el('form');
        settings.append(form);
        const enabled = check(form, '启用分级支持建议', records.policy.enabled);
        const threshold = choose(
          form,
          '仍有困难几次后建议教师接手',
          [1, 2, 3, 4, 5].map((n) => [String(n), `${n} 次`]),
        );
        threshold.value = String(records.policy.stuckThreshold);
        form.append(el('p', '建议依据学员自报和作品复核；学员可随时选择教师帮助。', 'pbl-note'));
        submit(form, '保存支持设置', () => ({
          type: 'SET_SUPPORT_POLICY',
          id: g.id,
          revision: records.policy.revision,
          enabled: enabled.checked,
          stuckThreshold: Number(threshold.value),
        }));
        const summary = el(
          'p',
          `本页 ${records.rows.length} 条求助，${records.rows.filter((r) => r.routing.route === 'TEACHER' && !r.routing.resolved).length} 条建议教师接手。`,
          'pbl-note',
        );
        summary.setAttribute('role', 'status');
        list.append(summary);
        const priority = records.rows.filter(
          (r) =>
            !r.routing.resolved &&
            (r.routing.route === 'TEACHER' ||
              r.history.filter((e) => e.action === 'CHECK_SUPPORT').at(-1)?.outcome === 'STUCK' ||
              r.routing.resumed),
        );
        if (priority.length) {
          const follow = more(list, '本页优先复核 · ' + priority.length + ' 条');
          for (const r of priority) {
            const reason =
              r.routing.route === 'TEACHER'
                ? '建议教师接手'
                : r.routing.resumed
                  ? '已自报恢复，核对作品'
                  : '仍有困难';
            button(
              (r.display_name ?? '学员') + ' · ' + reason,
              async () => {
                const article = list.querySelector(
                  '[data-support-index="' + records.rows.indexOf(r) + '"]',
                );
                article?.focus();
              },
              follow,
            );
          }
        }
      }
      if (!records.rows.length)
        list.append(el('p', teacher ? '当前小组暂无求助记录。' : '还没有求助记录。', 'pbl-note'));
      for (const record of records.rows) {
        const item = el('article', undefined, 'pbl-support-record');
        item.tabIndex = -1;
        item.dataset.supportIndex = String(records.rows.indexOf(record));
        const facts = record.facts;
        const milestone = data.version.design.milestones.find((m) => m.id === facts.milestone);
        const closed =
          record.routing.resolved || (record.routing.resumed && record.routing.route !== 'TEACHER');
        item.append(
          el(
            'h3',
            (teacher ? (record.display_name ?? '学员') + ' · ' : '') +
              (milestone?.title ?? '项目任务'),
          ),
          el(
            'p',
            `${record.routing.resolved ? '教师已核对作品' : closed ? '本人表示可继续，待复核' : '待跟进'} · ${new Date(Number(record.created_at)).toLocaleString()}`,
            'pbl-note',
          ),
          el(
            'p',
            { START: '开始任务', FEEDBACK: '收到反馈', RETRY: '准备重交', OTHER: '学习过程中' }[
              facts.moment
            ] +
              ' · ' +
              { LOW: '需要帮助', UNSURE: '还不确定', READY: '有把握，想再确认' }[facts.confidence],
            'pbl-note',
          ),
          el('p', facts.difficulty),
          ...(facts.taskRef
            ? [
                el(
                  'small',
                  '本人最近参与 · ' +
                    (milestone?.microtasks.find((t) => t.id === facts.taskRef.task)?.title ??
                      facts.taskRef.task) +
                    ' · 作品 v' +
                    facts.taskRef.workRevision +
                    (facts.taskRef.level ? ' · 自述：' + facts.taskRef.level : ''),
                ),
              ]
            : []),
          el(
            'p',
            '希望获得：' +
              { EXAMPLE: '示例或更详细的说明', TUTOR: 'AI 辅导', TEACHER: '教师帮助' }[
                facts.preference
              ],
            'pbl-note',
          ),
        );
        const routing = el('section', undefined, 'pbl-routing');
        routing.dataset.route = record.routing.route;
        routing.append(
          el('h4', routes[record.routing.route]),
          el('p', record.routing.reasons.join('；')),
        );
        if (record.routing.teacher) routing.append(el('p', '教师已确认接手', 'pbl-note'));
        if (record.routing.decisionStale)
          routing.append(el('p', '已有新证据或规则更新，需重新审阅支持安排。', 'pbl-note'));
        if (record.routing.declined)
          routing.append(el('p', '学员选择暂不采用此建议，可继续学习或联系教师。', 'pbl-note'));
        item.append(routing);
        const state = record.recovery;
        const rounds = record.rounds || [];
        const current = rounds.at(-1);
        const replaced = (r) =>
          r?.review && r.submission && r.review.submission !== r.submission.id;
        const summary = el('section', undefined, 'pbl-recovery');
        item.append(summary);
        const offer = state.proposal;
        summary.append(
          el('h4', '从哪里继续'),
          el(
            'p',
            (categories[state.kind] || '尚未确认类别') +
              ' · 求助时作品 v' +
              facts.workRevision +
              ' · ' +
              (state.paused
                ? '本人说明暂时中断'
                : replaced(current)
                  ? '新提交待复核'
                  : state.reviewed
                    ? '教师已复核'
                    : state.plan
                      ? '已有个人安排'
                      : '等待下一步证据'),
          ),
        );
        if (offer)
          summary.append(
            el(
              'p',
              offer.name +
                ' · ' +
                offer.intensity +
                ' · ' +
                (moves[state.decision] || '待本人选择'),
            ),
            el('p', state.advice),
            el('small', offer.goal),
          );
        for (const requested of new Set((record.guides || []).map((g) => g.requested))) {
          const steps = record.guides
            .filter((g) => g.requested === requested)
            .flatMap((g) => g.summary || [])
            .filter((s) => s.status === 'AI' || s.status === 'UNAVAILABLE');
          if (steps.length) {
            const failed = steps.filter((s) => s.status === 'UNAVAILABLE').length;
            const timed = steps.filter((s) => Number.isFinite(s.elapsed));
            summary.append(
              el(
                'p',
                (requested === 2 ? '双角色' : requested === 1 ? '单角色' : '本次求助') +
                  ' · 已记录模型步骤 ' +
                  steps.length +
                  '，未返回可用建议 ' +
                  failed +
                  '（' +
                  Math.round((100 * failed) / steps.length) +
                  '%）' +
                  (timed.length
                    ? '，平均每步 ' +
                      (timed.reduce((n, s) => n + s.elapsed, 0) / timed.length / 1000).toFixed(1) +
                      ' 秒'
                    : ''),
              ),
            );
          }
        }
        if (state.plan) summary.append(el('p', '恢复安排 · ' + state.plan));
        summary.append(
          el(
            'p',
            record.comparison
              ? '后续共同稿 v' +
                  record.comparison.work +
                  ' · ' +
                  (record.comparison.changed ? '内容有变化' : '内容未变') +
                  ' · ' +
                  (record.comparison.bySelf ? '本人保存' : '组员保存') +
                  (record.comparison.taskChanged === true ? ' · 关联任务已修改' : '')
              : '暂无可对照的后续修订',
            'pbl-note',
          ),
        );

        if (current) {
          const reportText = (r) =>
            ({ RESUMED: '本人表示可以继续', STUCK: '本人表示仍有困难' })[r.report] ||
            '暂无本人反馈';
          const workText = (r) =>
            r.submission ? '共同提交第 ' + r.submission.version + ' 版' : '暂无后续提交';
          const reviewText = (r) =>
            replaced(r)
              ? '复核对应旧版，新提交待复核'
              : r.review
                ? r.review.outcome === 'CONFIRMED'
                  ? '教师已确认'
                  : '教师建议继续跟进'
                : '尚未复核';
          const compare = more(summary, '支持前后对照');
          compare.append(
            el('p', '仅本人和本班任课教师可见。共同提交不能单独证明个人进步。', 'pbl-note'),
          );
          for (const r of [...rounds].reverse()) {
            const group = el('section', undefined, 'pbl-evidence-round');
            group.append(
              el(
                'h5',
                (r.offer
                  ? r.offer.name + ' · ' + r.offer.edition + ' · ' + r.offer.intensity
                  : moves[r.trigger] || (r.trigger === 'TEACHER' ? '转交教师' : '主动求助')) +
                  ' · ' +
                  new Date(Number(r.at)).toLocaleString('zh-CN'),
              ),
              el(
                'p',
                (categories[r.kind] || '未分类') +
                  ' · 起点 v' +
                  r.work +
                  (r.choice ? ' · ' + moves[r.choice] : '') +
                  (r.attempted ? ' · 本人已尝试' : ''),
              ),
              el('p', reportText(r) + ' · ' + workText(r) + ' · ' + reviewText(r)),
            );
            if (r.submission)
              group.append(
                el(
                  'p',
                  '小组提交时间 · ' + new Date(Number(r.submission.at)).toLocaleString('zh-CN'),
                ),
              );
            if (r.review)
              group.append(
                el('p', '教师复核时间 · ' + new Date(Number(r.review.at)).toLocaleString('zh-CN')),
              );
            if (r.plan) group.append(el('p', '本人安排 · ' + r.plan));
            if (r.review) group.append(el('p', '复核意见 · ' + r.review.message));
            if (r.submission)
              button(
                '查看本轮提交 v' + r.submission.version,
                () => go('submission', g.id + ':' + r.submission.id),
                group,
              );
            compare.append(group);
          }
          summary.append(
            el(
              'p',
              reportText(current) + ' · ' + workText(current) + ' · ' + reviewText(current),
              'pbl-note',
            ),
          );
        }
        const write = (move, message, extra = {}) => ({
          type: 'RECOVERY_STEP',
          request: record.id,
          id: g.id,
          revision: record.revision,
          move,
          message,
          ...extra,
        });
        if (teacher) {
          const d = more(summary, offer ? '调整或停止支持' : '选择支持策略');
          const form = el('form');
          d.append(form);
          const suggestion = records.strategies.find((s) => s.code === state.suggested);
          form.append(el('p', state.reason + (suggestion ? ' · 可考虑' + suggestion.name : '')));
          const select = choose(
            form,
            '支持策略',
            records.strategies.map((s) => [s.code, s.name]),
          );
          select.value = offer?.code || state.suggested || 'HUMAN';
          const intensity = choose(
            form,
            '指导强度',
            ['轻提示', '分步指导', '相似示例'].map((v) => [v, v]),
          );
          const message = labelled(form, '具体下一步', field('具体下一步', '', 'textarea'));
          message.required = true;
          message.maxLength = 600;
          const hint = el('p', '', 'pbl-note');
          form.append(hint);
          select.onchange = () => {
            hint.textContent = records.strategies.find((s) => s.code === select.value).goal;
          };
          select.onchange();
          submit(form, '发送本次建议', () =>
            write('OFFER', message.value, { strategy: select.value, intensity: intensity.value }),
          );
          if (offer) {
            const stop = el('form');
            d.append(stop);
            submit(stop, '停止本次支架', () => write('STOP', '停止当前建议，仍可主动求助。'));
          }
        } else {
          if (offer) {
            const row = el('div', undefined, 'pbl-row');
            summary.append(row);
            for (const [move, title] of [
              ['SEEN', '标记已阅读'],
              ['ADOPT', '采用建议'],
              ['SKIP', '暂不采用'],
            ]) {
              if (state.decision === move || (move === 'SEEN' && state.decision)) continue;
              const f = el('form');
              row.append(f);
              submit(f, title, () => write(move, moves[move]));
            }
            const exchange = parent.querySelector('.pbl-exchange');
            if (state.decision === 'ADOPT' && offer.route && exchange?.resumeWith && milestone)
              button(
                '按建议打开指导',
                () =>
                  exchange.resumeWith(record, facts.taskRef?.task || milestone.microtasks[0].id),
                row,
              );
          }
          const d = more(summary, '安排下一步或更正困难');
          const form = el('form');
          d.append(form);
          const what = choose(
            form,
            '更新学习情况',
            ['PLAN', 'PAUSE', 'TRY', 'CORRECT'].map((k) => [k, moves[k]]),
          );
          const kind = choose(form, '更正类别', Object.entries(categories));
          kind.value = state.kind || '';
          what.onchange = () => {
            kind.parentElement.hidden = what.value !== 'CORRECT';
          };
          what.onchange();
          const text = labelled(
            form,
            '何时继续、如何做或需要更正的情况',
            field('恢复说明', '', 'textarea'),
          );
          text.required = true;
          text.maxLength = 600;
          form.append(
            el('small', '本人和任课教师可见。可写下次可用时段和第一步，不改变正式期限。'),
          );
          submit(form, '保存学习情况', () =>
            write(
              what.value,
              text.value,
              what.value === 'CORRECT' ? { category: kind.value || null } : {},
            ),
          );
          if (data.canEdit && milestone)
            button(
              '继续原任务',
              async () => {
                const task =
                  milestone.microtasks.find((t) => t.id === facts.taskRef?.task) ||
                  milestone.microtasks[0];
                const target = [...parent.querySelectorAll('textarea')].find(
                  (node) => node.dataset.pblTask === task.id,
                );
                if (target) {
                  target.focus();
                  target.scrollIntoView({ block: 'center' });
                }
              },
              summary,
            );
        }
        const timeline = more(item, '查看学习变化');
        const points = [
          {
            id: record.id,
            at: record.created_at,
            title: '提出困难',
            message: facts.difficulty,
            confidence: facts.confidence,
          },
          ...record.history.map((h) => ({
            ...h,
            title:
              (moves[h.move] || actions[h.action] || '支持记录') +
              (h.offer
                ? ' · ' + h.offer.name + ' ' + h.offer.intensity + ' ' + h.offer.edition
                : '') +
              (h.move === 'CORRECT' ? ' · ' + (categories[h.category] || '暂不分类') : '') +
              (h.minutes ? ' · 复核 ' + h.minutes + ' 分钟' : ''),
          })),
          ...(record.guides || []).map((h) => ({
            ...h,
            title: '系统记录 · 指导请求',
            message: h.summary
              .map(
                (s) =>
                  ({
                    SUBJECT: '专业导师',
                    COACH: '实践教练',
                    PROJECT: '项目导师',
                    REVIEW: '评价专家',
                    PLANNER: '学习管家',
                    PEER: '学习伙伴',
                    SUPPORT: '支持助手',
                  })[s.role] +
                  ' · ' +
                  (s.status === 'AI' ? '已生成' : '未生成') +
                  (s.elapsed ? ' ' + Math.round(s.elapsed / 1000) + ' 秒' : '') +
                  (s.calls != null ? ' · 调用 ' + s.calls + ' 次' : ''),
              )
              .join('，'),
          })),
          ...(record.comparison
            ? [
                {
                  ...record.comparison,
                  id: record.id,
                  title: '系统记录 · 后续共同稿 v' + record.comparison.work,
                  message: record.comparison.changed ? '与求助时内容不同' : '仅保存，未见内容变化',
                },
              ]
            : []),
          ...(record.transfer
            ? [
                {
                  ...record.transfer,
                  title: '系统记录 · 已交迁移说明',
                  message: '支架自述 · ' + record.transfer.level,
                },
              ]
            : []),
        ];
        if (record.subsequent)
          points.push({
            id: record.subsequent.id,
            at: record.subsequent.at,
            title: '后续作品已提交',
            message: `第 ${record.subsequent.version} 次共同提交`,
          });
        const flow = el('ol', undefined, 'pbl-support-timeline');
        for (const h of points.sort(
          (a, b) => Number(a.at) - Number(b.at) || a.id.localeCompare(b.id),
        )) {
          const point = el('li');
          const time = el('time', new Date(Number(h.at)).toLocaleString('zh-CN'));
          time.dateTime = new Date(Number(h.at)).toISOString();
          point.append(time, el('strong', h.title), el('p', h.message));
          if (h.confidence)
            point.append(el('p', `学员自报把握：${confidences[h.confidence]}`, 'pbl-note'));
          if (h.outcome)
            point.append(
              el(
                'p',
                {
                  RESUMED: '学员表示已能继续',
                  STUCK: '学员表示仍有困难',
                  CONFIRMED: '教师复核可以继续',
                  FOLLOW_UP: '教师要求继续跟进',
                }[h.outcome],
                'pbl-note',
              ),
            );
          flow.append(point);
        }
        timeline.append(flow);
        const latestMessages = ['REPLY_SUPPORT', 'CHECK_SUPPORT', 'REVIEW_SUPPORT']
          .map((action) => record.history.filter((h) => h.action === action).at(-1))
          .filter(Boolean);
        for (const h of latestMessages) {
          item.append(
            el(
              'p',
              `${h.action === 'REVIEW_SUPPORT' ? (h.outcome === 'CONFIRMED' ? '教师复核 · 可以继续' : '教师复核 · 继续跟进') : h.action === 'REPLY_SUPPORT' ? '教师回应' : h.action === 'CHECK_SUPPORT' ? (h.outcome === 'RESUMED' ? '学员反馈 · 已恢复' : '学员反馈 · 仍需帮助') : actions[h.action]}：${h.message}`,
              'pbl-support-latest',
            ),
          );
        }
        for (const h of record.history) {
          if (h.reviewedSubmission)
            button(
              '查看该次复核作品',
              () => go('submission', g.id + ':' + h.reviewedSubmission),
              item,
            );
        }
        const links = el('div', undefined, 'pbl-row');
        const workLink = (id, text) => button(text, () => go('submission', g.id + ':' + id), links);
        if (facts.baseline) workLink(facts.baseline, '查看求助前作品');
        if (record.subsequent) workLink(record.subsequent.id, '查看后续作品');
        else links.append(el('span', '后续提交尚未出现', 'pbl-note'));
        item.append(links);
        if (!teacher) {
          const choices = el('div', undefined, 'pbl-row');
          const chooseSupport = async (choice) => {
            if (dirty) {
              error.textContent = '请先保存本页输入，再选择支持。';
              return;
            }
            await send({
              type: 'CHOOSE_SUPPORT',
              policyRevision: records.policy.revision,
              expectedRoute: record.routing.route,
              id: g.id,
              request: record.id,
              revision: record.revision,
              choice,
              message: {
                ACCEPT: '愿意尝试这项支持',
                DECLINE: '暂不采用，先继续尝试',
                TEACHER: '希望由教师帮助',
              }[choice],
            });
            await load();
          };
          if (record.routing.route !== 'NONE' && !record.routing.resolved) {
            button('采用支持建议', () => chooseSupport('ACCEPT'), choices);
            button('暂不采用', () => chooseSupport('DECLINE'), choices);
          }
          button('请教师接手', () => chooseSupport('TEACHER'), choices);
          item.append(choices);
          const route = record.routing.route;
          if (
            (route === 'PEER' || route === 'TUTOR') &&
            records.channels[route === 'PEER' ? 'peer' : 'tutor']
          ) {
            const link = el('a', route === 'PEER' ? '进入课程 AI 学习伙伴' : '进入课程 AI 辅导');
            link.href =
              '/zhiban/tutor?' +
              new URLSearchParams({ tenant, offering, course: q.get('course'), role: 'student' }) +
              '#pbl-support-' +
              g.id +
              ':' +
              record.id +
              ':' +
              route;
            item.append(link);
          } else if (route === 'PEER' || route === 'TUTOR')
            item.append(el('p', '本班对应 AI 服务尚未开启，可直接请教师接手。', 'pbl-note'));
        } else if (!record.routing.resolved) {
          const decision = more(item, '审阅分级建议或接手');
          const form = el('form');
          decision.append(form);
          const route = choose(form, '支持安排', Object.entries(routes));
          route.value = record.routing.route;
          const reason = labelled(
            form,
            '安排依据与下一步',
            field('安排依据与下一步', '', 'textarea'),
          );
          reason.required = true;
          reason.maxLength = 2000;
          submit(form, '保存支持安排', () => ({
            type: 'SET_SUPPORT_ROUTE',
            policyRevision: records.policy.revision,
            id: g.id,
            request: record.id,
            revision: record.revision,
            route: route.value,
            message: reason.value,
          }));
        }
        if (
          !closed &&
          (teacher ||
            record.history.some(
              (h) =>
                h.move === 'ADOPT' ||
                h.action === 'REPLY_SUPPORT' ||
                (h.action === 'CHOOSE_SUPPORT' && h.choice === 'ACCEPT'),
            ))
        ) {
          const form = el('form');
          item.append(form);
          let outcome;
          if (!teacher)
            outcome = choose(form, '目前进展', [
              ['RESUMED', '已经能继续学习'],
              ['STUCK', '仍需要帮助'],
            ]);
          const confidence = !teacher
            ? choose(form, '现在对下一步的把握', Object.entries(confidences))
            : null;
          const message = labelled(
            form,
            teacher ? '回应与下一步建议' : '帮助后的反馈',
            field(teacher ? '回应与下一步建议' : '帮助后的反馈', '', 'textarea'),
          );
          message.maxLength = 2000;
          message.required = true;
          submit(form, teacher ? '发送回应' : '保存反馈', () => ({
            type: teacher ? 'REPLY_SUPPORT' : 'CHECK_SUPPORT',
            id: g.id,
            request: record.id,
            revision: record.revision,
            message: message.value,
            ...(!teacher ? { outcome: outcome.value, confidence: confidence.value } : {}),
          }));
        }
        if (
          teacher &&
          record.subsequent &&
          (!current || current.submission?.id === record.subsequent.id)
        ) {
          const review = el('form');
          item.append(review);
          const outcome = choose(review, '对照作品复核', [
            ['CONFIRMED', '已体现改进，可以继续'],
            ['FOLLOW_UP', '仍需继续跟进'],
          ]);
          const message = labelled(review, '作品复核说明', field('作品复核说明', '', 'textarea'));
          message.maxLength = 2000;
          message.required = true;
          const minutes = labelled(
            review,
            '本次复核用时（分钟，可选）',
            field('复核分钟', '', 'number'),
          );
          minutes.min = '1';
          minutes.max = '1440';
          submit(review, '保存作品复核', () => ({
            type: 'REVIEW_SUPPORT',
            submission: record.subsequent.id,
            ...(minutes.value ? { minutes: Number(minutes.value) } : {}),
            id: g.id,
            request: record.id,
            revision: record.revision,
            outcome: outcome.value,
            message: message.value,
          }));
        }
        list.append(item);
      }
      const paging = el('div', undefined, 'pbl-row');
      if (after) button('返回最新求助', () => render(), paging);
      if (records.next) button('更早的求助', () => render(records.next), paging);
      list.append(paging);
    };
    await render();
  };
  // This is a view over the authorized group snapshot. No separate progress ledger.
  function projectBoard(data, box, work, history) {
    const { group: g, version: v } = data;
    const design = v.design,
      cfg = design.pathway;
    const exchange = box.querySelector('.pbl-exchange');
    const task = exchange.querySelector('select');
    const items = design.milestones.flatMap((m) => m.microtasks);
    const missing = items.filter((t) => !g.work.answers[t.id]?.trim());
    const complete = !missing.length && !!g.work.reflection.trim();
    const saved = g.work_revision;
    const board = el('section', undefined, 'pbl-board');
    box.prepend(board);
    board.addEventListener('input', () => (board.dataset.active = 'true'));
    const nav = el('nav'),
      content = el('section');
    nav.setAttribute('aria-label', '项目学习阶段');
    const progress = el(
      'p',
      '共同成果 v' +
        saved +
        ' · 已填写 ' +
        (items.length - missing.length) +
        ' / ' +
        items.length +
        ' 项 · ' +
        (g.work.reflection.trim() ? '已填写反思' : '待填写反思'),
      'pbl-note',
    );
    board.append(el('h3', design.title), progress, nav, content);
    const action = (name, fn, parent = content) => {
      const b = el('button', name);
      b.type = 'button';
      b.onclick = fn;
      parent.append(b);
      return b;
    };
    const focus = (n) => {
      n.tabIndex = n.tabIndex < 0 ? -1 : n.tabIndex;
      n.focus({ preventScroll: true });
      n.scrollIntoView({ block: 'center' });
    };
    const editor = (id) =>
      Array.from(work.querySelectorAll('[data-pbl-task]')).find((n) => n.dataset.pblTask === id);
    const openExchange = (target) => {
      exchange.open = true;
      focus(target || task);
    };
    const stages = ['理解任务', '制订方案', '实践与验证', '总结与迁移'];
    let stageIndex = 0;
    const buttons = stages.map((s, i) => action(i + 1 + ' · ' + s, () => show(i), nav));
    const tools = el('div', undefined, 'pbl-row');
    board.append(tools);
    action('交接与贡献记录', () => openExchange(exchange.querySelector('summary')), tools);
    if (!teacher) {
      const help = exchange.querySelector('[aria-label="需要哪方面的帮助"]');
      if (help)
        action(
          'AI 导师',
          () => {
            // Do not replace a recovery proposal, a chosen route or a running request.
            if (
              !help.disabled &&
              !exchange.open &&
              !exchange.dataset.editing &&
              !aid?.hasChildNodes()
            ) {
              help.value = ['DIRECTION', 'TEAM', 'VERIFY', 'QUALITY'][stageIndex];
              help.dispatchEvent(new Event('change'));
            }
            openExchange(help);
          },
          tools,
        );
      const contact = Array.from(exchange.querySelectorAll('button')).find(
        (b) => b.textContent === '直接向教师求助',
      );
      if (contact)
        action(
          '联系教师',
          () => {
            exchange.open = true;
            contact.click();
          },
          tools,
        );
    }
    const guide = el('aside');
    board.append(guide);
    // Keep one live guidance surface, including cancellation and references.
    const aid = exchange.querySelector('aside');
    if (aid) {
      const update = () => {
        guide.replaceChildren();
        if (!aid.querySelector('h4')) return;
        guide.append(el('h4', '导师讲解板 · ' + task.selectedOptions[0].text));
        for (const node of aid.querySelectorAll('h4,p,small,blockquote'))
          guide.append(node.cloneNode(true));
        action('收起讲解板', () => guide.replaceChildren(), guide);
      };
      new MutationObserver(update).observe(aid, { childList: true });
    }
    const practice = el('div');
    if (/传感器|读数|温度计/.test(design.title + ' ' + cfg?.topic))
      simulation(practice, action, data.canEdit ? items : [], editor, focus);
    function show(i) {
      stageIndex = i;
      buttons.forEach((b, index) => b.setAttribute('aria-current', index === i ? 'step' : 'false'));
      content.replaceChildren();
      if (i === 0) {
        content.append(el('p', design.description));
        if (design.learningObjective) content.append(el('p', '目标 · ' + design.learningObjective));
        if (cfg) content.append(el('p', cfg.cases), el('p', '共用标准 · ' + cfg.rubric));
        const scenario = exchange.querySelector('[aria-label^="我选择的情境"]');
        if (scenario) action('选择情境与挑战', () => openExchange(scenario));
      }
      if (i === 1) {
        content.append(el('p', '按任务分工，约定可参与时段和缺席时的交接办法。认领不会锁定编辑。'));
        const list = el('ol');
        for (const t of items) {
          const row = el('li');
          row.append(
            el('strong', t.title),
            el('p', t.completionCriteria || cfg?.rubric || '核对交付要求'),
          );
          if (data.canEdit)
            action(
              '安排分工',
              () => {
                if (task.disabled || exchange.dataset.editing) {
                  openExchange(exchange.querySelector('summary'));
                  return;
                }
                task.value = t.id;
                task.dispatchEvent(new Event('change'));
                exchange.open = true;
                task.scrollIntoView({ block: 'center' });
              },
              row,
            );
          list.append(row);
        }
        content.append(list);
      }
      if (i === 2) {
        content.append(el('p', '先写下预期，再改变一个条件，核对实际结果。保存后才计入已填写项。'));
        for (const t of items) {
          const row = el('details');
          row.open = missing[0] === t;
          row.append(
            el('summary', (g.work.answers[t.id]?.trim() ? '已填写 · ' : '待完成 · ') + t.title),
            el('p', t.completionCriteria || cfg?.rubric),
            el('pre', g.work.answers[t.id] || '尚无已保存内容'),
          );
          if (editor(t.id)) action('编辑这项成果', () => focus(editor(t.id)), row);
          content.append(row);
        }
        content.append(practice);
        action('按当前版本核对', () => {
          report.textContent = sharedWorkDirty
            ? '编辑内容尚未保存，请保存后重新核对。'
            : 'v' +
              saved +
              ' · ' +
              (complete
                ? '任务与反思均已填写，内容仍须人工核对。'
                : '尚缺 ' +
                  [
                    ...missing.map((t) => t.title),
                    ...(!g.work.reflection.trim() ? ['小组共同反思'] : []),
                  ].join('、'));
        });
        const report = el('p');
        report.setAttribute('role', 'status');
        content.append(report);
        work.oninput = () => {
          report.textContent = '成果已编辑，请保存新版后重新核对。';
        };
      }
      if (i === 3) {
        content.append(
          el(
            'p',
            complete
              ? '请对照评价依据核对当前版本。修订后全组需重新确认。'
              : '先补齐任务和反思，核对后由成员分别确认。',
          ),
        );
        if (cfg) content.append(el('p', '评价依据 · ' + cfg.rubric));
        const reviewed = data.rows.find(
          (row) => row.id === g.latest_submission_id && row.score != null,
        );
        if (reviewed) {
          content.append(
            el('h4', '教师评价 · 成果 v' + reviewed.work_revision),
            el('p', reviewed.feedback),
          );
          if (String(reviewed.work_revision) !== String(saved))
            content.append(el('p', '共同成果已修订，本次评价只对应原提交。'));
          action('核对已评价作品', () => go('submission', g.id + ':' + reviewed.id));
        }
        const reflection = work.querySelector('[aria-label="小组共同反思"]');
        if (reflection) action('反思与全员确认', () => focus(reflection));
        action('查看提交与评价', () => focus(history));
        const transfer = Array.from(exchange.querySelectorAll('button')).find(
          (b) => b.textContent.includes('迁移') && b.textContent !== '延迟迁移反思',
        );
        if (transfer) action('进入个人迁移', () => openExchange(transfer));
      }
      if (i < 3)
        action('下一步 · ' + stages[i + 1], () => {
          show(i + 1);
          buttons[i + 1].focus();
        });
    }
    show(complete ? 3 : missing.length < items.length ? 2 : 0);
  }

  function simulation(parent, action, items, editor, focus) {
    const lab = el('section', undefined, 'pbl-lab');
    lab.append(el('h4', '模拟读数核查'), el('p', '仅用于方法练习，不自动提交或计分。'));
    const mode = pick(lab, '记录来源', [
      ['A', '同一编号 A'],
      ['B', '第二次来自 B'],
    ]);
    const units = pick(lab, '读数单位', [
      ['same', '单位一致'],
      ['scale', '首次为 V，第二次为 mV（差值用 V）'],
      ['incompatible', '首次为 V，第二次为 A'],
    ]);
    const values = ['首次读数', '第二次读数', '预计差值（第二次减首次）'].map((name, i) => {
      const f = labelled(lab, name, field(name, ['18', '22', ''][i], 'number'));
      f.step = 'any';
      f.min = '-1000000';
      f.max = '1000000';
      return f;
    });
    const result = el('output');
    let record = '';
    let append;
    lab.oninput = (e) => {
      if (e.target !== mode && e.target !== units && !values.includes(e.target)) return;
      if (append) append.disabled = true;
      record = '';
      result.textContent = '条件已变化，请重新验证。';
    };
    action(
      '运行模拟',
      () => {
        if (values.some((f) => !f.value || !f.validity.valid)) {
          result.textContent = '请填写三个有效数值（±1000000 以内）。';
          return;
        }
        const [a, b, expected] = values.map((f) => f.valueAsNumber);
        const converted = units.value === 'scale' ? b / 1000 : b;
        const difference = converted - a;
        result.textContent =
          mode.value !== 'A'
            ? '编号不同，不能据此判断同一设备变化。请先核对来源。'
            : units.value === 'incompatible'
              ? '电压与电流不能相减，请检查测量对象。'
              : (units.value === 'scale' ? b + ' mV = ' + converted + ' V · ' : '') +
                'A → A · 实际差值 ' +
                Number(difference.toPrecision(12)) +
                ' · ' +
                (Math.abs(expected - difference) <=
                Number.EPSILON * Math.max(Math.abs(a), Math.abs(converted), Math.abs(expected)) * 2
                  ? '与预期一致。请再换一个条件。'
                  : '与预期不同，请检查顺序和单位。');
        record =
          '模拟练习 · A ' +
          a +
          ' → ' +
          mode.value +
          ' ' +
          b +
          '，' +
          units.selectedOptions[0].textContent +
          '，预计差值 ' +
          expected +
          '。' +
          result.textContent;
        if (append) append.disabled = false;
      },
      lab,
    );
    lab.append(result);
    if (items.length) {
      const dest = pick(
        lab,
        '记录到任务草稿',
        items.map((t) => [t.id, t.title]),
      );
      dest.selectedIndex = items.length - 1;
      append = action(
        '追加模拟记录',
        () => {
          if (!record) return;
          const area = editor(dest.value);
          const updated = [area.value, record].filter(Boolean).join('\n');
          if (updated.length > area.maxLength) {
            result.textContent = '该任务剩余字数不足，请先精简内容。';
            return;
          }
          area.value = updated;
          area.dispatchEvent(new Event('input', { bubbles: true }));
          append.disabled = true;
          result.textContent = '已追加到输入框。请补充观察和判断，保存共享成果后全组可见。';
          focus(area);
        },
        lab,
      );
      append.disabled = true;
    }
    parent.append(lab);
  }
  const stagesNow = {
    START: '开始项目',
    PRACTICE: '动手实践',
    SUBMITTED: '提交后',
    FEEDBACK: '收到评价',
    RETRY: '修改作品',
  };
  const dayOf = (at) => new Date(at + 28800000).toISOString().slice(0, 10);
  const heatmap = (parent, title, rows, dimensions, personal, today) => {
    const figure = el('section', undefined, 'pbl-heat');
    figure.append(
      el('h3', title),
      el(
        'p',
        personal
          ? '近 30 天 · 北京时间。自评取当天最后一次，1–5 表示程度。琥珀色越深，难度越高。下三行是次数。— 表示无记录。点按色块查看当天详情。'
          : '近 30 天 · 北京时间。颜色越深次数越多，5 次起同色。— 表示当天无记录。求助分类计入总数，点击色块查看次数。',
        'pbl-note',
      ),
    );
    parent.append(figure);
    if (!rows.length) {
      figure.append(el('p', '还没有记录。'));
      return;
    }
    const dates = new Map(rows.map((r) => [r.day, r]));
    const calendar = [];
    for (let i = 0; i < 31; i++) {
      const day = new Date(Date.parse(today + 'T00:00:00Z') - i * 86400000)
        .toISOString()
        .slice(0, 10);
      if (i >= (personal ? 7 : 14) && day < rows[0].day) break;
      calendar.push(dates.get(day) ?? { day, empty: true });
    }
    const area = el('div'),
      table = el('table'),
      head = el('tr'),
      detail = el('output');
    area.tabIndex = 0;
    area.setAttribute('role', 'region');
    area.setAttribute('aria-label', title);
    table.setAttribute('aria-label', title);
    head.append(el('th', '日期'));
    for (const row of calendar) head.append(el('th', row.day.slice(5)));
    table.append(head);
    for (const [key, label] of dimensions) {
      const tr = el('tr'),
        th = el('th', label);
      th.scope = 'row';
      tr.append(th);
      for (const row of calendar) {
        if (row.empty) {
          const blank = el('td', '—', 'pbl-unobserved');
          tr.append(blank);
          continue;
        }
        const value = row[key] ?? '—',
          cell = el('td');
        const count = !['confidence', 'mood', 'difficulty'].includes(key);
        const text =
          row.day + ' · ' + label + ' ' + value + (value === '—' ? '' : count ? ' 次' : ' / 5');
        const tile = el('button', String(value));
        tile.type = 'button';
        tile.dataset.metric = key;
        tile.dataset.level = String(Math.min(5, Number(value) || 0));
        tile.setAttribute('aria-label', text);
        tile.onclick = () => {
          detail.textContent = text + (row.note ? ' · ' + row.note : '');
        };
        cell.append(tile);
        tr.append(cell);
      }
      table.append(tr);
    }
    area.append(table);
    figure.append(area, detail);
  };
  const teamHeat = (parent, trend) => {
    heatmap(
      parent,
      '班级韧性热力图 · 学习支持事件',
      trend.rows,
      [
        ['requests', '主动求助'],
        ['learning', '理解与方法'],
        ['timing', '时间安排'],
        ['team', '协作'],
        ['tools', '工具与资源'],
        ['late', '逾期提交'],
        ['stuck', '仍有困难'],
        ['resumed', '自报恢复'],
        ['reviewed', '复核确认'],
      ],
      false,
      dayOf(trend.asOf),
    );
    const total = (offset) =>
      trend.rows
        .filter(
          (r) =>
            r.day >= dayOf(trend.asOf - (offset + 6) * 86400000) &&
            r.day <= dayOf(trend.asOf - offset * 86400000),
        )
        .reduce((n, r) => n + r.stuck, 0);
    parent.append(
      el(
        'p',
        `近 7 天“仍有困难”反馈 ${total(0)} 次，前 7 天 ${total(7)} 次。只统计本班项目事件，不包含私人自评。请结合本组求助和后续作品逐项复核，不按次数给学生定级。`,
        'pbl-note',
      ),
    );
  };
  const momentPanel = (data, parent) => {
    const m = data.moments;
    if (!m || teacher) return;
    const section = el('section', undefined, 'pbl-now'),
      stage = stagesNow[m.stage];
    parent.append(section);
    section.append(
      el('h3', '此刻学习感受 · ' + stage),
      el(
        'p',
        '自愿填写，默认仅本人可见。每个阶段每天一次，本组每天最多三次。跳过不影响学习、评价和求助。',
        'pbl-note',
      ),
    );
    if (m.open && ['OPEN', 'ACTIVE'].includes(m.status)) {
      const form = el('form');
      const labels = {
        confidence: '对下一步的把握',
        mood: '此刻的心情',
        difficulty: '当前任务难度',
      };
      const anchors = {
        confidence: '没把握 → 很有把握',
        mood: '低落 → 愉快',
        difficulty: '容易 → 很难',
      };
      for (const [key, title] of Object.entries(labels)) {
        const set = el('fieldset');
        set.append(el('legend', title + ' · ' + anchors[key]));
        for (let i = 1; i <= 5; i++) {
          const l = el('label'),
            input = field(title + ' ' + i, String(i), 'radio');
          input.name = key;
          input.required = true;
          l.append(input, String(i));
          set.append(l);
        }
        form.append(set);
      }
      form.onchange = () => {
        form.dataset.started = 'yes';
      };
      const save = async (decision) => {
        if (
          dirty ||
          sharedWorkDirty ||
          pending ||
          root.querySelector('form[data-study-dirty],.pbl-exchange[data-editing]')
        ) {
          note.textContent = '请先保存其他编辑，再记录此刻感受。';
          return;
        }
        const ratings =
          decision !== 'ANSWER'
            ? null
            : Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, Number(v)]));
        await send({
          type: 'LEARNING_MOMENT',
          id: data.group.id,
          token: m.token,
          decision,
          ratings,
        });
        await load();
      };
      if (m.status === 'OPEN') {
        form.replaceChildren();
        button('开始即时自评', () => save('BEGIN'), form);
        form.append(el('span', '可选 · 开始后 15 分钟内填写，作品更新或跨日即结束。', 'pbl-note'));
      } else {
        const expires = el(
          'p',
          '请按当下感受填写，本次截止 ' +
            new Date(Date.now() + m.remainingMs).toLocaleTimeString() +
            '（以服务器时间为准）。',
          'pbl-note',
        );
        form.prepend(expires);
        sampleTimer = setTimeout(() => {
          if (form.isConnected) {
            form.replaceChildren(el('p', '本次自评已到期，不再补填。'));
            delete form.dataset.started;
          }
        }, m.remainingMs);

        const submitNow = el('button', '记录此刻');
        submitNow.type = 'submit';
        form.append(submitNow);
        form.onsubmit = (e) => {
          e.preventDefault();
          void run(() => save('ANSWER'));
        };
      }
      button('今天跳过', () => save('SKIP'), form);
      section.append(form);
    } else
      section.append(
        el(
          'p',
          m.open
            ? {
                EXPIRED: '本次自评已结束，未填写不计分。',
                DONE: '本阶段今天已记录。',
                LIMIT: '今天已达到三次上限。',
                SKIPPED: '今天已跳过。',
              }[m.status]
            : '当前项目已关闭。',
        ),
      );
    if (m.next && m.open) {
      const suggestions = {
        TEACHER: '连续两次感觉困难或把握不大，可请教师一起拆解这一步。',
        PAUSE: '可以先休息，回来后只做一个小步骤。',
        TUTOR: '感觉有困难或把握不大，可先看示例或选择 AI 辅导。',
        PRACTICE: '试着独立完成一个小步骤，再核对成果。',
      };
      section.append(el('p', suggestions[m.next] + ' 仅供参考，求助不会附带分值。'));
      for (const [key, label] of [
        ['TUTOR', '选择 AI 辅导'],
        ['TEACHER', '请教师帮助'],
      ]) {
        const option = button(
          label,
          async () => {
            const choice = parent.querySelector('.pbl-support select[aria-label="希望获得的帮助"]');
            if (!choice) return;
            choice.closest('details').open = true;
            choice.value = option.dataset.preference;
            choice.closest('form').querySelector('textarea').focus();
          },
          section,
        );
        option.dataset.preference = key;
      }
    }
    const byDay = new Map(m.activity.map((r) => [r.day, r]));
    for (const r of [...m.rows].reverse()) {
      const day = dayOf(r.at),
        row = byDay.get(day) || { day, edits: 0, requests: 0, submitted: 0 };
      const time = new Date(r.at + 28800000).toISOString().slice(11, 16);
      row.note =
        (row.note ? row.note + '；' : '') +
        time +
        ' ' +
        stagesNow[r.stage] +
        ' · 作品 v' +
        r.work +
        ' ' +
        (r.ratings
          ? `把握 ${r.ratings.confidence}、心情 ${r.ratings.mood}、难度 ${r.ratings.difficulty}`
          : { ACTIVE: '填写中', EXPIRED: '到期未填', SKIP: '主动跳过' }[r.status]);
      Object.assign(row, r.ratings);
      byDay.set(day, row);
    }
    const history = el('details');
    history.append(
      el('summary', '我的学习韧性热力图'),
      el(
        'p',
        '自评与行为并列展示，不推断心理状态，不计算韧性分数。小组提交不等于个人贡献。',
        'pbl-note',
      ),
    );
    const saved = m.rows.filter((r) => r.ratings);
    const missing = m.rows.filter((r) => r.status === 'EXPIRED').length;
    history.append(
      el(
        'p',
        `已答 ${saved.length} / 已开始 ${saved.length + missing + m.rows.filter((r) => r.status === 'ACTIVE').length} · 到期未填 ${missing} · 跳过 ${m.rows.filter((r) => r.status === 'SKIP').length}。未开始不计入，难度 1 表示很容易。`,
      ),
    );
    if (saved.length > 1) {
      const [latest, prior] = saved;
      history.append(
        el(
          'p',
          `最近两次 · 把握 ${prior.ratings.confidence} → ${latest.ratings.confidence}，心情 ${prior.ratings.mood} → ${latest.ratings.mood}，难度 ${prior.ratings.difficulty} → ${latest.ratings.difficulty}。`,
        ),
      );
    }
    section.append(history);
    heatmap(
      history,
      '自评与实践记录',
      [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)),
      [
        ['confidence', '把握'],
        ['mood', '心情'],
        ['difficulty', '难度'],
        ['edits', '本人编辑'],
        ['requests', '本人求助'],
        ['submitted', '小组提交'],
      ],
      true,
      m.day,
    );
  };
  const loadGroup = async () => {
    const data = await api(
      '?' +
        new URLSearchParams({
          group: current.id,
          ...(current.after ? { after: current.after } : {}),
        }),
    );
    body.replaceChildren();
    sharedWorkDirty = false;
    const g = data.group,
      v = data.version,
      box = panel(g.name);
    button('返回项目', () => go('project', g.project_id ?? data.project.id), box);
    box.append(
      el(
        'p',
        `${v.design.title} · 固定版本 ${v.version} · ${data.project.state === 'OPEN' ? '开放' : '已关闭'} · 截止：${v.deadline_at ? new Date(Number(v.deadline_at)).toLocaleString() : '不限'} · ${v.allow_resubmit ? '允许修改后重新确认并重交' : '仅允许一次提交'}`,
        'pbl-note',
      ),
    );
    if (data.members.length) {
      const list = el('ul');
      for (const m of data.members) {
        const ack = data.confirmations.find(
          (c) =>
            c.membership_id === m.membership_id &&
            c.enrollment_id === m.enrollment_id &&
            c.work_revision === g.work_revision &&
            c.membership_revision === g.membership_revision &&
            c.confirmed,
        );
        list.append(el('li', `${m.display_name} · ${ack ? '已确认当前成果' : '待确认'}`));
      }
      box.append(list);
    }
    momentPanel(data, box);
    await window.zhibanPblStudy({
      moments: data.moments,
      stagesNow,
      parent: box,
      group: g.id,
      api,
      send,
      button,
      el,
      labelled,
      field,
      check,
      changed,
      reload: load,
      tenant,
      offering,
      hasOtherEdits: () => nonSupportDirty || sharedWorkDirty || !!pending,
    });
    let work;
    if (g.work) handover(box, data);
    await supportPanel(data, box);
    if (g.work) {
      const status = el(
        'p',
        `共享成果版本 ${g.work_revision} · 名单版本 ${g.membership_revision}`,
        'pbl-note',
      );
      box.append(status);
      work = panel('共同成果', box);
      tasks(work, v.design, data.canEdit ? null : g.work.answers);
      if (data.canEdit) {
        const form = el('form'),
          answers = {};
        work.append(form);
        for (const m of v.design.milestones)
          for (const t of m.microtasks) {
            const area = labelled(
              form,
              t.title + ' · 共同成果',
              field(t.title + ' · 共同成果', g.work.answers[t.id] ?? '', 'textarea'),
            );
            area.dataset.pblTask = t.id;
            area.maxLength = 2000;
            answers[t.id] = area;
          }
        const reflection = labelled(
          form,
          '小组共同反思',
          field('小组共同反思', g.work.reflection, 'textarea'),
        );
        reflection.maxLength = 3000;
        form.oninput = (e) => {
          if (e.target instanceof HTMLTextAreaElement) {
            sharedWorkDirty = true;
            changed();
          }
        };
        const save = el('button', '保存共享成果');
        save.type = 'submit';
        form.append(save);
        form.onsubmit = (e) => {
          e.preventDefault();
          void run(async () => {
            await send({
              type: 'SAVE_WORK',
              id: g.id,
              revision: g.revision,
              work: {
                answers: Object.fromEntries(Object.entries(answers).map(([k, x]) => [k, x.value])),
                reflection: reflection.value,
              },
            });
            await load();
          });
        };
        const ack = check(form, '我已核对当前已保存成果，同意作为本组共同提交');
        button(
          '确认当前成果',
          async () => {
            if (dirty) {
              error.textContent = '请先保存共享成果，再确认。';
              return;
            }
            if (!ack.checked) {
              error.textContent = '请先勾选核对确认。';
              return;
            }
            await send({ type: 'CONFIRM_WORK', id: g.id, revision: g.revision });
            await load();
          },
          form,
        );
        button(
          '撤回我的确认',
          async () => {
            await send({ type: 'RETRACT_CONFIRMATION', id: g.id, revision: g.revision });
            await load();
          },
          form,
        );
        button(
          '提交全组已确认成果',
          async () => {
            if (dirty) {
              error.textContent = '有未保存内容，请先保存并重新确认。';
              return;
            }
            if (
              !confirm(
                `提交共享成果版本 ${g.work_revision}？提交后固定当前内容和成员；全员须已确认此版。`,
              )
            )
              return;
            const s = await send({ type: 'SUBMIT_GROUP', id: g.id, revision: g.revision });
            await go('submission', g.id + ':' + s.id);
          },
          form,
        );
      } else if (g.work) work.append(el('h3', '共同反思'), el('pre', g.work.reflection));
      const revisions = el('details', undefined, 'pbl-revisions');
      revisions.append(el('summary', '协作修订历史'));
      box.append(revisions);
      button('加载修订记录', () => loadRevisions(g.id, revisions, v.design), revisions);
    }
    if (teacher) await groupForm(data.project, g, data.members);
    const history = panel('正式共同提交与评价');
    if (work) projectBoard(data, box, work, history);
    for (const s of data.rows) {
      const item = panel('', history);
      item.append(
        el('h3', `第 ${s.version} 次共同提交`),
        el('p', `成果版本 ${s.work_revision} · ${s.members.map((m) => m.displayName).join('、')}`),
        el(
          'p',
          s.score === null || s.score === undefined ? '待教师评价' : `教师评价 ${s.score}/100`,
          'pbl-score',
        ),
      );
      button(
        teacher ? '查看并评价' : '查看成果与评价',
        () => go('submission', g.id + ':' + s.id),
        item,
      );
    }
    if (!data.rows.length) history.append(el('p', '尚无可见的正式共同提交。'));
    pager(data.next, (n) => go('group', g.id, n));
  };
  // Derive the handover only from the group's authorized, fixed-version snapshots.
  const loadRevisions = async (id, parent, design, after = null, seen = []) => {
    let data;
    try {
      data = await api(
        '?' + new URLSearchParams({ group: id, kind: 'REVISIONS', ...(after ? { after } : {}) }),
      );
    } catch (err) {
      if ([401, 403, 404].includes(err.status)) parent.querySelector('.pbl-handoff')?.remove();
      throw err;
    }
    const rows = seen.concat(data.rows);
    const list = el('section', undefined, 'pbl-handoff');
    const fields = design.milestones.flatMap((m) =>
      m.microtasks.map((t) => ({
        name: m.title + ' · ' + t.title,
        read: (w) => w.answers[t.id] ?? '',
      })),
    );
    const current = rows[0];
    if (current) {
      const todo = fields.filter((f) => !f.read(current.work).trim());
      list.append(
        el('h3', '接班核对 · 版本 ' + current.work_revision),
        el(
          'p',
          todo.length
            ? '尚未填写：' + todo.map((f) => f.name).join('、')
            : '任务已有记录，请按交付要求核对内容。',
        ),
        el('p', '保存人只说明谁保存了这版，不代表独立贡献或完成质量。', 'pbl-note'),
      );
    } else list.append(el('p', '尚无可见修订。'));
    fields.push({ name: '小组共同反思', read: (w) => w.reflection ?? '' });
    rows.forEach((r, i) => {
      const prev = rows[i + 1];
      const compare =
        prev &&
        BigInt(prev.work_revision) + 1n === BigInt(r.work_revision) &&
        prev.membership_revision === r.membership_revision;
      const d = el('details');
      d.open = i === 0;
      d.append(
        el(
          'summary',
          '成果版本 ' +
            r.work_revision +
            ' · ' +
            r.author_name +
            ' · ' +
            new Date(Number(r.created_at)).toLocaleString('zh-CN'),
        ),
      );
      if (!compare)
        d.append(
          el(
            'p',
            prev
              ? '名单或版本有变化，单独展示本版。'
              : data.next
                ? '读取更早记录后可核对差异。'
                : '最早可见版本。',
            'pbl-note',
          ),
        );
      const changed = fields.filter((f) => !compare || f.read(prev.work) !== f.read(r.work));
      if (!changed.length) d.append(el('p', '任务内容与反思均未变更。'));
      for (const f of changed) {
        d.append(el('h4', f.name));
        if (compare)
          d.append(
            el('small', '上版'),
            el('pre', f.read(prev.work) || '未填写'),
            el('small', '本版'),
          );
        d.append(el('pre', f.read(r.work) || '未填写'));
      }
      const original = el('details');
      original.append(el('summary', '核对原始版本'), el('pre', JSON.stringify(r.work, null, 2)));
      d.append(original);
      list.append(d);
    });
    if (data.next)
      button('读取更早修订', () => loadRevisions(id, parent, design, data.next, rows), list);
    parent.querySelector('.pbl-handoff')?.remove();
    parent.append(list);
  };
  const loadSubmission = async () => {
    const [group, id] = current.id.split(':');
    const data = await api(
      '?' +
        new URLSearchParams({
          group,
          submission: id,
          kind: 'EVALUATIONS',
          ...(current.after ? { after: current.after } : {}),
        }),
    );
    body.replaceChildren();
    const s = data.submission,
      box = panel(`${data.group.name} · 第 ${s.version} 次共同提交`);
    button('返回小组', () => go('group', group), box);
    box.append(
      el(
        'p',
        `固定成果版本 ${s.work_revision} · 名单版本 ${s.membership_revision} · ${s.members.map((m) => m.displayName).join('、')}`,
        'pbl-note',
      ),
    );
    tasks(box, data.version.design, s.work.answers);
    box.append(el('h3', '共同反思'), el('pre', s.work.reflection));
    const latest = data.evaluations[0],
      evals = panel('教师公开评价');
    for (const e of data.evaluations) {
      evals.append(el('h3', `评价版本 ${e.version} · ${e.score}/100`), el('pre', e.feedback));
      if (e.reason) evals.append(el('p', '更正原因：' + e.reason));
    }
    if (!teacher && latest)
      button(
        '就本次反馈求助',
        async () => {
          supportMoment = 'FEEDBACK';
          await go('group', group);
        },
        evals,
      );
    if (!latest) evals.append(el('p', '尚待教师评价。'));
    pager(data.next, (n) => go('submission', current.id, n), evals);
    if (teacher && !current.after) {
      const form = el('form');
      panel('发布／更正项目评价').append(form);
      form.append(
        el('p', '此为该次小组成果的教师评价，不自动写入个人活动成绩或课程总评。', 'pbl-note'),
      );
      const score = labelled(
        form,
        '项目评分（0–100）',
        field('项目评分（0–100）', latest?.score ?? '', 'number'),
      );
      score.min = '0';
      score.max = '100';
      score.required = true;
      const feedback = labelled(
        form,
        '公开评价',
        field('公开评价', latest?.feedback ?? '', 'textarea'),
      );
      feedback.required = true;
      feedback.maxLength = 4000;
      const reason = labelled(
        form,
        '更正原因（已有评价时必填）',
        field('更正原因（已有评价时必填）', '', 'textarea'),
      );
      reason.required = !!latest;
      reason.maxLength = 1000;
      const ack = check(form, '确认向本次共同提交成员发布评价');
      ack.required = true;
      const submit = el('button', latest ? '发布评价更正' : '发布教师评价');
      submit.type = 'submit';
      form.append(submit);
      form.oninput = changed;
      form.onsubmit = (e) => {
        e.preventDefault();
        void run(async () => {
          await send({
            type: 'PUBLISH_EVALUATION',
            id: s.id,
            revision: latest?.version ?? '0',
            score: Number(score.value),
            feedback: feedback.value,
            reason: reason.value,
          });
          await load();
        });
      };
    }
  };
  async function load() {
    if (dead) return;
    clearTimeout(sampleTimer);
    dirty = false;
    nonSupportDirty = false;
    syncDirty();
    note.textContent = '';
    allProjects.hidden = teacher && current.kind === 'projects';
    if (current.kind === 'projects') await loadProjects();
    else if (current.kind === 'project') await loadProject();
    else if (current.kind === 'group') await loadGroup();
    else await loadSubmission();
  }
  window.addEventListener('beforeunload', (e) => {
    if (!courseGuard && (dirty || pending)) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  document.addEventListener(
    'click',
    (e) => {
      const a = e.target.closest?.('a[href]');
      if (!courseGuard && a && (dirty || pending) && !discard()) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
  const stop = () => {
    dead = true;
    dirty = false;
    pending = null;
    syncDirty();
    for (const r of requests) r.abort();
    clearInterval(poll);
    clearTimeout(sampleTimer);
    channel?.close();
  };
  const channel =
    typeof BroadcastChannel === 'function' ? new BroadcastChannel('zhiban-session') : null;
  if (channel)
    channel.onmessage = () => {
      stop();
      root.replaceChildren(el('p', '会话已变化，请返回工作台重新进入课程。'));
    };
  window.addEventListener('pagehide', stop, { once: true });
  const selectionFromHash = (h) => {
    const m = /^#(project|group|submission)-([0-9a-f:-]+)$/.exec(h);
    return m ? { kind: m[1], id: m[2], after: null } : { kind: 'projects', id: null, after: null };
  };
  async function adoptHash() {
    if (busy || queuedHash === null || dead) return;
    const target = queuedHash;
    queuedHash = null;
    if (pending || !discard()) {
      history.replaceState(null, '', location.pathname + location.search + lastHash);
      if (pending) error.textContent = '请先确认上一操作结果，再切换。';
      return;
    }
    current = selectionFromHash(target);
    lastHash = target;
    dirty = false;
    await run(load);
  }
  window.addEventListener('hashchange', () => {
    queuedHash = location.hash;
    void adoptHash();
  });
  current = selectionFromHash(location.hash);
  await run(load);
  poll = setInterval(() => {
    if (
      !dead &&
      !busy &&
      !dirty &&
      !pending &&
      !root.contains(document.activeElement) &&
      !root.querySelector(
        '.pbl-now [data-started],.pbl-now details[open],details[open] > form,.pbl-exchange[open],.pbl-board[data-active]',
      ) &&
      !document.hidden &&
      current.kind === 'group'
    )
      void run(load);
  }, 7000);
})();

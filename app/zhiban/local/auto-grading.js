(async () => {
  if (window.zhibanCoursePage && !(await window.zhibanCoursePage.ready)) return;
  const p = new URLSearchParams(window.zhibanCoursePage?.query ?? location.search),
    tenant = p.get('tenant'),
    offering = p.get('offering'),
    role = p.get('role'),
    mode = role === 'teacher' ? 'TEACHER' : 'STUDENT',
    root = document.getElementById('auto-grading');
  if (
    ![tenant, offering].every((x) => /^[0-9a-f-]{36}$/.test(x ?? '')) ||
    !['teacher', 'student'].includes(role)
  ) {
    root.textContent = '请从已授权课程进入。';
    return;
  }
  const base = `/api/zhiban/autograde/${tenant}/offerings/${offering}`,
    el = (tag, s) => {
      const n = document.createElement(tag);
      if (s !== undefined) n.textContent = s;
      return n;
    },
    text = (p, s) => p.append(el('p', s));
  let view = mode === 'TEACHER' && location.hash === '#jobs' ? 'JOBS' : 'POLICIES',
    timer = null,
    busy = false;
  const abort = new AbortController();
  window.addEventListener(
    'pagehide',
    () => {
      abort.abort();
      clearTimeout(timer);
    },
    { once: true },
  );
  const heading = el('div');
  heading.className = 'policy-heading';
  heading.append(el('h2', mode === 'TEACHER' ? 'AI 评分管理' : 'AI 评分与申诉'));
  root.append(heading);
  const grades = window.zhibanCoursePage.href('grades');
  const manual = el('a', '前往人工评分');
  manual.href = grades + '#queue';
  const nav = el('nav'),
    alert = el('p'),
    list = el('div');
  alert.setAttribute('role', 'alert');
  nav.className = 'result-tabs';
  nav.setAttribute('aria-label', 'AI 评分视图');
  list.className = 'policy-list';
  root.append(nav, alert, list);
  async function req(c = null, key = null, args = {}) {
    const h = { 'x-zhiban-request': 'identity-v1' },
      signal = AbortSignal.any([abort.signal, AbortSignal.timeout(15000)]);
    if (c) {
      const r = await fetch('/api/zhiban/identity/csrf', { headers: h, signal });
      if (!r.ok) throw Error('登录已失效');
      h['x-zhiban-csrf'] = (await r.json()).csrfToken;
      h['content-type'] = 'application/json';
      h['x-zhiban-command'] = key;
    }
    const r = await fetch(base + (c ? '' : '?' + new URLSearchParams({ mode, view, ...args })), {
        method: c ? 'POST' : 'GET',
        headers: h,
        signal,
        cache: 'no-store',
        ...(c ? { body: JSON.stringify(c) } : {}),
      }),
      v = await r.json();
    if (!r.ok)
      throw Error(
        r.status === 409
          ? '版本、任务或授权已变化，请刷新核对；输入仍保留。'
          : r.status === 503
            ? '真实模型或服务暂不可用，请重试或走人工评分。'
            : '当前请求不可用，请核对课程授权与输入。',
      );
    return v;
  }
  function button(parent, title, fn) {
    const b = el('button', title);
    b.type = 'button';
    b.onclick = async () => {
      b.disabled = true;
      try {
        await fn();
      } catch (e) {
        alert.textContent = e.message;
      } finally {
        b.disabled = false;
      }
    };
    parent.append(b);
    return b;
  }
  function input(f, label, value = '', tag = 'textarea') {
    const l = el('label', label),
      n = el(tag);
    n.setAttribute('aria-label', label);
    n.required = true;
    n.value = value;
    l.append(n);
    f.append(l);
    return n;
  }
  function form(parent, label, fields, make) {
    const f = el('form'),
      i = fields(f);
    let pending = null;
    f.oninput = () => {
      pending = null;
      window.zhibanCoursePage?.setDirty('auto-form', true, f);
    };
    const b = el('button', label);
    b.type = 'submit';
    f.append(b);
    f.onsubmit = async (e) => {
      e.preventDefault();
      if (
        !pending &&
        label === '启用／更新自动正式评分' &&
        !confirm(
          '确认启用 ' +
            parent.dataset.target +
            ' 的正式 AI 评分？仅用于该版本的新提交，已有成绩保留。教师负责核对、申诉和公开更正。',
        )
      )
        return;
      b.disabled = true;
      try {
        if (!pending) pending = { c: make(i), key: crypto.randomUUID() };
        await req(pending.c, pending.key);
        window.zhibanCoursePage?.setDirty('auto-form', false);
        await load();
      } catch (e) {
        alert.textContent = e.message;
      } finally {
        b.disabled = false;
      }
    };
    parent.append(f);
    return f;
  }
  for (const [v, title] of [
    ['POLICIES', '评分规则'],
    ['JOBS', mode === 'TEACHER' ? '服务任务' : '本人成绩与申诉'],
    ['APPEALS', '申诉记录'],
  ])
    button(nav, title, async () => {
      if (!busy) await load(null, v);
    }).dataset.view = v;
  if (mode === 'TEACHER') nav.append(manual);
  async function load(cursor = null, nextView = view) {
    if (busy) return;
    busy = true;
    root.setAttribute('aria-busy', 'true');
    try {
      const r = await req(null, null, { view: nextView, ...(cursor ? { cursor } : {}) });
      view = nextView;
      alert.textContent = '';
      nav.querySelectorAll('[data-view]').forEach((b) => {
        if (b.dataset.view === view) b.setAttribute('aria-current', 'page');
        else b.removeAttribute('aria-current');
      });
      if (!cursor) window.zhibanCoursePage.setDirty('auto-form', false);
      if (!cursor) list.replaceChildren();
      if (!cursor && view === 'POLICIES' && mode === 'TEACHER')
        text(
          list,
          r.capability?.ready
            ? `实际模型：${r.capability.provider} / ${r.capability.model}`
            : 'AI 评分暂不可用，可继续人工评分。',
        );
      if (view === 'JOBS' && mode === 'TEACHER') {
        const failed = r.rows.filter((x) => x.request_state === 'FAILED').length;
        text(list, '本批 ' + r.rows.length + ' 项 · 失败待核对 ' + failed + ' 项');
      }
      for (const x of r.rows) {
        const card = el('section');
        card.append(el('h3', x.title ?? (view === 'APPEALS' ? '成绩申诉' : '服务任务')));
        list.append(card);
        if (view === 'POLICIES') {
          const active = x.enabled && x.activity_version === x.published_version;
          const changed = x.policy_id && Number(x.activity_version) !== Number(x.published_version);
          const state = el(
            'span',
            active ? '已启用' : changed ? '版本已变化' : x.enabled === true ? '需核对' : '未启用',
          );
          state.className = 'policy-state';
          card.append(el('small', '活动 v' + x.published_version), state);
          if (mode === 'TEACHER' && Number.isInteger(x.manual_count))
            card.append(el('small', '待人工处理 ' + x.manual_count + ' 份'));
          const detail = el('details');
          detail.dataset.target = '《' + x.title + '》v' + x.published_version;
          detail.append(
            el('summary', mode === 'TEACHER' && r.capability?.ready ? '配置规则' : '查看规则'),
          );
          card.append(detail);
          if (x.policy_id)
            text(detail, '规则绑定 v' + x.activity_version + ' · ' + x.provider + ' / ' + x.model);
          if (x.rubric) text(detail, '评分规则：' + x.rubric);
          else text(detail, '尚无评分规则。');
          if (
            mode === 'TEACHER' &&
            (x.activity_type === 'TEXT_RESPONSE' || x.mode === 'ASSESSED')
          ) {
            if (r.capability?.ready) {
              text(
                detail,
                '仅对本版本的新提交正式计分。已有成绩保留，学生可以申诉，教师更正需公开说明。',
              );
              form(
                detail,
                '启用／更新自动正式评分',
                (f) => ({
                  rubric: input(f, '固定评分规则', x.rubric ?? ''),
                  max: input(
                    f,
                    '满分',
                    String((x.max_points ?? x.quiz_max_points ?? 10000) / 100),
                    'input',
                  ),
                }),
                (i) => ({
                  type: 'ENABLE',
                  activityId: x.id,
                  activityVersion: x.published_version,
                  revision: x.revision,
                  rubric: i.rubric.value,
                  maxPoints: Math.round(Number(i.max.value) * 100),
                }),
              );
            }
            if (x.enabled)
              button(detail, '停用自动评分', async () => {
                await req(
                  { type: 'DISABLE', activityId: x.id, revision: x.revision },
                  crypto.randomUUID(),
                );
                await load();
              });
          }
        } else if (view === 'JOBS' && mode === 'TEACHER') {
          const state = x.request_state === 'PENDING' ? 'PENDING' : (x.state ?? x.request_state);
          card.dataset.jobState = state;
          text(
            card,
            x.student_name +
              ' · ' +
              ({
                PENDING: '等待评分',
                RUNNING: '评分中',
                FAILED: '失败，请核对',
                APPLIED: '已正式评分',
                DONE: '已处理',
                SUCCEEDED: '已完成',
                PUBLISHED: '已发布',
                CANCELLED: '已取消',
                EXPIRED: '已过期',
              }[state] ?? '待核对'),
          );
          if (x.model) text(card, `实际模型：${x.model.provider} / ${x.model.model}`);
          if (state === 'RUNNING')
            button(card, '取消本次服务任务', async () => {
              await req(
                { type: 'CANCEL', id: x.job_id, revision: x.revision },
                crypto.randomUUID(),
              );
              await load();
            });
          if (x.request_state === 'FAILED')
            button(card, '按当前规则重新排队', async () => {
              await req({ type: 'RETRY', submissionId: x.id }, crypto.randomUUID());
              await load();
            });
          const a = el('a', '人工评分与更正');
          a.href = grades + '#hub-review-' + x.id + '-auto';
          card.append(a);
        } else if (view === 'JOBS') {
          text(
            card,
            `${x.score_points / 100} / ${x.max_points / 100} · AI 服务正式评分版本 ${x.version}`,
          );
          text(card, x.feedback);
          if (x.latest_version > x.version)
            text(
              card,
              `此 AI 历史评分已被更正；当前正式成绩 ${x.latest_score_points / 100}，版本 ${x.latest_version}，可从课程成绩查看公开更正依据。`,
            );
          if (!x.appealed)
            form(
              card,
              '提交本人成绩申诉',
              (f) => input(f, '申诉说明'),
              (i) => ({ type: 'OPEN_APPEAL', publicationId: x.id, body: i.value }),
            );
          else text(card, '已提出申诉，可在申诉记录查看。');
        } else {
          text(card, x.body);
          text(card, x.state === 'OPEN' ? '待教师处理' : '已处理：' + (x.response ?? ''));
          if (mode === 'TEACHER' && x.state === 'OPEN')
            form(
              card,
              '回复并结案',
              (f) => ({
                response: input(f, '公开处理说明'),
                replacement: input(f, '原成绩更正后的发布编号（仅解释可留空）', '', 'input'),
              }),
              (i) => ({
                type: 'RESOLVE_APPEAL',
                id: x.id,
                revision: x.revision,
                response: i.response.value,
                replacementId: i.replacement.value.trim() || null,
              }),
            ).querySelector('input').required = false;
        }
      }
      if (!r.rows.length) text(list, '暂无记录。');
      if (r.next) {
        const more = button(list, '更多', async () => {
          await load(r.next);
          if (!alert.textContent) more.remove();
        });
      }
    } catch (e) {
      alert.textContent = e.message;
    } finally {
      root.setAttribute('aria-busy', 'false');
      busy = false;
    }
  }
  button(heading, '刷新', () => load());
  await load();
})();

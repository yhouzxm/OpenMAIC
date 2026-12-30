/* Outline references never replace Content or Learning authorization. */
(() => {
  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  const identity = new RegExp('^' + uuid + '$');
  let lectureBundle;
  function loadLectureComposer() {
    return (lectureBundle ??= Promise.all(
      [
        Object.assign(el('link'), { rel: 'stylesheet', href: '/zhiban/content.css' }),
        Object.assign(el('script'), { src: '/zhiban/content-client.js' }),
      ].map(
        (asset) =>
          new Promise((resolve, reject) => {
            asset.onload = resolve;
            asset.onerror = reject;
            document.head.append(asset);
          }),
      ),
    ).catch(() => {
      lectureBundle = null;
      throw Error('图文编辑器加载失败，请重试。');
    }));
  }
  function flow(path = location.pathname, hash = location.hash, search = location.search) {
    const route = new RegExp(
      '^/zhiban/teacher/courses/(' + uuid + ')(?:/(resources|classrooms))?$',
    ).exec(path);
    const [fragment, titleHint] = hash.split('?title=');
    const intent = new RegExp(
      '^#(compose|edit|attach|review|adopt)-(' +
        uuid +
        ')-(LECTURE|ACTIVITY|MATERIAL|QUIZ|INTERACTIVE)(?:-(' +
        uuid +
        '))?$',
    ).exec(fragment);
    const query = new URLSearchParams(search);
    if (
      !route ||
      !intent ||
      [...query.keys()].sort().join(',') !== 'offering,space' ||
      ![query.get('space'), query.get('offering')].every((x) => identity.test(x ?? ''))
    )
      return null;
    const [, intentName, chapter, inputKind, target] = intent;
    const adopted = intentName === 'review' || intentName === 'adopt';
    if (adopted && !['LECTURE', 'ACTIVITY'].includes(inputKind)) return null;
    const action =
      intentName === 'review' ? 'edit' : intentName === 'adopt' ? 'attach' : intentName;
    let initialTitle = '';
    if (titleHint !== undefined) {
      if (action !== 'compose' || hash !== fragment + '?title=' + titleHint) return null;
      try {
        initialTitle = decodeURIComponent(titleHint).trim();
      } catch {
        return null;
      }
      if (initialTitle.length > 120 || /[\p{Cc}]/u.test(initialTitle)) return null;
    }
    const quiz = inputKind === 'QUIZ';
    const interactive = inputKind === 'INTERACTIVE';
    if ((quiz && action !== 'compose') || (interactive && action === 'attach')) return null;
    const kind = quiz ? 'ACTIVITY' : interactive ? 'LECTURE' : inputKind;
    if (
      (action === 'compose') === !!target ||
      (action === 'attach'
        ? !!route[2]
        : route[2] !== (kind !== 'ACTIVITY' ? 'resources' : 'classrooms'))
    )
      return null;
    const base = `/zhiban/teacher/courses/${route[1]}?space=${query.get('space')}&offering=${query.get('offering')}`;
    return {
      action,
      adopted,
      chapter,
      kind,
      target,
      initialTitle,
      quiz,
      interactive,
      backUrl: base + `#chapter-${chapter}`,
      returnUrl(id) {
        if (!identity.test(id)) throw Error('内容地址无效');
        return base + `#${adopted ? 'adopt' : 'attach'}-${chapter}-${kind}-${id}`;
      },
    };
  }
  window.zhibanCurriculum = {
    flow,
    async render(tenant, offering, root, role, href) {
      let closed = false,
        busy = false,
        pending = null,
        dirty = false,
        value = null,
        chapters = [],
        received = false,
        savingAttachment = null,
        preview = false,
        filterKind = 'ALL',
        chapterDisclosure = new Map(),
        focusChapter = null,
        releaseChapter = null,
        replacementUnit = null,
        publishingChapter = false,
        historyOpen = false,
        historyBusy = false,
        historyPage = null,
        historyVersion = null,
        historyError = '',
        restoreReason = '';
      const reviewLink = new RegExp(
        '^#reteach-(' + uuid + ')-(' + uuid + ')-([1-9][0-9]{0,9})-([1-9][0-9]{0,9})$',
      ).exec(location.hash);
      let reviewOrigin = null;
      let reviewChecked = false;
      const controllers = new Set();
      const activityForms = new Map();
      let closeLecture;
      let closeReading;
      let readingEntries = [];
      let expandControl;
      const syncExpansion = () => {
        if (!expandControl) return;
        const cards = [...tree.querySelectorAll('details.outline-chapter')];
        const expanded = cards.length > 0 && cards.every((card) => card.open);
        expandControl.textContent = expanded ? '收起全部' : '展开全部';
        expandControl.setAttribute('aria-expanded', String(expanded));
        expandControl.disabled = cards.length === 0;
      };
      const notice = el('p', undefined, 'notice'),
        toolbar = el('div', undefined, 'outline-toolbar'),
        browse = el('div', undefined, 'outline-browse-actions'),
        heading = el('header', undefined, 'outline-heading'),
        shortcuts = el('nav', undefined, 'outline-review-links'),
        summary = el('p', undefined, 'outline-overview-meta'),
        actions = el('div', undefined, 'outline-heading-actions'),
        draftInfo = el('div', undefined, 'outline-draft-info'),
        tree = el('div', undefined, 'outline-tree'),
        historyPanel = el('section', undefined, 'outline-history');
      const heroActions = root.closest('.course-workspace')?.querySelector('.course-hero-actions');
      let viewOptions;
      historyPanel.setAttribute('aria-label', '课程发布历史');
      historyPanel.hidden = true;
      const headingCopy = el('div');
      const directoryTitle = el('h2', '课程章节');
      directoryTitle.setAttribute('aria-label', '课程结构');
      headingCopy.append(directoryTitle, summary);
      heading.append(headingCopy);
      if (heroActions) {
        viewOptions = el('details', undefined, 'course-view-options');
        viewOptions.append(el('summary', '课程工具'), actions);
        actions.addEventListener('click', (event) => {
          if (event.target.closest('button, a')) viewOptions.open = false;
        });
        heroActions.append(viewOptions);
      } else heading.append(actions);
      shortcuts.setAttribute('aria-label', '教学跟进入口');
      for (const [title, anchor, glyph] of [
        ['待跟进名单', 'followups', 'account'],
        ['学习目标复盘', 'objectives', 'chart'],
      ]) {
        const link = el('a', title);
        const icon = window.zhibanMemberPresentation?.icon;
        link.href = href('analytics') + '#' + anchor;
        if (icon) link.prepend(icon(glyph, 'course-nav-icon'));
        shortcuts.append(link);
      }
      shortcuts.hidden = true;
      notice.setAttribute('role', 'status');
      root.className = 'curriculum course-outline';
      root.replaceChildren(heading, notice, toolbar, draftInfo, tree, historyPanel);
      const live = () => !closed && root.isConnected;
      const guard = () => !dirty || confirm('课程目录有未保存修改，确认放弃并离开？');
      const clickGuard = (e) => {
        const link = e.target.closest?.('a[href]');
        if (link && publishingChapter) {
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
        if (link?.dataset.authorLaunch && (dirty || busy || pending)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          notice.textContent = '请先保存目录草稿，再进入内容编辑；原章节与排序会保留。';
          return;
        }
        if (!link || !dirty) return;
        if (!guard()) {
          e.preventDefault();
          e.stopImmediatePropagation();
        } else dirty = false;
      };
      const unload = (e) => {
        if (dirty || publishingChapter) {
          e.preventDefault();
          e.returnValue = '';
        }
      };
      document.addEventListener('click', clickGuard, true);
      window.addEventListener('beforeunload', unload);
      function button(label, fn, disabled = false) {
        const b = el('button', label, 'button secondary');
        b.type = 'button';
        b.disabled = disabled || busy || !!pending;
        b.onclick = () => void fn();
        return b;
      }
      const changed = () => {
        dirty = true;
        notice.textContent = '目录有未保存修改；学生仍看到上次发布的目录。';
        updateDraftInfo();
        drawHistory();
      };
      const outlineUrl = `/api/zhiban/learning/${tenant}/offerings/${offering.id}/outline`;
      function finishAttachment(chapter) {
        history.replaceState(null, '', location.pathname + location.search + '#chapter-' + chapter);
      }
      async function request(command = null, key = null, url = outlineUrl) {
        const c = new AbortController();
        controllers.add(c);
        const timer = setTimeout(
          () => c.abort(),
          url.startsWith(outlineUrl) || url.includes('/objective-review?') ? 10000 : 75000,
        );
        const headers = { 'x-zhiban-request': 'identity-v1' };
        try {
          if (command) {
            const r = await (window.zhibanMemberPresentation?.read || fetch)(
              '/api/zhiban/identity/csrf',
              {
                headers,
                credentials: 'same-origin',
                cache: 'no-store',
                signal: c.signal,
              },
            );
            if (!r.ok) throw Error('登录已失效。');
            headers['x-zhiban-csrf'] = (await r.json()).csrfToken;
            headers['x-zhiban-command'] = key;
            headers['Content-Type'] = 'application/json';
          }
          const r = await (window.zhibanMemberPresentation?.read || fetch)(url, {
            method: command ? 'POST' : 'GET',
            headers,
            credentials: 'same-origin',
            cache: 'no-store',
            signal: c.signal,
            ...(command ? { body: JSON.stringify(command) } : {}),
          });
          const data = await r.json();
          if (!r.ok)
            throw Object.assign(
              Error(
                {
                  CONFLICT: '目录已被其他教师修改；当前修改已保留，请刷新后重新编排。',
                  INVALID_INPUT: '规则或目录格式无效：请检查先修循环、重复活动与最多 8 项先修。',
                  INVALID_STATE:
                    '引用的内容未发布、已撤回、不属于当前教学班，或完成规则／补讲安排绑定了旧活动版本。',
                  FORBIDDEN: '当前任教或选课资格已失效。',
                }[data.error?.code] || '课程目录暂时不可用。',
              ),
              { code: data.error?.code, definitive: r.status >= 400 && r.status < 500 },
            );
          return data;
        } finally {
          clearTimeout(timer);
          controllers.delete(c);
        }
      }
      async function load() {
        const data = await request();
        if (!live()) return;
        value = data;
        chapters = structuredClone(data.chapters);
        dirty = false;
        const incoming = flow();
        const reuse =
          location.hash === '#reuse-outline' &&
          role === 'teacher' &&
          data.mode === 'TEACHER' &&
          data.canManageContent === true;
        if (
          ['#edit-outline', '#reuse-outline'].includes(location.hash) &&
          data.mode === 'TEACHER' &&
          role === 'teacher' &&
          data.canManageContent === true
        ) {
          root.classList.add('is-editing');
          history.replaceState(history.state, '', location.pathname + location.search);
        }
        let autoSave = false;
        const returnChapter = new RegExp('^#chapter-(' + uuid + ')$').exec(location.hash)?.[1];
        if (
          value.mode === 'TEACHER' &&
          value.canManageContent === true &&
          chapters.some((chapter) => chapter.id === returnChapter)
        ) {
          focusChapter = returnChapter;
          root.classList.add('is-editing');
        }
        const publishedChapter = new RegExp('^#published-chapter-(' + uuid + ')$').exec(
          location.hash,
        )?.[1];
        if (
          publishedChapter &&
          (data.published ?? data.chapters).some((c) => c.id === publishedChapter)
        ) {
          focusChapter = publishedChapter;
          chapterDisclosure.set(publishedChapter, true);
        }
        if (reviewLink && !reviewChecked && data.canManageContent === true) {
          reviewChecked = true;
          const [, chapter, activity, publication, version] = reviewLink;
          const target = chapters.find((item) => item.id === chapter);
          if (target) {
            focusChapter = chapter;
            root.classList.add('is-editing');
          }
          if (
            target?.studyPlan?.objective &&
            target.units.some((unit) => unit.kind === 'ACTIVITY' && unit.target === activity)
          ) {
            try {
              const query = new URLSearchParams({ chapter, activity, publication, version });
              const report = await request(
                null,
                null,
                `/api/zhiban/analytics/${tenant}/offerings/${offering.id}/objective-review?${query}`,
              );
              if (!live()) return;
              reviewOrigin = { chapter, activity, version: Number(version), counts: report.counts };
            } catch {
              notice.textContent = '复盘对应的目录或活动有变化，请从学习分析重新选择。';
            }
          } else notice.textContent = '草稿中的章节或活动已变化，请核对编排。';
        }
        if (
          !received &&
          incoming?.action === 'attach' &&
          value.mode === 'TEACHER' &&
          value.canManageContent === true
        ) {
          received = true;
          root.classList.add('is-editing');
          const chapter = chapters.find((c) => c.id === incoming.chapter);
          const target = (
            incoming.kind === 'LECTURE'
              ? value.resources
              : incoming.kind === 'MATERIAL'
                ? (value.materials ?? [])
                : value.activities
          ).find((r) => r.id === incoming.target);
          if (!chapter) notice.textContent = '原章节已移除。内容已保留，请选择其他章节加入。';
          else if (!target) notice.textContent = '该内容当前不可访问，请刷新后重新选择。';
          else {
            focusChapter = chapter.id;
            if (!chapter.units.some((u) => u.kind === incoming.kind && u.target === target.id)) {
              if (chapters.reduce((n, c) => n + c.units.length, 0) >= 200)
                notice.textContent = '目录已达 200 单元上限，内容已保留。';
              else {
                chapter.units.push({
                  id: crypto.randomUUID(),
                  title: target.title,
                  kind: incoming.kind,
                  target: target.id,
                });
                changed();
                autoSave = incoming.adopted || nativeResource(target);
                if (autoSave) savingAttachment = incoming.chapter;
                else
                  notice.textContent =
                    '已加入原章节的目录草稿。保存后可通过「发布本章」核对并发布。';
              }
            } else notice.textContent = '已返回原章节；现有单元保留，没有重复添加。';
          }
          if (!autoSave) finishAttachment(incoming.chapter);
        }
        draw();
        if (reuse) {
          if (data.templatesAvailable) templateLibrary();
          else notice.textContent = '当前课程未开放模板复用，请在目录核对教学内容。';
        }
        if (focusChapter)
          root
            .querySelector('[data-chapter="' + focusChapter + '"]')
            ?.scrollIntoView({ block: 'center' });
        if (autoSave) await action('SAVE_OUTLINE');
      }
      async function send() {
        if (busy || !pending) return;
        busy = true;
        notice.textContent = '正在提交目录操作…';
        draw();
        let completed = false;
        try {
          const { type, version } = pending.command;
          await request(pending.command, pending.key);
          completed = true;
          pending = null;
          dirty = false;
          if (type === 'RESTORE_OUTLINE' || type === 'PUBLISH_OUTLINE') historyOpen = false;
          if (type === 'RESTORE_OUTLINE') root.classList.add('is-editing');
          await load();
          const savedAttachment = type === 'SAVE_OUTLINE' && savingAttachment;
          if (savedAttachment) {
            finishAttachment(savedAttachment);
            savingAttachment = null;
          }
          notice.textContent = savedAttachment
            ? '内容已加入「' +
              (chapters.find((c) => c.id === savedAttachment)?.title ?? '原章节') +
              '」的目录草稿。核对后选择「发布本章」。'
            : type === 'RESTORE_OUTLINE'
              ? `已将 v${version} 恢复为目录草稿。学生仍使用当前发布版，请核对后发布。`
              : type === 'REPLACE_UNIT'
                ? '已保存替换草稿。学生仍使用当前发布版，请核对发布清单。'
                : '目录已' +
                  (value.publicationNo
                    ? '保存，当前发布版本 ' + value.publicationNo
                    : '保存；尚未发布给学生') +
                  '。';
          if (type === 'REPLACE_UNIT') replacementUnit = null;
          if (type === 'RESTORE_OUTLINE') heading.scrollIntoView({ block: 'start' });
          return true;
        } catch (e) {
          if (!live()) return;
          if (e.definitive || completed) pending = null;
          notice.textContent = e.message + (pending ? ' 结果待确认，请使用“重试同一操作”。' : '');
        } finally {
          busy = false;
          if (live()) draw();
        }
      }
      const action = async (type, fields = {}) => {
        if (type === 'SAVE_OUTLINE') {
          if (
            chapters.some((chapter) => {
              const plan = chapter.studyPlan?.reteaching;
              return (
                plan &&
                (!chapter.studyPlan.objective ||
                  !chapter.units.some(
                    (unit) => unit.kind === 'ACTIVITY' && unit.target === plan.activityId,
                  ))
              );
            })
          ) {
            notice.textContent = '补讲安排需要本章的学习目标和活动，请核对对应章节。';
            return false;
          }

          const invalid = root.querySelector('.chapter-study-fields input:invalid');
          if (invalid) {
            invalid.closest('details').open = true;
            invalid.reportValidity();
            return false;
          }
          if (
            chapters.some(
              (c) =>
                c.studyPlan?.minutes !== undefined &&
                !(
                  Number.isInteger(c.studyPlan.minutes) &&
                  c.studyPlan.minutes >= 1 &&
                  c.studyPlan.minutes <= 1440
                ),
            )
          ) {
            notice.textContent = '预计用时请填写 1 到 1440 之间的整数分钟。';
            return false;
          }
        }
        if (busy || pending) return;
        pending = {
          command: {
            type,
            revision: value.revision,
            ...fields,
            ...(type === 'SAVE_OUTLINE' ? { chapters: structuredClone(chapters) } : {}),
          },
          key: crypto.randomUUID(),
        };
        return send();
      };
      function publishItem(unit, snapshot) {
        const suffix = `${tenant}/offerings/${offering.id}`;
        if (unit.kind === 'LECTURE') {
          const row = snapshot.resources.find((resource) => resource.id === unit.target);
          const native = nativeResource(row);
          return {
            status: row?.quarantined ? 'BLOCKED' : row?.state,
            revision: row?.teacher ? row.revision : null,
            url: native
              ? `/api/zhiban/authoring/${suffix}/review`
              : `/api/zhiban/content/${suffix}`,
            type: 'PUBLISH_CONTENT',
          };
        }
        if (unit.kind === 'MATERIAL') {
          const row = (snapshot.materials ?? []).find((material) => material.id === unit.target);
          return {
            status: row?.status,
            revision: row?.revision,
            url: `/api/zhiban/materials/${suffix}`,
            type: 'PUBLISH_MATERIAL',
          };
        }
        const row = snapshot.activities.find((activity) => activity.id === unit.target);
        const quiz = row?.activityType === 'QUIZ';
        return {
          status:
            unit.progress &&
            (row?.status !== 'PUBLISHED' || Number(row.publishedVersion) !== unit.progress.version)
              ? 'BLOCKED'
              : row?.status,
          revision: row?.revision,
          url: `/api/zhiban/learning/${suffix}${quiz ? '/quizzes' : ''}`,
          type: quiz ? 'PUBLISH_QUIZ' : 'PUBLISH_ACTIVITY',
        };
      }
      const publishedUnits = () =>
        new Map(
          (value.published ?? []).flatMap((chapter) =>
            chapter.units.map((unit) => [unit.id, unit]),
          ),
        );
      function replacements() {
        const published = publishedUnits();
        return chapters.flatMap((chapter) =>
          chapter.units.flatMap((unit) => {
            const old = published.get(unit.id);
            return old && (old.target !== unit.target || old.kind !== unit.kind)
              ? [{ chapter: chapter.title, old, unit }]
              : [];
          }),
        );
      }
      function replacementPanel(unit, original, controls, line, row) {
        const active = replacementUnit === unit.id;
        controls.append(
          button(active ? '收起替换' : '替换已发布内容', () => {
            replacementUnit = active ? null : unit.id;
            draw();
            if (!active) tree.querySelector('.outline-replacement select')?.focus();
          }),
        );
        if (unit.target !== original.target)
          line.insertBefore(el('span', '待发布替换', 'outline-type'), controls);
        if (!active) return;
        const panel = el('section', undefined, 'outline-replacement');
        const source =
          unit.kind === 'LECTURE'
            ? value.resources
            : unit.kind === 'MATERIAL'
              ? (value.materials ?? [])
              : value.activities;
        const rules =
          !!unit.progress ||
          chapters.some((chapter) =>
            chapter.units.some((other) => other.progress?.requires.includes(unit.target)),
          );
        const occupied = new Set(
          [...chapters, ...(value.published ?? [])]
            .flatMap((chapter) => chapter.units)
            .filter((other) => other.id !== unit.id && other.kind === unit.kind)
            .map((other) => other.target),
        );
        const candidates = new Map(
          source
            .filter((item) => {
              if (item.id === unit.target || (item.id !== original.target && occupied.has(item.id)))
                return false;
              const { status, revision } = publishItem({ kind: unit.kind, target: item.id }, value);
              return status === 'PUBLISHED' || (status === 'DRAFT' && !!revision);
            })
            .map((item) => [item.id, item]),
        );
        const label = el('label', '替换为');
        const select = el('select');
        select.setAttribute('aria-label', '替换为');
        select.append(new Option('选择同类内容', ''));
        for (const [id, item] of candidates) {
          const isOriginal = id === original.target;
          const { status } = publishItem({ kind: unit.kind, target: id }, value);
          select.append(
            new Option(
              (isOriginal ? '恢复当前发布内容 · ' : '') +
                (isOriginal ? original.title : item.title) +
                (status === 'DRAFT' ? '（草稿）' : '（已发布）'),
              id,
            ),
          );
        }
        select.disabled = busy || !!pending || dirty || rules || !candidates.size;
        label.append(select);
        const confirmReplace = button(
          '保存替换草稿',
          () => {
            const next = candidates.get(select.value);
            if (!next || dirty || rules) return;
            const title = next.id === original.target ? original.title : next.title;
            if (
              !confirm(`将本单元的目录草稿改为「${title}」？已发布目录及原作答、提交和成绩保留。`)
            )
              return;
            return action('REPLACE_UNIT', {
              unitId: unit.id,
              kind: unit.kind,
              fromTarget: unit.target,
              target: next.id,
              title,
            });
          },
          true,
        );
        select.onchange = () => {
          confirmReplace.disabled = select.disabled || !candidates.has(select.value);
        };
        panel.append(
          el('p', `当前发布「${original.title}」`, 'muted'),
          el(
            'p',
            '保留单元位置与旧记录。新内容在发布目录后生效，课程总评绑定需另行核对。',
            'muted',
          ),
          label,
          confirmReplace,
        );
        if (dirty) panel.append(el('p', '请先保存目录草稿。', 'notice'));
        if (rules)
          panel.append(
            el('p', '此内容仍用于草稿中的完成或先修规则。请先调整并保存规则，再替换。', 'notice'),
          );
        if (!candidates.size)
          panel.append(
            el('p', '请先创建一份同类的独立草稿，或选择未被其他单元引用的已发布内容。', 'muted'),
          );
        row.append(panel);
      }
      function chapterRelease(chapter, snapshot) {
        const units = new Map(chapter.units.map((unit) => [`${unit.kind}:${unit.target}`, unit]));
        const entries = [...units.values()].map((unit) => ({
          unit,
          ...publishItem(unit, snapshot),
        }));
        const blockers = entries
          .filter(
            (entry) =>
              entry.status !== 'PUBLISHED' && (entry.status !== 'DRAFT' || !entry.revision),
          )
          .map((entry) => entry.unit.title);
        for (const other of snapshot.chapters.filter((item) => item.id !== chapter.id)) {
          for (const unit of other.units) {
            const { status } = publishItem(unit, snapshot);
            if (
              status !== 'PUBLISHED' &&
              !(status === 'DRAFT' && units.has(`${unit.kind}:${unit.target}`))
            )
              blockers.push(unit.title);
          }
        }
        return { entries, blockers };
      }
      async function publishChapter(chapter) {
        if (busy || pending || dirty || !live()) return;
        const revision = value.revision;
        const plan = chapterRelease(chapter, value);
        if (plan.blockers.length) return;
        if (
          !confirm(
            '发布本章列出的草稿，并发布整个课程已保存的目录？' +
              (replacements().length
                ? `本次包含 ${replacements().length} 项替换，旧记录会保留。`
                : ''),
          )
        )
          return;
        busy = publishingChapter = true;
        draw();
        let completed = 0;
        let message;
        try {
          const latest = await request();
          if (
            latest.mode !== 'TEACHER' ||
            latest.canManageContent !== true ||
            latest.revision !== revision
          )
            throw Error('目录或任教权限已变化，请刷新后核对。');
          const current = chapterRelease(chapter, latest);
          if (
            current.blockers.length ||
            JSON.stringify(current.entries) !== JSON.stringify(plan.entries)
          )
            throw Error('待发布内容已变化，请按最新状态重新核对。');
          for (const entry of plan.entries.filter((item) => item.status === 'DRAFT')) {
            if (!live()) return;
            notice.textContent = `正在发布「${entry.unit.title}」…`;
            const key = crypto.randomUUID();
            try {
              await request(
                { type: entry.type, id: entry.unit.target, revision: entry.revision },
                entry.type === 'PUBLISH_CONTENT' ? key.replaceAll('-', '') : key,
                entry.url,
              );
              completed++;
            } catch (error) {
              throw Error(`「${entry.unit.title}」发布未确认。${error.message}`);
            }
          }
          if (!live()) return;
          notice.textContent = '正在发布已保存的课程目录…';
          const published = await request(
            { type: 'PUBLISH_OUTLINE', revision },
            crypto.randomUUID(),
          );
          focusChapter = chapter.id;
          chapterDisclosure.set(chapter.id, true);
          history.replaceState(
            history.state,
            '',
            location.pathname + location.search + '#published-chapter-' + chapter.id,
          );
          root.classList.remove('is-editing');
          releaseChapter = null;
          historyOpen = false;
          message = `「${chapter.title}」已发布。学生可见课程目录 v${published.publicationNo}，本次发布 ${completed} 项内容。`;
        } catch (error) {
          message = `发布中止，已确认发布 ${completed} 项内容。${error.message} 请核对最新发布状态后继续。`;
        } finally {
          if (live()) {
            try {
              await load();
            } catch {
              message = `${message ?? ''} 无法读取最新状态，请刷新目录再操作。`;
              releaseChapter = null;
            }
            busy = publishingChapter = false;
            notice.textContent = message;
            draw();
          }
        }
      }
      function releasePanel(chapter) {
        const panel = el('section', undefined, 'outline-release-panel');
        panel.append(
          button(releaseChapter === chapter.id ? '收起发布清单' : '发布本章', () => {
            releaseChapter = releaseChapter === chapter.id ? null : chapter.id;
            draw();
          }),
        );
        if (releaseChapter !== chapter.id) return panel;
        const plan = chapterRelease(chapter, value);
        const list = el('ul');
        for (const entry of plan.entries) {
          const item = el('li');
          const status =
            entry.status === 'PUBLISHED'
              ? '沿用已发布版'
              : entry.status === 'DRAFT' && entry.revision
                ? '待发布草稿 v' + entry.revision
                : '需先处理';
          item.append(el('span', entry.unit.title), el('strong', status));
          list.append(item);
        }
        panel.append(
          el('h5', '本章发布清单'),
          el('p', offering.name + ' · ' + chapter.title, 'release-target'),
          el(
            'p',
            value.publicationNo ? '学生当前可见目录 v' + value.publicationNo : '目录尚未发布',
            'muted',
          ),
          list,
          el('p', '将发布本章草稿及全课程已保存的目录改动。', 'release-impact'),
        );
        const changes = replacements();
        if (changes.length) {
          const list = el('ul');
          for (const { chapter, old, unit } of changes)
            list.append(el('li', `${chapter} · ${old.title} → ${unit.title}`));
          panel.append(el('h5', '本次目录替换'), list);
        }
        if (dirty) panel.append(el('p', '请先保存目录草稿。', 'notice'));
        if (plan.blockers.length)
          panel.append(
            el(
              'p',
              `请先处理不可发布或其他章节尚未发布的内容：${plan.blockers.join('、')}`,
              'notice',
            ),
          );
        panel.append(
          button(
            '确认发布本章与目录',
            () => publishChapter(chapter),
            dirty || !!plan.blockers.length,
          ),
        );
        return panel;
      }
      function move(items, index, delta) {
        [items[index], items[index + delta]] = [items[index + delta], items[index]];
        changed();
        draw();
      }
      function titleInput(item, label) {
        const input = el('input');
        input.value = item.title;
        input.maxLength = 120;
        input.required = true;
        input.setAttribute('aria-label', label);
        input.disabled = busy || !!pending;
        input.oninput = () => {
          item.title = input.value;
          changed();
        };
        return input;
      }
      function progressEditor(unit, row) {
        const panel = el('details');
        panel.open = !!unit.progress;
        panel.append(
          el('summary', '完成与先修规则' + (unit.progress ? '（已配置草稿）' : '（关闭）')),
        );
        const label = (text, input) => {
          input.setAttribute('aria-label', text);
          const l = el('label', text + ' ');
          l.append(input);
          panel.append(l);
        };
        const enabled = el('input');
        enabled.type = 'checkbox';
        enabled.checked = !!unit.progress;
        enabled.disabled = busy || !!pending;
        enabled.onchange = () => {
          if (enabled.checked) {
            const a = value.activities.find((a) => a.id === unit.target);
            if (!a?.publishedVersion || a.status !== 'PUBLISHED') {
              enabled.checked = false;
              notice.textContent = '请先发布该活动，再设置完成规则。';
              return;
            }
            unit.progress = {
              kind: 'SUBMITTED',
              version: Number(a.publishedVersion),
              required: true,
              thresholdBps: 0,
              requires: [],
            };
          } else delete unit.progress;
          changed();
          draw();
        };
        label('启用完成规则 · ' + unit.title, enabled);
        if (unit.progress) {
          const rule = unit.progress,
            kind = el('select');
          for (const [v, t] of [
            ['SUBMITTED', '正式提交成功'],
            ['PUBLISHED_GRADE', '已发布成绩达到阈值'],
          ]) {
            const opt = el('option', t);
            opt.value = v;
            kind.append(opt);
          }
          kind.value = rule.kind;
          kind.disabled = busy || !!pending;
          kind.onchange = () => {
            rule.kind = kind.value;
            rule.thresholdBps = kind.value === 'SUBMITTED' ? 0 : 6000;
            changed();
            draw();
          };
          label('完成依据 · ' + unit.title, kind);
          const required = el('input');
          required.type = 'checkbox';
          required.checked = rule.required;
          required.disabled = busy || !!pending;
          required.onchange = () => {
            rule.required = required.checked;
            changed();
          };
          label('计入必修完成数 · ' + unit.title, required);
          if (rule.kind === 'PUBLISHED_GRADE') {
            const score = el('input');
            score.type = 'number';
            score.min = '0';
            score.max = '100';
            score.step = '0.01';
            score.value = String(rule.thresholdBps / 100);
            score.disabled = busy || !!pending;
            score.oninput = () => {
              rule.thresholdBps = Math.round(Number(score.value) * 100);
              changed();
            };
            label('成绩百分比阈值 · ' + unit.title, score);
          }
          panel.append(el('p', '绑定活动版本 ' + rule.version + '；换版后须重新绑定并发布目录。'));
          panel.append(
            button('绑定当前版本 · ' + unit.title, () => {
              const a = value.activities.find((a) => a.id === unit.target);
              if (!a?.publishedVersion || a.status !== 'PUBLISHED') {
                notice.textContent = '请先发布活动。';
                return;
              }
              rule.version = Number(a.publishedVersion);
              changed();
              draw();
            }),
          );
          const deps = el('select');
          deps.multiple = true;
          deps.disabled = busy || !!pending;
          for (const other of chapters
            .flatMap((c) => c.units)
            .filter((u) => u.kind === 'ACTIVITY' && u.target !== unit.target && u.progress)) {
            const opt = el('option', other.title);
            opt.value = other.target;
            opt.selected = rule.requires.includes(other.target);
            deps.append(opt);
          }
          deps.onchange = () => {
            rule.requires = Array.from(deps.selectedOptions, (o) => o.value);
            changed();
          };
          label('先修活动（最多 8 项） · ' + unit.title, deps);
          panel.append(
            button('清空先修 · ' + unit.title, () => {
              rule.requires = [];
              changed();
              draw();
            }),
          );
          if (
            rule.requires.some(
              (id) => !chapters.flatMap((c) => c.units).some((u) => u.target === id && u.progress),
            )
          )
            panel.append(el('p', '部分先修已移除或关闭，请清除并重新选择后保存。', 'notice'));
          panel.append(
            el(
              'p',
              '先给前置活动启用规则，再选择先修。只限制新作答及新课堂进入；已有作答和历史保留。',
              'muted',
            ),
          );
        }
        row.append(panel);
      }
      function activityLabel(unit) {
        if (unit.kind === 'MATERIAL') return '课程资源';
        if (unit.kind === 'ACTIVITY') {
          const row = value.activities.find((activity) => activity.id === unit.target);
          return row?.activityType === 'QUIZ' ? '测验' : '学习活动';
        }
        const resource = value.resources.find((row) => row.id === unit.target);
        if (resource?.interactive) return '互动网页';
        if (nativeResource(resource)) return 'OpenMAIC 课件';
        return '图文内容';
      }
      function nativeResource(resource) {
        return resource?.draft?.slides?.[0]?.elements?.[0]?.text?.startsWith(
          '原生完整课件 · 来源 SHA256 ',
        );
      }
      function inlineLecture(unit, resource, title, row, nativeVersion) {
        const panel = el('section', undefined, 'outline-lecture-reading');
        panel.id = 'outline-lecture-' + unit.id;
        panel.setAttribute('aria-label', unit.title);
        panel.hidden = true;
        title.type = 'button';
        title.setAttribute('aria-expanded', 'false');
        title.setAttribute('aria-controls', panel.id);
        title.onclick = async () => {
          if (!panel.hidden) {
            closeReading?.();
            return;
          }
          closeReading?.();
          panel.hidden = false;
          title.setAttribute('aria-expanded', 'true');
          let unmount;
          const close = () => {
            unmount?.();
            panel.replaceChildren();
            panel.hidden = true;
            title.setAttribute('aria-expanded', 'false');
            closeReading = undefined;
          };
          let closeWorkspace;
          closeReading = () => {
            close();
            closeWorkspace?.();
          };
          const currentClose = closeReading;
          if (!root.classList.contains('is-editing')) {
            closeWorkspace = openReadingWorkspace(unit, panel, title);
          }
          if (nativeVersion) {
            const query = new URLSearchParams({
              tenant,
              offering: offering.id,
              resource: unit.target,
              embed: 'outline',
              ...nativeVersion,
            });
            const player = el('iframe', undefined, 'outline-native-player');
            player.title = '课件：' + unit.title;
            player.allowFullscreen = true;
            player.src = '/zhiban/native-published?' + query;
            panel.append(player);
            return;
          }
          panel.replaceChildren(el('p', '正在读取已发布讲义…'));
          try {
            await loadLectureComposer();
            if (closeReading !== currentClose || !live()) return;
            if (!window.zhibanChapterReader) throw Error('讲义暂时不可用，请刷新页面。');
            panel.replaceChildren();
            unmount = window.zhibanChapterReader(panel, {
              tenant,
              offering: offering.id,
              resourceId: unit.target,
              publicationId: resource.publication.id,
            });
          } catch (error) {
            if (closeReading !== currentClose) return;
            const message = el('p', error.message);
            message.setAttribute('role', 'alert');
            panel.replaceChildren(message);
          }
        };
        row.append(panel);
      }
      function openReadingWorkspace(unit, panel, trigger) {
        const workspace = root.closest('.course-workspace');
        if (!workspace) return;
        const reader = el('section', undefined, 'course-reading-workspace');
        reader.setAttribute('aria-label', '知识点阅读');
        const header = el('header', undefined, 'course-reading-header');
        const back = button('返回课程', () => {
          closeReading?.();
          trigger.focus();
        });
        const icon = window.zhibanMemberPresentation?.icon;
        if (icon) back.prepend(icon('arrow', 'reading-back-icon'));
        const menu = button('课程目录', () => {
          const open = reader.classList.toggle('is-menu-open');
          menu.setAttribute('aria-expanded', String(open));
        });
        reader.addEventListener('keydown', (event) => {
          if (event.key === 'Escape' && reader.classList.contains('is-menu-open')) {
            reader.classList.remove('is-menu-open');
            menu.setAttribute('aria-expanded', 'false');
            menu.focus();
          }
        });
        menu.classList.add('course-reading-menu');
        menu.setAttribute('aria-label', '打开或关闭知识点目录');
        menu.setAttribute('aria-expanded', 'false');
        header.append(back, el('span', offering.course_name), menu);
        const directory = el('nav', undefined, 'course-reading-directory');
        directory.id = 'course-reading-directory';
        directory.setAttribute('aria-label', '知识点目录');
        menu.setAttribute('aria-controls', directory.id);
        directory.append(el('h2', '课程章节'));
        let chapterId;
        let group;
        for (const entry of readingEntries) {
          if (entry.chapter.id !== chapterId) {
            chapterId = entry.chapter.id;
            group = el('details');
            group.open = entry.chapter.units.some((item) => item.id === unit.id);
            group.append(el('summary', entry.chapter.title));
            directory.append(group);
          }
          const item = entry.control.cloneNode(true);
          item.removeAttribute('id');
          item.removeAttribute('aria-controls');
          item.removeAttribute('aria-expanded');
          item.className = 'course-reading-unit';
          if (entry.unit.id === unit.id) item.setAttribute('aria-current', 'page');
          if (entry.control instanceof HTMLButtonElement) {
            item.onclick = () => entry.control.click();
          }
          group.append(item);
        }
        const content = el('article', undefined, 'course-reading-content');
        const title = el('h2', unit.title);
        title.tabIndex = -1;
        const metadata = el(
          'p',
          `所属章节：${readingEntries.find((entry) => entry.unit.id === unit.id)?.chapter.title ?? ''}　｜　类型：${activityLabel(unit)}`,
          'course-reading-metadata',
        );
        const publication = value.resources.find(
          (resource) => resource.id === unit.target,
        )?.publication;
        if (unit.kind === 'LECTURE' && publication?.publication_no)
          metadata.append(
            document.createTextNode(
              `　｜　讲义 v${publication.publication_no} · 目录 v${value.publicationNo}`,
            ),
          );
        if (document.body.dataset.studio === 'chapter') {
          const parts = metadata.textContent.split('　｜　');
          metadata.replaceChildren(...parts.map((part) => el('span', part)));
        }
        if (role === 'student' && unit.kind === 'LECTURE' && publication?.id) {
          const note = el('a', '收藏并记笔记');
          note.href =
            '/zhiban/student/courses/' +
            offering.course_id +
            '/tutor?space=' +
            tenant +
            '&offering=' +
            offering.id +
            '#note-' +
            unit.target +
            '_' +
            publication.id;
          note.target = '_blank';
          note.rel = 'noopener noreferrer';
          metadata.append(note);
          if (window.zhibanWorkspace?.activityMoment)
            metadata.append(
              button('即时自评', () =>
                window.zhibanWorkspace.activityMoment(tenant, {
                  source: 'LECTURE',
                  offering_id: offering.id,
                  id: unit.target,
                  version: Number(publication.publication_no),
                  title: unit.title,
                }),
              ),
            );
        }
        content.append(title, metadata, panel);
        const footer = el('nav', undefined, 'course-reading-pagination');
        footer.setAttribute('aria-label', '知识点切换');
        const index = readingEntries.findIndex((entry) => entry.unit.id === unit.id);
        if (document.body.dataset.studio === 'chapter') {
          const position = el(
            'span',
            `第 ${index + 1} / ${readingEntries.length} 项`,
            'zb-position',
          );
          position.setAttribute('aria-label', '当前目录位置 ' + position.textContent);
          footer.append(position);
        }
        for (const [offset, label] of [
          [-1, '上一个'],
          [1, '下一个'],
        ]) {
          const target = readingEntries[index + offset];
          const control = target?.control;
          const available =
            control instanceof HTMLButtonElement || control instanceof HTMLAnchorElement;
          const item =
            available && control instanceof HTMLAnchorElement
              ? el('a', label, 'button secondary')
              : button(label, () => control?.click(), !available);
          if (item instanceof HTMLAnchorElement) item.href = control.href;
          if (offset === 1) item.classList.add('reading-next');
          if (available) item.title = target.unit.title;
          footer.append(item);
        }
        reader.append(header, directory, content, footer);
        const background = [...workspace.children, document.querySelector('.topbar')].filter(
          Boolean,
        );
        const inertBefore = background.map((element) => element.inert);
        background.forEach((element) => {
          element.inert = true;
        });
        workspace.append(reader);
        document.body.classList.add('is-reading-course');
        title.focus({ preventScroll: true });
        return () => {
          rowForPanel().append(panel);
          reader.remove();
          background.forEach((element, index) => {
            element.inert = inertBefore[index];
          });
          document.body.classList.remove('is-reading-course');
        };
        function rowForPanel() {
          return trigger.closest('.outline-unit');
        }
      }
      function preparationLink(chapter) {
        const prepare = el(
          'a',
          'AI 备课',
          'button secondary outline-content-action outline-preparation-link',
        );
        prepare.href = href('agents') + '&chapter=' + chapter.id;
        prepare.dataset.authorLaunch = 'true';
        prepare.setAttribute('aria-label', '为「' + chapter.title + '」AI 备课');
        return prepare;
      }
      function chapterContext(chapter) {
        return new URLSearchParams({
          tenant,
          offering: offering.id,
          returnCourse: offering.course_id,
          returnChapter: chapter.id,
        });
      }
      function rowButton(label, glyph, onClick, disabled) {
        const control = button(glyph, onClick, disabled);
        control.className = 'outline-icon-button';
        control.setAttribute('aria-label', label);
        control.title = label;
        return control;
      }
      function nameEdit(item, label, heading) {
        const edit = el('details', undefined, 'outline-rename');
        const toggle = el('summary', '✎', 'outline-icon-button');
        toggle.setAttribute('aria-label', '编辑' + label);
        toggle.title = '编辑' + label;
        const input = titleInput(item, label);
        input.addEventListener('input', () => {
          heading.textContent = input.value || '未命名';
        });
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            edit.open = false;
            toggle.focus();
          }
        });
        edit.ontoggle = () => {
          if (edit.open && !input.disabled) input.focus();
        };
        edit.append(toggle, input);
        return edit;
      }
      function unitNameEdit(unit, label, heading) {
        return rowButton('编辑' + label, '✎', () => {
          const dialog = el('dialog', undefined, 'outline-unit-name-dialog');
          const form = el('form');
          const title = el('h2', '编辑单元名称');
          title.id = 'outline-unit-name-heading';
          dialog.setAttribute('aria-labelledby', title.id);

          const field = el('label', '单元名称');
          const input = el('input');
          input.value = unit.title;
          input.maxLength = 120;
          input.required = true;
          input.autofocus = true;
          field.append(input);

          const controls = el('div', undefined, 'outline-unit-name-actions');
          const cancel = button('取消', () => dialog.close());
          cancel.classList.add('outline-action-size');
          const apply = el('button', '应用', 'button primary outline-action-size');
          apply.type = 'submit';
          controls.append(cancel, apply);
          input.oninput = () => input.setCustomValidity('');
          form.onsubmit = (event) => {
            event.preventDefault();
            const value = input.value.trim();
            if (!value) {
              input.setCustomValidity('请输入单元名称。');
              input.reportValidity();
              return;
            }
            if (value !== unit.title) {
              unit.title = value;
              heading.textContent = value;
              changed();
            }
            dialog.close();
          };
          form.append(title, field, el('p', '应用后，请保存目录草稿。', 'muted'), controls);
          dialog.append(form);
          dialog.addEventListener('close', () => dialog.remove(), { once: true });
          root.append(dialog);
          dialog.showModal();
          input.select();
        });
      }
      const studyFields = [
        ['objective', '学习目标'],
        ['deliverable', '提交要求'],
        ['criteria', '评价标准'],
        ['minutes', '预计用时'],
      ];
      // Design content is loaded only on an explicit teacher request. Never write
      // to the outline until the existing editor's own save and publish actions.
      function designPicker(chapter, fields) {
        const output = el('div');
        const trigger = button('引用本章教学设计', async () => {
          if (busy || pending) return;
          trigger.disabled = true;
          output.textContent = '正在读取已确认的设计…';
          const url = '/api/zhiban/content/' + tenant + '/offerings/' + offering.id + '/ai';
          try {
            const rows = await Promise.all(
              ['', '&kind=quiz'].map(async (suffix) => {
                const result = await request(null, null, url + '?chapter=' + chapter.id + suffix);
                return result.runs
                  .filter((r) => r.design && r.chapterId === chapter.id)
                  .map((run) => ({ run, url: url + (suffix ? '?kind=quiz' : '') }));
              }),
            );
            if (!live() || !output.isConnected) return;
            output.textContent = rows.flat().length
              ? '选择方案，核对后填入学习安排。'
              : '本章暂无已确认设计。';
            for (const { run, url: api } of rows.flat()) {
              const details = el('details');
              details.append(el('summary', run.design.objective));
              const pairs = [
                ['objective', run.design.objective],
                ['deliverable', run.design.task],
                ['criteria', run.design.criteria],
              ];
              for (const [key, text] of pairs)
                details.append(el('p', studyFields.find(([k]) => k === key)[1] + ' · ' + text));
              const info = el('p', '仅填入目标、提交要求和评价标准。当前已发布版本保持不变。');
              const apply = button('核对依据并填入', async () => {
                apply.disabled = true;
                try {
                  await request({ type: 'CHECK_DESIGN', runId: run.id }, crypto.randomUUID(), api);
                  if (busy || pending || !live() || !fields.isConnected) return;
                  if (pairs.some(([, text]) => text.length > 240)) {
                    info.textContent = '有字段超过 240 字，请在备课中精简或手工摘录。';
                    return;
                  }
                  if (
                    !confirm('用当前设计替换学习安排中的目标、提交要求和评价标准？仍需保存并发布。')
                  )
                    return;
                  for (const [key, text] of pairs) {
                    const input = fields.querySelector('[data-field="' + key + '"] textarea');
                    input.value = text;
                    input.dispatchEvent(new Event('input', { bubbles: true }));
                  }
                  output.replaceChildren();
                } catch {
                  info.textContent = '引用或任教权限已变化，请重新核对。';
                } finally {
                  apply.disabled = false;
                }
              });
              details.append(info, apply);
              output.append(details);
            }
          } catch {
            output.textContent = '教学设计暂时无法读取，仍可手工填写。';
          } finally {
            trigger.disabled = false;
          }
        });
        return [trigger, output];
      }
      function chapterPlan(chapter, editing) {
        const plan = chapter.studyPlan ?? {};
        if (!editing && !studyFields.some(([key]) => plan[key] !== undefined)) return null;
        const panel = el('details', undefined, 'chapter-study-plan chapter-learning-arrangement');
        panel.classList.toggle('is-reading', !editing);
        const summary = el('summary');
        summary.append(el('span', '学习安排'));
        if (!editing && plan.minutes !== undefined) {
          const duration = el('span', undefined, 'chapter-study-duration');
          const clock = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          clock.setAttribute('viewBox', '0 0 24 24');
          clock.setAttribute('fill', 'none');
          clock.setAttribute('stroke', 'currentColor');
          clock.setAttribute('stroke-width', '1.7');
          clock.setAttribute('stroke-linecap', 'round');
          clock.setAttribute('stroke-linejoin', 'round');
          clock.setAttribute('aria-hidden', 'true');
          clock.innerHTML = '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>';
          duration.append(clock, el('span', `预计 ${plan.minutes} 分钟`));
          summary.append(duration);
        }
        panel.append(summary);
        const fields = el(editing ? 'div' : 'dl', undefined, 'chapter-study-fields');
        for (const [key, label] of studyFields) {
          if (!editing) {
            if (plan[key] === undefined || key === 'minutes') continue;
            const item = el('div', undefined, 'chapter-study-field');
            item.dataset.field = key;
            // Omit the former device-switching tip from published learning instructions.
            const display =
              key === 'deliverable'
                ? plan[key].replace(/可先在手机保存[，,]\s*再用电脑(?:补充|补完)[。.]?/g, '').trim()
                : plan[key];
            item.append(el('dt', label), el('dd', display));
            fields.append(item);
            continue;
          }
          const wrapper = el('label', label, 'chapter-study-field');
          wrapper.dataset.field = key;
          const input = el(key === 'minutes' ? 'input' : 'textarea');
          if (key === 'minutes') {
            input.type = 'number';
            input.min = '1';
            input.max = '1440';
            input.placeholder = '分钟';
          } else {
            input.rows = 2;
            input.maxLength = 240;
          }
          input.disabled = busy || !!pending;
          input.value = plan[key] ?? '';
          input.oninput = () => {
            const next = { ...chapter.studyPlan };
            if (input.value.trim())
              next[key] = key === 'minutes' ? input.valueAsNumber : input.value.trim();
            else delete next[key];
            if (Object.keys(next).length) chapter.studyPlan = next;
            else delete chapter.studyPlan;
            changed();
          };
          wrapper.append(input);
          fields.append(wrapper);
        }
        if (editing && role === 'teacher' && value.canManageContent === true)
          panel.append(...designPicker(chapter, fields));
        panel.append(fields);
        return panel;
      }
      function reteachingPlan(chapter, editing) {
        const plan = chapter.studyPlan?.reteaching;
        const origin = reviewOrigin?.chapter === chapter.id ? reviewOrigin : null;
        const section = el(editing ? 'details' : 'section', undefined, 'chapter-study-plan');
        section.append(el(editing ? 'summary' : 'h4', '补讲与再练'));
        if (!editing) {
          if (
            !plan ||
            !value.activities.some(
              (activity) =>
                activity.id === plan.activityId &&
                activity.publishedVersion === plan.version &&
                activity.status === 'PUBLISHED',
            )
          )
            return null;
          section.append(el('p', plan.guidance, 'chapter-reteaching-guidance'));
          if (role === 'teacher' && !preview) {
            const link = el('a', '对照补讲前后作品');
            link.href =
              href('analytics') +
              `#objectives-${chapter.id}-${plan.activityId}-${value.publicationNo}-${plan.version}-comparison`;
            section.append(link);
          }
          return section;
        }
        const available = [
          ...new Set(
            chapter.units.filter((unit) => unit.kind === 'ACTIVITY').map((unit) => unit.target),
          ),
        ]
          .map((id) => value.activities.find((activity) => activity.id === id))
          .filter(
            (activity) => activity?.status === 'PUBLISHED' && activity.quizMode !== 'PRACTICE',
          );
        if (!available.length && !plan) return null;
        section.open = !!origin || !!plan;
        if (origin) {
          const { counts } = origin;
          section.append(
            el(
              'p',
              `复盘依据 · 在班 ${counts.enrolled} 人，已提交 ${counts.submitted} 人，建议复核 ${counts.needsReview} 人。`,
              'muted',
            ),
          );
        }
        const fields = el('div', undefined, 'chapter-study-fields');
        const activityLabel = el('label', '补讲对应活动');
        const activity = el('select');
        activity.append(new Option('选择已发布的活动', ''));
        for (const item of available)
          activity.append(new Option(`${item.title} · v${item.publishedVersion}`, item.id));
        activity.value = origin?.activity ?? plan?.activityId ?? '';
        activity.disabled = busy || !!pending;
        activityLabel.append(activity);
        const noteLabel = el('label', '学生可见的补讲安排');
        const note = el('textarea');
        note.rows = 4;
        note.maxLength = 600;
        note.value = plan?.activityId === activity.value ? plan.guidance : '';
        note.disabled = activity.disabled || !activity.value;
        noteLabel.append(note);
        const hint = el('p', undefined, 'muted');
        hint.textContent =
          '填写补讲要点和再练指引。发布后开始对照该活动同一版本的前后提交，学员按该活动的截止和重交规则提交。';
        const update = () => {
          const selected = available.find((item) => item.id === activity.value);
          const guidance = note.value.trim();
          const studyPlan = { ...chapter.studyPlan };
          if (selected && guidance) {
            studyPlan.reteaching = {
              activityId: selected.id,
              version: selected.publishedVersion,
              guidance,
            };
          } else {
            delete studyPlan.reteaching;
          }
          if (Object.keys(studyPlan).length) chapter.studyPlan = studyPlan;
          else delete chapter.studyPlan;
          changed();
        };
        activity.onchange = () => {
          note.disabled = activity.disabled || !activity.value;
          update();
        };
        note.oninput = update;
        fields.append(activityLabel, noteLabel);
        section.append(fields, hint);
        if (
          plan?.version !== undefined &&
          !available.some(
            (item) => item.id === plan.activityId && item.publishedVersion === plan.version,
          )
        )
          section.append(
            el('p', '原补讲安排绑定的活动版本已变化。请重新选择要对照的活动版本。', 'notice'),
          );
        return section;
      }
      function templateLibrary() {
        if (dirty || pending || busy) {
          notice.textContent = '请先保存当前目录草稿，再打开模板库。';
          return;
        }
        const dialog = el('dialog', undefined, 'zb-assets');
        dialog.setAttribute('aria-label', '教学模板库');
        const header = el('header'),
          nav = el('nav'),
          status = el('p', undefined, 'asset-status'),
          body = el('section'),
          footer = el('footer');
        status.setAttribute('role', 'status');
        nav.setAttribute('aria-label', '模板操作');
        const action = (name, fn, primary = false) => {
          const b = button(name, fn);
          if (primary) b.classList.replace('secondary', 'primary');
          return b;
        };
        let waiting = false;
        const close = action('关闭', () => dialog.close());
        dialog.oncancel = (e) => {
          if (waiting) e.preventDefault();
        };
        dialog.onclose = () => dialog.remove();
        header.append(el('h2', '教学模板库'), close);
        dialog.append(header, nav, status, body, footer);
        root.append(dialog);
        const names = { CHAPTER: '章节', COURSE: '完整课程', UNIT: '单项' };
        const call = async (command, done) => {
          if (waiting) return;
          waiting = true;
          body.inert = nav.inert = footer.inert = close.disabled = true;
          status.textContent = '正在核对教学班权限与版本…';
          try {
            const result = await request(
              { ...command, target: offering.id },
              crypto.randomUUID(),
              '/api/zhiban/workspace/' + tenant + '/assets',
            );
            if (!live() || !dialog.open) return;
            status.textContent = '';
            done(result);
          } catch (e) {
            status.textContent =
              {
                CONFLICT: '目录或资源版本已变化。请刷新目录，在来源班按当前发布版重新保存模板。',
                FORBIDDEN: '请确认你仍是来源班和目标班的责任教师。',
                NOT_FOUND: '未找到可用的模板，请重新搜索。',
                INVALID_STATE: '当前课程、目录或资源状态不允许复用，请重新预览。',
              }[e.code] ||
              (e.definitive
                ? '操作未完成。请检查两班的责任教师权限、目录和资源发布版本及可用容量，然后重新预览。'
                : '暂时无法确认结果。请重试同一操作，或查看复用记录。');
          } finally {
            waiting = false;
            body.inert = nav.inert = footer.inert = close.disabled = false;
          }
        };
        const show = (tab) => {
          status.textContent = '';
          body.replaceChildren();
          footer.replaceChildren();
          for (const b of nav.children)
            b.setAttribute('aria-pressed', String(tab === b.textContent));
        };
        const review = (data, command) => {
          const saving = command.action === 'INSPECT';
          show(saving ? '保存为模板' : '我的模板');
          body.append(
            el('h3', data.title),
            el(
              'p',
              data.source +
                ' · 目录 v' +
                data.publication +
                (saving ? ' · 仅本人可用' : ' → ' + data.target),
              'asset-meta',
            ),
          );
          for (const ch of data.chapters) {
            const group = el('section', undefined, 'asset-group');
            if (data.scope !== 'CHAPTER') group.append(el('h4', ch.title));
            for (const text of [
              ch.plan?.objective && '目标　' + ch.plan.objective,
              ch.plan?.deliverable && '成果　' + ch.plan.deliverable,
              ch.plan?.criteria && '评价　' + ch.plan.criteria,
              ch.plan?.minutes && '用时　' + ch.plan.minutes + ' 分钟',
            ].filter(Boolean))
              group.append(el('p', text, 'asset-meta'));
            for (const item of ch.items) {
              const row = el('div', undefined, 'asset-line');
              row.append(
                el('span', item.title),
                el('span', item.detail + (item.version ? ' · v' + item.version : ''), 'asset-meta'),
              );
              group.append(row);
            }
            body.append(group);
          }
          body.append(
            el('p', '仅复用已发布内容，不带入名单、成绩、个人反馈或班级运行记录。', 'asset-meta'),
          );
          for (const text of data.warnings) body.append(el('p', text, 'asset-note'));
          const blocked = [...data.blocked];
          if (!saving && data.revision !== value.revision)
            blocked.push('目标目录已变化，请关闭并刷新目录。');
          for (const text of blocked) body.append(el('p', text, 'asset-note'));
          footer.append(action('返回', saving ? save : library));
          if (blocked.length) return;
          const destination = el('select');
          if (!saving && data.scope === 'UNIT') {
            destination.setAttribute('aria-label', '目标章节');
            if (data.allowNewChapter) destination.append(new Option('新建章节', ''));
            for (const ch of chapters) destination.append(new Option(ch.title, ch.id));
            footer.append(destination);
          }
          const key = crypto.randomUUID();
          const confirm = action(
            saving ? '存入我的模板' : '确认创建独立草稿',
            () => {
              const cmd = saving
                ? { ...command, action: 'SAVE', fingerprint: data.fingerprint }
                : {
                    action: 'IMPORT',
                    template: command.template,
                    fingerprint: data.fingerprint,
                    revision: data.revision,
                    key,
                    destination: destination.value || null,
                  };
              destination.disabled = true;
              return call(cmd, (r) => {
                if (saving) {
                  show('我的模板');
                  body.append(
                    el('h3', '已保存 ' + r.title),
                    el('p', '在另一个教学班的章节编辑页打开「教学模板库」，预览后即可复用。'),
                  );
                  footer.append(action('查看我的模板', library, true));
                } else {
                  show('复用记录');
                  body.append(
                    el('h3', '已创建独立草稿'),
                    el(
                      'p',
                      '请在本班调整教学安排，核对每项内容后按章节发布。学生仍看到原发布版本。',
                    ),
                  );
                  results(r);
                  const reload = () => {
                    finishAttachment(r.focus);
                    location.reload();
                  };
                  footer.append(action('进入目标章节', reload, true));
                  dialog.onclose = reload;
                }
              });
            },
            true,
          );
          footer.append(confirm);
          body.scrollTop = 0;
          confirm.focus();
        };
        function save() {
          show('保存为模板');
          body.append(el('h3', '选择已发布内容'));
          if (!value.publicationNo || !value.published?.length) {
            body.append(el('p', '本班还没有可用的发布目录。请先发布章节，再保存模板。'));
            return;
          }
          body.append(
            el(
              'p',
              '使用本班目录 v' + value.publicationNo + ' 和各项当前发布版，未发布的修改不会带入。',
              'asset-meta',
            ),
          );
          const label = el('label', '保存范围'),
            select = el('select');
          label.append(select);
          const group = (title) => {
            const g = el('optgroup');
            g.label = title;
            select.append(g);
            return g;
          };
          const chaptersGroup = group('章节');
          for (const ch of value.published)
            if (ch.units.length) chaptersGroup.append(new Option(ch.title, 'CHAPTER/' + ch.id));
          select.append(new Option('完整课程 · 全部目录章节', 'COURSE/'));
          for (const ch of value.published) {
            const g = group(ch.title + ' · 单项');
            for (const u of ch.units) g.append(new Option(u.title, 'UNIT/' + u.id));
          }
          body.append(label);
          footer.append(
            action(
              '预览保存范围',
              () => {
                const [scope, selection] = select.value.split('/');
                const cmd = {
                  action: 'INSPECT',
                  publication: value.publicationNo,
                  source: offering.id,
                  scope,
                  selection,
                };
                return call(cmd, (d) => review(d, cmd));
              },
              true,
            ),
          );
        }
        function library() {
          show('我的模板');
          const form = el('form'),
            q = el('input'),
            list = el('div');
          q.type = 'search';
          q.placeholder = '模板名称、教学班或学期';
          q.maxLength = 120;
          q.setAttribute('aria-label', '搜索模板');
          const search = action('搜索', () => run(null));
          form.append(q, search);
          form.onsubmit = (e) => {
            e.preventDefault();
            void run(null);
          };
          body.append(form, list);
          let lastQuery = '';
          const run = (after) => {
            if (lastQuery !== q.value.trim()) after = null;
            lastQuery = q.value.trim();
            return call({ action: 'LIBRARY', q: q.value.trim(), after }, (data) => {
              if (!after) list.replaceChildren();
              footer.replaceChildren();
              if (!data.rows.length && !after)
                list.append(
                  el('h3', q.value ? '未找到匹配的模板' : '还没有可复用的模板'),
                  el(
                    'p',
                    '先在来源班的「保存为模板」中选择已发布内容。这里只显示你仍有责任教师权限的来源班。',
                    'asset-meta',
                  ),
                );
              for (const item of data.rows) {
                const row = el('div', undefined, 'asset-line'),
                  copy = el('div');
                copy.append(
                  el('strong', item.title),
                  el(
                    'p',
                    names[item.scope] +
                      ' · ' +
                      item.source +
                      ' · ' +
                      item.term +
                      ' · 目录 v' +
                      item.version +
                      ' · ' +
                      item.items +
                      ' 项',
                    'asset-meta',
                  ),
                );
                const cmd = { action: 'PREVIEW', template: item.id };
                row.append(
                  copy,
                  !item.current
                    ? el('span', '目录已更新', 'asset-note')
                    : item.offering === offering.id
                      ? el('span', '本班来源', 'asset-meta')
                      : action('预览复用', () => call(cmd, (d) => review(d, cmd))),
                );
                list.append(row);
              }
              if (data.next) footer.append(action('加载更多', () => run(data.next)));
            });
          };
          q.disabled = search.disabled = true;
          void run(null).finally(() => {
            q.disabled = search.disabled = false;
          });
        }
        function results(r) {
          for (const item of r.items) {
            const row = el('div', undefined, 'asset-line');
            row.append(
              el('span', item.title),
              el('span', '来自 v' + item.version + ' · 已建草稿', 'asset-meta'),
            );
            body.append(row);
          }
        }
        function historyList() {
          show('复用记录');
          void call({ action: 'RECEIPTS' }, ({ rows }) => {
            if (!rows.length) body.append(el('p', '本班暂无复用记录。'));
            else
              body.append(
                el(
                  'p',
                  '本人在本班最近 20 次复用。记录显示创建时的结果，发布状态以当前目录为准。',
                  'asset-meta',
                ),
              );
            for (const r of rows) {
              body.append(
                el('h3', r.title + ' · 目录 v' + r.version),
                el('p', new Date(Number(r.imported)).toLocaleString(), 'asset-meta'),
              );
              results(r.receipt);
            }
          });
        }
        nav.append(
          action('我的模板', library),
          action('保存为模板', save),
          action('复用记录', historyList),
        );
        dialog.showModal();
        library();
      }
      function chapterForm() {
        const form = el('form', undefined, 'outline-new-chapter');
        const title = el('input');
        title.placeholder = '新增章节名称';
        title.setAttribute('aria-label', '新增章节名称');
        title.maxLength = 120;
        title.required = true;
        title.disabled = busy || !!pending || chapters.length >= 50;
        const add = el('button', '＋ 新增章节', 'button primary');
        add.type = 'submit';
        add.disabled = title.disabled;
        form.onsubmit = (event) => {
          event.preventDefault();
          if (add.disabled || !title.value.trim()) return;
          const chapter = { id: crypto.randomUUID(), title: title.value.trim(), units: [] };
          chapters.push(chapter);
          changed();
          draw();
          tree
            .querySelector(`[data-chapter="${chapter.id}"]`)
            ?.scrollIntoView({ block: 'nearest' });
        };
        const label = el('label', '章节名称');
        label.append(title);
        form.append(label, add);
        return form;
      }
      async function openContentEditor(trigger, composer, interactive) {
        if (closeLecture) return;
        const host = el('div');
        let unmount;
        const close = () => {
          unmount?.();
          host.remove();
          closeLecture = undefined;
          trigger.focus();
          composer.onClose?.();
        };
        closeLecture = close;
        try {
          await loadLectureComposer();
          if (!live() || closeLecture !== close) return;
          const mount = interactive
            ? window.zhibanInteractiveComposer
            : window.zhibanLectureComposer;
          if (!mount) throw Error('内容编辑器暂时不可用，请刷新页面。');
          document.body.append(host);
          unmount = mount(host, {
            tenant,
            offering: offering.id,
            ...composer,
            close,
          });
        } catch (error) {
          close();
          if (live()) notice.textContent = error.message;
        }
      }
      function composeLecture(chapter, title, trigger, interactive) {
        if (chapters.reduce((n, c) => n + c.units.length, 0) >= 200) {
          notice.textContent = '每个目录最多 200 个单元。';
          return;
        }
        const label = interactive ? '互动网页' : '图文';
        const context = interactive ? chapterContext(chapter) : null;
        context?.set('chapterActivity', 'interactive');
        return openContentEditor(
          trigger,
          {
            mode: 'create',
            initialTitle: title,
            ...(context && { workbenchUrl: '/zhiban/native-workbench?' + context }),
            async saved(id, savedTitle) {
              if (!live()) return;
              if (dirty || busy || pending || !chapters.includes(chapter)) {
                notice.textContent = label + '已保存，目录已变化，请从「引用已有内容」加入。';
                return;
              }
              chapter.units.push({
                id: crypto.randomUUID(),
                title: savedTitle,
                kind: 'LECTURE',
                target: id,
              });
              activityForms.delete(chapter.id);
              focusChapter = chapter.id;
              history.replaceState(null, '', '#chapter-' + chapter.id);
              changed();
              const saved = await action('SAVE_OUTLINE');
              if (saved) notice.textContent = label + '草稿已保存并加入本章。发布本章后学生可见。';
              else notice.textContent = label + '已保存。' + notice.textContent;
            },
          },
          interactive,
        );
      }
      function editLecture(unit, trigger, interactive) {
        let changed = false;
        let refreshed = false;
        return openContentEditor(
          trigger,
          {
            mode: 'edit',
            resourceId: unit.target,
            async changed() {
              changed = true;
              refreshed = false;
              try {
                const latest = await request();
                if (!live()) return;
                value.resources = latest.resources;
                refreshed = true;
              } catch {
                // A committed edit still succeeds when the directory read is temporarily unavailable.
              }
            },
            onClose() {
              if (!changed || !live()) return;
              if (!refreshed) {
                notice.textContent = '内容已保存。请刷新目录以查看最新状态。';
                return;
              }
              draw();
              tree.querySelector(`[data-lecture-edit="${unit.id}"]`)?.focus();
              notice.textContent = '讲义编辑已保存。';
            },
          },
          interactive,
        );
      }
      function addActivity(chapter, index) {
        const form = el('form', undefined, 'outline-activity-form');
        form.setAttribute('aria-label', `第 ${index + 1} 章添加教学内容`);
        const title = el('input');
        title.placeholder = '新增学习活动';
        title.maxLength = 120;
        title.setAttribute('aria-label', '新增学习活动');
        const kind = el('select');
        kind.setAttribute('aria-label', '活动类型');
        const choices = new Map();
        const context = chapterContext(chapter);
        const teaching = [
          ['图文内容', null, true],
          ['课程资源', href('resources') + `#compose-${chapter.id}-MATERIAL`, true],
          ['作业', href('classrooms') + `#compose-${chapter.id}-ACTIVITY`, true],
          ['测验', href('classrooms') + `#compose-${chapter.id}-QUIZ`, true],
        ];
        const openmaic = [
          ['幻灯片（上传 PPTX）', `/zhiban/native-archive?${context}`],
          ['OpenMAIC 课件／选取单个场景', `/zhiban/native-workbench?${context}`],
          ['互动网页', null, true],
          ['自主 PBL 互动', `/zhiban/native-workbench?${context}&chapterActivity=pbl`],
        ];
        for (const [label, groupChoices] of [
          ['智伴教学内容', teaching],
          ['OpenMAIC 原生活动', openmaic],
        ]) {
          const group = el('optgroup');
          group.label = label;
          for (const [name, url, named] of groupChoices) {
            choices.set(name, { url, named });
            group.append(new Option(name, name));
          }
          kind.append(group);
        }
        const existing = new Option('引用已有内容', 'existing');
        kind.append(existing);
        const select = el('select');
        select.setAttribute('aria-label', `章节 ${index + 1} 添加内容`);
        const existingItems = [
          ...value.resources.map((r) => ({ kind: 'LECTURE', ...r })),
          ...(value.materials ?? [])
            .filter((m) => m.status !== 'ARCHIVED')
            .map((m) => ({ kind: 'MATERIAL', ...m })),
          ...value.activities.map((a) => ({ kind: 'ACTIVITY', ...a })),
        ];
        select.append(new Option('请选择已有讲义、资源或活动', ''));
        existingItems.forEach((item) =>
          select.append(
            new Option(
              `${activityLabel({ kind: item.kind, target: item.id })} · ${item.title}`,
              `${item.kind}:${item.id}`,
            ),
          ),
        );
        const saved = activityForms.get(chapter.id);
        if (saved) {
          title.value = saved.title;
          kind.value = saved.kind;
          select.value = saved.existing;
          if (select.selectedIndex < 0) select.value = '';
        }
        const add = el('button', '＋ 添加活动', 'button primary');
        add.type = 'submit';
        const refresh = () => {
          const attach = kind.value === 'existing';
          const unavailable = busy || !!pending;
          title.hidden = attach;
          title.disabled = unavailable || !choices.get(kind.value)?.named;
          title.placeholder = title.disabled ? '名称在活动编辑器中填写' : '新增学习活动';
          kind.disabled = select.disabled = unavailable;
          select.hidden = !attach;
          add.disabled = unavailable || (attach && select.value === '');
        };
        const remember = () => {
          activityForms.set(chapter.id, {
            title: title.value,
            kind: kind.value,
            existing: select.value,
          });
          refresh();
        };
        kind.onchange = select.onchange = title.oninput = remember;
        form.onsubmit = (event) => {
          event.preventDefault();
          if (add.disabled || publishingChapter) return;
          if (kind.value !== 'existing') {
            if (dirty) {
              notice.textContent = '请先保存目录草稿，再进入活动编辑。';
              return;
            }
            const choice = choices.get(kind.value);
            const name = choice.named && title.value.trim().toWellFormed();
            if (name && /\p{Cc}/u.test(name)) {
              notice.textContent = '请输入有效的活动名称。';
              return;
            }
            if (kind.value === '图文内容' || kind.value === '互动网页') {
              void composeLecture(chapter, name, add, kind.value === '互动网页');
              return;
            }
            location.assign(choice.url + (name ? '?title=' + encodeURIComponent(name) : ''));
            return;
          }
          const item = existingItems.find((row) => `${row.kind}:${row.id}` === select.value);
          if (!item) return;
          if (chapter.units.some((unit) => unit.kind === item.kind && unit.target === item.id)) {
            notice.textContent = '本章已包含这项内容。';
            return;
          }
          if (chapters.reduce((n, c) => n + c.units.length, 0) >= 200) {
            notice.textContent = '每个目录最多 200 个单元。';
            return;
          }
          chapter.units.push({
            id: crypto.randomUUID(),
            title: item.title,
            kind: item.kind,
            target: item.id,
          });
          activityForms.delete(chapter.id);
          changed();
          draw();
        };
        refresh();
        const chapterCaption = el(
          'p',
          '添加到「' + chapter.title + '」',
          'outline-compose-context',
        );
        const titleField = el('label', '活动名称');
        titleField.append(title);
        const typeField = el('label', '内容类型');
        typeField.append(kind);
        form.append(chapterCaption, titleField, select, typeField, add);
        return form;
      }
      function updateDraftInfo() {
        if (draftInfo.hidden || !value) return;
        draftInfo.replaceChildren();
        const published = value.published ?? [];
        const differs = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
        const current = new Map(chapters.map((chapter, index) => [chapter.id, { chapter, index }]));
        const previous = new Map(
          published.map((chapter, index) => [chapter.id, { chapter, index }]),
        );
        const additions = chapters.filter((chapter) => !previous.has(chapter.id)).length;
        const removals = published.filter((chapter) => !current.has(chapter.id)).length;
        const changes = [...current].filter(
          ([id, chapter]) => previous.has(id) && differs(chapter, previous.get(id)),
        ).length;
        if (!root.classList.contains('is-editing')) {
          if (additions + changes + removals)
            draftInfo.append(
              el('strong', '未发布改动'),
              el(
                'span',
                [
                  additions && '新增 ' + additions + ' 章',
                  changes && '调整 ' + changes + ' 章',
                  removals && '移除 ' + removals + ' 章',
                ]
                  .filter(Boolean)
                  .join(' · '),
              ),
            );
          else draftInfo.hidden = true;
          return;
        }
        draftInfo.append(
          el('strong', dirty ? '有未保存修改' : '目录草稿已保存', 'outline-save-state'),
          el('span', value.publicationNo ? `相对当前发布版 v${value.publicationNo}` : '首次发布'),
          el(
            'span',
            [
              additions && `新增 ${additions} 章`,
              changes && `调整 ${changes} 章`,
              removals && `移除 ${removals} 章`,
            ]
              .filter(Boolean)
              .join(' · ') || '目录无差异',
            'outline-type',
          ),
        );
      }
      async function readHistory(query, detail = false) {
        if (historyBusy) return;
        historyBusy = true;
        historyError = '';
        drawHistory();
        try {
          const result = await request(null, null, outlineUrl + '?' + query);
          if (!live() || !historyOpen) return;
          if (detail) {
            historyVersion = result;
            restoreReason = '';
          } else {
            historyPage = result;
            historyVersion = null;
          }
        } catch (error) {
          if (live() && historyOpen) historyError = error.message;
        } finally {
          historyBusy = false;
          if (live()) drawHistory();
        }
      }
      function toggleHistory() {
        if (historyBusy) return;
        historyOpen = !historyOpen;
        draw();
        if (historyOpen) {
          historyPage = historyVersion = null;
          void readHistory('history=1');
          historyPanel.scrollIntoView({ block: 'start' });
        }
      }
      function historyDate(value) {
        const date = new Date(Number(value));
        return Number.isFinite(date.getTime()) ? date.toLocaleString('zh-CN') : '时间未记录';
      }
      function drawHistory() {
        historyPanel.hidden = !historyOpen || value?.mode !== 'TEACHER' || preview;
        if (historyPanel.hidden) return;
        const title = el('h3', '课程发布历史');
        const close = button('关闭发布历史', toggleHistory, historyBusy);
        const header = el('header', undefined, 'outline-history-heading');
        header.append(title, close);
        historyPanel.replaceChildren(header);
        if (historyBusy) historyPanel.append(el('p', '正在读取发布历史…', 'muted'));
        if (historyError) historyPanel.append(el('p', historyError, 'notice'));
        if (!historyVersion) {
          if (historyPage) {
            const list = el('ol', undefined, 'outline-history-versions');
            for (const entry of historyPage.versions) {
              const row = el('li');
              row.append(
                el(
                  'span',
                  `v${entry.version} · ${historyDate(entry.publishedAt)} · ${entry.chapterCount} 章` +
                    (entry.version === value.publicationNo ? ' · 当前发布版' : ''),
                ),
                button(
                  `查看 v${entry.version}`,
                  () => readHistory('version=' + entry.version, true),
                  historyBusy,
                ),
              );
              list.append(row);
            }
            historyPanel.append(list);
            if (!historyPage.versions.length)
              historyPanel.append(el('p', '本页没有发布记录。', 'muted'));
          }
          const pagination = el('div', undefined, 'outline-history-actions');
          pagination.append(button('查看最新版本', () => readHistory('history=1'), historyBusy));
          if (historyPage?.next)
            pagination.append(
              button(
                '更早版本',
                () => readHistory('history=1&before=' + historyPage.next),
                historyBusy,
              ),
            );
          historyPanel.append(pagination);
          return;
        }
        const historical = historyVersion;
        const saved = new Map(
          value.chapters.map((chapter, index) => [chapter.id, { chapter, index }]),
        );
        const historicalIds = new Set(historical.chapters.map((chapter) => chapter.id));
        const removed = value.chapters.filter((chapter) => !historicalIds.has(chapter.id));
        const differences = historical.chapters.map((chapter, index) => {
          const previous = saved.get(chapter.id);
          if (!previous) return '新增';
          if (
            index !== previous.index ||
            JSON.stringify(chapter) !== JSON.stringify(previous.chapter)
          )
            return '调整';
          return '';
        });
        const changes = differences.filter(Boolean).length;
        historyPanel.append(
          button(
            '返回版本列表',
            () => {
              historyVersion = null;
              drawHistory();
            },
            historyBusy,
          ),
          el('h4', `v${historical.version} · ${historyDate(historical.publishedAt)}`),
          el('p', `相对已保存草稿，新增或调整 ${changes} 章，移除 ${removed.length} 章。`, 'muted'),
          el(
            'p',
            '恢复会替换已保存的目录草稿。内容仍按当前发布状态读取，作答和成绩保留。',
            'muted',
          ),
        );
        if (!historical.chapters.length) historyPanel.append(el('p', '该版本是空目录。', 'muted'));
        let blocked = false;
        const snapshot = el('ol', undefined, 'outline-history-chapters');
        for (const [index, chapter] of historical.chapters.entries()) {
          const change = differences[index];
          const item = el('li', chapter.title + (change ? ' · ' + change : ''));
          const units = el('ul');
          for (const unit of chapter.units) {
            const ready = publishItem(unit, value).status === 'PUBLISHED';
            blocked ||= !ready;
            units.append(el('li', unit.title + (ready ? '' : ' · 当前不可用或规则版本已变')));
          }
          item.append(units);
          snapshot.append(item);
        }
        historyPanel.append(snapshot);
        if (removed.length)
          historyPanel.append(
            el('p', '从草稿移除：' + removed.map((chapter) => chapter.title).join('、'), 'muted'),
          );
        if (blocked)
          historyPanel.append(el('p', '请先处理不可用内容或已变更的规则版本，再恢复。', 'notice'));
        if (dirty) historyPanel.append(el('p', '请先保存或放弃当前未保存的修改。', 'notice'));
        if (offering.status !== 'OPEN')
          historyPanel.append(el('p', '教学班已结束，发布历史仍可查看。', 'notice'));
        const label = el('label', '恢复原因');
        const reason = el('textarea');
        reason.value = restoreReason;
        reason.maxLength = 240;
        reason.rows = 2;
        reason.setAttribute('aria-label', '恢复原因');
        label.append(reason);
        const disabled = blocked || dirty || historyBusy || offering.status !== 'OPEN';
        reason.disabled = disabled || busy || !!pending;
        const canRestore = () => !reason.disabled && !!reason.value.trim();
        const restore = button(
          '恢复为目录草稿',
          () => {
            if (!canRestore()) return;
            if (
              confirm(
                `将 v${historical.version} 恢复为目录草稿？当前已保存草稿将被替换，学生仍使用当前发布版。`,
              )
            )
              return action('RESTORE_OUTLINE', {
                version: historical.version,
                reason: reason.value.trim(),
              });
          },
          !canRestore(),
        );
        reason.oninput = () => {
          restoreReason = reason.value;
          restore.disabled = !canRestore();
        };
        const recovery = el('section', undefined, 'outline-history-recovery');
        recovery.append(label, restore);
        historyPanel.append(recovery);
      }
      function draw() {
        if (!value) return;
        const authorizedTeacher = value.mode === 'TEACHER' && value.canManageContent === true;
        const editing = root.classList.contains('is-editing');
        const teacher = authorizedTeacher && editing && !preview;
        directoryTitle.textContent = teacher ? '编排课程' : '课程章节';
        const displayed = authorizedTeacher && !editing ? (value.published ?? []) : chapters;
        shortcuts.hidden = value.mode !== 'TEACHER' || role !== 'teacher' || editing || preview;
        root.dataset.mode = authorizedTeacher ? 'teacher' : 'student';
        root.classList.toggle('is-preview', preview);
        root.dispatchEvent(
          new CustomEvent('outline-summary', {
            detail: {
              resources: value.resources
                ? value.resources.length + (value.materials?.length || 0)
                : null,
            },
          }),
        );
        toolbar.replaceChildren();
        browse.replaceChildren();
        expandControl = undefined;
        closeReading?.();
        readingEntries = [];
        tree.replaceChildren();
        actions.replaceChildren();
        heroActions
          ?.querySelectorAll('[data-outline-hero-action]')
          .forEach((item) => item.remove());
        draftInfo.replaceChildren();
        draftInfo.hidden =
          !authorizedTeacher || preview || (!editing && !chapters.length && !value.publicationNo);
        const units = displayed.reduce((n, c) => n + c.units.length, 0);
        summary.textContent = `${editing ? '目录草稿' : value.publicationNo ? '当前已发布 v' + value.publicationNo : '尚未发布'} · ${displayed.length} 个章节 · ${units} 个活动`;
        if (authorizedTeacher) updateDraftInfo();
        if (authorizedTeacher && !preview) {
          const visibleVersion = el(
            'span',
            value.publicationNo ? `学生当前可见 v${value.publicationNo}` : '学生尚不可见',
            'teacher-visible-version',
          );
          if (editing) summary.append(' · ', visibleVersion);
          else
            summary.textContent =
              (value.publicationNo ? visibleVersion.textContent : '目录尚未发布') +
              (displayed.length ? ' · ' + displayed.length + ' 章 · ' + units + ' 个活动' : '');
        }
        if (authorizedTeacher && !preview) {
          const edit = button(
            editing
              ? '结束编辑'
              : !chapters.length && !displayed.length
                ? '新建章节'
                : '编辑课程结构',
            async () => {
              if (!guard()) return;
              if (root.classList.contains('is-editing') && dirty) await load();
              root.classList.toggle('is-editing');
              notice.textContent = '';
              draw();
            },
          );
          actions.append(
            button(historyOpen ? '收起发布历史' : '发布历史', toggleHistory, historyBusy),
          );
          if (!editing && !displayed.length && value.templatesAvailable)
            browse.append(
              button('复用模板', () => {
                root.classList.add('is-editing');
                draw();
                templateLibrary();
              }),
            );
          if (!editing && !chapters.length && !displayed.length)
            edit.setAttribute('aria-label', '新建章节');
          edit.classList.add('outline-edit-toggle', 'primary');
          edit.classList.remove('secondary');
          edit.dataset.outlineHeroAction = 'true';
          if (!displayed.length && !editing) browse.prepend(edit);
          else if (heroActions) heroActions.insertBefore(edit, viewOptions);
          else actions.append(edit);
        }
        drawHistory();
        if (
          role === 'student' &&
          value.mode === 'STUDENT' &&
          offering.status === 'OPEN' &&
          window.zhibanWorkspace?.courseHeat
        )
          actions.append(
            button('我的学习韧性热力图', () =>
              window.zhibanWorkspace.courseHeat(tenant, offering.id, offering.name, false),
            ),
          );
        if (!authorizedTeacher) {
          const historyLink = el('a', '查看已有作答与提交', 'outline-history-link');
          historyLink.href = href('coursework');
          actions.append(historyLink);
        }
        if (!authorizedTeacher && value.progress?.configured) {
          const p = value.progress;
          toolbar.append(
            el(
              'p',
              p.required
                ? `必修活动完成 ${p.satisfied} / ${p.required}（目录版本 ${p.publicationNo}）`
                : '已配置规则，尚无必修活动；不计算完成百分比。',
            ),
          );
          toolbar.append(
            button('刷新学习进度', async () => {
              try {
                await load();
              } catch (e) {
                notice.textContent = e.message;
              }
            }),
          );
        }
        if (pending) {
          const retry = button('重试同一操作', send);
          retry.disabled = busy;
          toolbar.append(retry);
        }
        if (teacher) {
          const save = button('保存目录草稿', () => action('SAVE_OUTLINE'));
          save.classList.replace('secondary', 'primary');
          save.classList.add('outline-action-size');
          toolbar.append(
            save,
            button('发布已保存目录', () => {
              if (dirty) {
                notice.textContent = '请先保存目录草稿，再发布。';
                return;
              }
              const changes = replacements();
              const detail = changes
                .map(({ chapter, old, unit }) => `${chapter} · ${old.title} → ${unit.title}`)
                .join('\n');
              if (
                !confirm(
                  '将已保存目录发布给学生？内容需已独立发布，现有作答与历史记录会保留。' +
                    (detail ? '\n\n本次目录替换\n' + detail : ''),
                )
              )
                return;
              return action('PUBLISH_OUTLINE');
            }),
            ...(value.templatesAvailable ? [button('教学模板库', templateLibrary)] : []),
            button('刷新目录', async () => {
              if (!guard()) return;
              try {
                const retryAttachment = !!savingAttachment;
                if (retryAttachment) {
                  received = false;
                  savingAttachment = null;
                }
                await load();
                if (!retryAttachment) notice.textContent = '已读取最新目录。';
              } catch (e) {
                notice.textContent = e.message;
              }
            }),
          );
        }
        if (authorizedTeacher && !editing && (displayed.length || preview)) {
          const previewButton = button(preview ? '返回教师工作区' : '学生视角预览', () => {
            preview = !preview;
            notice.textContent = preview ? '学生视角 · 已发布内容，预览不计入学习记录。' : '';
            draw();
          });
          previewButton.classList.add('outline-browse-control', 'outline-preview-toggle');
          browse.append(previewButton);
        }
        if (!editing) {
          const expand = button('全部展开／收起', () => {
            const cards = [...tree.querySelectorAll('details.outline-chapter')];
            const open = cards.some((card) => !card.open);
            cards.forEach((card) => {
              card.open = open;
            });
            syncExpansion();
          });
          expandControl = expand;
          expand.setAttribute('aria-label', '全部展开／收起');
          expand.classList.add('outline-browse-control');
          const filter = el('select');
          filter.className = 'outline-browse-control';
          filter.setAttribute('aria-label', '内容类型');
          for (const [kind, label] of [
            ['ALL', '全部类型'],
            ['LECTURE', '讲义'],
            ['MATERIAL', '资源'],
            ['ACTIVITY', '考核活动'],
          ]) {
            const option = el('option', label);
            option.value = kind;
            filter.append(option);
          }
          filter.value = filterKind;
          filter.onchange = () => {
            filterKind = filter.value;
            draw();
          };
          const filterLabel = el('label', '内容类型', 'outline-filter-label');
          filterLabel.append(filter);
          if (displayed.length) browse.append(filterLabel, expand);
          if (!shortcuts.hidden) actions.append(shortcuts);
          heading.insertBefore(browse, heading.children[1] ?? null);
        }
        const outline = el('div', undefined, 'outline-module');
        tree.append(outline);
        if (!displayed.length)
          outline.append(
            el(
              'p',
              teacher
                ? '尚未编排章节。'
                : authorizedTeacher && !preview
                  ? chapters.length
                    ? '草稿待发布'
                    : '还没有章节'
                  : '暂无已发布章节。',
              'muted',
            ),
          );
        const originalUnits = teacher ? publishedUnits() : null;
        let visibleCount = 0;
        displayed.forEach((chapter, ci) => {
          if (
            !editing &&
            filterKind !== 'ALL' &&
            !chapter.units.some((unit) => unit.kind === filterKind)
          )
            return;
          const card = el(editing ? 'section' : 'details', undefined, 'outline-chapter');
          card.dataset.chapter = chapter.id;
          const head = el(editing ? 'header' : 'summary', undefined, 'outline-chapter-title');
          const name = el(editing ? 'h3' : 'span', chapter.title, 'outline-chapter-name');
          head.append(
            el('span', String(ci + 1).padStart(2, '0'), 'outline-chapter-index'),
            name,
            el('span', `${chapter.units.length} 个活动`, 'outline-count'),
          );
          card.append(head);
          if (!editing) {
            card.open = chapterDisclosure.get(chapter.id) ?? ci === 0;
            card.ontoggle = () => {
              if (card.isConnected) {
                chapterDisclosure.set(chapter.id, card.open);
                syncExpansion();
              }
            };
          }
          visibleCount++;
          if (teacher) {
            const controls = el('div', undefined, 'outline-row-actions');
            controls.append(
              preparationLink(chapter),
              rowButton('章节上移', '↑', () => move(chapters, ci, -1), ci === 0),
              rowButton('章节下移', '↓', () => move(chapters, ci, 1), ci === chapters.length - 1),
              nameEdit(chapter, `章节 ${ci + 1} 名称`, name),
              rowButton('移除章节', '×', () => {
                if (confirm('移除该章节及目录中的单元？原内容和历史记录会保留。')) {
                  chapters.splice(ci, 1);
                  activityForms.delete(chapter.id);
                  changed();
                  draw();
                }
              }),
            );
            head.append(controls);
          }
          const plan = chapterPlan(chapter, teacher);
          if (plan) card.append(plan);
          const reteaching = reteachingPlan(chapter, teacher);
          if (reteaching) card.append(reteaching);
          const units = el('ol');
          card.append(units);
          chapter.units.forEach((unit, ui) => {
            if (!editing && filterKind !== 'ALL' && unit.kind !== filterKind) return;
            const row = el('li', undefined, 'outline-unit');
            const resource =
              unit.kind === 'LECTURE' && value.resources.find((r) => r.id === unit.target);
            const interactive = resource?.interactive;
            const native = nativeResource(resource);
            const nativeVersion =
              native && !resource.quarantined
                ? teacher && resource.revision
                  ? { source: 'draft', revision: resource.revision }
                  : resource.state === 'PUBLISHED' && resource.publication?.id
                    ? { publication: resource.publication.id }
                    : null
                : null;
            const inline =
              nativeVersion ||
              (resource?.state === 'PUBLISHED' &&
                !!resource.publication?.id &&
                !interactive &&
                !native);
            const line = el('div', undefined, 'outline-unit-line');
            const label = el('span', activityLabel(unit), 'outline-type');
            const a = el(
              inline ? 'button' : !teacher && !preview ? 'a' : 'span',
              unit.title,
              'outline-unit-title',
            );
            const icon = window.zhibanMemberPresentation?.icon;
            if (icon)
              line.append(
                icon(
                  unit.kind === 'LECTURE'
                    ? 'document'
                    : unit.kind === 'MATERIAL'
                      ? 'folder'
                      : 'book',
                  'outline-content-icon',
                ),
              );
            line.append(label, a);
            if (
              !editing &&
              authorizedTeacher &&
              location.hash === '#published-chapter-' + chapter.id &&
              resource?.publication?.publication_no
            )
              line.append(
                el(
                  'span',
                  '学生可见 · 讲义 v' + resource.publication.publication_no,
                  'outline-publication-version',
                ),
              );
            if (unit.progress)
              line.append(el('span', unit.progress.required ? '必修' : '选修', 'outline-required'));
            if (a instanceof HTMLAnchorElement) {
              a.href =
                href(
                  unit.kind !== 'ACTIVITY'
                    ? 'resources'
                    : role === 'teacher'
                      ? 'classrooms'
                      : 'coursework',
                ) +
                `#${unit.kind === 'LECTURE' ? 'resource' : unit.kind === 'MATERIAL' ? 'material' : 'activity'}-${unit.target}`;
              if (interactive && resource.publication && !resource.quarantined) {
                a.href = `/api/zhiban/content/${tenant}/offerings/${offering.id}/resources/${resource.id}/player?publication=${resource.publication.id}`;
                a.referrerPolicy = 'same-origin';
                if (role === 'student' && window.zhibanWorkspace?.activityMoment)
                  line.append(
                    button('互动自评', () =>
                      window.zhibanWorkspace.activityMoment(tenant, {
                        source: 'INTERACTIVE',
                        offering_id: offering.id,
                        id: unit.target,
                        version: Number(resource.publication.publication_no),
                        title: unit.title,
                      }),
                    ),
                  );
              }
            }
            if (!editing && unit.kind === 'ACTIVITY') {
              const activity = value.activities.find((x) => x.id === unit.target);
              const started = activity?.attemptStatus === 'IN_PROGRESS';
              const deadline = started ? activity.attemptDeadlineAt : activity?.deadlineAt;
              if (deadline != null)
                line.append(
                  el(
                    'span',
                    '截止 ' +
                      new Date(Number(deadline)).toLocaleString('zh-CN', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      }),
                    'outline-deadline',
                  ),
                );
              if (value.mode === 'STUDENT' && activity?.attemptStatus) {
                const writable =
                  started &&
                  offering.status === 'OPEN' &&
                  (deadline == null || Date.now() < Number(deadline));
                const resume = el(
                  'a',
                  writable ? '继续作答' : started ? '查看已存作答' : '查看提交',
                  'outline-resume',
                );
                resume.href = href('coursework') + '#activity-' + unit.target;
                line.append(resume);
              }
            }
            row.append(line);
            readingEntries.push({ unit, chapter, control: a });
            if (inline) inlineLecture(unit, resource, a, row, nativeVersion);
            const progress = value.progress?.rows.find((p) => p.activityId === unit.target);
            if (!teacher && progress) {
              const names = progress.blockedBy.map(
                (id) =>
                  chapters.flatMap((c) => c.units).find((u) => u.target === id)?.title ??
                  '先修活动',
              );
              row.append(
                el(
                  'p',
                  progress.stale
                    ? '规则版本已过期，请联系教师更新；已有作答可继续。'
                    : (progress.complete ? '已满足完成依据' : '尚未满足完成依据') +
                        (names.length
                          ? '；新进入需先完成：' + names.join('、')
                          : '；新进入无先修阻拦'),
                ),
              );
            }
            if (teacher) {
              const lecture = unit.kind === 'LECTURE' && !interactive && !nativeResource(resource);
              const edit =
                lecture || interactive
                  ? button(
                      interactive ? '编辑互动活动' : '编辑正文',
                      () => editLecture(unit, edit, interactive),
                      publishingChapter,
                    )
                  : el(
                      'a',
                      nativeResource(resource)
                        ? '审核课件'
                        : unit.kind === 'MATERIAL'
                          ? '管理资源'
                          : '编辑活动',
                      'button secondary outline-content-action',
                    );
              if (lecture || interactive) {
                edit.classList.add('outline-content-action');
                edit.dataset.lectureEdit = unit.id;
              } else {
                edit.href = nativeResource(resource)
                  ? `/zhiban/native-review?${chapterContext(chapter)}&resource=${unit.target}`
                  : href(unit.kind !== 'ACTIVITY' ? 'resources' : 'classrooms') +
                    (unit.kind === 'MATERIAL'
                      ? `#material-${unit.target}`
                      : `#edit-${chapter.id}-${unit.kind}-${unit.target}`);
                edit.dataset.authorLaunch = 'true';
              }
              const controls = el('div', undefined, 'outline-row-actions');
              controls.append(
                rowButton('单元上移', '↑', () => move(chapter.units, ui, -1), ui === 0),
                rowButton(
                  '单元下移',
                  '↓',
                  () => move(chapter.units, ui, 1),
                  ui === chapter.units.length - 1,
                ),
                edit,
                unitNameEdit(unit, `单元 ${ci + 1}.${ui + 1} 名称`, a),
                rowButton('移除单元', '×', () => {
                  chapter.units.splice(ui, 1);
                  changed();
                  draw();
                }),
              );
              line.append(controls);
              const original = originalUnits?.get(unit.id);
              if (original?.kind === unit.kind)
                replacementPanel(unit, original, controls, line, row);
              if (unit.kind === 'ACTIVITY') progressEditor(unit, row);
              const destination = el('select');
              destination.setAttribute('aria-label', `单元 ${ci + 1}.${ui + 1} 移动到章节`);
              destination.disabled = busy || !!pending;
              chapters.forEach((c, i) => {
                const opt = el('option', `${i + 1}. ${c.title}`);
                opt.value = c.id;
                destination.append(opt);
              });
              destination.value = chapter.id;
              destination.onchange = () => {
                const target = chapters.find((c) => c.id === destination.value);
                chapter.units.splice(ui, 1);
                target.units.push(unit);
                changed();
                draw();
              };
              if (chapters.length > 1) {
                const moveTo = el('details', undefined, 'outline-rename');
                const toggle = el('summary', '⇥', 'outline-icon-button');
                toggle.setAttribute('aria-label', '移至章节');
                toggle.title = '移至章节';
                moveTo.append(toggle, destination);
                controls.insertBefore(moveTo, controls.lastChild);
              }
            }
            units.append(row);
          });
          if (teacher) card.append(addActivity(chapter, ci), releasePanel(chapter));
          if (
            authorizedTeacher &&
            !editing &&
            !preview &&
            chapters.some((draft) => draft.id === chapter.id)
          )
            head.append(preparationLink(chapter));
          outline.append(card);
        });
        if (teacher) outline.append(chapterForm());
        if (displayed.length && !visibleCount)
          tree.append(el('p', '没有符合筛选条件的内容。', 'muted'));
        syncExpansion();
        browse.hidden = editing;
        if (viewOptions) viewOptions.hidden = !actions.childElementCount;
      }
      try {
        await load();
      } catch (e) {
        if (live()) notice.textContent = e.message;
      }
      return () => {
        closed = true;
        closeLecture?.();
        closeReading?.();
        controllers.forEach((c) => c.abort());
        document.removeEventListener('click', clickGuard, true);
        window.removeEventListener('beforeunload', unload);
      };
    },
  };
})();

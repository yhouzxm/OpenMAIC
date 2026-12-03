/* Bounded administrator master-data forms and teaching-class selectors. */
(() => {
  const titles = { courses: '课程', terms: '学期', classes: '行政班' };
  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const button = (text, run) => {
    const b = el('button', text, 'button secondary');
    b.type = 'button';
    b.addEventListener('click', () => void run());
    return b;
  };
  function field(form, label, { type = 'text', value = '', required = true, max = 120 } = {}) {
    const l = el('label', label),
      input = el('input');
    input.type = type;
    input.value = value;
    input.required = required;
    input.maxLength = max;
    if (/(编号|编码)$/.test(label)) {
      input.maxLength = 40;
      input.pattern = '[A-Za-z0-9][A-Za-z0-9._\\-]{0,39}';
      input.dataset.validationMessage =
        label + '须以字母或数字开头，仅可包含字母、数字、点、下划线、短横线，最长 40 位。';
    }
    l.append(input);
    form.append(l);
    return input;
  }
  function ownerPicker(parent, actions, course) {
    const details = el('details'),
      status = el('p'),
      results = el('div'),
      note = el('p'),
      controls = el('div', undefined, 'management-actions');
    details.setAttribute('aria-label', '课程责任教师选择器');
    details.append(
      el('summary', '选择课程责任教师'),
      el(
        'p',
        '候选仅含本机构当前有效教师。课程责任教师可编辑和发布课程内容；教学班安排的教师承担辅导和批改。',
        'muted',
      ),
      status,
    );
    parent.append(details);
    const original = course?.owner_membership_id ?? null;
    let selected = original,
      selectedName = course?.owner_name ?? '',
      changed = false,
      dead = false,
      loading = false,
      epoch = 0,
      version = 0,
      loaded = false,
      q = '',
      page = 0,
      cursors = [null];
    const current = () => {
      status.textContent = selected
        ? '当前责任教师：' + (selectedName || '未填写姓名') + ' · ' + selected
        : '当前责任教师：未设置';
    };
    current();
    function choose(id, name, fresh) {
      selected = id;
      selectedName = name || '';
      changed = fresh;
      version++;
      current();
    }
    if (course)
      controls.append(
        button('保留原负责人', () => {
          if (!actions.blocked()) choose(original, course.owner_name, false);
        }),
      );
    controls.append(
      button('清除负责人', () => {
        if (!actions.blocked()) choose(null, '', false);
      }),
    );
    details.append(controls);
    const query = field(details, '搜索课程责任教师', { required: false });
    const label = el('label', '负责人每页条数'),
      size = el('select');
    size.setAttribute('aria-label', '负责人每页条数');
    for (const n of [10, 20, 50]) {
      const o = el('option', String(n));
      o.value = String(n);
      size.append(o);
    }
    size.value = '20';
    label.append(size);
    const search = button('搜索负责人', () => {
        if (!actions.blocked() && !loading) {
          q = query.value.trim();
          page = 0;
          cursors = [null];
          void load();
        }
      }),
      prev = button('上一页负责人', () => {
        if (!actions.blocked() && !loading && page > 0) {
          page--;
          void load();
        }
      }),
      next = button('下一页负责人', () => {
        if (!actions.blocked() && !loading && cursors[page + 1]) {
          page++;
          void load();
        }
      });
    details.append(label, search, note, results, prev, next);
    note.setAttribute('role', 'status');
    function paging() {
      search.disabled = loading;
      size.disabled = loading;
      query.disabled = loading;
      prev.disabled = loading || page === 0;
      next.disabled = loading || !cursors[page + 1];
    }
    function params(extra = {}) {
      return {
        purpose: course ? 'EDIT_COURSE' : 'CREATE_COURSE',
        ...(course ? { courseId: course.id } : {}),
        ...extra,
      };
    }
    async function load() {
      if (dead || actions.blocked()) return;
      loading = true;
      const run = ++epoch;
      paging();
      note.textContent = '正在读取负责人候选…';
      try {
        const data = await actions.request(
          'owner-candidates',
          params({ q, limit: size.value, cursor: cursors[page] }),
        );
        if (dead || run !== epoch || !details.isConnected) return;
        loaded = true;
        results.replaceChildren();
        cursors.length = page + 1;
        cursors[page + 1] = data.nextCursor;
        for (const row of data.rows) {
          const item = el('article', undefined, 'management-card');
          item.append(
            el('p', row.name || '未填写姓名'),
            el('small', row.membership_id),
            button('选择负责人 ' + (row.name || row.membership_id), () => {
              if (!actions.blocked() && !loading) choose(row.membership_id, row.name, true);
            }),
          );
          results.append(item);
        }
        note.textContent =
          '第 ' +
          (page + 1) +
          ' 页 · ' +
          data.rows.length +
          ' 位候选' +
          (!data.rows.length && data.nextCursor ? '，可继续下一页' : '');
      } catch (e) {
        if (!dead && run === epoch) note.textContent = '读取失败：' + e.message;
      } finally {
        if (!dead && run === epoch) {
          loading = false;
          paging();
        }
      }
    }
    size.addEventListener('change', () => {
      if (!actions.blocked() && !loading) {
        q = query.value.trim();
        page = 0;
        cursors = [null];
        void load();
      }
    });
    query.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        search.click();
      }
    });
    details.addEventListener('toggle', () => {
      if (details.open && !loaded && !loading) void load();
    });
    paging();
    return {
      read: () => selected,
      async validate() {
        if (!changed || selected === null) return;
        if (loading) throw new Error('请等待候选读取完成。');
        const id = selected,
          v = version;
        const data = await actions.request('owner-candidates', params({ q: id, limit: '10' }));
        if (dead || !details.isConnected || v !== version)
          throw new Error('负责人选择已失效，请重新选择。');
        if (!data.rows.some((row) => row.membership_id === id))
          throw new Error('所选教师已不在有效候选中，请重新选择、清除或保留原负责人。');
      },
      destroy() {
        dead = true;
        epoch++;
        selected = null;
        selectedName = '';
        results.replaceChildren();
        query.value = '';
      },
    };
  }
  function form(parent, title, build, actions, creating = false) {
    parent.append(
      button(title, () =>
        actions.dialog(title, (body, submit, cancel) => {
          const f = el('form');
          const built = build(f, submit);
          const read = typeof built === 'function' ? built : built.read;
          const error = el('p');
          const save = el(
            'button',
            creating ? title.replace('新建', '创建') : '保存' + title.slice(2),
            'button',
          );
          let dead = false,
            checking = false;
          error.setAttribute('role', 'alert');
          save.type = 'submit';
          const controls = el('div', undefined, 'management-actions');
          controls.append(save, button('取消', cancel));
          f.append(error, controls);
          body.append(f);
          f.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (actions.blocked() || checking || dead) return;
            checking = true;
            error.textContent = '';
            try {
              if (typeof built !== 'function') await built.validate?.();
              if (!dead && f.isConnected && !actions.blocked()) {
                const command = read();
                if (creating) await actions.create(command, submit);
                else await submit(command);
              }
            } catch (e) {
              if (!dead) error.textContent = window.zhibanAdminForms?.message(e) || e.message;
            } finally {
              checking = false;
            }
          });
          return () => {
            dead = true;
            if (typeof built !== 'function') built.destroy?.();
          };
        }),
      ),
    );
  }
  function confirmAction(card, actions, label, description, command) {
    card.append(
      button(label, () =>
        actions.dialog(label, (body, submit, cancel) => {
          const controls = el('div', undefined, 'management-actions');
          controls.append(
            button('确认' + label, () => submit(command)),
            button('取消', cancel),
          );
          body.append(el('p', description), controls);
        }),
      ),
    );
  }
  function createMaster(parent, kind, actions) {
    const title = titles[kind];
    return form(
      parent,
      '新建' + title,
      (f) => {
        const code = field(f, title + '编号'),
          name = field(f, title + '名称');
        const description =
          kind === 'courses' ? field(f, '课程简介', { required: false, max: 2000 }) : null;
        const starts = kind === 'terms' ? field(f, '开始日期', { type: 'date' }) : null,
          ends = kind === 'terms' ? field(f, '结束日期', { type: 'date' }) : null;
        const owner = kind === 'courses' ? ownerPicker(f, actions, null) : null;
        const read = () => ({
          type: { courses: 'CREATE_COURSE', terms: 'CREATE_TERM', classes: 'CREATE_CLASS' }[kind],
          code: code.value.trim(),
          name: name.value.trim(),
          ...(kind === 'courses'
            ? { description: description.value.trim(), ownerMembershipId: owner.read() }
            : {}),
          ...(kind === 'terms'
            ? { code: code.value.trim(), startsOn: starts.value, endsOn: ends.value }
            : {}),
        });
        return owner ? { read, validate: owner.validate, destroy: owner.destroy } : read;
      },
      actions,
      true,
    );
  }
  function master(card, kind, row, actions) {
    const status = { DRAFT: '草稿', PUBLISHED: '已发布', ARCHIVED: '已归档' };
    card.append(
      el('h2', row.name),
      el('small', row.code, 'admin-record-code'),
      el('small', row.id, 'admin-record-id'),
    );
    const deleteAction = button(
      ['courses', 'terms'].includes(kind) ? '删除' : '删除' + titles[kind],
      () =>
        actions.deleteRecord(
          { courses: 'DELETE_COURSE', terms: 'DELETE_TERM', classes: 'DELETE_CLASS' }[kind],
          row,
          titles[kind],
        ),
    );
    if (kind !== 'terms') card.append(deleteAction);
    if (kind === 'terms') card.append(el('p', `${row.starts_on} 至 ${row.ends_on}`));
    if (kind === 'classes') card.append(el('p', row.head_teacher_id ? '已指定' : '未指定'));
    if (kind === 'classes')
      card.append(button('管理成员与班主任', () => actions.manageClass(row.id)));
    if (kind !== 'courses') {
      const title = titles[kind];
      card.append(
        el(
          'span',
          row.active ? '启用' : '已停用',
          row.active ? 'admin-status is-active' : 'admin-status',
        ),
      );
      form(
        card,
        kind === 'terms' ? '修改' : '修改' + title,
        (f) => {
          const code = kind === 'terms' ? field(f, '学期编号', { value: row.code, max: 40 }) : null;
          const name = field(f, title + '名称', { value: row.name });
          const starts =
            kind === 'terms' ? field(f, '开始日期', { type: 'date', value: row.starts_on }) : null;
          const ends =
            kind === 'terms' ? field(f, '结束日期', { type: 'date', value: row.ends_on }) : null;
          return () => ({
            type: kind === 'terms' ? 'EDIT_TERM' : 'EDIT_CLASS',
            id: row.id,
            revision: row.revision,
            name: name.value.trim(),
            ...(kind === 'terms'
              ? { code: code.value.trim(), startsOn: starts.value, endsOn: ends.value }
              : {}),
          });
        },
        actions,
      );
      if (kind === 'terms') card.append(deleteAction);
      const label =
        kind === 'terms' ? (row.active ? '停用' : '启用') : (row.active ? '停用' : '恢复') + title;
      confirmAction(
        card,
        actions,
        label,
        row.active
          ? '停用后不能用于新建教学班，已有教学班和名单保留。'
          : '恢复后可用于新建教学班。',
        {
          type: kind === 'terms' ? 'SET_TERM_ACTIVE' : 'SET_CLASS_ACTIVE',
          id: row.id,
          revision: row.revision,
          active: !row.active,
        },
      );
      return;
    }
    card.append(
      el(
        'span',
        status[row.status],
        row.status === 'PUBLISHED' ? 'admin-status is-active' : 'admin-status',
      ),
      el('p', row.published_version ? `发布版本 ${row.published_version}` : '尚未发布'),
      el('p', row.description),
    );
    if (row.owner_membership_id)
      card.append(
        el(
          'small',
          '责任教师：' + (row.owner_name || '未填写姓名') + ' · ' + row.owner_membership_id,
        ),
      );
    if (row.status === 'ARCHIVED') return;
    form(
      card,
      '修改课程',
      (f, submit) => {
        const code = field(f, '课程编号', { value: row.code, max: 40 });
        const name = field(f, '课程名称', { value: row.name }),
          desc = field(f, '课程简介', { value: row.description, required: false, max: 2000 });
        if (row.status === 'DRAFT')
          f.append(
            el('p', '请先保存修改，再发布已保存课程。'),
            button('发布已保存课程', () =>
              submit({ type: 'PUBLISH_COURSE', id: row.id, revision: row.revision }),
            ),
          );
        return () => ({
          type: 'EDIT_COURSE',
          id: row.id,
          revision: row.revision,
          code: code.value.trim(),
          name: name.value.trim(),
          description: desc.value.trim(),
          ownerMembershipId: row.owner_membership_id,
        });
      },
      actions,
    );
    card.append(button('安排教师', () => courseTeachers(actions, row)));
    confirmAction(
      card,
      actions,
      '归档',
      '归档后教师和学生将不能继续访问该课程；已有名单、作答与成绩记录保留。确认归档？',
      { type: 'ARCHIVE_COURSE', id: row.id, revision: row.revision },
    );
  }
  function courseTeachers(actions, course) {
    actions.dialog('当前责任教师', (host, submit, cancel) => {
      const frame = host.closest('dialog');
      frame.classList.add('teacher-roster-dialog', 'teacher-current');
      frame.querySelector('.admin-operation-header button').textContent = '×';
      const toolbar = el('div', undefined, 'teacher-dialog-toolbar');
      const list = el('div', undefined, 'teacher-dialog-list');
      const footer = el('div', undefined, 'teacher-dialog-footer');
      let current = course,
        disposed = false,
        selected = false;
      const remove = button('移除教师', () => {
        if (selected)
          return submit({
            type: 'ASSIGN_COURSE_TEACHER',
            id: current.id,
            revision: current.revision,
            ownerMembershipId: null,
          });
      });
      const notice = el('p');
      notice.setAttribute('role', 'status');
      function draw() {
        selected = false;
        remove.disabled = true;
        list.replaceChildren();
        paging.textContent =
          '每页 10 条记录，共 ' + (current.owner_membership_id ? '1' : '0') + ' 条';
        const table = el('table', undefined, 'teacher-assignment-table');
        const header = table.createTHead().insertRow();
        for (const title of ['', '序号', '教工号', '教师姓名']) {
          const th = el('th', title);
          th.scope = 'col';
          header.append(th);
        }
        if (current.owner_membership_id) {
          const tr = table.createTBody().insertRow(),
            box = el('input');
          box.type = 'checkbox';
          box.setAttribute('aria-label', '选择当前责任教师');
          box.onchange = () => {
            selected = box.checked;
            remove.disabled = !selected || actions.blocked();
          };
          tr.insertCell().append(box);
          for (const value of ['1', current.owner_no || '—', current.owner_name || '未登记姓名'])
            tr.insertCell().textContent = value;
        }
        list.append(table);
        if (!current.owner_membership_id) list.append(el('p', '尚未安排责任教师。'));
      }
      async function refresh() {
        try {
          const data = await actions.request('courses', {
            q: course.id,
            state: 'ALL',
            limit: '10',
          });
          if (disposed) return;
          const row = data.rows.find((r) => r.id === course.id);
          if (!row) throw Error('课程已不可访问。');
          current = row;
          draw();
        } catch (e) {
          if (!disposed) notice.textContent = e.message;
        }
      }
      function arrange() {
        if (actions.blocked()) return;
        actions.dialog('安排责任教师', (body, save, close) => {
          body.closest('dialog').classList.add('teacher-roster-dialog', 'teacher-picker');
          body.closest('dialog').querySelector('.admin-operation-header button').textContent = '×';
          const filters = el('form', undefined, 'teacher-dialog-toolbar');
          const employee = field(filters, '教工号', { required: false }),
            name = field(filters, '姓名', { required: false });
          const label = el('label', '是否本校'),
            school = el('select');
          school.setAttribute('aria-label', '是否本校');
          for (const [value, text] of [
            ['YES', '是'],
            ['NO', '否'],
          ]) {
            const option = el('option', text);
            option.value = value;
            school.append(option);
          }
          label.append(school);
          filters.append(label);
          const find = el('button', '查询', 'button');
          find.type = 'submit';
          filters.append(
            find,
            button('重置', () => {
              employee.value = name.value = '';
              school.value = 'YES';
              filters.requestSubmit();
            }),
          );
          const results = el('div', undefined, 'teacher-dialog-list'),
            paging = el('div', undefined, 'teacher-dialog-paging'),
            feedback = el('p');
          feedback.setAttribute('role', 'status');
          const controls = el('div', undefined, 'teacher-dialog-footer');
          let choice = null,
            reading = false,
            dead = false,
            page = 0,
            size = '10',
            history = [null],
            params = { localSchool: 'YES' };
          const pager = window.zhibanPagination.create();
          const apply = button('保存', async () => {
            if (!choice || reading || actions.blocked()) return;
            await save(
              {
                type: 'ASSIGN_COURSE_TEACHER',
                id: current.id,
                revision: current.revision,
                ownerMembershipId: choice.membership_id,
              },
              refresh,
            );
          });
          apply.disabled = true;
          controls.append(button('取消', close), apply);
          filters.title = '每门课程安排一名责任教师，重新安排将替换当前责任教师。';
          body.append(filters, feedback, results, paging, controls);
          async function load() {
            if (dead || actions.blocked() || reading) return;
            reading = true;
            apply.disabled = true;
            find.disabled = true;
            feedback.textContent = '正在读取教师…';
            try {
              const data = await actions.request('owner-candidates', {
                purpose: 'EDIT_COURSE',
                courseId: course.id,
                ...params,
                limit: size,
                cursor: history[page],
              });
              if (dead) return;
              const schoolName = await window.zhibanMemberPresentation
                ?.spaceName(actions.tenant)
                .catch(() => '');
              if (dead) return;
              const table = el('table', undefined, 'teacher-assignment-table'),
                head = table.createTHead().insertRow();
              for (const title of ['', '序号', '教工号', '教师姓名', '学校名称']) {
                const th = el('th', title);
                th.scope = 'col';
                head.append(th);
              }
              const tbody = table.createTBody();
              for (const [i, row] of data.rows.entries()) {
                const tr = tbody.insertRow(),
                  box = el('input');
                box.type = 'checkbox';
                box.name = 'course-responsible-choice';
                box.setAttribute(
                  'aria-label',
                  '选择' + (row.name || '教师') + '，工号 ' + (row.employee_no || '未登记'),
                );
                box.checked = choice?.membership_id === row.membership_id;
                box.onchange = () => {
                  if (box.checked) {
                    for (const other of tbody.querySelectorAll('input[type=checkbox]'))
                      if (other !== box) other.checked = false;
                    choice = row;
                  } else choice = null;
                  apply.disabled = !choice || actions.blocked();
                };
                tr.insertCell().append(box);
                for (const value of [
                  page * Number(size) + i + 1,
                  row.employee_no || '—',
                  row.name || '未登记姓名',
                  schoolName || '—',
                ])
                  tr.insertCell().textContent = String(value);
              }
              results.replaceChildren(table);
              if (!data.rows.length)
                results.append(
                  el(
                    'p',
                    params.localSchool === 'NO'
                      ? '当前机构暂无可安排的外校教师。'
                      : '暂无匹配教师。',
                  ),
                );
              feedback.textContent = '';
              history[page + 1] = data.nextCursor;
              reading = false;
              const nav = el('nav');
              nav.setAttribute('aria-label', '教师名单分页');
              paging.replaceChildren(el('small', '本页 ' + data.rows.length + ' 条'), nav);
              pager.render(nav, {
                key: JSON.stringify(params),
                page: page + 1,
                knownPages: history.length - (data.nextCursor ? 0 : 1),
                hasNext: !!data.nextCursor,
                size,
                move: (n) => {
                  if (reading || actions.blocked()) return false;
                  page = n - 1;
                  return load();
                },
                resize: (n) => {
                  size = n;
                  page = 0;
                  history = [null];
                  return load();
                },
              });
            } catch (e) {
              if (!dead) feedback.textContent = e.message;
            } finally {
              if (!dead) {
                reading = false;
                find.disabled = false;
                apply.disabled = !choice || actions.blocked();
              }
            }
          }
          filters.onsubmit = (e) => {
            e.preventDefault();
            if (reading || actions.blocked()) return;
            params = {
              employeeNo: employee.value.trim(),
              teacherName: name.value.trim(),
              localSchool: school.value,
            };
            choice = null;
            page = 0;
            history = [null];
            void load();
          };
          void load();
          return () => {
            dead = true;
            pager.cancel();
          };
        });
      }
      toolbar.append(button('安排教师', arrange), remove);
      footer.append(button('取消', cancel), button('确定', cancel));
      const paging = el(
        'div',
        '每页 10 条记录，当前责任教师 ' + (current.owner_membership_id ? '1' : '0') + ' 人',
        'teacher-dialog-paging',
      );
      host.append(toolbar, notice, list, paging, footer);
      draw();
      void refresh();
      return () => {
        disposed = true;
      };
    });
  }
  function createOffering(parent, actions) {
    parent.append(
      button('新建教学班', () =>
        actions.dialog('新建教学班', (body, submit, cancel) =>
          offeringForm(body, actions, submit, cancel),
        ),
      ),
    );
  }
  function offeringForm(body, actions, submit, cancel) {
    const fields = el('form'),
      selectors = el('div', undefined, 'management-selectors');
    body.append(selectors, fields);
    fields.append(
      el('p', '课程使用提交时的已发布版本。行政班可不关联，选择不会自动添加任教或学生。', 'muted'),
    );
    const code = field(fields, '教学班编号'),
      name = field(fields, '教学班名称'),
      capacity = field(fields, '教学班容量', { type: 'number', value: '20' });
    capacity.min = '1';
    capacity.max = '1000';
    capacity.step = '1';
    const error = el('p');
    error.setAttribute('role', 'alert');
    fields.append(error);
    const save = el('button', '创建教学班', 'button');
    save.type = 'submit';
    const controls = el('div', undefined, 'management-actions');
    controls.append(save, button('取消', cancel));
    fields.append(controls);
    const chosen = { courses: null, terms: null, classes: null };
    let destroyed = false;
    const invalidate = [];
    function selector(kind) {
      const label = titles[kind],
        section = el('section', undefined, 'management-selector');
      section.setAttribute('aria-label', label + '选择器');
      selectors.append(section);
      section.append(el('h3', '选择' + label + (kind === 'classes' ? '（可选）' : '')));
      const selected = el('p', '尚未选择' + label);
      selected.setAttribute('role', 'status');
      section.append(selected);
      if (kind === 'classes')
        section.append(
          button('不关联行政班', () => {
            if (actions.blocked()) return;
            chosen.classes = null;
            selected.textContent = '不关联行政班';
          }),
        );
      const filters = el('form', undefined, 'management-filters'),
        input = field(filters, label + '搜索', { required: false });
      input.placeholder = '名称、编号或完整 ID';
      const sizeLabel = el('label', label + '每页条数'),
        size = el('select');
      size.setAttribute('aria-label', label + '每页条数');
      for (const v of ['10', '20', '50']) {
        const o = el('option', v);
        o.value = v;
        size.append(o);
      }
      sizeLabel.append(size);
      filters.append(sizeLabel);
      const search = el('button', '搜索' + label, 'button secondary');
      search.type = 'submit';
      filters.append(search);
      section.append(filters);
      const results = el('div', undefined, 'management-selector-results');
      section.append(results);
      let q = '',
        limit = '10',
        cursor = null,
        history = [null],
        index = 0,
        epoch = 0,
        loading = false;
      const paginationUI = window.zhibanPagination.create();
      invalidate.push(() => epoch++);
      filters.addEventListener('submit', (e) => {
        e.preventDefault();
        if (actions.blocked() || loading) return;
        q = input.value.trim();
        limit = size.value;
        cursor = null;
        history = [null];
        index = 0;
        void load();
      });
      async function load() {
        if (destroyed || actions.blocked()) return;
        const version = ++epoch;
        loading = true;
        results.replaceChildren(el('p', '正在读取' + label + '…'));
        try {
          const data = await actions.request(kind, {
            q,
            limit,
            state: kind === 'courses' ? 'PUBLISHED' : 'ALL',
            cursor,
          });
          if (destroyed || version !== epoch || !section.isConnected) return;
          results.replaceChildren();
          for (const row of data.rows) {
            if (kind !== 'courses' && !row.active) continue;
            const item = el('div', undefined, 'management-option');
            item.append(
              el(
                'span',
                `${row.name} · ${row.code}${kind === 'courses' ? ' · 版本 ' + row.published_version : ''}`,
              ),
              el('small', row.id),
              button('选择' + label + ' ' + row.name, () => {
                if (actions.blocked() || destroyed) return;
                chosen[kind] = row;
                selected.textContent = `已选${label}：${row.name} · ${row.code}${kind === 'courses' ? ' · 当前版本 ' + row.published_version : ''}`;
              }),
            );
            results.append(item);
          }
          if (!data.rows.length)
            results.append(
              el('p', index ? '本页无记录，请返回上一页或搜索。' : '未找到可选择的' + label + '。'),
            );
          const nav = el('nav', undefined, 'management-pagination');
          nav.setAttribute('aria-label', label + '选择分页');
          const prev = button('上一页' + label, () => {
              if (!loading && !actions.blocked() && index > 0) {
                cursor = history[--index];
                return load();
              }
            }),
            next = button('下一页' + label, () => {
              if (!loading && !actions.blocked() && data.nextCursor) {
                history[++index] = cursor = data.nextCursor;
                return load();
              }
            });
          prev.disabled = index === 0;
          next.disabled = !data.nextCursor;
          paginationUI.render(nav, {
            key: JSON.stringify([q, limit]),
            page: index + 1,
            knownPages: history.length,
            hasNext: !!data.nextCursor,
            size: limit,
            move: (target) => {
              if (loading || actions.blocked()) return false;
              if (target > index + 1 && !history[target - 1]) history[target - 1] = data.nextCursor;
              index = target - 1;
              cursor = history[index];
              return load();
            },
            resize: (value) => {
              if (loading || actions.blocked()) return;
              size.value = limit = value;
              cursor = null;
              history = [null];
              index = 0;
              return load();
            },
          });
          results.append(nav);
        } catch (e) {
          if (!destroyed && version === epoch && section.isConnected)
            results.replaceChildren(el('p', e.message), button('重试' + label, load));
        } finally {
          if (!destroyed && version === epoch) loading = false;
        }
      }
      void load();
    }
    for (const kind of ['courses', 'terms', 'classes']) selector(kind);
    fields.addEventListener('submit', (e) => {
      e.preventDefault();
      if (actions.blocked() || destroyed) return;
      if (!chosen.courses || !chosen.terms) {
        error.textContent = '请先选择已发布课程和学期。';
        return;
      }
      error.textContent = '';
      void actions.create(
        {
          type: 'CREATE_OFFERING',
          courseId: chosen.courses.id,
          termId: chosen.terms.id,
          classId: chosen.classes?.id || null,
          code: code.value.trim(),
          name: name.value.trim(),
          capacity: Number(capacity.value),
        },
        submit,
      );
    });
    return () => {
      destroyed = true;
      invalidate.forEach((fn) => fn());
      for (const kind of ['courses', 'terms', 'classes']) chosen[kind] = null;
    };
  }
  window.zhibanCatalog = { createMaster, master, createOffering };
})();

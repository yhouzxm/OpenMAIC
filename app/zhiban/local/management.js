/* Shared bounded administration view; the server determines every permission. */
(() => {
  const classReports = {
    roster: {
      title: '导出在籍正常学生名单',
      filename: '在籍学生名单.csv',
      empty: '所选行政班暂无在籍学生。',
    },
    'below-passing': {
      title: '导出成绩不及格/为空学生',
      filename: '未达标成绩名单.csv',
      empty: '当前范围内没有低于及格线或总评未发布的记录。',
    },
    gradebook: {
      title: '导出班级成绩册',
      filename: '行政班成绩册.csv',
      empty: '所选行政班在当前筛选条件下没有有效选课。',
    },
  };
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) location.reload();
  });
  window.zhibanManagement = {
    mount(tenant, root, message, options = {}) {
      const el = (tag, text, cls) => {
        const n = document.createElement(tag);
        if (text !== undefined) n.textContent = text;
        if (cls) n.className = cls;
        return n;
      };
      const button = (text, fn) => {
        const b = el('button', text);
        b.type = 'button';
        b.addEventListener('click', () => void fn());
        return b;
      };
      const link = (text, href) => {
        const a = el('a', text, 'button secondary');
        a.href = href;
        return a;
      };
      const codes = {
        FORBIDDEN: '没有管理员权限或授权已失效',
        CONFLICT: '数据已变化，请刷新后重试',
        CODE_IN_USE: '编号已存在，请使用未占用的编号',
        CAPACITY_FULL: '目标教学班容量已满',
        INVALID_STATE: '当前状态不允许此操作',
        IN_USE: '该记录已有关联数据，不能删除，请关闭或停用',
        INACTIVE_MEMBER: '成员不可用',
        NOT_FOUND: '记录不存在',
        EXPORT_LIMIT:
          '超过单次导出上限，请分批选择行政班，或缩小学期、课程范围（最多 500 名学生、1 万条记录）',
        INVALID_INPUT: '服务端未接受本次数据，请检查必填项、编号格式、日期和容量后重试',
        INVALID_REQUEST: '请求内容无效或过长',
        UNAUTHENTICATED: '登录已失效，请返回工作台重新登录',
      };
      const auditLabels = {
        CREATE_TERM: '新建学期',
        DELETE_TERM: '删除学期',
        DELETE_COURSE: '删除课程',
        DELETE_CLASS: '删除行政班',
        DELETE_OFFERING: '删除教学班',
        EDIT_TERM: '修改学期',
        SET_TERM_ACTIVE: '启停学期',
        CREATE_COURSE: '新建课程',
        EDIT_COURSE: '修改课程',
        ASSIGN_COURSE_TEACHER: '安排课程责任教师',
        PUBLISH_COURSE: '发布课程',
        ARCHIVE_COURSE: '归档课程',
        CREATE_CLASS: '新建行政班',
        EDIT_CLASS: '修改行政班',
        SET_CLASS_ACTIVE: '启停行政班',
        CLASS_MEMBER: '变更行政班成员',
        CLASS_HEAD_TEACHER: '设置／清除班主任',
        CREATE_OFFERING: '新建教学班',
        UPDATE_OFFERING: '修改教学班',
        NORMALIZE_IMPORTED_OFFERING: '规范导入教学班名称与编号',
        PREPARE_TEACHER: '登记任教待授权',
        ASSIGN_TEACHER: '指定／恢复任教',
        END_TEACHER: '结束任教',
        ENROLL: '添加／恢复学生',
        WITHDRAW: '移出学生',
        TRANSFER: '转班',
      };
      const auditTime = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Etc/GMT-8',
        dateStyle: 'short',
        timeStyle: 'medium',
      });
      let event = 'ALL',
        from = '',
        through = '';
      const section = options.section || 'offerings';
      const offering = options.offering || null;
      const rosterDialog = options.rosterDialog;
      const candidate = options.candidate === true;
      let catalogCleanup = () => {},
        admission = '',
        studentType = '',
        center = '',
        major = '',
        branch = '',
        college = '',
        searched = false,
        q = '',
        state = candidate ? 'PENDING' : options.offering ? 'ACTIVE' : 'ALL',
        limit = section === 'classes' || rosterDialog ? '10' : '20',
        cursors = [null],
        page = 0,
        busy = false,
        pending = null,
        generation = 0,
        picker = null,
        closed = false,
        readError = false;
      const controllers = new Set();
      const paginationUI = window.zhibanPagination.create();
      const disabledControls = new Map();
      const dialogs = new Set();
      function openDialog(title, build) {
        const dialog = el('dialog', undefined, 'admin-operation-dialog');
        const header = el('div', undefined, 'admin-operation-header');
        const heading = el('h2', title);
        const closeButton = button('关闭', () => requestClose());
        closeButton.setAttribute('aria-label', '关闭' + title);
        header.append(heading, closeButton);
        const body = el('div', undefined, 'admin-operation-body');
        const status = el('p', undefined, 'management-message');
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        dialog.append(header, status, body);
        dialog.setAttribute('aria-label', title);
        document.body.append(dialog);
        let dispose = () => {};
        function requestClose() {
          if (dispose.canClose && !dispose.canClose()) {
            status.textContent = '操作正在处理或结果待确认，请先完成当前操作。';
            return;
          }
          dialog.close();
        }
        dialog.addEventListener('cancel', (event) => {
          event.preventDefault();
          requestClose();
        });
        dialog.addEventListener(
          'close',
          () => {
            dialogs.delete(dialog);
            dispose();
            dialog.remove();
          },
          { once: true },
        );
        dialogs.add(dialog);
        dispose = build(body, status, dialog) || dispose;
        dialog.showModal();
      }
      function manageRoster(id) {
        openDialog('学生分班', (body, status, frame) => {
          const child = window.zhibanManagement.mount(tenant, body, status, {
            section: 'offerings',
            offering: id,
            embedded: true,
            rosterDialog: frame,
          });
          const dispose = () => {
            child();
            if (!closed && searched) void load();
          };
          dispose.canClose = child.canClose;
          return dispose;
        });
      }
      function deleteRecord(kind, row, title) {
        catalogDialog('删除' + title, (body, submit, cancel) => {
          const controls = el('div', undefined, 'management-actions');
          controls.append(
            button('确认删除', () => submit({ type: kind, id: row.id, revision: row.revision })),
            button('取消', cancel),
          );
          body.append(
            el('p', `确认删除${title}“${row.name}”？删除后不可恢复。`),
            el('p', '已关联教学、名单或历史记录时无法删除，可按需要关闭、停用或归档。'),
            controls,
          );
        });
      }
      function manageTeachers(id) {
        openDialog('当前辅导老师', (body, status, dialog) => {
          const child = window.zhibanRelationships.mount(tenant, body, status, {
            offering: id,
            openDialog,
            dialog,
          });
          const dispose = () => {
            child();
            if (!closed && searched) void load();
          };
          dispose.canClose = child.canClose;
          return dispose;
        });
      }
      function manageClass(id) {
        openDialog('当前班主任', (body, status, dialog) => {
          const child = window.zhibanRelationships.mount(tenant, body, status, {
            classId: id,
            openDialog,
            dialog,
          });
          const dispose = () => {
            child();
            if (!closed && searched) void load();
          };
          dispose.canClose = child.canClose;
          return dispose;
        });
      }
      function catalogDialog(title, build) {
        if (closed || busy || pending) return;
        openDialog(title, (body, status, dialog) => {
          const placeholder = document.createComment('operation status');
          message.replaceWith(placeholder);
          status.replaceWith(message);
          message.textContent = '';
          const restore = () => {
            if (placeholder.isConnected) placeholder.replaceWith(message);
          };
          const submit = (command, after) =>
            mutate(command, () => {
              restore();
              dialog.close();
              after?.();
            });
          const cleanup = build(body, submit, () => {
            if (!busy && !pending) dialog.close();
          });
          const dispose = () => {
            cleanup?.();
            if (placeholder.isConnected) {
              message.textContent = '';
              restore();
            }
          };
          dispose.canClose = () => !busy && pending === null;
          return dispose;
        });
      }
      function gradebookFilter(parent, kind, title, dialog) {
        const section = el('section', undefined, 'management-selector');
        const search = el('form', undefined, 'admin-gradebook-search');
        const keyword = el('input');
        keyword.type = 'search';
        keyword.maxLength = 120;
        keyword.placeholder = `${title}名称或编号`;
        keyword.setAttribute('aria-label', `搜索${title}`);
        const find = el('button', '查询');
        find.type = 'submit';
        find.setAttribute('aria-label', `查询${title}`);
        search.append(keyword, find);
        const field = el('label', title);
        const select = el('select');
        const all = new Option(`全部${title}`, '');
        select.append(all);
        field.append(select);
        const result = el('p', undefined, 'muted');
        result.setAttribute('role', 'status');
        const more = button(`加载更多${title}`, () => load(true));
        section.append(field, search, result);
        parent.append(section);
        let queryText = '',
          cursor = null,
          loading = false;

        async function load(append) {
          if (loading || closed) return;
          loading = find.disabled = more.disabled = true;
          result.textContent = `正在读取${title}…`;
          try {
            const data = await request(kind, {
              q: queryText,
              state: 'ALL',
              limit: '20',
              cursor: append ? cursor : null,
            });
            if (closed || !dialog.open) return;
            const chosen = select.selectedOptions[0];
            if (!append) select.replaceChildren(all, ...(chosen?.value ? [chosen] : []));
            const loaded = new Set(Array.from(select.options, (option) => option.value));
            for (const row of data.rows) {
              if (!loaded.has(row.id))
                select.append(new Option(`${row.name} · ${row.code}`, row.id));
            }
            if (chosen) select.value = chosen.value;
            cursor = data.nextCursor;
            if (cursor) section.append(more);
            else more.remove();
            result.textContent = data.rows.length ? '' : `未找到匹配的${title}。`;
          } catch (error) {
            if (dialog.open && !closed) result.textContent = `${title}读取失败。${error.message}`;
          } finally {
            loading = find.disabled = more.disabled = false;
          }
        }
        search.onsubmit = (event) => {
          event.preventDefault();
          if (loading) return;
          queryText = keyword.value.trim();
          cursor = null;
          more.remove();
          void load(false);
        };
        void load(false);
        return select;
      }
      function exportClassReport(classes, report) {
        const { title, filename, empty } = classReports[report];
        openDialog(title, (body, status, dialog) => {
          dialog.classList.add('admin-gradebook-dialog');
          const controls = el('fieldset');
          controls.append(el('p', `已选 ${classes.length} 个行政班`));
          let term, course, threshold;
          if (report === 'roster') {
            controls.append(el('p', '按行政班当前有效名单导出，每名学生一行。', 'muted'));
          } else {
            const filters = el('div', undefined, 'management-selectors');
            term = gradebookFilter(filters, 'terms', '学期', dialog);
            course = gradebookFilter(filters, 'courses', '课程', dialog);
            controls.append(filters);
          }
          if (report === 'below-passing') {
            const rule = el('label', '及格线（百分制）', 'admin-gradebook-threshold');
            threshold = el('input');
            threshold.type = 'number';
            threshold.min = '0';
            threshold.max = '100';
            threshold.step = '0.01';
            threshold.value = '60';
            threshold.required = true;
            rule.append(threshold);
            controls.append(
              rule,
              el('p', '列出有效选课中，已发布总评低于及格线或总评尚未发布的记录。', 'muted'),
            );
          }
          const actions = el('div', undefined, 'management-actions');
          let exporting = false;
          actions.append(
            button('下载 CSV', async () => {
              if (exporting || closed || (threshold && !threshold.reportValidity())) return;
              exporting = controls.disabled = true;
              status.textContent = '正在生成 CSV…';
              try {
                const file = await request('class-gradebook.csv', {
                  classes: classes.map((row) => row.id).join(','),
                  report,
                  term: term?.value || null,
                  course: course?.value || null,
                  passingScore: threshold ? threshold.valueAsNumber.toFixed(2) : null,
                });
                if (!dialog.open || closed) return;
                if (!file) {
                  status.textContent = empty;
                  return;
                }
                const url = URL.createObjectURL(file);
                const link = el('a');
                link.href = url;
                link.download = filename;
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
                message.textContent = `${filename}已开始下载。`;
                dialog.close();
              } catch (error) {
                if (dialog.open && !closed) status.textContent = '导出失败。' + error.message;
              } finally {
                exporting = controls.disabled = false;
              }
            }),
            button('取消', () => dialog.close()),
          );
          controls.append(actions);
          body.append(controls);
          const dispose = () => {};
          dispose.canClose = () => !exporting;
          return dispose;
        });
      }
      async function request(kind, filters = {}, command = null, key = null) {
        const controller = new AbortController();
        controllers.add(controller);
        const timer = setTimeout(() => controller.abort(), 10000);
        const headers = { 'x-zhiban-request': 'identity-v1' };
        try {
          if (command) {
            const csrf = await fetch('/api/zhiban/identity/csrf', {
              headers,
              credentials: 'same-origin',
              cache: 'no-store',
              signal: controller.signal,
            });
            const value = await csrf.json();
            if (!csrf.ok)
              throw Object.assign(new Error(codes[value.error?.code] || '无法取得安全令牌'), {
                definitive: true,
              });
            headers['content-type'] = 'application/json';
            headers['x-zhiban-csrf'] = value.csrfToken;
            headers['x-zhiban-command'] = key;
          }
          if (closed) throw new Error('管理视图已关闭');
          const search = new URLSearchParams(
            Object.entries(filters).filter(([, v]) => v !== null && v !== undefined),
          );
          const response = await fetch(
            `/api/zhiban/management/${tenant}/${kind}${search.size ? '?' + search : ''}`,
            {
              method: command ? 'POST' : 'GET',
              headers,
              credentials: 'same-origin',
              cache: 'no-store',
              signal: controller.signal,
              ...(command ? { body: JSON.stringify(command) } : {}),
            },
          );
          if (kind === 'class-gradebook.csv' && response.ok) {
            if (response.status === 204) return null;
            if (!response.headers.get('content-type')?.startsWith('text/csv'))
              throw new Error('服务未返回成绩册文件');
            return await response.blob();
          }
          const data = await response.json();
          if (!response.ok)
            throw Object.assign(
              new Error(
                data.error?.code === 'CODE_IN_USE'
                  ? {
                      CREATE_COURSE: '课程编号已被占用，请更换编号。',
                      EDIT_COURSE: '课程编号已被占用，请更换编号。',
                      CREATE_TERM: '学期编号已被占用，请更换编号。',
                      EDIT_TERM: '学期编号已被占用，请更换编号。',
                      CREATE_OFFERING: '本学期已存在相同教学班号，请更换编号。',
                      UPDATE_OFFERING: '本学期已存在相同教学班号，请更换编号。',
                    }[command?.type] || codes.CODE_IN_USE
                  : codes[data.error?.code] ||
                      (response.status >= 500
                        ? '服务暂不可用，请稍后核对结果。'
                        : '请求未完成，请重新加载后重试。'),
              ),
              {
                definitive: response.status >= 400 && response.status < 500,
              },
            );
          return data;
        } finally {
          clearTimeout(timer);
          controllers.delete(controller);
        }
      }
      function disable(value) {
        busy = value;
        if (value) {
          const controls = [
            root,
            ...Array.from(dialogs, (dialog) => dialog.querySelector('.admin-operation-body')),
          ];
          for (const container of controls)
            container.querySelectorAll('button,input,select').forEach((n) => {
              // Unknown-result retries must retain the state from before the first request.
              if (!disabledControls.has(n)) disabledControls.set(n, n.disabled);
              n.disabled = true;
            });
        } else {
          for (const [n, wasDisabled] of disabledControls)
            if (n.isConnected) n.disabled = wasDisabled;
          disabledControls.clear();
        }
        picker?.setDisabled(value);
      }
      async function mutate(command, after = null) {
        if (busy || pending || closed) return;
        const commands = Array.isArray(command) ? command : [command];
        if (!commands.length) return;
        pending = {
          commands: commands.map((value) => ({ value, key: crypto.randomUUID() })),
          after,
          completed: 0,
        };
        await sendPending();
      }
      async function sendPending() {
        if (!pending || busy || closed) return;
        disable(true);
        message.replaceChildren(el('span', '正在提交…'));
        try {
          while (pending.commands.length) {
            const { value, key } = pending.commands[0];
            await request('commands', {}, value, key);
            if (closed) return;
            pending.commands.shift();
            pending.completed++;
          }
          const after = pending.after;
          pending = null;
          if (after) after();
          disable(false);
          message.textContent = '操作已完成。';
          // A subsequent read failure cannot change a known COMMIT into an unknown result.
          if (!candidate) await load();
        } catch (error) {
          if (closed) return;
          if (error.definitive) {
            const completed = pending.completed;
            pending = null;
            disable(false);
            if (completed) await load();
            message.textContent =
              (completed ? '已处理 ' + completed + ' 人。' : '') + error.message + '。请核对名单。';
          } else {
            busy = false;
            message.replaceChildren(
              el('span', '结果待确认；保留原命令号重试，期间暂停其他操作。'),
              el('small', pending.commands[0].key),
              button('按原命令号重试', sendPending),
            );
          }
        }
      }
      function reset() {
        cursors = [null];
        page = 0;
      }
      function historyFilters(parent) {
        const toolbar = el('div', undefined, 'academic-filter-toolbar history-toolbar');
        const form = el('form', undefined, 'management-filters academic-filters history-filters');
        const field = (label, control, target = form) => {
          const wrapper = el('label', label);
          control.setAttribute('aria-label', label);
          wrapper.append(control);
          target.append(wrapper);
          return control;
        };
        const keyword = field('搜索操作历史', el('input'));
        keyword.value = q;
        keyword.maxLength = 120;
        keyword.type = 'search';
        keyword.placeholder = '姓名、对象名称、编号或完整 ID';
        const action = field('操作类型', el('select'));
        action.append(new Option('全部操作', 'ALL'));
        for (const [value, title] of Object.entries(auditLabels))
          action.append(new Option(title, value));
        action.value = event;
        const dates = el('div', undefined, 'history-filter-dates');
        const start = field('开始日期', el('input'), dates);
        const end = field('结束日期', el('input'), dates);
        form.append(dates);
        start.type = end.type = 'date';
        start.value = from;
        end.value = through;
        const actions = el('div', undefined, 'academic-filter-actions');
        const submit = el('button', '查询');
        submit.type = 'submit';
        const clear = button('重置', () => {
          q = from = through = '';
          event = 'ALL';
          keyword.value = start.value = end.value = '';
          action.value = event;
          reset();
          void load();
        });
        clear.className = 'admin-control';
        actions.append(submit, clear);
        form.append(actions);
        form.onsubmit = (e) => {
          e.preventDefault();
          if (busy || closed) return;
          if (start.value && end.value && start.value > end.value) {
            message.textContent = '结束日期不能早于开始日期。';
            end.focus();
            return;
          }
          q = keyword.value.trim();
          event = action.value;
          from = start.value;
          through = end.value;
          reset();
          void load();
        };
        toolbar.append(form);
        parent.append(toolbar);
      }
      function historyResults(data) {
        const results = el('section', undefined, 'history-results');
        const meta = el('div', undefined, 'history-meta');
        meta.append(
          el('p', `第 ${page + 1} 页 · 本页 ${data.rows.length} 条`),
          el('p', '北京时间（UTC+8）'),
        );
        results.append(meta);
        if (!data.rows.length) {
          results.append(
            el(
              'p',
              page
                ? '本页已无记录，请返回上一页。'
                : q || from || through || event !== 'ALL'
                  ? '没有匹配的记录，请调整筛选条件。'
                  : '暂无操作记录。',
              'admin-catalog-empty',
            ),
          );
        } else {
          const table = el('table', undefined, 'history-table');
          table.setAttribute('role', 'table');
          table.setAttribute('aria-label', '教务操作记录');
          const titles = ['操作时间', '操作类型', '操作人', '对象', '涉及成员', '详情'];
          const head = table.createTHead();
          head.setAttribute('role', 'rowgroup');
          const header = head.insertRow();
          header.setAttribute('role', 'row');
          for (const title of titles) {
            const th = el('th', title);
            th.scope = 'col';
            th.setAttribute('role', 'columnheader');
            header.append(th);
          }
          const body = table.createTBody();
          body.setAttribute('role', 'rowgroup');
          for (const row of data.rows) {
            const date = new Date(Number(row.occurred_at));
            const time = Number.isFinite(date.getTime()) ? auditTime.format(date) : '时间不可用';
            const operation = auditLabels[row.event_type] || '教务操作';
            const actor = row.actor_name || '未登记姓名';
            const member = row.member_name || (row.member_id ? '未登记姓名' : '—');
            const object = row.object_name || row.object_code || '—';
            const tr = body.insertRow();
            tr.setAttribute('role', 'row');
            for (const [i, value] of [time, operation, actor, object, member].entries()) {
              const cell = tr.insertCell();
              cell.setAttribute('role', 'cell');
              cell.dataset.label = titles[i];
              cell.append(el('span', value));
              if (i === 3 && row.object_name && row.object_code)
                cell.append(el('small', row.object_code));
            }
            const detail = button('查看详情', () =>
              openDialog('操作记录详情', (area) => {
                const fields = el('dl', undefined, 'history-details');
                for (const [label, value] of [
                  ['操作时间（北京时间）', time],
                  ['操作类型', operation],
                  ['操作人', actor],
                  ['操作人 ID', row.actor_id],
                  ['对象名称', row.object_name],
                  ['对象编号', row.object_code],
                  ['对象 ID', row.target_id],
                  ['涉及成员', row.member_name],
                  ['成员 ID', row.member_id],
                  ['记录 ID', row.id],
                ]) {
                  if (value) fields.append(el('dt', label), el('dd', value));
                }
                area.append(fields);
              }),
            );
            const cell = tr.insertCell();
            cell.setAttribute('role', 'cell');
            cell.dataset.label = titles[5];
            cell.append(detail);
          }
          results.append(table);
        }
        pagination(results, data, load);
        root.append(results);
      }
      function filters(parent, kind, reload) {
        const standardLayout = kind !== 'enrollments';
        const form = el(
          'form',
          undefined,
          standardLayout
            ? 'management-filters academic-filters catalog-query'
            : 'management-filters',
        );
        function mountFilters() {
          if (!standardLayout) {
            parent.append(form);
            return;
          }
          const toolbar = el('div', undefined, 'academic-filter-toolbar');
          toolbar.append(form);
          parent.append(toolbar);
        }
        const label = {
          offerings: '教学班',
          enrollments: '学生',
          courses: '课程',
          terms: '学期',
          classes: '行政班',
        }[kind];
        const searchLabel = el('label', kind === 'classes' ? '班级编码／班级名称' : '搜索' + label),
          input = el('input');
        input.value = q;
        input.maxLength = 120;
        input.placeholder = kind === 'enrollments' ? '姓名或完整成员 ID' : '名称、编号或完整 ID';
        searchLabel.append(input);
        form.append(searchLabel);
        if (kind === 'classes') {
          form.classList.replace('catalog-query', 'class-query');
          const field = (title, value, max) => {
            const wrapper = el('label', title),
              control = el('input');
            control.value = value;
            control.maxLength = max;
            wrapper.append(control);
            form.append(wrapper);
            return control;
          };
          input.placeholder = '';
          const termLabel = el('label', '入学年度学期'),
            term = el('select');
          term.append(new Option('请选择', ''));
          termLabel.append(term);
          form.append(termLabel);
          for (let year = new Date().getFullYear() + 1; year >= 2000; year--)
            for (const season of ['春季', '秋季']) term.append(new Option(year + season));
          term.value = admission;
          const majorInput = field('专业名称', major, 120);
          majorInput.placeholder = '专业名称或代码';
          const branchInput = field('所属分部', branch, 120);
          branchInput.placeholder = '分校代码';
          const collegeInput = field('所属学院', college, 120);
          collegeInput.placeholder = '学院名称';
          const site = field('所属学习中心', center, 120);
          site.placeholder = '中心名称或教学点代码';
          const buttons = el('div', undefined, 'academic-filter-actions');
          const submit = el('button', '查询');
          submit.type = 'submit';
          const clear = button('重置', () => {
            if (busy || pending || closed) return;
            q = admission = center = major = branch = college = '';
            searched = false;
            reset();
            void reload();
          });
          clear.className = 'admin-control';
          buttons.append(submit, clear);
          form.append(buttons);

          form.onsubmit = (event) => {
            event.preventDefault();
            if (busy || pending || closed) return;
            q = input.value.trim();
            admission = term.value.trim();
            center = site.value.trim();
            major = majorInput.value.trim();
            branch = branchInput.value.trim();
            college = collegeInput.value.trim();
            searched = true;
            reset();
            void reload();
          };
          mountFilters();
          return;
        }
        const stateLabel = el('label', '状态'),
          select = el('select');
        select.setAttribute('aria-label', '状态');
        for (const [v, text] of kind === 'offerings'
          ? [
              ['ALL', '全部'],
              ['OPEN', '开放'],
              ['CLOSED', '关闭'],
            ]
          : kind === 'courses'
            ? [
                ['ALL', '全部'],
                ['DRAFT', '草稿'],
                ['PUBLISHED', '已发布'],
                ['ARCHIVED', '已归档'],
              ]
            : kind !== 'enrollments'
              ? [['ALL', '全部']]
              : [
                  ['ACTIVE', '在班'],
                  ['WITHDRAWN', '已退班'],
                  ['ALL', '全部'],
                ]) {
          const option = el('option', text);
          option.value = v;
          select.append(option);
        }
        select.value = state;
        stateLabel.append(select);
        form.append(stateLabel);
        const sizeLabel = el('label', '每页条数'),
          size = el('select');
        size.setAttribute('aria-label', '每页条数');
        for (const v of ['10', '20', '50']) {
          const option = el('option', v);
          option.value = v;
          size.append(option);
        }
        size.value = limit;
        sizeLabel.append(size);
        form.append(sizeLabel);
        const submit = el('button', '搜索');
        submit.type = 'submit';
        if (standardLayout) {
          const actions = el('div', undefined, 'academic-filter-actions');
          actions.append(submit);
          form.append(actions);
        } else form.append(submit);
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          if (busy || pending || closed) return;
          q = input.value.trim();
          state = select.value;
          limit = size.value;
          if (kind !== 'enrollments') searched = true;
          reset();
          void reload();
        });
        mountFilters();
      }
      function pagination(parent, data, reload) {
        const nav = el('nav', undefined, 'management-pagination');
        nav.setAttribute(
          'aria-label',
          section === 'history' && !offering ? '操作历史分页' : '名单分页',
        );
        const prev = button('上一页', () => {
            if (!busy && page > 0) {
              page--;
              return reload();
            }
          }),
          next = button('下一页', () => {
            if (!busy && data.nextCursor) {
              cursors[++page] = data.nextCursor;
              return reload();
            }
          });
        prev.disabled = page === 0;
        next.disabled = !data.nextCursor;
        paginationUI.render(nav, {
          key: JSON.stringify([
            section,
            offering,
            q,
            state,
            limit,
            event,
            from,
            through,
            admission,
            center,
            major,
            branch,
            college,
            studentType,
          ]),
          page: page + 1,
          knownPages: cursors.length,
          hasNext: !!data.nextCursor,
          size: limit,
          move: (target) => {
            if (busy || pending || closed) return false;
            if (!cursors[target - 1] && target > 1) cursors[target - 1] = data.nextCursor;
            page = target - 1;
            return reload();
          },
          resize: (value) => {
            if (busy || pending || closed) return;
            limit = value;
            reset();
            return reload();
          },
        });
        parent.append(nav);
      }
      function clean() {
        catalogCleanup();
        catalogCleanup = () => {};
        picker?.destroy();
        picker = null;
        root.replaceChildren();
      }
      async function load() {
        if (busy || pending || closed) return;
        const epoch = ++generation;
        const kind = offering ? 'enrollments' : section;
        if (kind === 'history') {
          if (!root.querySelector('.history-filters')) historyFilters(root);
          message.textContent = '正在查询操作记录…';
        }
        disable(true);
        try {
          const data =
            !offering && kind !== 'history' && !searched
              ? kind === 'classes'
                ? { rows: [], nextCursor: null }
                : null
              : await request(kind, {
                  q,
                  state,
                  limit,
                  cursor: cursors[page],
                  ...(kind === 'classes' ? { admission, center, major, branch, college } : {}),
                  ...(offering ? { offering } : {}),
                  ...(rosterDialog ? { admission, studentType, major } : {}),
                  ...(kind === 'history'
                    ? {
                        event,
                        timeZone: 'UTC+08:00',
                        ...(from ? { from } : {}),
                        ...(through ? { through } : {}),
                      }
                    : {}),
                });
          if (epoch !== generation || closed) return;
          if (kind !== 'history') clean();
          if (options.route) {
            window.history.replaceState(
              null,
              '',
              window.zhibanAdminShell.managementUrl(tenant, section, offering),
            );
          }
          if (!options.embedded)
            root.dispatchEvent(
              new CustomEvent('management-context', {
                bubbles: true,
                detail: { section, offering },
              }),
            );
          if (kind === 'history') {
            root
              .querySelectorAll('.history-results,.history-retry')
              .forEach((node) => node.remove());
            historyResults(data);
            message.textContent = '';
            readError = false;
            disable(false);
            return;
          }
          const disposers = [];
          const retain = (fn) => {
            if (typeof fn === 'function') disposers.push(fn);
          };
          catalogCleanup = () => disposers.forEach((fn) => fn());
          if (readError) message.textContent = '';
          readError = false;
          const catalogActions = {
            tenant,
            request,
            deleteRecord,
            manageClass,
            dialog: catalogDialog,
            blocked: () => busy || pending !== null || closed,
            create: (command, submit = mutate) =>
              submit(command, () => {
                q = command.code;
                searched = true;
                state = 'ALL';
                reset();
              }),
          };
          const catalog = !offering && kind !== 'history';
          root.classList.toggle('admin-catalog', catalog);
          root.dataset.catalog = catalog ? kind : '';
          if (catalog && kind !== 'classes') {
            const toolbar = el('div', undefined, 'admin-catalog-title');
            const title = window.zhibanAdminShell?.labels[kind];
            toolbar.append(el(options.route ? 'h1' : 'h2', `${title}管理`));
            if (kind === 'offerings')
              retain(window.zhibanCatalog.createOffering(toolbar, catalogActions));
            else retain(window.zhibanCatalog.createMaster(toolbar, kind, catalogActions));
            root.append(toolbar);
          }
          if (rosterDialog) {
            renderStudentRoster(data);
            disable(false);
            return;
          }
          if (data?.offering) renderDetail(data.offering);
          const results = catalog ? el('section', undefined, 'admin-catalog-results') : root;
          if (kind === 'classes') results.classList.add('class-register');
          let queryParent = root;
          if (catalog && kind !== 'classes') {
            queryParent = el('section', undefined, 'zb-directory');
            queryParent.append(el('h3', '查询' + (window.zhibanAdminShell?.labels[kind] ?? '')));
            root.append(queryParent);
          }
          filters(queryParent, kind, load);
          if (catalog) queryParent.append(results);
          let classActions;
          if (kind === 'classes') {
            const bar = el('div', undefined, 'class-action-bar');
            const command = (label, handler) => {
              const control = button(label, handler);
              control.disabled = true;
              bar.append(control);
              return control;
            };
            const selected = new Set();
            const chosen = () => [...selected][0];
            const manage = command('安排班主任', () => manageClass(chosen().id));
            const remove = command('移除班主任', () => {
              const row = chosen();
              catalogDialog('移除班主任', (body, submit, cancel) =>
                body.append(
                  el('p', '确认移除“' + row.name + '”的班主任？'),
                  button('确认移除', () =>
                    submit({
                      type: 'CLASS_HEAD_TEACHER',
                      id: row.id,
                      revision: row.revision,
                      membershipId: null,
                    }),
                  ),
                  button('取消', cancel),
                ),
              );
            });
            const unavailable = (label) => {
              const control = el('button', label);
              control.type = 'button';
              control.disabled = true;
              control.title = '当前版本尚未提供此功能';
              bar.append(control);
            };
            const reports = Object.entries(classReports).map(([report, { title }]) =>
              command(title, () => {
                if (!busy && !closed && !pending && selected.size)
                  exportClassReport([...selected], report);
              }),
            );
            const download = el('button', '导出班级信息');
            download.type = 'button';
            download.disabled = true;
            bar.append(download);
            unavailable('导入班主任安排');
            const create = el('div');
            retain(window.zhibanCatalog.createMaster(create, kind, catalogActions));
            const createButton = create.querySelector('button');
            createButton.textContent = '新建班级';
            bar.append(createButton);
            const del = command('删除', () => deleteRecord('DELETE_CLASS', chosen(), '行政班'));
            results.append(bar);
            classActions = { selected, manage, remove, download, reports, del };
          }
          if (!data && kind === 'offerings') {
            const empty = el('div', undefined, 'admin-catalog-empty zb-empty');
            empty.append(
              window.zhibanMemberPresentation.icon('search', 'zb-line'),
              el('strong', '查找教学班'),
              el('span', '输入名称或编号后搜索，留空搜索可查看全部教学班。'),
            );
            results.append(empty);
            disable(false);
            return;
          }
          if (!data) {
            results.append(
              el(
                'p',
                kind === 'classes' ? '点击查询后显示行政班。' : '点击搜索后显示结果。',
                'admin-catalog-empty',
              ),
            );
            disable(false);
            return;
          }
          const list = el('div', undefined, 'management-list');
          results.append(list);
          if (!data.rows.length && kind !== 'classes')
            list.append(
              el(
                'p',
                page ? '本页已无记录，可返回上一页或重新搜索。' : '暂无匹配记录。',
                catalog ? 'admin-catalog-empty' : undefined,
              ),
            );
          if (kind === 'classes') {
            list.classList.add('offering-table-scroll');
            const table = el(
              'table',
              undefined,
              'offering-management-table class-management-table',
            );
            table.setAttribute('aria-label', '行政班列表');
            const { selected, manage, remove, download, reports, del } = classActions;
            const columns = [
              '序号',
              '入学年度',
              '学期',
              '班级编码',
              '班级名称',
              '班主任',
              '班级人数',
              '学生类别',
              '所属学院',
              '所属学习中心',
              '专业代码',
              '专业名称',
            ];
            const extraColumns = [
              '学生类别代码',
              '专业层次代码',
              '专业层次',
              '分校代码',
              '教学点代码',
              '培养方案号',
            ];
            columns.push(...extraColumns);
            const values = (row, i) => {
              const archive = row.archive || {};
              const terms = (row.admission_terms || '')
                .split('、')
                .map((term) => /^(\d{4})(春季|秋季)$/.exec(term));
              const part = (index) =>
                [...new Set(terms.filter(Boolean).map((term) => term[index]))].join('、') || '—';
              const headTeacher = row.head_teacher_id
                ? row.head_teacher_name || '未登记姓名'
                : row.archived_head_teacher_name || '未安排';
              const classSize = row.member_count || archive.declaredCount || 0;
              return [
                page * Number(limit) + i + 1,
                archive.year || part(1),
                archive.season || part(2),
                row.code,
                row.name,
                headTeacher,
                classSize,
                archive.studentType || '—',
                archive.college || '—',
                archive.centerName || row.centers || '—',
                archive.majorCode || '—',
                archive.major || '—',
                archive.studentTypeCode || '—',
                archive.levelCode || '—',
                archive.level || '—',
                archive.branchCode || '—',
                archive.center || row.centers || '—',
                archive.planCode || '—',
              ];
            };
            download.onclick = () => {
              const records = [
                columns,
                ...data.rows.flatMap((r, i) => (selected.has(r) ? [values(r, i)] : [])),
              ];
              const cell = (v) =>
                '"' +
                String(v)
                  .replace(/^[=+@\-\t\r]/, (m) => "'" + m)
                  .replaceAll('"', '""') +
                '"';
              const url = URL.createObjectURL(
                new Blob(['\uFEFF' + records.map((r) => r.map(cell).join(',')).join('\r\n')], {
                  type: 'text/csv;charset=utf-8',
                }),
              );
              const link = el('a');
              link.href = url;
              link.download = '行政班信息.csv';
              link.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            };
            const header = table.createTHead().insertRow();
            const all = el('input');
            all.type = 'checkbox';
            all.setAttribute('aria-label', '选择本页全部行政班');
            for (const title of ['', ...columns, '操作']) {
              const th = el('th', title);
              th.scope = 'col';
              if (!title) th.append(all);
              header.append(th);
            }
            const boxes = [];
            const update = () => {
              manage.disabled = del.disabled = selected.size !== 1;
              const head = selected.values().next().value;
              remove.disabled =
                manage.disabled || !(head?.head_teacher_id || head?.archived_head_teacher_name);
              download.disabled = !selected.size;
              for (const report of reports) report.disabled = !selected.size;
              all.disabled = !data.rows.length;
              all.checked = !!data.rows.length && selected.size === data.rows.length;
              all.indeterminate = selected.size > 0 && !all.checked;
            };
            all.onchange = () => {
              const value = all.checked;
              for (const box of boxes) {
                box.checked = value;
                box.onchange();
              }
            };
            const body = table.createTBody();
            for (const [i, row] of data.rows.entries()) {
              const tr = body.insertRow();
              const box = el('input');
              box.type = 'checkbox';
              box.setAttribute('aria-label', '选择' + row.name);
              box.onchange = () => {
                if (box.checked) selected.add(row);
                else selected.delete(row);
                update();
              };
              boxes.push(box);
              tr.insertCell().append(box);
              for (const value of values(row, i)) tr.insertCell().textContent = String(value);
              const source = el('div');
              retain(window.zhibanCatalog.master(source, kind, row, catalogActions));
              const actions = el('div', undefined, 'class-row-actions');
              const edit = [...source.querySelectorAll('button')].find(
                (control) => control.textContent === '修改行政班',
              );
              edit.textContent = '修改';
              actions.append(
                edit,
                button('安排班主任', () => manageClass(row.id)),
              );
              tr.insertCell().append(actions);
            }
            if (!data.rows.length) {
              const empty = body.insertRow().insertCell();
              empty.colSpan = columns.length + 2;
              empty.textContent = searched ? '暂无匹配的行政班。' : '点击查询后显示行政班。';
              empty.className = 'class-table-empty';
            }
            list.append(table);
            if (searched) {
              const footer = el('div', undefined, 'class-register-footer');
              footer.append(
                el('span', '每页 ' + limit + ' 条记录，本页 ' + data.rows.length + ' 条'),
              );
              pagination(footer, data, load);
              results.append(footer);
            }
            disable(false);
            update();
            return;
          }
          let offeringBody;
          if (kind === 'offerings' && data.rows.length) {
            list.classList.add('offering-table-scroll');
            const table = el('table', undefined, 'offering-management-table');
            table.setAttribute('aria-label', '教学班列表');
            const header = table.createTHead().insertRow();
            for (const title of [
              '序号',
              '教学班号',
              '教学班名称',
              '辅导老师',
              '人数',
              '分班时间',
              '操作',
            ]) {
              const th = el('th', title);
              th.scope = 'col';
              header.append(th);
            }
            offeringBody = table.createTBody();
            list.append(table);
          }
          let courseBody;
          if (['courses', 'terms'].includes(kind)) {
            list.classList.add('offering-table-scroll');
            const table = el('table', undefined, 'offering-management-table');
            table.setAttribute('aria-label', kind === 'courses' ? '课程管理' : '学期管理');
            if (kind === 'terms') table.classList.add('term-management-table');
            const head = table.createTHead().insertRow();
            for (const title of kind === 'courses'
              ? ['序号', '课程编号', '课程名称', '责任教师', '状态', '操作']
              : ['序号', '学期编号', '学期名称', '开始日期', '结束日期', '状态', '操作']) {
              const th = el('th', title);
              th.scope = 'col';
              head.append(th);
            }
            courseBody = table.createTBody();
            list.append(table);
          }
          for (const [index, row] of data.rows.entries()) {
            if (courseBody) {
              const tr = courseBody.insertRow();
              const values =
                kind === 'courses'
                  ? [
                      page * Number(limit) + index + 1,
                      row.code,
                      row.name,
                      row.owner_name || '未安排',
                      { DRAFT: '草稿', PUBLISHED: '已发布', ARCHIVED: '已归档' }[row.status],
                    ]
                  : [
                      page * Number(limit) + index + 1,
                      row.code,
                      row.name,
                      row.starts_on,
                      row.ends_on,
                      row.active ? '启用' : '停用',
                    ];
              for (const value of values) tr.insertCell().textContent = String(value);
              if (kind === 'terms') tr.lastElementChild.classList.add('term-state-cell');
              const source = el('div');
              retain(window.zhibanCatalog.master(source, kind, row, catalogActions));
              const controls = el('div', undefined, 'offering-row-actions');
              for (const label of kind === 'courses'
                ? ['修改课程', '安排教师', '删除', '归档']
                : ['修改', '删除', row.active ? '停用' : '启用']) {
                let control = [...source.querySelectorAll('button')].find(
                  (b) => b.textContent === label,
                );
                if (!control) {
                  control = button(label, () => {});
                  control.disabled = true;
                }
                controls.append(control);
              }
              tr.insertCell().append(controls);
              window.zhibanDesign?.labelRow(tr);
              continue;
            }

            if (offeringBody) {
              const tr = offeringBody.insertRow();
              // CREATE_OFFERING generates a UUIDv7 when it inserts the class.
              const created =
                row.id[14] === '7'
                  ? new Date(parseInt(row.id.slice(0, 13).replace('-', ''), 16))
                  : null;
              for (const value of [
                page * Number(limit) + index + 1,
                row.code,
                row.name,
                row.teacher_names || '—',
                row.enrolled_count,
                created ? created.toLocaleString('zh-CN', { hour12: false }) : '—',
              ]) {
                tr.insertCell().textContent = String(value);
              }
              const actions = el('div', undefined, 'offering-row-actions');
              tr.insertCell().append(actions);
              actions.append(
                button('维护学生', () => manageRoster(row.id)),
                button('安排教师', () => manageTeachers(row.id)),
              );
              offeringActions(actions, row, true);
              actions.append(button('删除', () => deleteRecord('DELETE_OFFERING', row, '教学班')));
              window.zhibanDesign?.labelRow(tr);
              continue;
            }
            const card = el('article', undefined, 'management-card');
            list.append(card);
            if (!offering && kind !== 'offerings') {
              retain(window.zhibanCatalog.master(card, kind, row, catalogActions));
            } else {
              card.append(
                el('h3', row.name || '未填写姓名'),
                el('small', row.membership_id),
                el('p', row.status === 'ACTIVE' ? '在班' : '已退班'),
              );
              if (row.status === 'ACTIVE')
                card.append(
                  button('移出学生', () =>
                    mutate({ type: 'WITHDRAW', id: row.id, revision: row.revision }),
                  ),
                  button('转班', () => transfer(card, row)),
                );
              else
                card.append(
                  button('恢复入班', () =>
                    mutate({
                      type: 'ENROLL',
                      offeringId: offering,
                      membershipId: row.membership_id,
                      revision: row.revision,
                    }),
                  ),
                );
            }
          }
          window.zhibanAdminShell?.table(list, kind);
          pagination(results, data, load);
          disable(false);
        } catch (error) {
          if (epoch === generation && !closed) {
            disable(false);
            readError = true;
            if (kind === 'history') {
              message.textContent = '操作历史读取失败。' + error.message;
              root.querySelectorAll('.history-results,.history-retry').forEach((n) => n.remove());
              const retry = button('重试操作历史', load);
              retry.classList.add('history-retry');
              root.append(retry);
            } else {
              message.textContent = `${window.zhibanAdminForms?.message(error) || error.message}。已完成的操作仍保留。`;
              if (!root.childElementCount) root.append(button('重试加载', load));
            }
          }
        }
      }
      function offeringActions(card, o, compact = false) {
        if (!compact)
          card.append(button('删除教学班', () => deleteRecord('DELETE_OFFERING', o, '教学班')));
        const update = (name, capacity, status, code = o.code) =>
          mutate(
            {
              type: 'UPDATE_OFFERING',
              id: o.id,
              revision: o.revision,
              name,
              capacity,
              status,
              code,
            },
            () => currentDialog?.close(),
          );
        let currentDialog = null;
        card.append(
          button(compact ? '修改' : '修改教学班', () =>
            openDialog('修改教学班', (body, status, dialog) => {
              currentDialog = dialog;
              const form = el('form');
              const values = {};
              for (const [key, label, type, value] of [
                ['code', '教学班号', 'text', o.code],
                ['name', '教学班名称', 'text', o.name],
                ['capacity', '容量', 'number', o.capacity],
              ]) {
                const l = el('label', label),
                  input = el('input');
                input.type = type;
                input.value = value;
                input.required = true;
                if (type === 'number') {
                  input.min = '1';
                  input.max = '1000';
                } else input.maxLength = key === 'code' ? 40 : 120;
                if (key === 'code') {
                  input.pattern = '[A-Za-z0-9][A-Za-z0-9._\\-]{0,39}';
                  input.dataset.validationMessage =
                    '教学班号须以字母或数字开头，仅可包含字母、数字、点、下划线、短横线，最长 40 位。';
                }
                l.append(input);
                form.append(l);
                values[key] = input;
              }
              const state = el('select');
              for (const [value, label] of [
                ['OPEN', '开放'],
                ['CLOSED', '关闭'],
              ])
                state.append(new Option(label, value));
              state.value = o.status;
              if (compact) {
                const label = el('label', '教学班状态');
                label.append(state);
                form.append(label);
              }
              const save = el('button', '保存教学班');
              save.type = 'submit';
              form.append(save);
              form.addEventListener('submit', (e) => {
                e.preventDefault();
                void update(
                  values.name.value.trim(),
                  Number(values.capacity.value),
                  state.value,
                  values.code.value.trim(),
                );
              });
              const placeholder = document.createComment('operation status');
              message.replaceWith(placeholder);
              body.before(message);
              body.append(form);
              const dispose = () => {
                if (placeholder.isConnected) placeholder.replaceWith(message);
                currentDialog = null;
              };
              dispose.canClose = () => !busy && pending === null;
              return dispose;
            }),
          ),
        );
        if (compact) return;
        const closing = o.status === 'OPEN';
        const label = closing ? '关闭教学班' : '重新开放教学班';
        card.append(
          button(label, () =>
            openDialog(label, (body, status, dialog) => {
              currentDialog = dialog;
              const placeholder = document.createComment('operation status');
              message.replaceWith(placeholder);
              body.before(message);
              body.append(
                el(
                  'p',
                  closing
                    ? '关闭后停止新入班，保留已有名单和教学记录。'
                    : '重新开放后可继续办理入班。',
                ),
                button('确认' + label, () =>
                  update(o.name, Number(o.capacity), closing ? 'CLOSED' : 'OPEN'),
                ),
              );
              const dispose = () => {
                if (placeholder.isConnected) placeholder.replaceWith(message);
                currentDialog = null;
              };
              dispose.canClose = () => !busy && pending === null;
              return dispose;
            }),
          ),
        );
      }
      function renderStudentRoster(data) {
        const selected = new Map();
        const form = el('form', undefined, 'teacher-dialog-toolbar student-roster-filters');
        const field = (title, control) => {
          const label = el('label', title);
          label.append(control);
          form.append(label);
          return control;
        };
        const textField = (title, value) => {
          const input = field(title, el('input'));
          input.value = value;
          input.maxLength = 120;
          return input;
        };
        const search = textField('学号／姓名', q);
        const type = textField('学生类别', studentType);
        const term = field('入学年度学期', el('select'));
        term.append(new Option('请选择', ''));
        for (let year = new Date().getFullYear() + 1; year >= 2000; year--)
          for (const season of ['春季', '秋季']) term.append(new Option(year + season));
        term.value = admission;
        const submit = el('button', '查询');
        submit.type = 'submit';
        const extra = el('div', undefined, 'student-roster-extra');
        const majorLabel = el('label', '专业');
        const majorInput = el('input');
        majorInput.value = major;
        majorInput.maxLength = 120;
        majorLabel.append(majorInput);
        extra.append(majorLabel);
        extra.hidden = !major;
        const expand = button(extra.hidden ? '展开' : '收起', () => {
          extra.hidden = !extra.hidden;
          expand.textContent = extra.hidden ? '展开' : '收起';
          expand.setAttribute('aria-expanded', String(!extra.hidden));
        });
        expand.setAttribute('aria-expanded', String(!extra.hidden));
        form.append(
          submit,
          button('重置', () => {
            q = studentType = admission = major = '';
            reset();
            void load();
          }),
          expand,
          extra,
        );
        form.onsubmit = (event) => {
          event.preventDefault();
          q = search.value.trim();
          studentType = type.value.trim();
          admission = term.value;
          major = majorInput.value.trim();
          reset();
          void load();
        };
        root.append(form);

        const toolbar = el('div', undefined, 'teacher-dialog-toolbar student-roster-actions');
        const transferPanel = el('div');
        const remove = (rows) =>
          catalogDialog(rows.length > 1 ? '批量移除学生' : '移除学生', (body, send, cancel) => {
            body.append(
              el('p', '确认从当前教学班移除 ' + rows.length + ' 名学生？'),
              button('取消', cancel),
              button('确认移除', () =>
                send(rows.map((row) => ({ type: 'WITHDRAW', id: row.id, revision: row.revision }))),
              ),
            );
          });
        const move = button('转班', () => transfer(transferPanel, [...selected.values()]));
        const removeMany = button('批量移除学生', () => remove([...selected.values()]));
        if (!candidate) {
          toolbar.append(
            button('添加学生', () => {
              openDialog('待分班学生列表', (body, status, frame) => {
                const dispose = window.zhibanManagement.mount(tenant, body, status, {
                  offering,
                  embedded: true,
                  rosterDialog: frame,
                  candidate: true,
                });
                const cleanup = () => {
                  dispose();
                  if (closed || !rosterDialog.open) return;
                  void load();
                };
                cleanup.canClose = dispose.canClose;
                return cleanup;
              });
            }),
            move,
            removeMany,
            el('span', '当前教学班：' + data.offering.name),
          );
          root.append(toolbar, transferPanel);
        }
        const list = el('div', undefined, 'teacher-dialog-list student-roster-list');
        const table = el('table', undefined, 'teacher-assignment-table');
        const header = table.createTHead().insertRow();
        const all = el('input');
        all.type = 'checkbox';
        all.setAttribute('aria-label', '选择本页学生');
        const headings = [
          '',
          ...(candidate ? [] : ['序号']),
          '学号',
          '姓名',
          '入学年度学期',
          '学生类别',
          '专业',
          '专业层次',
          '班级',
          ...(candidate ? [] : ['操作']),
        ];
        for (const title of headings) {
          const th = el('th', title);
          th.scope = 'col';
          if (!title) th.append(all);
          header.append(th);
        }
        const body = table.createTBody();
        const boxes = [];
        const confirm = button('确定', () =>
          mutate(
            [...selected.values()].map((row) => ({
              type: 'ENROLL',
              offeringId: offering,
              membershipId: row.membership_id,
              revision: row.revision ?? null,
            })),
            () => rosterDialog.close(),
          ),
        );
        const sync = () => {
          all.disabled = boxes.length === 0;
          all.checked = boxes.length > 0 && selected.size === boxes.length;
          all.indeterminate = selected.size > 0 && !all.checked;
          confirm.disabled = move.disabled = removeMany.disabled = selected.size === 0;
        };
        all.onchange = () => {
          const checked = all.checked;
          boxes.forEach((box) => {
            box.checked = checked;
            box.onchange();
          });
        };
        data.rows.forEach((row, index) => {
          const tr = body.insertRow();
          const box = el('input');
          box.type = 'checkbox';
          box.setAttribute('aria-label', '选择 ' + (row.name || row.student_no || '学生'));
          box.onchange = () => {
            if (box.checked) selected.set(row.membership_id, row);
            else selected.delete(row.membership_id);
            sync();
          };
          boxes.push(box);
          tr.insertCell().append(box);
          const values = [
            ...(candidate ? [] : [page * Number(limit) + index + 1]),
            row.student_no,
            row.name,
            row.admission,
            row.student_type,
            row.major,
            row.level,
            row.class_name,
          ];
          for (const value of values) tr.insertCell().textContent = value || '—';
          if (!candidate)
            tr.insertCell().append(
              button('移除', () => remove([row])),
              button('转班', () => transfer(transferPanel, [row])),
            );
        });
        sync();
        if (!data.rows.length) {
          const empty = body.insertRow().insertCell();
          empty.colSpan = headings.length;
          empty.textContent = '暂无数据';
          empty.className = 'student-roster-empty';
        }
        list.append(table);
        root.append(list);
        const paging = el('div', undefined, 'teacher-dialog-paging');
        paging.append(el('small', '每页 ' + limit + ' 条记录，本页 ' + data.rows.length + ' 条'));
        pagination(paging, data, load);
        const footer = el('div', undefined, 'teacher-dialog-footer');
        footer.append(
          button('关闭', () => {
            if (!busy && !pending) rosterDialog.close();
          }),
        );
        if (candidate) footer.append(confirm);
        root.append(paging, footer);
      }
      function renderDetail(o) {
        const card = el('section', undefined, 'management-card');
        card.append(
          el('h2', o.name),
          el('p', `${o.course_name} · ${o.term_name} · ${o.enrolled_count}/${o.capacity} 人`),
        );
        card.append(button('管理任教', () => manageTeachers(o.id)));
        card.append(link('批量导入学生', `/zhiban/roster?tenant=${tenant}&offering=${o.id}`));
        offeringActions(card, o);
        const add = el('details');
        add.append(el('summary', '从学生目录添加一名学生'));
        const container = el('div');
        add.append(container);
        let loaded = false;
        add.addEventListener('toggle', () => {
          if (add.open && !loaded) {
            loaded = true;
            picker = window.zhibanDirectory.mount(tenant, container, { selection: true });
          }
        });
        add.append(
          button('添加已选学生', async () => {
            if (busy || pending || closed) return;
            const selected = picker?.selected() || [];
            if (selected.length !== 1) {
              message.textContent = '请选择一名学生；批量入班请使用批量导入入口。';
              return;
            }
            disable(true);
            try {
              const current = await request('enrollments', {
                offering: o.id,
                member: selected[0],
                state: 'ALL',
                limit: '10',
              });
              disable(false);
              const row = current.rows[0];
              if (row?.status === 'ACTIVE') {
                message.textContent = '该学生已在班。';
                return;
              }
              await mutate({
                type: 'ENROLL',
                offeringId: o.id,
                membershipId: selected[0],
                revision: row?.revision || null,
              });
            } catch (e) {
              disable(false);
              message.textContent = e.message;
            }
          }),
        );
        card.append(add);
        root.append(card);
      }
      async function transfer(card, selection) {
        const rows = Array.isArray(selection) ? selection : [selection];
        if (busy || pending || closed) return;
        root.querySelectorAll('.management-transfer').forEach((n) => n.remove());
        const panel = el('section', undefined, 'management-transfer');
        card.append(panel);
        let cursor = null,
          history = [null],
          index = 0,
          search = '',
          epoch = 0;
        async function targets() {
          const version = ++epoch;
          panel.replaceChildren(el('p', '正在读取可转入教学班…'));
          try {
            const data = await request('offerings', {
              source: offering,
              q: search,
              limit: '10',
              cursor,
            });
            if (version !== epoch || closed || !panel.isConnected) return;
            panel.replaceChildren(el('h4', '选择同课程、同学期的开放教学班'));
            const form = el('form'),
              l = el('label', '目标教学班搜索'),
              input = el('input');
            input.value = search;
            input.maxLength = 120;
            l.append(input);
            form.append(l);
            const b = el('button', '搜索目标');
            b.type = 'submit';
            form.append(b);
            form.addEventListener('submit', (e) => {
              e.preventDefault();
              if (busy || pending || closed) return;
              search = input.value.trim();
              history = [null];
              index = 0;
              cursor = null;
              void targets();
            });
            panel.append(form);
            for (const target of data.rows) {
              const b = button(
                `转入 ${target.name}（${target.enrolled_count}/${target.capacity}）`,
                async () => {
                  if (busy || pending || closed) return;
                  disable(true);
                  try {
                    const commands = [];
                    for (const row of rows) {
                      const enrolled = await request('enrollments', {
                        offering: target.id,
                        member: row.membership_id,
                        state: 'ALL',
                        limit: '10',
                      });
                      commands.push({
                        type: 'TRANSFER',
                        id: row.id,
                        revision: row.revision,
                        targetOfferingId: target.id,
                        targetRevision: enrolled.rows[0]?.revision ?? null,
                      });
                    }
                    disable(false);
                    await mutate(commands);
                  } catch (e) {
                    disable(false);
                    message.textContent = e.message;
                  }
                },
              );
              panel.append(b);
            }
            if (!data.rows.length) panel.append(el('p', '暂无可转入教学班。'));
            const prev = button('上一页目标', () => {
                if (!busy && index > 0) {
                  cursor = history[--index];
                  return targets();
                }
              }),
              next = button('下一页目标', () => {
                if (!busy && data.nextCursor) {
                  history[++index] = cursor = data.nextCursor;
                  return targets();
                }
              });
            prev.disabled = index === 0;
            next.disabled = !data.nextCursor;
            panel.append(
              prev,
              next,
              button('取消转班', () => {
                epoch++;
                panel.remove();
              }),
            );
          } catch (e) {
            if (panel.isConnected) {
              panel.replaceChildren(el('p', e.message), button('重试目标列表', targets));
            }
          }
        }
        await targets();
      }
      const channel =
        typeof BroadcastChannel === 'function' ? new BroadcastChannel('zhiban-session') : null;
      function close() {
        if (closed) return;
        closed = true;
        generation++;
        controllers.forEach((c) => c.abort());
        pending = null;
        disabledControls.clear();
        for (const dialog of dialogs) dialog.close();
        clean();
        observer.disconnect();
        window.removeEventListener('pagehide', close);
        message.textContent = '会话已结束，请返回工作台重新登录。';
        channel?.close();
      }
      if (channel) channel.onmessage = close;
      window.addEventListener('pagehide', close, { once: true });
      const observer = new MutationObserver(() => {
        if (!root.isConnected) close();
      });
      observer.observe(document.body, { childList: true, subtree: true });
      if (rosterDialog) {
        rosterDialog.classList.add(
          'teacher-roster-dialog',
          'student-roster-dialog',
          candidate ? 'student-roster-picker' : 'student-roster-current',
        );
        rosterDialog.querySelector('.admin-operation-header button').textContent = '×';
      }
      void load();
      close.canClose = () => !busy && pending === null;
      return close;
    },
  };
})();

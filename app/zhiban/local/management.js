/* Shared bounded administration view; the server determines every permission. */
(() => {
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
        CAPACITY_FULL: '目标教学班容量已满',
        INVALID_STATE: '当前状态不允许此操作',
        IN_USE: '该记录已有关联数据，不能删除，请关闭或停用',
        INACTIVE_MEMBER: '成员不可用',
        NOT_FOUND: '记录不存在',
        INVALID_INPUT: '输入无效',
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
        EDIT_COURSE: '编辑课程',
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
      let event = 'ALL',
        from = '',
        through = '';
      const section = options.section || 'offerings';
      const offering = options.offering || null;
      const rosterDialog = options.rosterDialog;
      const candidate = options.candidate === true;
      let catalogCleanup = () => {},
        admission = '', studentType = '', center = '', major = '', branch = '', college = '',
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
          const child = window.zhibanRelationships.mount(tenant, body, status, { offering: id, openDialog, dialog });
          const dispose = () => { child(); if (!closed && searched) void load(); };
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
          const submit = (command, after) => mutate(command, () => {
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
          const data = await response.json();
          if (!response.ok)
            throw Object.assign(new Error(codes[data.error?.code] || '服务暂不可用'), {
              definitive: response.status >= 400 && response.status < 500,
            });
          return data;
        } finally {
          clearTimeout(timer);
          controllers.delete(controller);
        }
      }
      function disable(value) {
        busy = value;
        if (value) {
          const controls = [root, ...Array.from(dialogs, (dialog) => dialog.querySelector('.admin-operation-body'))];
          for (const container of controls) container.querySelectorAll('button,input,select').forEach((n) => {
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
        pending = { commands: commands.map(value => ({value, key: crypto.randomUUID()})), after, completed: 0 };
        await sendPending();
      }
      async function sendPending() {
        if (!pending || busy || closed) return;
        disable(true);
        message.replaceChildren(el('span', '正在提交…'));
        try {
          while (pending.commands.length) {
            const {value, key} = pending.commands[0];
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
            message.textContent = (completed ? '已处理 ' + completed + ' 人。' : '') + error.message + '。请核对名单。';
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
      function filters(parent, kind, reload) {
        const form = el('form', undefined, 'management-filters');
        const label = {
          offerings: '教学班',
          enrollments: '学生',
          courses: '课程',
          terms: '学期',
          classes: '行政班',
          history: '操作历史',
        }[kind];
        const searchLabel = el('label', kind === 'classes' ? '班级编码／班级名称' : '搜索' + label),
          input = el('input');
        input.value = q;
        input.maxLength = 120;
        input.placeholder =
          kind === 'history'
            ? '操作人／涉及成员姓名或完整 ID、对象名称／编号／完整 ID、记录 ID'
            : kind === 'enrollments'
              ? '姓名或完整成员 ID'
              : '名称、编号或完整 ID';
        searchLabel.append(input);
        form.append(searchLabel);
        if (kind === 'classes') {
          form.classList.add('class-query');
          const field = (title, value, max) => {
            const wrapper = el('label', title), control = el('input');
            control.value = value; control.maxLength = max; wrapper.append(control); form.append(wrapper);
            return control;
          };
          input.placeholder = '';
          const termLabel = el('label', '入学年度学期'), term = el('select');
          term.append(new Option('请选择', ''));
          termLabel.append(term); form.append(termLabel);
          for (let year = new Date().getFullYear() + 1; year >= 2000; year--)
            for (const season of ['春季','秋季']) term.append(new Option(year + season));
          term.value = admission;
          const majorInput = field('专业名称', major, 120); majorInput.placeholder = '专业名称或代码';
          const buttons = el('div',undefined,'class-filter-actions');
          const submit = el('button', '查询'); submit.type = 'submit';
          buttons.append(submit, button('重置', () => {
            q = admission = center = major = branch = college = ''; searched = false; reset(); void reload();
          }));
          form.append(buttons);
          const branchInput = field('所属分部', branch, 120); branchInput.placeholder = '分校代码';
          const collegeInput = field('所属学院', college, 120); collegeInput.placeholder = '学院名称';
          const site = field('所属学习中心', center, 120); site.placeholder = '中心名称或教学点代码';

          form.onsubmit = (event) => {
            event.preventDefault(); if (busy || pending || closed) return;
            q = input.value.trim(); admission = term.value.trim(); center = site.value.trim();
            major = majorInput.value.trim(); branch = branchInput.value.trim(); college = collegeInput.value.trim();
            searched = true; reset(); void reload();
          };
          parent.append(form); return;
        }
        const stateLabel = el('label', kind === 'history' ? '操作类型' : '状态'),
          select = el('select');
        select.setAttribute('aria-label', kind === 'history' ? '操作类型' : '状态');
        for (const [v, text] of kind === 'history'
          ? [['ALL', '全部操作'], ...Object.entries(auditLabels)]
          : kind === 'offerings'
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
        select.value = kind === 'history' ? event : state;
        stateLabel.append(select);
        form.append(stateLabel);
        const dates = [];
        if (kind === 'history')
          for (const [label, value] of [
            ['开始日期（UTC）', from],
            ['结束日期（UTC）', through],
          ]) {
            const l = el('label', label),
              input = el('input');
            input.type = 'date';
            input.value = value;
            l.append(input);
            form.append(l);
            dates.push(input);
          }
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
        form.append(submit);
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          if (busy || pending || closed) return;
          q = input.value.trim();
          if (kind === 'history') {
            event = select.value;
            from = dates[0].value;
            through = dates[1].value;
            state = 'ALL';
          } else state = select.value;
          limit = size.value;
          if (kind !== 'history' && kind !== 'enrollments') searched = true;
          reset();
          void reload();
        });
        parent.append(form);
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
          key: JSON.stringify([section, offering, q, state, limit, event, from, through, admission, center, major, branch, college, studentType]),
          page: page + 1, knownPages: cursors.length, hasNext: !!data.nextCursor, size: limit,
          move: (target) => {
            if (busy || pending || closed) return false;
            if (!cursors[target - 1] && target > 1) cursors[target - 1] = data.nextCursor;
            page = target - 1;
            return reload();
          },
          resize: (value) => { if (busy || pending || closed) return; limit = value; reset(); return reload(); },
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
        disable(true);
        try {
          const kind = offering ? 'enrollments' : section;
          const data =
            !offering && kind !== 'history' && !searched
              ? (kind === 'classes' ? {rows: [], nextCursor: null} : null)
              : await request(kind, {
                  q,
                  state,
                  limit,
                  cursor: cursors[page],
                  ...(kind === 'classes' ? {admission, center, major, branch, college} : {}),
                  ...(offering ? { offering } : {}),
                  ...(rosterDialog ? { admission, studentType, major } : {}),
                  ...(kind === 'history'
                    ? { event, ...(from ? { from } : {}), ...(through ? { through } : {}) }
                    : {}),
                });
          if (epoch !== generation || closed) return;
          clean();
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
          if (catalog && kind !== 'classes') {
            const toolbar = el('div', undefined, 'admin-catalog-title');
            const title = window.zhibanAdminShell?.labels[kind];
            toolbar.append(el(options.route ? 'h1' : 'h2', `${title}管理`));
            if (kind === 'offerings')
              retain(window.zhibanCatalog.createOffering(toolbar, catalogActions));
            else
              retain(window.zhibanCatalog.createMaster(toolbar, kind, catalogActions));
            root.append(toolbar);
          }
          if (kind === 'history')
            root.append(
              el(
                'p',
                '仅显示本空间已完成的教务操作；操作人姓名使用当前目录名称，时间按 UTC 显示。',
                'muted',
              ),
            );
          if (rosterDialog) {
            renderStudentRoster(data);
            disable(false);
            return;
          }
          if (data?.offering) renderDetail(data.offering);
          const results = catalog ? el('section', undefined, 'admin-catalog-results') : root;
          if (kind === 'classes') results.classList.add('class-register');
          if (catalog) root.append(results);
          filters(results, kind, load);
          let classActions;
          if (kind === 'classes') {
            const bar = el('div',undefined,'class-action-bar');
            const command = (label,handler) => {
              const control = button(label,handler); control.disabled = true; bar.append(control); return control;
            };
            const selected = new Set();
            const chosen = () => [...selected][0];
            const manage = command('安排班主任',()=>manageClass(chosen().id));
            const remove = command('移除班主任',()=> {
              const row = chosen();
              catalogDialog('移除班主任',(body,submit,cancel)=>body.append(el('p','确认移除“'+row.name+'”的班主任？'),
                button('确认移除',()=>submit({type:'CLASS_HEAD_TEACHER',id:row.id,revision:row.revision,membershipId:null})),button('取消',cancel)));
            });
            const unavailable = label => {
              const control = el('button',label); control.type='button';control.disabled=true;
              control.title='当前版本尚未提供此功能'; bar.append(control);
            };
            for (const label of ['导出在籍正常学生名单','导出成绩不及格/为空学生','导出班级成绩册','导出班级成绩册(新)']) unavailable(label);
            const download = el('button','导出班级信息'); download.type='button';download.disabled=true;bar.append(download);
            unavailable('导入班主任安排');
            const create = el('div');
            retain(window.zhibanCatalog.createMaster(create,kind,catalogActions));
            const createButton = create.querySelector('button');createButton.textContent='新建班级';bar.append(createButton);
            const del = command('删除',()=>deleteRecord('DELETE_CLASS',chosen(),'行政班'));
            results.append(bar, el('p', '安排班主任时可查询当前教学空间的教师。', 'class-assignment-note'));
            classActions = {selected,manage,remove,download,del};
          }
          if (!data) {
            results.append(el('p', kind === 'classes' ? '点击查询后显示行政班。' : '点击搜索后显示结果。', 'admin-catalog-empty'));
            disable(false);
            return;
          }
          const list = el('div', undefined, 'management-list');
          results.append(list);
          if (!data.rows.length && kind !== 'classes')
            list.append(
              el('p', page ? '本页已无记录，可返回上一页或重新搜索。' : '暂无匹配记录。', catalog ? 'admin-catalog-empty' : undefined),
            );
          if (kind === 'classes') {
            list.classList.add('offering-table-scroll');
            const table = el('table', undefined, 'offering-management-table class-management-table');
            table.setAttribute('aria-label','行政班列表');
            const {selected,manage,remove,download,del} = classActions;
            const columns = ['序号', '入学年度', '学期', '班级编码', '班级名称', '班主任', '班级人数',
              '学生类别', '所属学院', '所属学习中心', '专业代码', '专业名称'];
            const extraColumns = ['学生类别代码', '专业层次代码', '专业层次', '分校代码', '教学点代码', '培养方案号'];
            columns.push(...extraColumns);
            const values = (row, i) => {
              const archive = row.archive || {};
              const terms = (row.admission_terms || '').split('、').map(term => /^(\d{4})(春季|秋季)$/.exec(term));
              const part = index => [...new Set(terms.filter(Boolean).map(term => term[index]))].join('、') || '—';
              const headTeacher = row.head_teacher_id
                ? row.head_teacher_name || '未登记姓名'
                : row.archived_head_teacher_name || '未安排';
              const classSize = row.member_count || archive.declaredCount || 0;
              return [page * Number(limit) + i + 1, archive.year || part(1), archive.season || part(2), row.code, row.name,
                headTeacher, classSize,
                archive.studentType || '—', archive.college || '—', archive.centerName || row.centers || '—',
                archive.majorCode || '—', archive.major || '—', archive.studentTypeCode || '—',
                archive.levelCode || '—', archive.level || '—', archive.branchCode || '—', archive.center || row.centers || '—',
                archive.planCode || '—'];
            };
            download.onclick = () => {
              const records = [columns,...data.rows.flatMap((r,i) => selected.has(r) ? [values(r,i)] : [])];
              const cell = (v) => '"' + String(v).replace(/^[=+@\-\t\r]/,m => "'" + m).replaceAll('"','""') + '"';
              const url = URL.createObjectURL(new Blob(['\uFEFF'+records.map(r=>r.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
              const link = el('a'); link.href=url; link.download='行政班信息.csv'; link.click();
              setTimeout(()=>URL.revokeObjectURL(url),1000);
            };
            const header = table.createTHead().insertRow();
            const all = el('input'); all.type='checkbox'; all.setAttribute('aria-label','选择本页全部行政班');
            for (const title of ['',...columns,'操作']) {
              const th = el('th',title); th.scope='col'; if (!title) th.append(all); header.append(th);
            }
            const boxes = [];
            const update = () => {
              manage.disabled=del.disabled=selected.size!==1; remove.disabled=manage.disabled || ![...selected][0]?.head_teacher_id; download.disabled=!selected.size;
              all.disabled=!data.rows.length; all.checked=!!data.rows.length && selected.size===data.rows.length; all.indeterminate=selected.size>0 && !all.checked;
            };
            all.onchange=()=>{const value=all.checked; for(const box of boxes){box.checked=value; box.onchange();}};
            const body = table.createTBody();
            for (const [i,row] of data.rows.entries()) {
              const tr = body.insertRow();
              const box=el('input');box.type='checkbox';box.setAttribute('aria-label','选择'+row.name);
              box.onchange=()=>{if(box.checked) selected.add(row);else selected.delete(row);update();};
              boxes.push(box);tr.insertCell().append(box);
              for (const value of values(row,i)) tr.insertCell().textContent=String(value);
              const source = el('div');
              retain(window.zhibanCatalog.master(source,kind,row,catalogActions));
              const actions = el('div',undefined,'class-row-actions');
              const edit = [...source.querySelectorAll('button')].find(control => control.textContent === '修改行政班');
              edit.textContent = '修改';
              actions.append(edit,button('安排班主任',()=>manageClass(row.id)));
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
              footer.append(el('span', '每页 ' + limit + ' 条记录，本页 ' + data.rows.length + ' 条'));
              pagination(footer, data, load);
              results.append(footer);
            }
            disable(false); update(); return;
          }
          let offeringBody;
          if (kind === 'offerings' && data.rows.length) {
            list.classList.add('offering-table-scroll');
            const table = el('table', undefined, 'offering-management-table');
            table.setAttribute('aria-label', '教学班列表');
            const header = table.createTHead().insertRow();
            for (const title of ['序号', '教学班号', '教学班名称', '辅导老师', '人数', '分班时间', '操作']) {
              const th = el('th', title);
              th.scope = 'col';
              header.append(th);
            }
            offeringBody = table.createTBody();
            list.append(table);
          }
          for (const [index, row] of data.rows.entries()) {
            if (offeringBody) {
              const tr = offeringBody.insertRow();
              // CREATE_OFFERING generates a UUIDv7 when it inserts the class.
              const created = row.id[14] === '7'
                ? new Date(parseInt(row.id.slice(0, 13).replace('-', ''), 16))
                : null;
              for (const value of [page * Number(limit) + index + 1, row.code, row.name,
                row.teacher_names || '—', row.enrolled_count,
                created ? created.toLocaleString('zh-CN', { hour12: false }) : '—']) {
                tr.insertCell().textContent = String(value);
              }
              const actions = el('div', undefined, 'offering-row-actions');
              tr.insertCell().append(actions);
              actions.append(button('删除', () => deleteRecord('DELETE_OFFERING', row, '教学班')),
                button('维护学生', () => manageRoster(row.id)), button('安排教师', () => manageTeachers(row.id)));
              offeringActions(actions, row, true);
              continue;
            }
            const card = el('article', undefined, 'management-card');
            list.append(card);
            if (kind === 'history') {
              const date = new Date(Number(row.occurred_at));
              card.append(
                el('h2', auditLabels[row.event_type] || '教务操作'),
                el(
                  'p',
                  Number.isFinite(date.getTime())
                    ? date.toISOString().replace('T', ' ').replace('.000Z', ' UTC')
                    : '时间不可用',
                ),
                el('p', '操作人：' + (row.actor_name || '未填写姓名')),
                el('small', row.actor_id),
              );
              if (row.member_id)
                card.append(
                  el('p', '涉及成员：' + (row.member_name || '未记录姓名')),
                  el('small', row.member_id),
                );
              if (row.object_name) card.append(el('p', '对象名称：' + row.object_name));
              if (row.object_code) card.append(el('p', '对象编号：' + row.object_code));
              if (row.target_id) card.append(el('small', '对象 ID：' + row.target_id));
              card.append(el('small', '记录 ID：' + row.id), el('p', '已完成', 'muted'));
            } else if (!offering && kind !== 'offerings') {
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
            message.textContent = `${error.message}。已完成的操作仍保留。`;
            if (section === 'history' && !offering) {
              root
                .querySelectorAll('.management-list,.management-pagination,.history-retry')
                .forEach((n) => n.remove());
              const retry = button('重试操作历史', load);
              retry.classList.add('history-retry');
              root.append(retry);
            } else if (!root.childElementCount) root.append(button('重试加载', load));
          }
        }
      }
      function offeringActions(card, o, compact = false) {
        if (!compact) card.append(button('删除教学班', () => deleteRecord('DELETE_OFFERING', o, '教学班')));
        const update = (name, capacity, status) =>
          mutate(
            { type: 'UPDATE_OFFERING', id: o.id, revision: o.revision, name, capacity, status },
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
                } else input.maxLength = 120;
                l.append(input);
                form.append(l);
                values[key] = input;
              }
              const state = el('select');
              for (const [value, label] of [['OPEN', '开放'], ['CLOSED', '关闭']])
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
                void update(values.name.value.trim(), Number(values.capacity.value), state.value);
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
        form.append(submit, button('重置', () => {
          q = studentType = admission = major = '';
          reset();
          void load();
        }), expand, extra);
        form.onsubmit = event => {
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
        const remove = rows => catalogDialog(rows.length > 1 ? '批量移除学生' : '移除学生', (body, send, cancel) => {
          body.append(el('p', '确认从当前教学班移除 ' + rows.length + ' 名学生？'),
            button('取消', cancel), button('确认移除', () => send(rows.map(row =>
              ({type: 'WITHDRAW', id: row.id, revision: row.revision})))));
        });
        const move = button('转班', () => transfer(transferPanel, [...selected.values()]));
        const removeMany = button('批量移除学生', () => remove([...selected.values()]));
        if (!candidate) {
          toolbar.append(button('添加学生', () => {
            openDialog('待分班学生列表', (body, status, frame) => {
              const dispose = window.zhibanManagement.mount(tenant, body, status, {
                offering, embedded: true, rosterDialog: frame, candidate: true,
              });
              const cleanup = () => {
                dispose();
                if (closed || !rosterDialog.open) return;
                void load();
              };
              cleanup.canClose = dispose.canClose;
              return cleanup;
            });
          }), move, removeMany, el('span', '当前教学班：' + data.offering.name));
          root.append(toolbar, transferPanel);
        }
        const list = el('div', undefined, 'teacher-dialog-list student-roster-list');
        const table = el('table', undefined, 'teacher-assignment-table');
        const header = table.createTHead().insertRow();
        const all = el('input');
        all.type = 'checkbox';
        all.setAttribute('aria-label', '选择本页学生');
        const headings = ['', ...(candidate ? [] : ['序号']), '学号', '姓名',
          '入学年度学期', '学生类别', '专业', '专业层次', '班级', ...(candidate ? [] : ['操作'])];
        for (const title of headings) {
          const th = el('th', title);
          th.scope = 'col';
          if (!title) th.append(all);
          header.append(th);
        }
        const body = table.createTBody();
        const boxes = [];
        const confirm = button('确定', () => mutate([...selected.values()].map(row => ({
          type: 'ENROLL', offeringId: offering, membershipId: row.membership_id, revision: row.revision ?? null,
        })), () => rosterDialog.close()));
        const sync = () => {
          all.disabled = boxes.length === 0;
          all.checked = boxes.length > 0 && selected.size === boxes.length;
          all.indeterminate = selected.size > 0 && !all.checked;
          confirm.disabled = move.disabled = removeMany.disabled = selected.size === 0;
        };
        all.onchange = () => {
          const checked = all.checked;
          boxes.forEach(box => { box.checked = checked; box.onchange(); });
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
          const values = [...(candidate ? [] : [page * Number(limit) + index + 1]),
            row.student_no, row.name, row.admission, row.student_type, row.major, row.level, row.class_name];
          for (const value of values) tr.insertCell().textContent = value || '—';
          if (!candidate)
            tr.insertCell().append(button('移除', () => remove([row])),
              button('转班', () => transfer(transferPanel, [row])));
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
        footer.append(button('关闭', () => { if (!busy && !pending) rosterDialog.close(); }));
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
                        offering: target.id, member: row.membership_id, state: 'ALL', limit: '10',
                      });
                      commands.push({
                        type: 'TRANSFER', id: row.id, revision: row.revision,
                        targetOfferingId: target.id, targetRevision: enrolled.rows[0]?.revision ?? null,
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
        rosterDialog.classList.add('teacher-roster-dialog', 'student-roster-dialog',
          candidate ? 'student-roster-picker' : 'student-roster-current');
        rosterDialog.querySelector('.admin-operation-header button').textContent = '×';
      }
      void load();
      close.canClose = () => !busy && pending === null;
      return close;
    },
  };
})();

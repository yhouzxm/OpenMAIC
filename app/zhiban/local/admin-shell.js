/* One cursor-aware pagination presentation; each list retains its authorized data loader. */
(() => {
  const node = (tag, text, cls) => {
    const item = document.createElement(tag);
    if (text !== undefined) item.textContent = text;
    if (cls) item.className = cls;
    return item;
  };
  function create() {
    let current,
      last = null,
      key,
      running = false,
      generation = 0,
      waiters = [];
    const cancel = () => {
      generation++;
      running = false;
    };
    const announce = (text) => {
      const status = current?.nav.querySelector('.pagination-status');
      if (status) status.textContent = text;
    };
    const jump = async (target, toEnd = false) => {
      if (!toEnd && (!Number.isSafeInteger(target) || target < 1 || (last && target > last))) {
        announce(last ? `请输入 1 至 ${last} 的页码。` : '请输入有效页码。');
        return;
      }
      cancel();
      const version = generation;
      running = true;
      let failed = false;
      try {
        while (
          current &&
          (toEnd ? current.hasNext : current.page !== target) &&
          version === generation
        ) {
          const c = current;
          if (target > c.page && !c.hasNext) {
            announce('已到最后一页。');
            break;
          }
          // Known cursors can jump directly; undiscovered cursors are read only on this request.
          const next = !toEnd && target <= c.knownPages ? target : c.page + 1;
          announce(toEnd ? '正在读取最后一页…' : `正在前往第 ${target} 页…`);
          let finish;
          const rendered = new Promise((resolve) => {
            finish = resolve;
            waiters.push(resolve);
          });
          let timer;
          try {
            const moved = c.move(next);
            const completed = await Promise.race([
              Promise.resolve(moved).then((result) => (result === false ? false : rendered)),
              new Promise((_, reject) => {
                timer = setTimeout(
                  () => reject(Error('分页未完成，请检查未保存内容或重试。')),
                  15000,
                );
              }),
            ]);
            if (completed === false) {
              if (version === generation) announce('');
              break;
            }
          } finally {
            clearTimeout(timer);
            waiters = waiters.filter((item) => item !== finish);
          }
          if (current === c || !current.nav.isConnected) break;
        }
      } catch (error) {
        failed = true;
        if (version === generation) announce(error.message || '分页读取失败，请重试。');
      } finally {
        if (version === generation) {
          running = false;
          if (!failed && (current?.page === target || (toEnd && !current?.hasNext))) announce('');
        }
      }
    };
    function render(nav, options) {
      if (key !== options.key) {
        cancel();
        key = options.key;
        last = null;
      }
      if (options.totalPages) last = options.totalPages;
      else if (!options.hasNext) last = options.page;
      else if (last && options.page >= last) last = null;
      current = { ...options, nav, knownPages: options.knownPages || options.page };
      waiters.splice(0).forEach((resolve) => resolve());
      nav.classList.add('reference-pagination');
      nav.replaceChildren();
      const label = nav.getAttribute('aria-label') || '列表分页';
      const action = (text, fn, cls = '') => {
        const button = node('button', text, cls);
        button.type = 'button';
        button.onclick = fn;
        return button;
      };
      const compact = options.compactCount !== undefined && options.page === 1 && !options.hasNext;
      if (compact) nav.append(node('span', '本页 ' + options.compactCount + ' 人'));
      else {
        if (options.page > 1)
          nav.append(action('< 上一页', () => void jump(options.page - 1), 'pagination-link'));
        const end =
          last ||
          Math.max(options.knownPages || options.page, options.page + (options.hasNext ? 1 : 0));
        const pages = new Set([1]);
        if (!last) pages.add(end);
        for (
          let page = Math.max(1, options.page - 1);
          page <= Math.min(end, options.page + 1);
          page++
        )
          pages.add(page);
        let previous = 0;
        for (const page of [...pages].sort((a, b) => a - b)) {
          if (last && page === last) continue;
          if (page - previous > 1) nav.append(node('span', '…', 'pagination-gap'));
          const item = action(String(page), () => void jump(page), 'pagination-page');
          item.setAttribute('aria-label', `第 ${page} 页`);
          if (page === options.page) item.setAttribute('aria-current', 'page');
          nav.append(item);
          previous = page;
        }
        if (!last && options.hasNext) {
          const gap = node('span', '…', 'pagination-gap');
          gap.title = '后续页按实际读取结果显示';
          nav.append(gap);
        }
        const next = action('下一页 >', () => void jump(options.page + 1), 'pagination-link');
        next.disabled = !options.hasNext;
        next.setAttribute('aria-disabled', String(!options.hasNext));
        if (last) {
          if (last - previous > 1) nav.append(node('span', '…', 'pagination-gap'));
          const finalPage = action(
            String(last),
            () => void jump(last),
            'pagination-page pagination-last',
          );
          finalPage.setAttribute('aria-label', `最后一页，第 ${last} 页`);
          if (last === options.page) finalPage.setAttribute('aria-current', 'page');
          nav.append(finalPage);
        }
        nav.append(next);
      }
      if (options.size && options.resize) {
        const size = node('select');
        size.setAttribute('aria-label', label + '每页条数');
        for (const value of options.sizes || ['10', '20', '50']) {
          const item = node('option', String(value));
          item.value = String(value);
          size.append(item);
        }
        size.value = String(options.size);
        size.onchange = () => {
          cancel();
          void options.resize(size.value);
        };
        nav.append(size, node('span', '项/页'));
      }
      if (compact) return;
      const caption = node('label', '页码:');
      const input = node('input');
      input.type = 'number';
      input.min = '1';
      input.step = '1';
      input.value = String(options.page);
      if (last) input.max = String(last);
      input.setAttribute('aria-label', label + '跳转页码');
      const go = () => void jump(Number(input.value));
      input.onkeydown = (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          go();
        }
      };
      caption.append(input);
      const jumpGroup = node('span', '', 'pagination-jump');
      jumpGroup.append(caption, action('跳转', go, 'pagination-go'));
      nav.append(jumpGroup);
      const status = node('span', '', 'pagination-status');
      status.setAttribute('role', 'status');
      nav.append(status);
      if (running) announce('正在翻页…');
    }
    return { render, cancel };
  }
  window.zhibanPagination = { create };
})();

/* Browser bootstrap shared by the portal and native teaching pages. */
(() => {
  const random = globalThis.crypto;
  // The LAN HTTP origin has getRandomValues, but browsers restrict randomUUID to secure origins.
  if (
    !random ||
    typeof random.randomUUID === 'function' ||
    typeof random.getRandomValues !== 'function'
  )
    return;
  Object.defineProperty(random, 'randomUUID', {
    configurable: true,
    writable: true,
    value() {
      const bytes = random.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
      return [
        hex.slice(0, 8),
        hex.slice(8, 12),
        hex.slice(12, 16),
        hex.slice(16, 20),
        hex.slice(20),
      ].join('-');
    },
  });
})();

/* Shared administrator presentation. Server mode is checked before standalone views mount. */
(() => {
  // Independent page widgets authenticate the same session. Serialize only their
  // reads; every request still reaches server authorization, with no cached result.
  let readTail = Promise.resolve();
  function read(input, options = {}) {
    if (options.method && options.method !== 'GET') return fetch(input, options);
    const response = readTail.then(() => fetch(input, options));
    readTail = response.then(
      () => undefined,
      () => undefined,
    );
    return response;
  }
  // Inline vector icons respect the existing CSP; no remote fonts or data URL images.
  const vectorPaths = {
    panel: ['M3 4h18v16H3ZM9 4v16'],
    exit: ['M10 4H4v16h6M10 12h11m-4-4 4 4-4 4'],
    calendar: ['M4 5h16v16H4ZM8 3v4m8-4v4M4 10h16'],
    settings: [
      'M3 6h4m4 0h10M3 18h10m4 0h4M9 4a2 2 0 1 0 0 4 2 2 0 1 0 0-4Zm6 12a2 2 0 1 0 0 4 2 2 0 1 0 0-4Z',
    ],
    award: ['M12 2a7 7 0 1 0 0 14 7 7 0 1 0 0-14ZM8 15l-1 7 5-3 5 3-1-7'],
    spark: ['M10 4q0 9 9 9-9 0-9 9 0-9-9-9 9 0 9-9ZM19 2v6m-3-3h6'],
    alert: ['M12 3 2 21h20ZM12 10v4m0 3v.3'],
    support: ['M4 15v-4a8 8 0 0 1 16 0v6q0 4-7 4M4 11h3v6H4ZM20 11h-3v6h3Z'],
    upload: ['M12 16V3M6 9l6-6 6 6M4 15v6h16v-6'],
    chat: ['M3 4h18v14H9l-6 4ZM7 9h10M7 13h6'],
    cap: ['m2 9 10-5 10 5-10 5Z', 'M6 11v5c3 3 9 3 12 0v-5m4-2v7'],
    search: ['M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm5 11.5L21 21'],
    account: ['M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm-7 16a7 7 0 0 1 14 0'],
    arrow: ['M4 12h15m-6-6 6 6-6 6'],
    folder: ['M3 7V4h7l2 3h9v13H3Z'],
    document: ['M5 3h9l5 5v13H5Z', 'M14 3v6h5M8 12h8m-8 4h8'],
    bot: ['M5 8h14v12H5ZM12 3v5M2 12v5m20-5v5M9 12v3m6-3v3'],
    brand: [
      'M18 2a16 16 0 1 0 0 32 16 16 0 0 0 0-32',
      'm7 15 11-5 11 5-11 5-11-5',
      'M12 18v7c4 3 8 3 12 0v-7m5-3v9',
    ],
    user: ['M24 8a8 8 0 1 0 0 16 8 8 0 0 0 0-16', 'M10 40c0-17 28-17 28 0'],
    book: ['M12 5C8 2 4 3 2 4v15c4-2 7-1 10 1 3-2 6-3 10-1V4c-2-1-6-2-10 1Z', 'M12 5v15'],
    chart: ['M4 3v17h17', 'M8 15V9m5 6V5m5 10v-4'],
    grid: ['M3 3h7v7H3Zm11 0h7v7h-7ZM3 14h7v7H3Zm11 0h7v7h-7Z'],
  };
  function vector(kind, cls) {
    const ns = 'http://www.w3.org/2000/svg',
      svg = document.createElementNS(ns, 'svg');
    svg.setAttribute(
      'viewBox',
      kind === 'brand' ? '0 0 36 36' : kind === 'user' ? '0 0 48 48' : '0 0 24 24',
    );
    svg.setAttribute('class', cls);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', kind === 'user' ? '3' : '1.7');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    for (const d of vectorPaths[kind]) {
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('d', d);
      svg.append(p);
    }
    return svg;
  }
  // A workspace render already read every authorized space. Share that snapshot
  // only with its own toolbar. Navigation and every command still reauthorize.
  const toolbarSpaces = new WeakMap();
  window.zhibanMemberPresentation = {
    read,
    spaceName,
    icon: vector,
    bindSpaces(toolbar, spaces) {
      toolbarSpaces.set(toolbar, spaces);
    },
  };
  async function accountMenu(account, tenant) {
    if (account.dataset.spaceMenu || account.closest('.header-account-menu')) return;
    account.dataset.spaceMenu = 'loading';
    try {
      const current = toolbarSpaces.get(
        account.closest('.topbar')?.querySelector('.topbar-actions'),
      );
      const spaces = current || [];
      let after = null;
      if (!current)
        do {
          const response = await read(
            '/api/zhiban/identity/spaces?limit=50' +
              (after ? '&afterMembershipId=' + encodeURIComponent(after) : ''),
            {
              headers: { 'x-zhiban-request': 'identity-v1' },
              credentials: 'same-origin',
              cache: 'no-store',
              signal: AbortSignal.timeout(10000),
            },
          );
          if (!response.ok) throw Error('spaces');
          const page = await response.json();
          spaces.push(...page.spaces);
          after = page.nextCursor;
          if (spaces.length > 1000) throw Error('spaces');
        } while (after);
      if (!account.isConnected) return;
      const menu = el('details', undefined, 'header-account-menu');
      const summary = el('summary', account.textContent, 'header-account');
      summary.setAttribute('aria-label', '个人资料与教学空间');
      const options = el('div', undefined, 'header-account-options');
      const profile = el('a', '个人资料');
      profile.href = `/zhiban/profile?tenant=${encodeURIComponent(tenant)}`;
      options.append(profile);
      if (spaces.length > 1) {
        options.append(el('p', '切换教学空间'));
        for (const space of spaces) {
          const link = el('a', space.displayName);
          link.href = `/zhiban?space=${encodeURIComponent(space.tenantId)}`;
          if (space.tenantId === tenant) link.setAttribute('aria-current', 'page');
          options.append(link);
        }
      }
      options.addEventListener('click', (event) => {
        if (event.target.closest('a')) menu.open = false;
      });
      menu.append(summary, options);
      account.replaceWith(menu);
    } catch {
      delete account.dataset.spaceMenu;
    }
  }
  let csrfReading = null;
  window.zhibanAdminForms = {
    csrfToken() {
      if (!csrfReading)
        csrfReading = (async () => {
          let response;
          // Only this read is retried. A command is never replayed here.
          for (let attempt = 0; attempt < 3; attempt++) {
            response = await window.zhibanMemberPresentation.read('/api/zhiban/identity/csrf', {
              headers: { 'x-zhiban-request': 'identity-v1' },
              credentials: 'same-origin',
              cache: 'no-store',
              signal: AbortSignal.timeout(5000),
            });
            if (response.status !== 503 || attempt === 2) break;
            await new Promise((resolve) => setTimeout(resolve, 80 * (attempt + 1)));
          }
          if (!response.ok)
            throw Error(
              response.status === 401
                ? '登录已失效，请重新登录。'
                : response.status === 403
                  ? '无法取得安全校验信息，请确认当前权限。'
                  : response.status === 429
                    ? '操作较频繁，请稍后重试。'
                    : '安全校验服务暂不可用，请稍后重试。尚未提交本次操作。',
            );
          const value = await response.json();
          if (typeof value.csrfToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value.csrfToken))
            throw Error('安全校验信息无效，请刷新后重试。尚未提交本次操作。');
          return value.csrfToken;
        })().finally(() => {
          csrfReading = null;
        });
      return csrfReading;
    },
    message(error) {
      if (error?.name === 'AbortError')
        return '请求超时或连接已中断。若已提交保存，请先核对结果，再决定是否重试。';
      if (
        /failed to fetch|fetch failed|networkerror|network request failed|load failed/i.test(
          error?.message || '',
        )
      )
        return '无法连接服务，请检查网络。若已提交保存，请先核对结果，避免重复操作。';
      return error?.message || '操作未完成，请稍后核对结果。';
    },
  };
  // Local presentation checks supplement, and never replace, server validation.
  let validationId = 0;
  function fieldName(control) {
    const label = control.labels?.[0]?.cloneNode(true);
    label
      ?.querySelectorAll('input, select, textarea, .admin-field-error')
      .forEach((node) => node.remove());
    return (
      control.getAttribute('aria-label') ||
      label?.textContent.trim().replace(/^[*＊\s]+/, '') ||
      '此项'
    );
  }
  function fieldIssue(control) {
    const name = fieldName(control),
      value = control.value,
      validity = control.validity;
    if (
      control.required &&
      (validity.valueMissing || value === '' || (control.type !== 'password' && !value.trim()))
    )
      return `请${control.type === 'checkbox' ? '勾选' : control.tagName === 'SELECT' || ['radio', 'file'].includes(control.type) ? '选择' : '填写'}${name}。`;
    if (validity.badInput) return `${name}请输入有效数字。`;
    if (validity.typeMismatch)
      return control.type === 'email'
        ? `${name}格式不正确，例如 name@example.com。`
        : `${name}格式不正确。`;
    if (value && control.minLength > 0 && value.length < control.minLength)
      return `${name}至少需要 ${control.minLength} 个字符。`;
    if (control.maxLength >= 0 && value.length > control.maxLength)
      return `${name}最多允许 ${control.maxLength} 个字符。`;
    if (validity.patternMismatch)
      return control.dataset.validationMessage || `${name}格式不正确。${control.title || ''}`;
    if (validity.rangeUnderflow) return `${name}不能小于 ${control.min}。`;
    if (validity.rangeOverflow) return `${name}不能大于 ${control.max}。`;
    if (validity.stepMismatch)
      return `${name}请填写符合步长要求的数字${control.step === '1' || !control.step ? '（整数）' : ''}。`;
    if (validity.customError) return control.validationMessage;
    if (!validity.valid) return `${name}格式不正确，请检查后重试。`;
    return '';
  }
  function validateAdminForm(form, focus = false) {
    const controls = [...form.elements].filter((control) =>
      control.matches('input,select,textarea'),
    );
    const problems = new Map(
      controls.map((control) => [control, control.willValidate ? fieldIssue(control) : '']),
    );
    const start = controls.find(
      (control) =>
        control.willValidate && control.type === 'date' && fieldName(control) === '开始日期',
    );
    const end = controls.find(
      (control) =>
        control.willValidate && control.type === 'date' && fieldName(control) === '结束日期',
    );
    if (start?.value && end?.value && end.value < start.value)
      problems.set(end, '结束日期不能早于开始日期。');
    let first,
      count = 0;
    for (const control of controls) {
      const issue = problems.get(control);
      let error = control.parentElement?.querySelector(
        `.admin-field-error[data-field="${control.dataset.adminErrorId}"]`,
      );
      if (issue) {
        if (!control.dataset.adminErrorId)
          control.dataset.adminErrorId = `admin-field-error-${++validationId}`;
        if (!error) {
          error = document.createElement('span');
          error.className = 'admin-field-error';
          error.id = error.dataset.field = control.dataset.adminErrorId;
          control.after(error);
        }
        error.textContent = issue;
        // An error nested in a wrapping label must not rename the input.
        if (!control.hasAttribute('aria-label') && !control.hasAttribute('aria-labelledby')) {
          control.setAttribute('aria-label', fieldName(control));
          control.dataset.adminGeneratedLabel = 'true';
        }
        control.setAttribute('aria-invalid', 'true');
        const descriptions = new Set(
          (control.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean),
        );
        descriptions.add(error.id);
        control.setAttribute('aria-describedby', [...descriptions].join(' '));
        first ||= control;
        count++;
      } else if (control.dataset.adminErrorId) {
        control.removeAttribute('aria-invalid');
        const descriptions = (control.getAttribute('aria-describedby') || '')
          .split(/\s+/)
          .filter((id) => id && id !== control.dataset.adminErrorId);
        if (descriptions.length) control.setAttribute('aria-describedby', descriptions.join(' '));
        else control.removeAttribute('aria-describedby');
        error?.remove();
        if (control.dataset.adminGeneratedLabel) {
          control.removeAttribute('aria-label');
          delete control.dataset.adminGeneratedLabel;
        }
      }
    }
    let summary = form.querySelector(':scope > .admin-validation-summary');
    if (count && !summary) {
      summary = document.createElement('div');
      summary.className = 'admin-validation-summary';
      summary.tabIndex = -1;
      summary.setAttribute('role', 'alert');
      form.prepend(summary);
    }
    if (summary) {
      summary.hidden = !count;
      summary.replaceChildren();
      if (count) {
        summary.append(document.createTextNode(`有 ${count} 项需要修改：`));
        const list = document.createElement('ul');
        for (const [control, issue] of problems)
          if (issue) {
            if (!control.id) control.id = `admin-control-${++validationId}`;
            const item = document.createElement('li'),
              link = document.createElement('a');
            link.href = '#' + control.id;
            link.textContent = issue;
            link.onclick = (event) => {
              event.preventDefault();
              control.focus();
            };
            item.append(link);
            list.append(item);
          }
        summary.append(list);
      }
    }
    if (focus && first) (summary || first).focus();
    return count === 0;
  }
  document.addEventListener(
    'submit',
    (event) => {
      const form = event.target;
      if (
        !document.body.classList.contains('admin-portal') ||
        form.tagName !== 'FORM' ||
        form.method === 'dialog' ||
        form.dataset.adminSkipValidation ||
        event.submitter?.formNoValidate
      )
        return;
      form.dataset.adminValidated = 'true';
      if (!validateAdminForm(form, true)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );
  for (const eventName of ['input', 'change'])
    document.addEventListener(eventName, (event) => {
      if (event.target.form?.dataset.adminValidated) validateAdminForm(event.target.form);
    });
  document.addEventListener('reset', (event) => {
    const form = event.target;
    if (!form.dataset.adminValidated) return;
    delete form.dataset.adminValidated;
    form.querySelector('.admin-validation-summary')?.remove();
    form.querySelectorAll('.admin-field-error').forEach((node) => node.remove());
    for (const control of form.elements)
      if (control.dataset?.adminErrorId) {
        control.removeAttribute('aria-invalid');
        if (control.dataset.adminGeneratedLabel) {
          control.removeAttribute('aria-label');
          delete control.dataset.adminGeneratedLabel;
        }
        const ids = (control.getAttribute('aria-describedby') || '')
          .split(/\s+/)
          .filter((id) => id && id !== control.dataset.adminErrorId);
        if (ids.length) control.setAttribute('aria-describedby', ids.join(' '));
        else control.removeAttribute('aria-describedby');
      }
  });
  function decorateAdminActions() {
    if (!document.body.classList.contains('admin-portal')) return;
    for (const form of document.querySelectorAll('form'))
      if (!form.dataset.adminValidationReady) {
        form.dataset.adminValidationReady = 'true';
        if (form.noValidate) form.dataset.adminSkipValidation = 'true';
        else form.noValidate = true;
      }
    for (const button of document.querySelectorAll('button')) {
      // Navigation, pagination and icon-only dismiss controls keep their own geometry.
      if (
        button.closest(
          '.topbar, nav, .management-pagination, .teacher-dialog-paging, .admin-operation-header',
        ) ||
        button.matches('.nav-toggle, [aria-label="关闭"], [aria-label="关闭弹窗"]')
      )
        continue;
      const label = button.textContent.trim();
      if (!label || /^[×✕<>]|^[0-9]+$/.test(label)) continue;
      button.classList.add('admin-control');
      const danger = /^(确认)?(删除|永久删除|移除|批量移除|撤销|撤权)/.test(label);
      const query = /^(搜索|查询)/.test(label);
      const footer = button.closest(
        '.management-actions, .teacher-dialog-footer, .member-edit-footer, dialog .platform-user-pagination',
      );
      const primary =
        !danger &&
        (query ||
          /^(保存|确认|确定|创建|新建|提交|应用|导入)/.test(label) ||
          (button.classList.contains('primary') && !/^(取消|关闭|重置|返回)/.test(label)) ||
          (/^安排/.test(label) && button.closest('.teacher-dialog-toolbar')));
      button.classList.toggle('admin-control-primary', Boolean(primary));
      button.classList.toggle('admin-control-danger', danger);
      button.classList.toggle('admin-control-cancel', /^(取消|关闭|重置)$/.test(label));
      button.classList.toggle(
        'admin-control-compact',
        Boolean(
          button.closest('.offering-row-actions, .class-row-actions, .admin-row-actions, td'),
        ),
      );
      if (
        footer &&
        /^(取消|关闭)$/.test(label) &&
        footer.children.length > 1 &&
        footer.firstElementChild !== button
      )
        footer.prepend(button);
    }
    for (const footer of document.querySelectorAll(
      'dialog .management-actions, .teacher-dialog-footer, dialog .platform-user-pagination',
    )) {
      if ([...footer.children].some((child) => /^(取消|关闭)$/.test(child.textContent.trim())))
        footer.classList.add('admin-control-footer');
    }
  }
  function decorate() {
    if (!document.body.classList.contains('portal')) return;
    decorateAdminActions();
    const main =
      document.querySelector('.course-reading-content,.role-main') ||
      document.querySelector('.course-panel') ||
      document.querySelector('.member-main, .admin-main, main');
    if (main) {
      if (!main.id) main.id = 'portal-main-content';
      main.setAttribute('tabindex', '-1');
      let skip = document.querySelector('.portal-skip-link');
      if (!skip) {
        skip = el('a', '跳到主要内容', 'portal-skip-link');
        skip.onclick = () => main.focus();
        document.body.prepend(skip);
      }
      const href = '#' + main.id;
      if (skip.getAttribute('href') !== href) skip.setAttribute('href', href);
      // Reassign when the asynchronously mounted surface replaces the previous main.
      skip.onclick = (event) => {
        event.preventDefault();
        main.focus();
      };
    }
    const top = document.querySelector('.topbar');
    document.querySelectorAll('.course-stat-icon').forEach((icon, i) => {
      if (!icon.querySelector('svg'))
        icon.replaceChildren(
          vector(['book', 'grid', 'folder', 'bot'][i % 4], 'course-stat-vector'),
        );
    });
    const resultShell = document.body.dataset.courseSurface === 'course-results';
    const courseRole = resultShell
      ? window.zhibanCoursePage?.info?.mode?.toLowerCase()
      : /^\/zhiban\/(teacher|student)\/courses\//.exec(location.pathname)?.[1];
    for (const nav of document.querySelectorAll('.course-inner-nav')) {
      if (nav.dataset.referenceLayout || !courseRole) continue;
      nav.dataset.referenceLayout = 'true';
      const anchors = [...nav.querySelectorAll(':scope > a')];
      const key = (a) => {
        const path = new URL(a.href).pathname;
        return path === '/zhiban/course-results' ? 'course-results' : (path.split('/')[5] ?? '');
      };
      const order =
        courseRole === 'teacher'
          ? [
              ['', '章节'],
              ['agents', 'AI 备课'],
              ['classrooms', '课堂与互动'],
              ['resources', '课程资源'],
              ['grades', '学生成绩'],
              ['analytics', '学习分析'],
            ]
          : [
              ['', '章节'],
              ['learning-center', '学习中心'],
              ['coursework', '学习活动'],
              ['resources', '课程资源'],
              ['discussions', '课程讨论'],
              ['grades', '学习成绩'],
              ['reminders', '站内提醒'],
              ['remediation', '补救任务'],
            ];
      const primary = new Set([...order.map(([k]) => k), 'settings']);
      const space = new URLSearchParams(location.search).get(resultShell ? 'tenant' : 'space');
      if (space) {
        const routes =
          courseRole === 'teacher'
            ? [
                ['教学工作台', ''],
                ['我的课程', 'courses'],
                ['待批作业', 'reviews'],
                ['学生求助', 'support'],
              ]
            : [
                ['学习首页', ''],
                ['学习计划', 'week'],
                ['教师反馈', 'feedback'],
              ];
        for (const [title, view] of routes) {
          const jump = el('a', title, 'course-global-link');
          const params = new URLSearchParams({ space });
          if (view) params.set('view', view);
          jump.href = '/zhiban?' + params;
          nav.append(jump);
        }
        nav.append(el('span', '课程工具', 'course-group-label'));
      }
      if (courseRole === 'teacher') {
        const remaining = new Set(anchors);
        const groups = [
          ['备课与发布', ['', 'agents', 'resources', 'learning-center', 'tutor']],
          ['教学与实践', ['classrooms', 'classroom-plan', 'pbl', 'discussions', 'course-results']],
          ['成绩与反馈', ['grades', 'auto-grading', 'attainment']],
          [
            '学习分析与支持',
            [
              'analytics',
              'evidence-profile',
              'remediation',
              'risk',
              'concepts',
              'learning-profile',
            ],
          ],
          ['人员与设置', ['teachers', 'students', 'settings']],
        ];
        for (const [caption, keys] of groups) {
          const group = el('details', undefined, 'course-more-tools teacher-group');
          group.append(el('summary', caption));
          for (const k of keys) {
            const anchor = anchors.find((a) => key(a) === k);
            if (!anchor) continue;
            if (anchor.matches('[aria-current="page"],.active')) group.open = true;
            group.append(anchor);
            remaining.delete(anchor);
          }
          if (group.children.length > 1) nav.append(group);
        }
        nav.append(...remaining);
        continue;
      }
      for (const [k, title] of order) {
        const a = anchors.find((a) => key(a) === k);
        if (a) {
          a.textContent = title;
          nav.append(a);
        }
      }
      const extra = anchors.filter((a) => !primary.has(key(a)));
      if (extra.length) {
        const details = el('details', undefined, 'course-more-tools');
        details.append(el('summary', '更多课程工具'), ...extra);
        details.open = extra.some((anchor) => anchor.getAttribute('aria-current') === 'page');
        nav.append(details);
      }
      const settings = anchors.find((a) => key(a) === 'settings');
      if (settings) nav.append(settings);
    }
    if (top) {
      if (top.querySelector('.topbar-actions')) top.querySelector('.header-exit')?.remove();
      const context = new URLSearchParams(location.search);
      const tenant = context.get('tenant') || context.get('space');
      if (tenant && /^[a-f0-9-]{36}$/.test(tenant) && !top.dataset.accountLoading) {
        top.dataset.accountLoading = 'true';
        void read(`/api/zhiban/profile/${tenant}/me`, {
          headers: { 'x-zhiban-request': 'identity-v1' },
          credentials: 'same-origin',
          cache: 'no-store',
        })
          .then(async (response) => {
            if (!response.ok || !top.isConnected) return;
            const info = await response.json();
            if (!top.querySelector('.header-account')) {
              const admin = document.body.classList.contains('admin-portal');
              const account = el(
                'a',
                (admin && (await adminIdentity(tenant)).name) ||
                  info.displayName ||
                  info.formalName ||
                  '个人资料',
                'header-account',
              );
              account.href = `/zhiban/profile?tenant=${tenant}`;
              top.append(account);
            }
            if (
              ![...top.querySelectorAll('button')].some((button) => /退出/.test(button.textContent))
            ) {
              const exit = el('button', '退出', 'button secondary header-exit');
              exit.type = 'button';
              exit.onclick = async () => {
                exit.disabled = true;
                try {
                  const proof = await read('/api/zhiban/identity/csrf', {
                    headers: { 'x-zhiban-request': 'identity-v1' },
                    credentials: 'same-origin',
                    cache: 'no-store',
                  });
                  if (!proof.ok) throw Error();
                  const { csrfToken } = await proof.json();
                  const result = await fetch('/api/zhiban/identity/logout', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: {
                      'x-zhiban-request': 'identity-v1',
                      'Content-Type': 'application/json',
                      'x-zhiban-csrf': csrfToken,
                    },
                    body: '{}',
                  });
                  if (!result.ok) throw Error();
                  location.assign('/zhiban');
                } catch {
                  exit.disabled = false;
                  exit.textContent = '重试退出';
                }
              };
              top.append(exit);
            }
          })
          .catch(() => {});
      }
      const profile = document.querySelector('.sidebar-profile');
      if (profile && profile.textContent.trim()) {
        let account = top.querySelector('.header-account');
        if (!account) {
          account = el('a', '', 'header-account');
          top.append(account);
        }
        if (account.textContent !== profile.textContent.trim())
          account.textContent = profile.textContent.trim();
        if (account.href !== profile.href) account.href = profile.href;
      }
      const account = top.querySelector('.header-account');
      if (account && tenant) void accountMenu(account, tenant);
      // A sidebar remount creates a new control bound to the new frame.
      // Topbar controls outlive the old frame, so prefer the incoming binding.
      const controls = new Map();
      for (const toggle of document.querySelectorAll('.nav-toggle[aria-controls]')) {
        const target = toggle.getAttribute('aria-controls');
        const prior = controls.get(target);
        if (prior && top.contains(toggle)) toggle.remove();
        else {
          prior?.remove();
          controls.set(target, toggle);
        }
      }
      for (const toggle of document.querySelectorAll('.nav-toggle')) {
        if (!toggle.dataset.hamburger) {
          toggle.dataset.hamburger = 'true';
          if (!toggle.dataset.adminNavigation)
            toggle.setAttribute('aria-label', '打开或关闭导航菜单');
          const frame = document
            .getElementById(toggle.getAttribute('aria-controls'))
            ?.closest('.role-shell');
          if (frame && matchMedia('(max-width: 800px)').matches) {
            frame.classList.remove('nav-open');
            toggle.setAttribute('aria-expanded', 'false');
          }
        }
        if (toggle.parentElement !== top) top.append(toggle);
      }
      const course = document.querySelector('.course-workspace');
      if (course && !top.querySelector('.nav-toggle')) {
        const nav = course.querySelector('.course-inner-nav');
        if (nav) {
          nav.id ||= 'course-navigation';
          const toggle = el('button', '课程菜单', 'nav-toggle');
          toggle.type = 'button';
          toggle.dataset.hamburger = 'true';
          toggle.setAttribute('aria-label', '打开或关闭课程菜单');
          toggle.setAttribute('aria-controls', nav.id);
          toggle.setAttribute('aria-expanded', 'false');
          toggle.onclick = () =>
            toggle.setAttribute(
              'aria-expanded',
              String(course.classList.toggle('course-nav-open')),
            );
          top.append(toggle);
        }
      }
    }
    for (const brand of document.querySelectorAll('.topbar .brand'))
      if (!brand.querySelector('.portal-brand-icon'))
        brand.prepend(vector('brand', 'portal-brand-icon'));
    for (const title of document.querySelectorAll('.role-title'))
      if (
        !title.closest('.role-sidebar')?.querySelector('.sidebar-profile') &&
        !title.querySelector('.portal-user-icon')
      )
        title.prepend(vector('user', 'portal-user-icon'));
    window.zhibanDesign?.decorate(top, vector);
    for (const nav of document.querySelectorAll('.role-nav-item, .course-inner-nav a')) {
      if (nav.querySelector('.portal-nav-icon')) continue;
      const courseIcon = {
        resources: 'folder',
        agents: 'bot',
        teachers: 'account',
        students: 'account',
        coursework: 'book',
        remediation: 'account',
      }[nav.dataset.destination];
      const studioIcon =
        document.body.dataset.studio &&
        {
          教学班: 'grid',
          学期: 'calendar',
          课程: 'book',
          行政班: 'cap',
          教务批量导入: 'upload',
          校内证书与学分: 'award',
          校内证书与跨班学分: 'award',
          成员账户目录: 'account',
          普通账户开通: 'document',
          服务与运行中心: 'settings',
          操作历史: 'calendar',
          个人资料与账户: 'account',
          我的课程: 'book',
          学习首页: 'grid',
          教学工作台: 'grid',
          待批作业: 'document',
          学生求助: 'chat',
          学习计划: 'calendar',
          教师反馈: 'chat',
          测评与成绩: 'document',
          学生成绩: 'document',
          学习档案: 'folder',
          学习支持: 'support',
          学习活动: 'calendar',
          课程设置: 'settings',
          课程讨论: 'chat',
          风险预警: 'alert',
          'AI 备课': 'spark',
          'AI 学习辅导': 'spark',
        }[nav.textContent.trim()];
      const kind =
        studioIcon ||
        courseIcon ||
        (/课程|讲义|资源|章节|目录/.test(nav.textContent)
          ? 'book'
          : /资料|账户|学生|任教/.test(nav.textContent)
            ? 'user'
            : /成绩|分析|风险/.test(nav.textContent)
              ? 'chart'
              : 'grid');
      nav.prepend(vector(kind, 'portal-nav-icon'));
    }
    for (const cover of document.querySelectorAll('.course-cover > span'))
      if (!cover.querySelector('svg')) cover.replaceChildren(vector('book', 'portal-cover-icon'));
    for (const avatar of document.querySelectorAll('.profile-avatar:not(:has(img))'))
      if (!avatar.querySelector('svg')) avatar.prepend(vector('user', 'portal-avatar-icon'));
  }
  decorate();
  document.addEventListener('zhiban-course-ready', () => {
    const top = document.querySelector('.topbar');
    if (top && !top.querySelector('.header-account')) delete top.dataset.accountLoading;
    decorate();
  });
  const mobileNavigation = matchMedia('(max-width: 800px)');
  // An in-flow menu can open above the viewport after following a chapter anchor.
  // Remember the reader's position only for dismissal, never across navigation.
  let menuOrigin;
  function restoreMenuOrigin() {
    if (menuOrigin?.toggle.isConnected && menuOrigin.href === location.href)
      window.scrollTo({ top: menuOrigin.top, behavior: 'instant' });
    menuOrigin = undefined;
  }
  document.addEventListener('click', (event) => {
    const toggle = event.target.closest?.('.topbar .nav-toggle, .topbar .platform-nav-toggle');
    if (!toggle || !mobileNavigation.matches) return;
    if (toggle.getAttribute('aria-expanded') !== 'true') {
      restoreMenuOrigin();
      return;
    }
    menuOrigin = { toggle, href: location.href, top: window.scrollY };
    const menu = document.getElementById(toggle.getAttribute('aria-controls'));
    if (!menu?.getClientRects().length) return;
    const offset =
      menu.getBoundingClientRect().top - toggle.closest('.topbar').getBoundingClientRect().bottom;
    if (offset < 0) window.scrollTo({ top: window.scrollY + offset, behavior: 'instant' });
  });
  function setAdminNavigation(toggle, open) {
    const frame = document
      .getElementById(toggle.getAttribute('aria-controls'))
      ?.closest('.admin-frame');
    if (!frame) return;
    frame.classList.toggle('nav-open', open && mobileNavigation.matches);
    frame.classList.toggle('admin-nav-collapsed', !open && !mobileNavigation.matches);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? '收起管理导航' : '展开管理导航';
    toggle.setAttribute('aria-label', toggle.textContent);
  }
  function closeNavigation(returnFocus = false) {
    const expanded = document.querySelector('.topbar .nav-toggle[aria-expanded="true"]');
    document
      .querySelectorAll('.nav-open,.course-nav-open')
      .forEach((frame) => frame.classList.remove('nav-open', 'course-nav-open'));
    document.querySelectorAll('.topbar .nav-toggle').forEach((toggle) => {
      if (toggle.dataset.adminNavigation) setAdminNavigation(toggle, false);
      else toggle.setAttribute('aria-expanded', 'false');
    });
    try {
      sessionStorage.setItem('zhiban-nav-open', 'false');
    } catch {}
    if (returnFocus) {
      expanded?.focus({ preventScroll: true });
      restoreMenuOrigin();
    } else menuOrigin = undefined;
  }
  document.addEventListener('click', (event) => {
    const item = event.target.closest?.('.role-nav a[href], .course-inner-nav a[href]');
    if (item && !event.defaultPrevented && mobileNavigation.matches) closeNavigation();
  });
  const secondaryMenus = '.header-account-menu,.course-view-options';
  function dismissSecondaryMenus(target) {
    for (const menu of document.querySelectorAll(secondaryMenus)) {
      if (menu.open && !menu.contains(target)) menu.open = false;
    }
  }
  document.addEventListener(
    'pointerdown',
    (event) => {
      dismissSecondaryMenus(event.target);
    },
    true,
  );
  document.addEventListener('focusin', (event) => {
    dismissSecondaryMenus(event.target);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const menus = [...document.querySelectorAll(secondaryMenus)].filter((menu) => menu.open);
    if (menus.length) {
      const active = menus.find((menu) => menu.contains(document.activeElement)) || menus[0];
      menus.forEach((menu) => {
        menu.open = false;
      });
      active.querySelector('summary')?.focus({ preventScroll: true });
    } else if (mobileNavigation.matches && !document.querySelector('dialog[open]'))
      closeNavigation(true);
  });
  // Mobile starts closed; desktop restores the full administrator sidebar.
  const resetNavigation = () => {
    closeNavigation();
    if (!mobileNavigation.matches)
      document
        .querySelectorAll('.nav-toggle[data-admin-navigation]')
        .forEach((toggle) => setAdminNavigation(toggle, true));
  };
  mobileNavigation.addEventListener('change', resetNavigation);
  const presentation = new MutationObserver(decorate);
  presentation.observe(document.body, { childList: true, subtree: true });
  window.addEventListener('pagehide', () => {
    mobileNavigation.removeEventListener('change', resetNavigation);
    presentation.disconnect();
  });
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return;
    mobileNavigation.addEventListener('change', resetNavigation);
    presentation.observe(document.body, { childList: true, subtree: true });
    decorate();
  });
  const labels = {
    offerings: '教学班',
    courses: '课程',
    terms: '学期',
    classes: '行政班',
    history: '操作历史',
  };
  const params = new URLSearchParams(location.search);
  const tenant = params.get('tenant');
  if (['/zhiban/admin/accounts', '/zhiban/admin/members'].includes(location.pathname))
    document.body.dataset.adminPage = 'accounts';
  let page = document.body.dataset.adminPage;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const managementUrl = (tenant, section = 'offerings', offering = null) =>
    `/zhiban/management?tenant=${tenant}&section=${section}${offering ? '&offering=' + offering : ''}`;
  function el(tag, text, cls) {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function navigation(nav, tenant, section = 'offerings', directory = false) {
    nav.replaceChildren();
    nav.setAttribute('aria-label', '管理员教务导航');
    const links = [
      [
        '教务管理',
        [
          ...Object.entries(labels)
            .filter(([key]) => key !== 'history')
            .map(([key, title]) => [key, title, managementUrl(tenant, key)]),
          ['imports', '教务批量导入', `/zhiban/admin/import?tenant=${tenant}`],
          ['attainment', '校内证书与跨班学分', `/zhiban/attainment?tenant=${tenant}&mode=ADMIN`],
        ],
      ],
      [
        '成员管理',
        [
          ['accounts', '成员账户目录', `/zhiban/admin/accounts?tenant=${tenant}`],
          ['onboarding', '普通账户开通', `/zhiban/admin/onboarding?tenant=${tenant}`],
        ],
      ],
      [
        '系统管理',
        [
          ['history', labels.history, managementUrl(tenant, 'history')],
          ['services', '服务与运行中心', `/zhiban/admin/services?tenant=${tenant}`],
          ['profile', '个人资料与账户', `/zhiban/profile?tenant=${tenant}`],
        ],
      ],
    ];
    const current = directory
      ? 'accounts'
      : !page || ['management', 'relationships', 'roster'].includes(page)
        ? section
        : page;
    for (const [group, entries] of links) {
      nav.append(el('p', group, 'admin-nav-group'));
      for (const [key, title, href] of entries) {
        const link = el('a', title, 'role-nav-item');
        link.href = href;
        if (Object.hasOwn(labels, key)) link.dataset.adminSection = key;
        if (key === current) link.setAttribute('aria-current', 'page');
        nav.append(link);
      }
    }
  }
  function catalogActions(actions, name) {
    const buttons = [...actions.querySelectorAll(':scope > button')];
    const edit = buttons.find((button) => button.textContent.startsWith('修改'));
    const remaining = buttons.filter((button) => button !== edit);
    if (edit) {
      edit.classList.add('admin-edit');
      actions.prepend(edit);
    }
    if (!remaining.length) return;
    const more = el('details', undefined, 'admin-more');
    const trigger = el('summary', '更多');
    trigger.setAttribute('aria-label', `${name}的更多操作`);
    const items = el('div', undefined, 'admin-more-items');
    for (const button of remaining) {
      if (button.textContent.startsWith('删除')) button.classList.add('admin-danger');
      button.addEventListener(
        'click',
        () => {
          more.open = false;
        },
        { capture: true },
      );
      items.append(button);
    }
    more.addEventListener('toggle', () => {
      if (!more.open) return;
      for (const other of actions.closest('.admin-table').querySelectorAll('.admin-more[open]'))
        if (other !== more) other.open = false;
    });
    more.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !more.open) return;
      more.open = false;
      trigger.focus();
    });
    more.append(trigger, items);
    actions.append(more);
  }
  function table(list, kind) {
    const articles = [...list.children].filter((n) => n.tagName === 'ARTICLE');
    if (!articles.length) return;
    const catalog = ['offerings', 'courses', 'terms', 'classes'].includes(kind);
    list.classList.add('admin-table');
    if (catalog) list.classList.add('admin-catalog-table');
    list.setAttribute('role', 'table');
    list.setAttribute('aria-label', (labels[kind] || '成员') + '列表');
    const titles = catalog
      ? [
          labels[kind] + '名称 / 编号',
          {
            offerings: '课程与学期',
            courses: '版本与负责人',
            terms: '起止日期',
            classes: '班主任',
          }[kind],
          '状态',
          '操作',
        ]
      : kind === 'history'
        ? ['操作', '对象与操作人', '状态']
        : ['名称 / 编号', '信息 / 状态', '操作'];
    const header = el('div', undefined, 'admin-table-head');
    header.setAttribute('role', 'row');
    for (const title of titles) {
      const cell = el('div', title);
      cell.setAttribute('role', 'columnheader');
      header.append(cell);
    }
    list.prepend(header);
    for (const article of articles) {
      const name = el('div', undefined, 'admin-record-name'),
        info = el('div', undefined, 'admin-record-info'),
        status = el('div', undefined, 'admin-record-status'),
        actions = el('div', undefined, 'admin-row-actions');
      const cells = catalog ? [name, info, status, actions] : [name, info, actions];
      cells.forEach((cell, i) => {
        cell.setAttribute('role', 'cell');
        cell.dataset.label = titles[i];
      });
      for (const node of [...article.children]) {
        if (/^H[23]$/.test(node.tagName) || node.classList.contains('admin-record-code'))
          name.append(node);
        else if (catalog && node.classList.contains('admin-status')) status.append(node);
        else if (['BUTTON', 'A', 'DETAILS', 'FORM'].includes(node.tagName)) actions.append(node);
        else if (node.tagName === 'SMALL' && !name.querySelector('small')) name.append(node);
        else info.append(node);
      }
      if (catalog) {
        catalogActions(actions, name.querySelector('h2')?.textContent || labels[kind]);
      } else if (kind === 'history') {
        const completed = [...info.children].find((n) => n.textContent === '已完成');
        if (completed) actions.append(completed);
      }
      article.setAttribute('role', 'row');
      article.append(...cells);
    }
  }
  document.addEventListener('click', (event) => {
    for (const more of document.querySelectorAll('.admin-more[open]'))
      if (!more.contains(event.target)) more.open = false;
  });
  async function bootstrap() {
    if (!page) return true;
    const main = document.querySelector('main');
    main.hidden = true;
    const loading = el('p', '正在确认管理员权限…', 'loading');
    main.before(loading);
    try {
      if (!uuid.test(tenant ?? '') || params.getAll('tenant').length !== 1)
        throw Error('空间地址无效，请从工作台进入。');
      const r = await read(`/api/zhiban/workspace/${tenant}/courses?limit=10`, {
        headers: { 'x-zhiban-request': 'identity-v1' },
        credentials: 'same-origin',
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok || (await r.json()).mode !== 'ADMIN')
        throw Error('当前身份没有管理员教务权限，请返回工作台。');
      document.body.classList.add('portal', 'admin-portal');
      const top = document.querySelector('.topbar');
      const brand = top.querySelector('.brand');
      brand.textContent = '智伴·创学管理后台';
      brand.href = `/zhiban?space=${tenant}`;
      top.querySelector('.local')?.remove();
      const frame = el('div', undefined, 'role-shell admin-frame');
      const side = el('aside', undefined, 'role-sidebar');
      side.setAttribute('aria-label', '管理员导航');
      side.id = 'admin-navigation';
      const profile = el('a', undefined, 'sidebar-profile');
      profile.href = `/zhiban/profile?tenant=${tenant}`;
      const avatar = el('span', undefined, 'sidebar-avatar');
      avatar.append(vector('user', 'sidebar-user-vector'));
      const name = el('span', '个人资料', 'sidebar-profile-name');
      profile.append(avatar, name);
      const organization = el('p', '', 'sidebar-unit');
      side.append(profile, organization);
      const identityRequest = adminIdentity(tenant);
      void identityRequest
        .then(async (identity) => {
          organization.textContent = identity.organization || (await spaceName(tenant)) || '';
        })
        .catch(() => {});
      void Promise.all([
        identityRequest,
        read(`/api/zhiban/profile/${tenant}/me`, {
          headers: { 'x-zhiban-request': 'identity-v1' },
          credentials: 'same-origin',
          cache: 'no-store',
        })
          .then((response) => (response.ok ? response.json() : {}))
          .catch(() => ({})),
      ]).then(([identity, info]) => {
        name.textContent = identity.name || info.displayName || info.formalName || '个人资料';
        if (info.avatar?.png) {
          const image = el('img');
          image.src = `data:image/png;base64,${info.avatar.png}`;
          image.alt = '';
          avatar.replaceChildren(image);
        }
      });
      const nav = el('nav', undefined, 'role-nav');
      navigation(
        nav,
        tenant,
        params.get('section') || (params.get('classId') ? 'classes' : 'offerings'),
        page === 'directory',
      );
      side.append(nav);
      const panel = el('div', undefined, 'admin-main');
      if (page === 'management') {
        const section = params.get('section') || 'offerings';
        const title = params.get('offering')
          ? '教学班学生名单'
          : section === 'history'
            ? labels.history
            : (labels[section] || labels.offerings) + '管理';
        main.querySelector('h1').textContent = title;
      }
      main.classList.add('admin-surface');
      main.hidden = false;
      const toggle = el('button', '展开管理导航', 'button secondary nav-toggle');
      toggle.type = 'button';
      toggle.dataset.adminNavigation = 'true';
      toggle.setAttribute('aria-controls', side.id);
      toggle.onclick = () =>
        setAdminNavigation(toggle, toggle.getAttribute('aria-expanded') !== 'true');
      loading.replaceWith(toggle, frame);
      panel.append(main);
      frame.append(side, panel);
      setAdminNavigation(toggle, !mobileNavigation.matches);
      const channel =
        typeof BroadcastChannel === 'function' ? new BroadcastChannel('zhiban-session') : null;
      if (channel)
        channel.onmessage = () => {
          channel.close();
          location.reload();
        };
      window.addEventListener('pagehide', () => channel?.close(), { once: true });
      return true;
    } catch (error) {
      main.remove();
      loading.textContent = error.message;
      loading.className = 'notice';
      const back = el('a', '返回工作台');
      back.href = '/zhiban';
      loading.after(back);
      return false;
    }
  }
  async function mountMemberNavigation() {
    const main = document.querySelector('main');
    const memberPages = [
      'profile-root',
      'global-grades',
      'global-support',
      'global-authoring',
      'global-tools',
      'research',
      'attainment',
    ];
    const space = params.get('space') || params.get('tenant');
    if (page || !main || !memberPages.includes(main.id) || !uuid.test(space || '')) return;
    // Embedded certificates use course-page.js. Only the standalone ledger needs member navigation.
    if (
      main.id === 'attainment' &&
      (params.has('course') ||
        params.has('role') ||
        /^\/zhiban\/(teacher|student)\/courses\//.test(location.pathname))
    )
      return;
    try {
      const headers = { 'x-zhiban-request': 'identity-v1' };
      const response = await read(`/api/zhiban/workspace/${space}/courses?limit=10`, {
        headers,
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!response.ok) return;
      const data = await response.json();
      if (data.mode === 'ADMIN') {
        page =
          main.id === 'attainment' ? 'attainment' : main.id === 'profile-root' ? 'profile' : null;
        if (page) {
          document.body.dataset.adminPage = page;
          await bootstrap();
        }
        return;
      }
      if (data.mode !== 'MEMBER') return;
      const role = data.roles.includes('TEACHER')
        ? 'teacher'
        : data.roles.includes('STUDENT')
          ? 'student'
          : null;
      if (!role) return;
      document.body.classList.add('portal', 'member-shell-page');
      document.body.dataset.role = role.toUpperCase();
      const frame = el('div', undefined, 'role-shell member-shell');
      const side = el('aside', undefined, 'role-sidebar');
      side.setAttribute('aria-label', '角色导航');
      side.id = 'member-navigation';
      const profile = el('a', undefined, 'sidebar-profile');
      profile.href = `/zhiban/${role === 'teacher' ? 'teacher/profile' : 'student/settings'}?tenant=${space}`;
      const avatar = el('span', undefined, 'sidebar-avatar');
      avatar.append(vector('user', 'sidebar-user-vector'));
      const name = el('span', '个人资料', 'sidebar-profile-name');
      profile.append(avatar, name);
      const unit = el('p', '正在读取单位…', 'sidebar-unit');
      side.append(profile, el('p', role === 'teacher' ? '教师' : '学生', 'role-title'), unit);
      void spaceName(space)
        .then((name) => {
          if (unit.isConnected) unit.textContent = name || '单位未登记';
        })
        .catch(() => {
          unit.textContent = '单位暂不可用';
        });
      const nav = el('nav', undefined, 'role-nav');
      nav.setAttribute('aria-label', '工作台导航');
      const entries =
        role === 'teacher'
          ? [
              ['我的课程', '/zhiban'],
              ['学生成绩', '/zhiban/teacher/grades'],
              ['学习分析', '/zhiban/teacher/profiles'],
              ['AI 备课', '/zhiban/teacher/agents'],
              ['风险预警', '/zhiban/teacher/risks'],
            ]
          : [
              ['我的课程', '/zhiban'],
              ['测评与成绩', '/zhiban/student/grades'],
              ['学习档案', '/zhiban/student/profile'],
              ['校内证书与学分', '/zhiban/attainment'],
              ['学习支持', '/zhiban/student/risks'],
              ['AI 学习辅导', '/zhiban/student/tools'],
            ];
      for (const [label, path] of entries) {
        if (path === '/zhiban')
          nav.append(el('p', role === 'teacher' ? '教学管理' : '课程与成绩', 'zb-nav-group'));
        if (path === '/zhiban/teacher/agents' || path === '/zhiban/student/risks')
          nav.append(el('p', role === 'teacher' ? '备课与支持' : '学习支持服务', 'zb-nav-group'));
        const a = el('a', label, 'role-nav-item');
        a.href =
          path === '/zhiban/attainment'
            ? `${path}?tenant=${space}&mode=STUDENT`
            : `${path}?space=${space}`;
        if (location.pathname === path) a.setAttribute('aria-current', 'page');
        nav.append(a);
      }
      window.zhibanDesign?.taskNavigation?.(nav, role.toUpperCase());
      side.append(nav);
      const panel = el('div', undefined, 'role-main');
      const toggle = el('button', '展开角色导航', 'button secondary nav-toggle');
      toggle.type = 'button';
      toggle.setAttribute('aria-controls', side.id);
      toggle.setAttribute('aria-expanded', 'false');
      toggle.onclick = () => {
        const open = frame.classList.toggle('nav-open');
        try {
          sessionStorage.setItem('zhiban-nav-open', String(open));
        } catch {}
        toggle.setAttribute('aria-expanded', String(open));
        toggle.textContent = open ? '收起角色导航' : '展开角色导航';
      };
      main.before(toggle, frame);
      frame.append(side, panel);
      panel.append(main);
      const profileResponse = await read(`/api/zhiban/profile/${space}/me`, {
        headers,
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (profileResponse.ok) {
        const info = await profileResponse.json();
        name.textContent = info.displayName || info.formalName || '个人资料';
        if (info.avatar?.png) {
          const image = el('img');
          image.src = `data:image/png;base64,${info.avatar.png}`;
          image.alt = '';
          avatar.replaceChildren(image);
        }
      }
    } catch {
      /* Existing page supplies its own session and error handling. */
    }
  }
  const spaceNames = new Map();
  function adminIdentity(id) {
    return read(`/api/zhiban/account-opening/${encodeURIComponent(id)}`, {
      headers: { 'x-zhiban-request': 'identity-v1' },
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    })
      .then((response) => (response.ok ? response.json() : {}))
      .catch(() => ({}));
  }
  function spaceName(id) {
    if (!spaceNames.has(id))
      spaceNames.set(
        id,
        (async () => {
          let after = null;
          for (let page = 0; page < 20; page++) {
            const response = await read(
              '/api/zhiban/identity/spaces?limit=50' + (after ? '&afterMembershipId=' + after : ''),
              {
                headers: { 'x-zhiban-request': 'identity-v1' },
                credentials: 'same-origin',
                cache: 'no-store',
                signal: AbortSignal.timeout(10000),
              },
            );
            if (!response.ok) {
              console.warn('ZHIBAN_SPACE_READ', response.status);
              throw Error('单位暂不可用');
            }
            const data = await response.json();
            const space = data.spaces.find((space) => space.tenantId === id);
            if (space) return space.displayName;
            if (!data.nextCursor) return '';
            after = data.nextCursor;
          }
          return '';
        })(),
      );
    return spaceNames.get(id);
  }
  void mountMemberNavigation();
  window.zhibanAdminShell = {
    ready: bootstrap(),
    navigation,
    table,
    managementUrl,
    labels,
    adminIdentity,
  };
})();

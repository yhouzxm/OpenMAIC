(() => {
  const prefix = '/api/zhiban/sms-recovery/';
  const requestHeaders = { 'x-zhiban-request': 'identity-v1' };
  const el = (tag, copy) => {
    const node = document.createElement(tag);
    if (copy) node.textContent = copy;
    return node;
  };
  async function call(action, data, bind) {
    const headers = { ...requestHeaders };
    if (data) {
      headers['content-type'] = 'application/json';
      if (bind) {
        const csrf = await fetch('/api/zhiban/identity/csrf', {
          headers: requestHeaders,
          cache: 'no-store',
        });
        if (!csrf.ok) throw Error();
        headers['x-zhiban-csrf'] = (await csrf.json()).csrfToken;
      }
    }
    const result = await fetch(prefix + action, {
      method: data ? 'POST' : 'GET',
      headers,
      body: data ? JSON.stringify(data) : undefined,
      cache: 'no-store',
    });
    if (!result.ok) throw Error();
    return result.status === 204 ? null : result.json();
  }
  function launch(bind) {
    const dialog = el('dialog');
    dialog.className = 'member-edit-dialog sms-recovery-dialog';
    const heading = el('h2', bind ? '验证找回手机号' : '找回密码');
    heading.id = 'sms-recovery-title';
    dialog.setAttribute('aria-labelledby', heading.id);
    const content = el('div');
    content.className = 'sms-recovery-content';
    const status = el('p');
    status.setAttribute('role', 'status');
    const close = el('button', '关闭');
    close.type = 'button';
    close.className = 'button secondary';
    close.onclick = () => dialog.close();
    dialog.append(heading, content, status, close);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();

    function fields(spec, label, action, error) {
      const form = el('form');
      const controls = spec.map(([key, title, type, autocomplete, limit]) => {
        const wrapper = el('label', title);
        const input = el('input');
        input.setAttribute('aria-label', title);
        input.type = type;
        input.autocomplete = autocomplete;
        input.required = true;
        input.maxLength = limit;
        if (key === 'code') {
          input.inputMode = 'numeric';
          input.pattern = '[0-9]{6}';
        }
        if (key === 'phone') input.pattern = '(?:\\+86)?1[3-9][0-9]{9}';
        if (autocomplete === 'new-password') input.minLength = 8;
        wrapper.append(input);
        form.append(wrapper);
        return [key, input];
      });
      const submit = el('button', label);
      submit.type = 'submit';
      submit.className = 'button primary';
      form.append(submit);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (submit.disabled || !form.reportValidity()) return;
        submit.disabled = true;
        status.textContent = '正在处理…';
        try {
          await action(Object.fromEntries(controls.map(([key, input]) => [key, input.value])));
        } catch {
          status.textContent = error;
        } finally {
          for (const [, input] of controls) if (input.type === 'password') input.value = '';
          submit.disabled = false;
        }
      });
      content.replaceChildren(form);
      controls[0][1].focus();
    }

    const start = () =>
      fields(
        [
          ...(bind ? [] : [['account', '学号或工号', 'text', 'username', 63]]),
          ['phone', '手机号（中国大陆）', 'tel', 'tel', 14],
          ...(bind ? [['password', '当前密码', 'password', 'current-password', 1024]] : []),
        ],
        '发送验证码',
        async (data) => {
          const action = bind ? 'bind' : 'reset';
          const { challenge } = await call(action + '-start', data, bind);
          status.textContent = bind
            ? '请输入收到的验证码。'
            : '若账户已验证此号码，验证码将通过短信发送。';
          fields(
            [
              ['code', '短信验证码', 'text', 'one-time-code', 6],
              ...(bind
                ? []
                : [
                    ['password', '新密码', 'password', 'new-password', 1024],
                    ['confirmation', '确认新密码', 'password', 'new-password', 1024],
                  ]),
            ],
            bind ? '验证手机号' : '重置密码',
            async ({ code, password, confirmation }) => {
              if (!bind && password !== confirmation) {
                status.textContent = '两次输入的新密码不一致。';
                return;
              }
              await call(
                action + '-finish',
                { challenge, code, ...(bind ? {} : { password }) },
                bind,
              );
              content.replaceChildren();
              status.textContent = bind
                ? '手机号已验证，可用于找回密码。'
                : '密码已重置，请用新密码登录。';
              if (bind && dialog.isConnected)
                dialog.addEventListener('close', () => location.reload(), { once: true });
            },
            '验证未通过或已过期。请核对验证码和密码，或重新发送。',
          );
          const resend = el('button', '返回并重新发送');
          resend.type = 'button';
          resend.className = 'button secondary';
          resend.onclick = () => {
            status.textContent = '';
            start();
          };
          content.append(resend);
        },
        bind
          ? '无法发送。请核对手机号和当前密码，首次登录后请先修改初始密码。'
          : '暂时无法请求验证码，请稍后重试。',
      );
    start();
  }
  window.zhibanSmsRecovery = {
    async mount(parent, bind = false, onAvailable) {
      if (location.protocol !== 'https:') return;
      try {
        const state = await call(bind ? 'binding' : 'status');
        if (!parent.isConnected || (!bind && !state.enabled)) return;
        onAvailable?.();
        if (bind && state.verified) {
          parent.append(el('p', '找回手机号已验证'));
          return;
        }
        const action = el('button', bind ? '验证找回手机号' : '忘记密码？');
        action.type = 'button';
        action.className = 'button secondary sms-recovery-entry';
        action.onclick = () => launch(bind);
        parent.append(action);
      } catch {
        // An unavailable channel has no entry point.
      }
    },
  };
})();

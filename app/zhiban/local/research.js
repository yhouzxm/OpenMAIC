(async () => {
  const root = document.getElementById('research'),
    params = new URLSearchParams(location.search);
  const tenant = params.get('tenant'),
    offering = params.get('offering'),
    group = params.get('group'),
    study = params.get('study');
  const el = (tag, text) => {
    const n = document.createElement(tag);
    n.textContent = text;
    return n;
  };
  const status = root.querySelector('[role=status]');
  try {
    if (![tenant, offering, group, study].every((id) => /^[0-9a-f-]{36}$/.test(id ?? '')))
      throw Error('研究参与地址无效。');
    const base = `/api/zhiban/pbl/${tenant}/offerings/${offering}`;
    const read = async () => {
      const response = await fetch(
        base + '?' + new URLSearchParams({ kind: 'STUDY', group, study }),
        {
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { 'x-zhiban-request': 'identity-v1' },
        },
      );
      if (!response.ok) throw Error('当前账户无法读取这份研究参与记录，请确认登录身份。');
      const data = await response.json();
      root.replaceChildren(el('h1', '研究参与管理'), el('h2', data.study.title));
      if (data.mode === 'STUDENT') {
        const back = el('a', '返回学习中心');
        back.href = '/zhiban?' + new URLSearchParams({ space: tenant, offering });
        root.append(back, el('p', '研究自愿参与。退出研究不影响正常学习与成绩。'));
      }
      if (data.mode !== 'STUDENT' || !data.participant.consented) {
        root.append(el('p', '当前账户没有本轮研究参与记录。'));
        return;
      }
      root.append(el('p', data.study.invitation));
      if (data.participant.withdrawn) {
        root.append(el('p', '你已退出本轮研究，后续分析和导出将排除你的记录。'));
        return;
      }
      const message = el('p', '你可以在这里退出本轮研究。'),
        button = el('button', '退出本轮研究');
      root.append(message, button);
      let pending = null;
      button.onclick = async () => {
        if (!pending && !confirm('确认退出？后续研究分析和导出将排除你的记录。')) return;
        button.disabled = true;
        try {
          const csrfResponse = await fetch('/api/zhiban/identity/csrf', {
            credentials: 'same-origin',
            headers: { 'x-zhiban-request': 'identity-v1' },
          });
          if (!csrfResponse.ok) throw Error('会话已变化，请重新登录。');
          const csrf = await csrfResponse.json();
          pending ??= {
            key: crypto.randomUUID(),
            payload: {
              type: 'STUDY_WITHDRAW',
              id: group,
              study,
              revision: data.participant.revision,
            },
          };
          const response = await fetch(base, {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'content-type': 'application/json',
              'x-zhiban-request': 'identity-v1',
              'x-zhiban-csrf': csrf.csrfToken ?? csrf.csrf,
              'x-zhiban-command': pending.key,
            },
            body: JSON.stringify(pending.payload),
          });
          if (!response.ok) {
            if (response.status === 409) {
              pending = null;
              await read();
              const updated = el('p', '参与记录已更新，请核对后再次确认退出。');
              updated.setAttribute('role', 'alert');
              root.append(updated);
              return;
            }
            if (response.status < 500) pending = null;
            throw Error('退出结果尚未确认，请重新读取记录或重试。');
          }
          await read();
        } catch (error) {
          message.textContent = error.message;
          button.disabled = false;
        }
      };
    };
    await read();
  } catch (error) {
    status.textContent = error.message;
    status.setAttribute('role', 'alert');
  }
})();

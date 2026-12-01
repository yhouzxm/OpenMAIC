import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider } from '@/lib/hooks/use-i18n';
import { ThemeProvider } from '@/lib/hooks/use-theme';
import { Toaster } from '@/components/ui/sonner';
import zh from '@/lib/i18n/locales/zh-CN.json';
import { ServerSettingsGate } from '@/components/settings/server-settings';
import { ModelServicesPanel, type ServiceTab } from '@/components/settings/model-services';
import { CourseModelMap } from '@/components/settings/models';
import { UsageDashboard } from '@/components/settings/usage-dashboard';
import { createModelSettingsClient } from '@/lib/model-settings/client';
import type { ModelSettingsView } from '@/lib/server/model-config/settings';
const tenant = new URLSearchParams(location.search).get('tenant');
if (!/^[a-f0-9-]{36}$/.test(tenant ?? '')) throw Error('请选择管理空间');
const base = `/api/zhiban/service-center/${tenant}`,
  rawFetch = window.fetch.bind(window);
let token: Promise<string> | undefined,
  revision: number | null = null;
const pendingCommands = new Map<string, string>();
async function wire(path: string, init: RequestInit = {}) {
  const h = new Headers(init.headers);
  h.set('x-zhiban-request', 'identity-v1');
  if (!['GET', 'HEAD'].includes(init.method ?? 'GET')) {
    token ??= rawFetch('/api/zhiban/identity/csrf', {
      headers: { 'x-zhiban-request': 'identity-v1' },
      cache: 'no-store',
    })
      .then(async (r) => {
        if (!r.ok) throw Error('请重新登录');
        return (await r.json()).csrfToken;
      })
      .catch((e) => {
        token = undefined;
        throw e;
      });
    h.set('x-zhiban-csrf', await token!);
    h.set('Content-Type', 'application/json');
    const key = path + ':' + init.body;
    if (!pendingCommands.has(key)) {
      if (pendingCommands.size >= 40) pendingCommands.delete(pendingCommands.keys().next().value!);
      pendingCommands.set(key, crypto.randomUUID());
    }
    h.set('x-zhiban-command', pendingCommands.get(key)!);
  }
  return rawFetch(base + path, { ...init, headers: h, cache: 'no-store' });
}
const client = createModelSettingsClient(async (_url, init = {}) => {
  const r = await wire('/config', init);
  if (r.ok) {
    const data = (await r.clone().json()) as ModelSettingsView;
    revision = data.revision;
  }
  return r;
});
// Native settings panels retain their saved-provider transport. No arbitrary proxy or browser key forwarding.
window.fetch = async (input, init = {}) => {
  const path =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.pathname
        : new URL(input.url).pathname;
  if (path === '/api/model-config') return wire('/config', init);
  const kind: Record<string, string> = {
    '/api/verify-model': 'llm',
    '/api/verify-image-provider': 'image',
    '/api/verify-video-provider': 'video',
    '/api/verify-pdf-provider': 'document',
    '/api/provider/probe-models': 'catalogue',
  };
  if (kind[path]) {
    const data = JSON.parse(String(init.body ?? '{}'));
    if (Object.keys(data).some((k) => !['provider', 'model'].includes(k)))
      return new Response(JSON.stringify({ success: false, error: '只允许检查已保存的服务' }), {
        status: 400,
      });
    const r = await wire('/check', {
      method: 'POST',
      body: JSON.stringify({
        kind: kind[path],
        provider: data.provider,
        model: data.model,
        revision,
      }),
    });
    const result = await r.json();
    return new Response(
      JSON.stringify({
        success: r.ok && result.state === 'PASS',
        ...(result.models ? { models: result.models } : {}),
        message: result.state === 'PASS' ? '连接检查通过' : '连接检查未通过；请核对配置和变更记录',
        error: result.state === 'PASS' ? undefined : '连接检查未完成',
      }),
      {
        status: r.ok && result.state === 'PASS' ? 200 : r.status === 200 ? 503 : r.status,
        headers: { 'content-type': 'application/json' },
      },
    );
  }
  if (path.startsWith('/api/'))
    return new Response(JSON.stringify({ success: false, error: '请在教师页面使用此服务' }), {
      status: 501,
      headers: { 'content-type': 'application/json' },
    });
  return rawFetch(input, init);
};
type EventRow = {
  id: string;
  actor_id: string;
  event_kind: string;
  revision: number | null;
  summary: Record<string, unknown>;
  created_at: string;
};
const names: Record<string, string> = {
  llm: '语言模型',
  image: '图像生成',
  video: '视频生成',
  tts: '语音合成',
  asr: '语音识别',
  document: '文档解析',
};
const eventTime = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'Asia/Shanghai',
});
const eventKinds: Record<string, string> = {
  CONFIG_CHANGED: '配置变更',
  CHECK_STARTED: '连接检查',
  CHECK_FINISHED: '连接检查',
};
const eventStates: Record<string, { label: string; tone: string }> = {
  PASS: { label: '通过', tone: 'success' },
  FAILED: { label: '失败', tone: 'failure' },
  UNKNOWN: { label: '待查证', tone: 'pending' },
  RUNNING_OR_UNKNOWN: { label: '进行中／待查证', tone: 'pending' },
};

function eventDescription(event: EventRow) {
  const summary = event.summary;
  const kind = typeof summary.kind === 'string' ? summary.kind : '';
  const provider = typeof summary.provider === 'string' ? summary.provider : '';
  const slots = Array.isArray(summary.slots)
    ? [...new Set(summary.slots.filter((value): value is string => typeof value === 'string'))]
    : [];
  if (event.event_kind === 'CONFIG_CHANGED') {
    const action =
      kind === 'slots'
        ? '调整教学模型分配'
        : kind === 'remove-provider'
          ? '移除服务商'
          : kind === 'provider'
            ? '更新服务商配置'
            : '更新配置';
    return {
      headline: [action, provider].filter(Boolean).join(' · '),
      details: [
        ...(slots.length ? [['涉及模型槽位', slots.join('、')]] : []),
        ...(typeof summary.preset === 'string' ? [['服务商预设', summary.preset]] : []),
        ...(summary.keyChanged === true ? [['密钥', '已更新']] : []),
      ],
    };
  }
  if (event.event_kind === 'CHECK_STARTED' || event.event_kind === 'CHECK_FINISHED') {
    const models = Array.isArray(summary.models)
      ? summary.models.flatMap((model) => (typeof model?.id === 'string' ? [model.id] : []))
      : null;
    return {
      headline:
        [kind === 'catalogue' ? '模型目录' : names[kind], provider].filter(Boolean).join(' · ') ||
        '连接检查',
      details: [
        ...(typeof summary.model === 'string' ? [['模型', summary.model]] : []),
        ...(models ? [['返回模型', models.length ? models.join('、') : '无']] : []),
      ],
    };
  }
  return { headline: '服务变更', details: [] };
}

type HistoryPage = { items: EventRow[]; next: string | null };
const blankHistoryFilters = { event: 'ALL', from: '', through: '' };
type HistoryRequest = { cursors: (string | null)[]; filters: typeof blankHistoryFilters };
function ServiceHistory() {
  const [request, setRequest] = useState<HistoryRequest>({
    cursors: [null],
    filters: blankHistoryFilters,
  });
  const [draft, setDraft] = useState(blankHistoryFilters);
  const [filterError, setFilterError] = useState('');
  const [page, setPage] = useState<(HistoryPage & HistoryRequest) | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const cursor = request.cursors.at(-1);
        const query = new URLSearchParams();
        if (cursor) query.set('cursor', cursor);
        for (const [key, value] of Object.entries(request.filters))
          if (value && value !== 'ALL') query.set(key, value);
        const r = await wire('/events' + (query.size ? '?' + query : ''), {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        });
        if (!r.ok) {
          if (!controller.signal.aborted && (r.status === 401 || r.status === 403)) {
            setPage(null);
            setError(r.status === 401 ? '登录已到期，请重新登录。' : '当前账号无权查看变更记录。');
            return;
          }
          if (!controller.signal.aborted && r.status === 400) {
            setError('请核对操作类型、日期和分页。');
            return;
          }
          throw Error('读取记录失败');
        }
        const data: HistoryPage = await r.json();
        if (!controller.signal.aborted) setPage({ ...data, ...request });
      } catch {
        if (!controller.signal.aborted) setError('读取记录失败，请重试。');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [request]);
  function loadPage(selection: HistoryRequest) {
    setError('');
    setLoading(true);
    setRequest({ cursors: selection.cursors, filters: selection.filters });
  }
  function applyFilters(event: React.FormEvent) {
    event.preventDefault();
    if (loading) return;
    if (draft.from && draft.through && draft.from > draft.through) {
      setFilterError('结束日期不能早于开始日期。');
      return;
    }
    setFilterError('');
    loadPage({ cursors: [null], filters: draft });
  }
  const filtered =
    page && (page.filters.event !== 'ALL' || page.filters.from || page.filters.through);
  const pageNumber = page?.cursors.length ?? 1;
  const description = loading
    ? '正在读取变更记录…'
    : error ||
      (page?.items.length
        ? `第 ${pageNumber} 页 · 本页 ${page.items.length} 条`
        : filtered
          ? '没有符合筛选条件的记录。'
          : '当前空间暂无记录。');
  return (
    <section className="admin-panel service-history" aria-labelledby="service-history-title">
      <header className="service-history-header">
        <div>
          <h2 id="service-history-title">变更记录</h2>
          <p>配置变更与连接检查 · 北京时间</p>
        </div>
        <button
          type="button"
          className="button secondary"
          disabled={loading}
          onClick={() => loadPage(error ? request : { ...request, cursors: [null] })}
        >
          {error ? '重试' : '刷新最新记录'}
        </button>
      </header>
      <div className="academic-filter-toolbar service-history-toolbar">
        <form
          className="management-filters academic-filters service-history-filters"
          onSubmit={applyFilters}
        >
          <label>
            操作类型
            <select
              value={draft.event}
              disabled={loading}
              onChange={(e) => setDraft({ ...draft, event: e.target.value })}
            >
              <option value="ALL">全部操作</option>
              <option value="CONFIG_CHANGED">配置变更</option>
              <option value="CONNECTION_CHECK">连接检查</option>
            </select>
          </label>
          <div className="history-filter-dates">
            {(
              [
                ['from', '开始日期'],
                ['through', '结束日期'],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  type="date"
                  min="1970-01-01"
                  max="9999-12-31"
                  value={draft[key]}
                  disabled={loading}
                  aria-invalid={key === 'through' && !!filterError}
                  onChange={(e) => {
                    setFilterError('');
                    setDraft({ ...draft, [key]: e.target.value });
                  }}
                />
              </label>
            ))}
          </div>
          <div className="academic-filter-actions">
            <button type="submit" disabled={loading}>
              查询
            </button>
            <button
              type="button"
              className="admin-control"
              disabled={loading}
              onClick={() => {
                setDraft(blankHistoryFilters);
                setFilterError('');
                loadPage({ cursors: [null], filters: blankHistoryFilters });
              }}
            >
              重置
            </button>
          </div>
        </form>
        {filterError && (
          <p className="service-history-filter-error" role="alert">
            {filterError}
          </p>
        )}
      </div>
      <p className="service-history-status" role="status">
        {description}
      </p>
      <div aria-busy={loading}>
        {!!page?.items.length && (
          <table className="service-history-table" role="table" aria-label="服务变更记录">
            <thead role="rowgroup">
              <tr role="row">
                {['时间', '操作', '内容', '操作者成员 ID', '配置版本'].map((label) => (
                  <th key={label} role="columnheader" scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup">
              {page.items.map((event) => {
                const date = new Date(event.created_at);
                const { headline, details } = eventDescription(event);
                const state =
                  typeof event.summary.state === 'string'
                    ? eventStates[event.summary.state]
                    : undefined;
                return (
                  <tr key={event.id} role="row">
                    <td role="cell" className="service-history-time">
                      {Number.isFinite(date.getTime()) ? (
                        <time dateTime={date.toISOString()}>{eventTime.format(date)}</time>
                      ) : (
                        '时间未知'
                      )}
                    </td>
                    <td role="cell" className="service-history-kind">
                      {eventKinds[event.event_kind] ?? '其他操作'}
                    </td>
                    <td role="cell" className="service-history-content">
                      <span className="service-history-summary">{headline}</span>
                      {state && (
                        <span className="service-history-tag" data-tone={state.tone}>
                          {state.label}
                        </span>
                      )}
                      {!!details.length && (
                        <details>
                          <summary>查看详情</summary>
                          <dl>
                            {details.map(([label, value]) => (
                              <div key={label}>
                                <dt>{label}</dt>
                                <dd>{value}</dd>
                              </div>
                            ))}
                          </dl>
                        </details>
                      )}
                    </td>
                    <td role="cell" className="service-history-actor">
                      <span className="service-history-mobile-label" aria-hidden="true">
                        操作者成员 ID
                      </span>
                      <code>{event.actor_id}</code>
                    </td>
                    <td role="cell" className="service-history-version">
                      <span className="service-history-mobile-label" aria-hidden="true">
                        配置版本
                      </span>
                      {event.revision ?? '部署默认'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {page && (pageNumber > 1 || page.next) && (
        <nav className="service-history-pagination" aria-label="变更记录分页">
          <button
            type="button"
            disabled={loading || pageNumber === 1}
            onClick={() => loadPage({ ...page, cursors: page.cursors.slice(0, -1) })}
          >
            上一页
          </button>
          <span>第 {pageNumber} 页</span>
          <button
            type="button"
            disabled={loading || !page.next}
            onClick={() => loadPage({ ...page, cursors: [...page.cursors, page.next] })}
          >
            下一页
          </button>
        </nav>
      )}
    </section>
  );
}

function Center() {
  const [section, setSection] = useState('status'),
    [tab, setTab] = useState<ServiceTab>('providers'),
    [view, setView] = useState<ModelSettingsView | null>(null),
    [notice, setNotice] = useState('正在核对管理员权限…'),
    [month, setMonth] = useState(new Date().toISOString().slice(0, 7)),
    [probeKind, setProbeKind] = useState('llm'),
    [probeProvider, setProbeProvider] = useState(''),
    [probeModel, setProbeModel] = useState(''),
    [checking, setChecking] = useState(false);
  const reload = useCallback(async () => {
    const state = await client.load({ fresh: true });
    setView(state.view);
    if (state.view) setNotice('');
    else setNotice(state.phase === 'error' ? (state.error ?? '无访问权限') : '服务中心不可用');
  }, []);
  useEffect(() => {
    void Promise.resolve().then(reload);
    return client.subscribe(() => setView(client.getState().view));
  }, [reload]);
  async function check() {
    setChecking(true);
    try {
      const r = await wire('/check', {
        method: 'POST',
        body: JSON.stringify({
          kind: probeKind,
          provider: probeProvider,
          ...(probeModel ? { model: probeModel } : {}),
          revision,
        }),
      });
      const d = await r.json();
      setNotice(
        r.ok
          ? '连接检查：' +
              ({
                PASS: '通过',
                FAILED: '失败，请核对服务配置',
                UNKNOWN: '结果不确定，请查证原请求',
                RUNNING_OR_UNKNOWN: '原检查仍在运行或待查证',
              }[d.state as string] ?? d.state)
          : (d.error?.message ?? '检查未完成'),
      );
    } catch {
      setNotice('检查结果未收到。原请求标识已保留，重试先查证原记录。');
    } finally {
      setChecking(false);
    }
  }
  const usage = useCallback(() => wire('/usage?month=' + month), [month]);
  return (
    <section className="service-main">
      <h1>服务与运行中心</h1>
      <p className="service-notice" role="status">
        {notice}
      </p>
      <nav className="admin-section-tabs" aria-label="服务中心导航">
        {Object.entries({
          status: '服务状态',
          providers: '服务配置',
          models: '教学模型分配',
          usage: 'AI 用量',
          history: '变更记录',
        }).map(([id, title]) => (
          <button key={id} aria-pressed={id === section} onClick={() => setSection(id)}>
            {title}
          </button>
        ))}
      </nav>
      <div className="service-content">
        {view && (section === 'providers' || section === 'models') && (
          <div className="service-note">
            设置仅作用于当前空间的原生备课、课堂与多模态宿主。已有个人选择保留；部署锁定优先。保存后请检查连接。密钥仅写入服务端。语言模型连接检查会发送一条短测试请求，可能产生少量用量。
          </div>
        )}
        {!view ? (
          <button onClick={() => void reload()}>重新核对</button>
        ) : (
          <>
            {section === 'status' && (
              <>
                <section className="admin-panel">
                  <h2>配置状态</h2>
                  <p>
                    配置版本：{view.revision ?? '尚未保存空间设置'}
                    。此处只检查配置，未自动访问服务商。
                  </p>
                  <div className="admin-table-scroll service-status-table">
                    <table className="admin-data-table">
                      <thead>
                        <tr>
                          <th scope="col">服务</th>
                          <th scope="col">配置状态</th>
                          <th scope="col">管理方式</th>
                          <th scope="col">操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(names).map(([id, name]) => {
                          const slot = view.slots.find((s) => s.slot === id);
                          const state = slot?.effective.status;
                          return (
                            <tr key={id}>
                              <th scope="row">{name}</th>
                              <td>
                                <span
                                  className={
                                    state === 'assigned' ? 'admin-status is-active' : 'admin-status'
                                  }
                                >
                                  {state === 'assigned'
                                    ? '已配置 · 待检查'
                                    : state === 'disabled'
                                      ? '已关闭'
                                      : '未配置或配置无效'}
                                </span>
                              </td>
                              <td>{slot?.locked ? '主机锁定' : '空间可配置'}</td>
                              <td>
                                <button
                                  onClick={() => {
                                    setTab(
                                      id === 'llm'
                                        ? 'providers'
                                        : id === 'document'
                                          ? 'pdf'
                                          : (id as ServiceTab),
                                    );
                                    setSection('providers');
                                  }}
                                >
                                  查看配置
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
                <section className="admin-panel">
                  <h2>连接检查</h2>
                  <p>
                    只检查已保存的提供者。语言模型发送短请求；TTS 合成固定短句；ASR
                    发送一秒静音样本，可能产生少量用量。通过只证明该次连接，实际效果以生成或识别结果为准。
                  </p>
                  <div className="service-check-fields">
                    <label>
                      服务类型{' '}
                      <select
                        aria-label="检查服务类型"
                        value={probeKind}
                        onChange={(e) => {
                          setProbeKind(e.target.value);
                          setProbeProvider('');
                          setProbeModel('');
                        }}
                      >
                        {Object.entries(names).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      已保存提供者{' '}
                      <select
                        aria-label="检查提供者"
                        value={probeProvider}
                        onChange={(e) => {
                          setProbeProvider(e.target.value);
                          setProbeModel('');
                        }}
                      >
                        <option value="">请选择</option>
                        {view.providers
                          .filter(
                            (p) =>
                              p.capabilities[
                                (probeKind === 'llm'
                                  ? 'chat'
                                  : probeKind) as keyof typeof p.capabilities
                              ],
                          )
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.presetName} · {p.id}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      模型{' '}
                      <input
                        aria-label="检查模型"
                        placeholder="语言模型必填；其他可留空"
                        value={probeModel}
                        onChange={(e) => setProbeModel(e.target.value)}
                      />
                    </label>
                    <button
                      className="primary"
                      disabled={checking || !probeProvider || (probeKind === 'llm' && !probeModel)}
                      onClick={() => void check()}
                    >
                      {checking ? '检查中…' : '检查已保存服务'}
                    </button>
                  </div>
                  <p>
                    私有网络和需密钥对的服务由主机配置；完整音频试听／录音识别请在教师多模态页面使用。
                  </p>
                </section>
              </>
            )}
            {(section === 'providers' || section === 'models') && (
              <section className="service-panel admin-panel">
                <p>
                  机构统一配置：供本机构教学使用。教师在本人课程备课工作区保存的个人配置仅供本人使用，不修改此处的机构密钥；部署锁定项仍优先。
                </p>
                <ServerSettingsGate client={client}>
                  {(v, apply) =>
                    section === 'providers' ? (
                      <ModelServicesPanel view={v} apply={apply} tab={tab} onTabChange={setTab} />
                    ) : (
                      <CourseModelMap
                        view={v}
                        apply={apply}
                        onManageProviders={() => setSection('providers')}
                      />
                    )
                  }
                </ServerSettingsGate>
              </section>
            )}
            {section === 'usage' && (
              <section className="admin-panel">
                <h2>本空间 AI 用量</h2>
                <label>
                  月份{' '}
                  <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
                </label>
                <p>
                  只统计带可信空间归属的记录；历史未归属记录及其他空间记录不展示。次数与消耗量不等于费用或正式学习结果。
                </p>
                <UsageDashboard key={month} fetchUsage={usage} />
              </section>
            )}
            {section === 'history' && <ServiceHistory />}
          </>
        )}
      </div>
    </section>
  );
}
createRoot(document.getElementById('admin-services-root')!).render(
  <ThemeProvider>
    <I18nProvider initialLocale="zh-CN" initialResources={zh}>
      <Center />
      <Toaster />
    </I18nProvider>
  </ThemeProvider>,
);

/** Course authoring adapter; execution is the existing OpenMAIC interactive iframe, never this editor. */
import React, { useEffect, useState, useCallback, useRef, useId } from 'react';
import { publishedPlayerHref } from './published-player-link';
type Resource = {
  id: string;
  title: string;
  revision?: string;
  state: string;
  quarantined: boolean;
  teacher: boolean;
  interactive: boolean;
  runtimeHistory?: boolean;
  draft?: { html: string };
  publication?: { id: string; publication_no: number };
};
export const interactiveExample = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>body{font:24px sans-serif;padding:40px;color:#172554}input{width:70%}output{font-weight:bold;color:#4338ca}</style></head><body><h1>欧姆定律：调节电压</h1><p>电阻固定为 6Ω，拖动滑块观察电流。</p><label>电压 U：<input id="voltage" aria-label="电压" type="range" min="0" max="24" value="12"></label><p id="result">电流 I = 2 A</p><p>这是交互演示，不记录作答或成绩。</p><script>const input=document.getElementById('voltage');const result=document.getElementById('result');input.addEventListener('input',()=>{result.textContent='电流 I = '+(Number(input.value)/6).toFixed(2)+' A'});</script></body></html>`;
function InteractiveLivePreview({ base, html }: { base: string; html: string }) {
  const form = useRef<HTMLFormElement>(null);
  const name = 'interactive-preview-' + useId();
  const [csrf, setCsrf] = useState('');
  const [failure, setFailure] = useState('');
  const [preview, setPreview] = useState({ html: '', generation: 0 });
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/zhiban/identity/csrf', {
      headers: { 'x-zhiban-request': 'identity-v1' },
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw Error('预览暂不可用，请检查登录状态后重试。');
        setCsrf((await response.json()).csrfToken);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailure('预览暂不可用，请检查登录状态后重试。');
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const timer = setTimeout(
      () => setPreview((previous) => ({ html, generation: previous.generation + 1 })),
      550,
    );
    return () => clearTimeout(timer);
  }, [html]);
  useEffect(() => {
    if (csrf && preview.html.trim()) form.current?.submit();
  }, [csrf, preview]);
  return (
    <section aria-label="实时预览">
      {failure ? (
        <p role="alert">{failure}</p>
      ) : !html.trim() ? (
        <p>输入 HTML 后将在这里预览。</p>
      ) : null}
      <form ref={form} hidden action={base + '?preview=interactive'} method="post" target={name}>
        <input type="hidden" name="csrf" value={csrf} />
        <textarea hidden name="html" value={preview.html} readOnly />
      </form>
      {preview.html.trim() && (
        <iframe
          key={preview.generation}
          name={name}
          className="interactive-draft-preview"
          title="互动网页实时预览"
          sandbox="allow-scripts"
        />
      )}
    </section>
  );
}
type ChapterFlow = { target?: string; initialTitle: string; returnUrl(id: string): string };
export type InteractiveComposer = { tenant: string; offering: string; close(): void } & (
  | {
      mode: 'create';
      initialTitle: string;
      workbenchUrl?: string;
      saved(id: string, title: string): Promise<void>;
    }
  | { mode: 'edit'; resourceId: string; changed(): Promise<void> }
);
export function InteractiveContentPanel({
  chapter,
  composer,
  resourceLibrary = false,
}: { chapter?: ChapterFlow; composer?: InteractiveComposer; resourceLibrary?: boolean } = {}) {
  const shell = (
    window as Window & {
      zhibanCoursePage?: {
        query: string;
        setDirty(key: string, dirty: boolean, root?: HTMLElement | null): void;
      };
    }
  ).zhibanCoursePage;
  const q = new URLSearchParams(shell?.query ?? location.search),
    tenant = composer?.tenant ?? q.get('tenant')!,
    offering = composer?.offering ?? q.get('offering')!;
  const base = `/api/zhiban/content/${tenant}/offerings/${offering}`;
  const creating = composer?.mode === 'create';
  const target = composer?.mode === 'edit' ? composer.resourceId : chapter?.target;
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<{ body: string; key: string } | null>(null);
  const [resources, setResources] = useState<Resource[]>([]),
    [canEdit, setCanEdit] = useState(false),
    [enabled, setEnabled] = useState<boolean | null>(null),
    [current, setCurrent] = useState<Resource | null>(null),
    [title, setTitle] = useState(creating ? composer.initialTitle : ''),
    [html, setHtml] = useState(''),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(''),
    [preview, setPreview] = useState(false);
  const request = useCallback(
    async (cmd?: unknown) => {
      const headers: Record<string, string> = { 'x-zhiban-request': 'identity-v1' };
      const body = cmd ? JSON.stringify(cmd) : undefined;
      if (cmd) {
        const r = await fetch('/api/zhiban/identity/csrf', { headers, cache: 'no-store' });
        if (!r.ok) throw Error('请返回工作台登录。');
        headers['x-zhiban-csrf'] = (await r.json()).csrfToken;
        headers['Content-Type'] = 'application/json';
        if (composer && body && pending.current?.body !== body)
          pending.current = { body, key: crypto.randomUUID().replaceAll('-', '') };
        headers['x-zhiban-command'] =
          (composer && pending.current?.key) || crypto.randomUUID().replaceAll('-', '');
      }
      const r = await fetch(base, {
        headers,
        cache: 'no-store',
        method: cmd ? 'POST' : 'GET',
        body,
        signal: AbortSignal.timeout(15000),
      });
      const data = await r.json();
      if (!r.ok)
        throw Error(
          data.error?.code === 'OUTCOME_UNKNOWN'
            ? '发布结果待核验；请勿重复发布，当前内容保持隔离。'
            : data.error?.code === 'CONFLICT'
              ? '版本已变化，请保留输入并重新读取比较。'
              : '当前操作不可用，请检查课程权限、HTML限制或发布状态。',
        );
      return data;
    },
    [base, composer],
  );
  const refresh = useCallback(async () => {
    const data = await request();
    setResources(data.resources.filter((r: Resource) => r.interactive));
    setCanEdit(data.canEdit);
    setEnabled(data.interactiveEnabled === true);
    return data.resources as Resource[];
  }, [request]);
  const select = useCallback((r: Resource) => {
    setCurrent(r);
    setTitle(r.title);
    setHtml(r.draft?.html ?? '');
    setDirty(false);
    setPreview(false);
  }, []);
  const open = (r: Resource) => {
    if (dirty && !confirm('放弃未保存的互动 HTML 修改？')) return;
    select(r);
  };
  const act = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      await work();
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void refresh()
      .then((rows) => {
        if (!target) return;
        const resource = rows.find((row) => row.id === target && row.interactive && row.teacher);
        if (resource) select(resource);
        else setNotice('此互动活动已不可编辑，请返回原章节。');
      })
      .catch((e) => setNotice(e.message));
  }, [refresh, select, target]);
  useEffect(() => {
    if (composer) dialog.current?.showModal();
  }, [composer]);
  useEffect(() => {
    shell?.setDirty(
      'interactive',
      dirty || (!!composer && busy),
      dialog.current ?? document.getElementById('interactive-content'),
    );
    return () => shell?.setDirty('interactive', false);
  }, [busy, composer, dirty, shell]);
  const close = () => {
    if (!busy && (!dirty || confirm('放弃未保存的互动 HTML 修改？'))) composer?.close();
  };
  const selectFresh = async (id: string) => {
    const rows = await refresh();
    const r = rows.find((r) => r.id === id && r.interactive && r.teacher);
    if (!r) {
      setCurrent(null);
      setHtml('');
      throw Error('当前互动内容已不可访问。');
    }
    select(r);
  };
  const content = !enabled ? (
    chapter || composer ? (
      <p role="status">
        {notice ||
          (enabled === null ? '正在检查互动活动权限…' : '当前环境未启用互动活动，请联系管理员。')}
      </p>
    ) : null
  ) : (
    <section
      id="interactive-content"
      aria-label="互动内容"
      className={resourceLibrary ? 'resource-interactions' : 'content-card'}
    >
      {!composer && !resourceLibrary && <h2>离线 HTML 互动</h2>}
      <details className="resource-format-help" open={!resourceLibrary || undefined}>
        <summary>互动网页支持范围</summary>
        <p>
          自包含 HTML，最多 64 KiB。支持内联样式及 addEventListener
          脚本；不支持外链、属性事件、图片、音视频、嵌套
          iframe、表单和弹窗。代码只在隔离的原生互动宿主执行；不计完成或成绩。
        </p>
      </details>
      <p role="status">{notice}</p>
      {creating && !canEdit && <p>当前账号无权在本章创建互动网页。</p>}
      <div className={resourceLibrary ? 'resource-list-toolbar' : undefined}>
        {resourceLibrary && <h3>互动列表</h3>}
        <div className={resourceLibrary ? 'resource-actions' : undefined}>
          {!chapter && !composer && (
            <button
              className={resourceLibrary ? 'button secondary' : undefined}
              disabled={busy || dirty}
              onClick={() =>
                void act(async () => {
                  await refresh();
                })
              }
            >
              读取互动内容
            </button>
          )}
          {!composer && canEdit && (!chapter || (!chapter.target && !current)) && (
            <button
              className={resourceLibrary ? 'button primary' : undefined}
              disabled={busy || dirty}
              onClick={() =>
                void act(async () => {
                  const r = await request({
                    type: 'CREATE_INTERACTIVE',
                    title: chapter?.initialTitle || '新互动演示',
                    html: '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><body></body></html>',
                  });
                  await selectFresh(r.id);
                  setNotice('已创建互动草稿；请编辑、保存并显式发布。');
                })
              }
            >
              新建互动草稿
            </button>
          )}
        </div>
      </div>
      {resourceLibrary && resources.length === 0 && (
        <div className="resource-empty">
          <h4>暂无互动内容</h4>
        </div>
      )}
      {!chapter &&
        !composer &&
        resources.map((r) => (
          <article key={r.id}>
            <h3>{r.title}</h3>
            <p>
              {r.state === 'PUBLISHED' ? '已发布' : r.state === 'WITHDRAWN' ? '已撤回' : '草稿'}{' '}
              {r.publication && `· 发布版本 ${r.publication.publication_no}`}{' '}
              {r.quarantined && '· 结果待核验，保持隔离'}
            </p>
            {r.teacher && (
              <button disabled={busy || r.quarantined} onClick={() => open(r)}>
                编辑互动草稿
              </button>
            )}
            {r.state === 'PUBLISHED' && !r.quarantined && r.publication && (
              <a href={publishedPlayerHref(tenant, offering, r.id, r.publication.id)}>
                打开已发布互动
              </a>
            )}
            {r.runtimeHistory && <a href={`${base}/resources/${r.id}/records`}>查看作答关联记录</a>}
          </article>
        ))}
      {(current?.teacher || (creating && canEdit)) && (
        <fieldset
          className={composer ? 'interactive-compose-fields' : undefined}
          disabled={busy || current?.quarantined}
        >
          <legend>互动草稿编辑</legend>
          <label>
            互动标题
            <input
              aria-label="互动标题"
              value={title}
              maxLength={120}
              onChange={(e) => {
                setTitle(e.target.value);
                setDirty(true);
              }}
            />
          </label>
          {composer && (
            <div className="interactive-compose-tools">
              <button type="button" aria-expanded={preview} onClick={() => setPreview(!preview)}>
                {preview ? '收起预览' : '开启实时预览'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (html.trim() && !confirm('用欧姆定律示例替换当前 HTML？')) return;
                  setHtml(interactiveExample);
                  setDirty(true);
                }}
              >
                载入欧姆定律示例
              </button>
            </div>
          )}
          <div className={composer && preview ? 'interactive-source-split' : undefined}>
            <label>
              互动 HTML
              <textarea
                aria-label="互动 HTML"
                placeholder="输入或粘贴自包含的 HTML、CSS 和 JavaScript"
                rows={16}
                value={html}
                onChange={(e) => {
                  setHtml(e.target.value);
                  setDirty(true);
                }}
              />
            </label>
            {composer && preview && <InteractiveLivePreview base={base} html={html} />}
          </div>
          {!creating && <p>{dirty ? '互动草稿未保存' : '互动草稿已保存'}</p>}
          <button
            disabled={!title.trim() || !html.trim()}
            onClick={() =>
              void act(async () => {
                if (creating) {
                  const name = title.trim();
                  const r = await request({ type: 'CREATE_INTERACTIVE', title: name, html });
                  setDirty(false);
                  await composer.saved(r.id, name);
                  composer.close();
                  return;
                }
                if (!current) return;
                await request({
                  type: 'SAVE_INTERACTIVE',
                  id: current.id,
                  revision: current.revision,
                  title: title.trim(),
                  html,
                });
                await selectFresh(current.id);
                if (composer?.mode === 'edit') await composer.changed();
                setNotice('互动草稿已保存；旧发布版本保持原样。');
              })
            }
          >
            {creating ? '保存并加入章节' : '保存互动草稿'}
          </button>
          {current && (!composer || ['PUBLISHED', 'WITHDRAWN'].includes(current.state)) && (
            <>
              <button
                disabled={dirty}
                onClick={() =>
                  void act(async () => {
                    if (composer && !confirm('将当前保存的互动草稿发布给学生？')) return;
                    await request({
                      type: 'PUBLISH_CONTENT',
                      id: current.id,
                      revision: current.revision,
                    });
                    await selectFresh(current.id);
                    if (composer?.mode === 'edit') await composer.changed();
                    setNotice('互动版本已发布，可在课程目录编排并由学生打开。');
                  })
                }
              >
                {composer ? '发布保存版本' : '发布互动版本'}
              </button>
              {chapter &&
                !busy &&
                !dirty &&
                !current.quarantined &&
                current.state === 'PUBLISHED' && (
                  <a className="button secondary" href={chapter.returnUrl(current.id)}>
                    返回章节并加入目录
                  </a>
                )}
              {current.state === 'PUBLISHED' && (
                <button
                  disabled={dirty}
                  onClick={() =>
                    void act(async () => {
                      if (composer && !confirm('撤回当前互动发布？学生将无法继续打开此版本。'))
                        return;
                      await request({
                        type: 'WITHDRAW_CONTENT',
                        id: current.id,
                        revision: current.revision,
                      });
                      await selectFresh(current.id);
                      if (composer?.mode === 'edit') await composer.changed();
                      setNotice('互动发布已撤回。');
                    })
                  }
                >
                  撤回互动发布
                </button>
              )}
            </>
          )}
        </fieldset>
      )}
    </section>
  );
  if (!composer) return content;
  const workbenchUrl = creating ? composer.workbenchUrl : undefined;
  return (
    <dialog
      ref={dialog}
      className="lecture-compose interactive-compose"
      aria-labelledby="interactive-compose-heading"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <h2 id="interactive-compose-heading">{creating ? '新建互动网页' : '编辑互动网页'}</h2>
      {workbenchUrl && canEdit && enabled && (
        <button
          type="button"
          className="button primary"
          disabled={busy}
          onClick={() => {
            if (dirty && !confirm('放弃此弹窗中尚未保存的修改，打开原生互动工作台？')) return;
            shell?.setDirty('interactive', false);
            location.assign(workbenchUrl);
          }}
        >
          打开 OpenMAIC 原生互动工作台
        </button>
      )}
      {creating && (
        <p>
          可在原生工作台用教学需求生成互动场景，或在下方输入自己的
          HTML。保存后加入章节草稿，发布本章后学生可见。
        </p>
      )}
      {content}
      <button disabled={busy} onClick={close}>
        {creating ? '取消' : '关闭'}
      </button>
    </dialog>
  );
}

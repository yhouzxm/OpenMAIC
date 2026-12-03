/** Course navigation/authorization adapter. The three-pane workspace and all editors are upstream. */
import { suppressGlobalLegacyImport } from '@/lib/persistence/browser-host-policy';
import React, { useEffect, useState } from 'react';
import { chapterAuthoringContext } from './chapter-authoring-context';
import { createRoot } from 'react-dom/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import {
  SearchParamsContext,
  PathnameContext,
  PathParamsContext,
} from 'next/dist/shared/lib/hooks-client-context.shared-runtime';
import { WorkspaceShell } from '@/components/workbench/workspace/WorkspaceShell';
import { I18nProvider } from '@/lib/hooks/use-i18n';
import { ThemeProvider } from '@/lib/hooks/use-theme';
import { Toaster } from '@/components/ui/sonner';
import { AgentRegistryInit } from '@/components/agent-registry-init';
import { ModelSettingsInit } from '@/components/model-settings-init';
import { useStageStore, flushStageSave, hasPendingStageDocumentChanges } from '@/lib/store/stage';
import zh from '@/lib/i18n/locales/zh-CN.json';
suppressGlobalLegacyImport();
window.addEventListener('beforeunload', (event) => {
  const stage = useStageStore.getState().stage;
  if (stage && hasPendingStageDocumentChanges(stage.id)) {
    event.preventDefault();
    event.returnValue = '';
  }
});
const initial = new URLSearchParams(location.search),
  tenant = initial.get('tenant'),
  offering = initial.get('offering'),
  returnCourse = initial.get('returnCourse');
const chapter = chapterAuthoringContext(initial);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
if (!uuid.test(tenant ?? '') || !uuid.test(offering ?? '')) throw Error('Invalid course context');
const base = `/api/zhiban/authoring/${tenant}/offerings/${offering}`;
const originalFetch = window.fetch.bind(window);
const nativeUrl = (input: string | URL) => {
  const u = new URL(input, location.origin);
  if (
    u.origin === location.origin &&
    u.pathname.startsWith('/api/') &&
    !u.pathname.startsWith('/api/zhiban/')
  )
    u.pathname = base + '/native' + u.pathname;
  return u;
};
// This isolated document owns the upstream network adapter; no portal/global fetch is changed.
window.fetch = async (input, init) => {
  const req = new Request(input instanceof Request ? input : nativeUrl(input), init);
  const u = nativeUrl(req.url),
    headers = new Headers(req.headers);
  if (u.origin === location.origin && u.pathname.startsWith('/api/zhiban/')) {
    headers.set('x-zhiban-request', 'identity-v1');
    if (!['GET', 'HEAD'].includes(req.method)) {
      const csrf = await originalFetch('/api/zhiban/identity/csrf', {
        headers: { 'x-zhiban-request': 'identity-v1' },
        cache: 'no-store',
      });
      if (!csrf.ok) throw Error('登录已失效');
      headers.set('x-zhiban-csrf', (await csrf.json()).csrfToken);
    }
  }
  return originalFetch(u, {
    method: req.method,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
    signal: req.signal,
    ...(!['GET', 'HEAD'].includes(req.method) ? { body: await req.arrayBuffer() } : {}),
  });
};
const NativeEventSource = window.EventSource;
window.EventSource = class extends NativeEventSource {
  constructor(url: string | URL, options?: EventSourceInit) {
    super(nativeUrl(url), options);
  }
};
const savedPush = history.pushState.bind(history),
  savedReplace = history.replaceState.bind(history);
function scopedUrl(raw: string | URL | null | undefined) {
  const u = new URL(raw ?? location.href, location.origin);
  if (
    u.origin === location.origin &&
    (u.pathname === '/workspace' || u.pathname.startsWith('/classroom/'))
  ) {
    if (u.pathname.startsWith('/classroom/'))
      u.searchParams.set('course', u.pathname.split('/').pop()!);
    u.pathname = '/zhiban/native-workbench';
  }
  if (u.pathname === '/zhiban/native-workbench') {
    u.searchParams.set('tenant', tenant!);
    u.searchParams.set('offering', offering!);
    if (returnCourse) u.searchParams.set('returnCourse', returnCourse);
    if (chapter) u.searchParams.set('returnChapter', initial.get('returnChapter')!);
    if (chapter?.isPbl) u.searchParams.set('chapterActivity', 'pbl');
    if (chapter?.isInteractive) u.searchParams.set('chapterActivity', 'interactive');
  }
  return u;
}
history.pushState = (state, unused, url) => {
  savedPush(state, unused, scopedUrl(url));
  window.dispatchEvent(new PopStateEvent('popstate'));
};
history.replaceState = (state, unused, url) => {
  savedReplace(state, unused, scopedUrl(url));
};
const router = {
  bfcacheId: crypto.randomUUID(),
  back: () => history.back(),
  forward: () => history.forward(),
  refresh: () => window.dispatchEvent(new PopStateEvent('popstate')),
  push: (url: string) => history.pushState(null, '', url),
  replace: (url: string) => {
    history.replaceState(null, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
  },
  prefetch: async () => {},
};
async function command(type: string, stageId: string, sourceDigest?: string, sceneId?: string) {
  const r = await fetch(base + '/snapshot', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, stageId, sourceDigest, sceneId }),
  });
  const v = await r.json();
  if (!r.ok)
    throw Error(
      v.error?.code === 'CONFLICT'
        ? '课件或资产已变化，请重新预览后采用。'
        : v.error?.code === 'FORBIDDEN'
          ? '当前课程备课权限已变化。'
          : (v.error?.code ?? '操作未完成'),
    );
  return v;
}
function Adoption() {
  const stage = useStageStore((s) => s.stage);
  return <AdoptionControls key={stage?.id ?? 'empty'} />;
}
const sceneTypeLabels = { slide: '幻灯片', quiz: '测验', interactive: '互动活动', pbl: '自主 PBL' };

function AdoptionControls() {
  const scenes = useStageStore((s) => s.scenes);
  const [sceneId, setSceneId] = useState('');
  const stage = useStageStore((s) => s.stage),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [preview, setPreview] = useState<{
      sourceDigest: string;
      scenes: { type: string }[];
      assets: unknown[];
    } | null>(null),
    [resource, setResource] = useState<string | null>(null);
  const interactiveChapter = chapter?.isInteractive === true;
  const eligibleScenes = interactiveChapter
    ? scenes.filter((scene) => scene.type === 'interactive')
    : scenes;
  const eligibleSelection =
    !interactiveChapter || eligibleScenes.some((scene) => scene.id === sceneId);
  const run = async (adopt = false) => {
    if (!stage || busy || !eligibleSelection) return;
    setBusy(true);
    try {
      await flushStageSave();
      if (hasPendingStageDocumentChanges(stage.id))
        throw Error('课件仍有未保存修改，请保留当前页面并重试保存后核对。');
      if (adopt) {
        if (!preview) throw Error('请先核对采用范围');
        const v = await command('ADOPT', stage.id, preview.sourceDigest, sceneId || undefined);
        if (chapter?.isInteractive) {
          location.assign(chapter.attach(v.id));
          return;
        }
        setResource(v.id);
        setNotice('已采用为课程草稿。请核对后显式发布；编辑源仍保留，后续采用会创建独立草稿。');
      } else {
        setPreview(null);
        const v = await command('PREVIEW', stage.id, undefined, sceneId || undefined);
        if (interactiveChapter && (v.scenes.length !== 1 || v.scenes[0].type !== 'interactive'))
          throw Error('请选择一个互动网页场景。');
        if (
          chapter?.isPbl &&
          (!v.scenes.length || v.scenes.some((scene: { type: string }) => scene.type !== 'pbl'))
        )
          throw Error('请选择仅含 PBL 场景的课件，再核对并采用。');
        setPreview(v);
        setNotice(`已核对 ${v.scenes.length} 个场景、${v.assets.length} 份资产。`);
      }
    } catch (e) {
      if (adopt) setPreview(null);
      setNotice(e instanceof Error ? e.message : '操作未完成');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="native-adoption" aria-label="课程采用与发布" aria-busy={busy}>
      <a
        onClick={async (e) => {
          e.preventDefault();
          const href = e.currentTarget.href;
          try {
            await flushStageSave();
            if (stage && hasPendingStageDocumentChanges(stage.id))
              throw Error('尚有未保存修改，请保留当前页面重试。');
            location.assign(href);
          } catch (error) {
            setNotice(error instanceof Error ? error.message : '保存未完成');
          }
        }}
        href={
          chapter?.back ??
          (returnCourse
            ? `/zhiban/teacher/courses/${returnCourse}/resources?space=${tenant}&offering=${offering}`
            : `/zhiban?space=${tenant}`)
        }
      >
        {chapter ? '← 返回原章节' : '← 返回课程'}
      </a>
      <strong>
        {interactiveChapter
          ? '章节活动 · 原生互动工作台'
          : chapter?.isPbl
            ? '章节活动 · 自主 PBL'
            : '原生备课工作台'}
      </strong>
      {interactiveChapter && (
        <span>
          在原生工作台创建或编辑场景，选择一个可离线运行的互动网页带回章节。发布本章后学生可见。
        </span>
      )}
      {chapter?.isPbl && <span>选择一个 PBL 场景，或采用仅含 PBL 的整份课件。</span>}
      <a
        href={`/zhiban/native-services?tenant=${tenant}&offering=${offering}`}
        onClick={async (e) => {
          e.preventDefault();
          const href = e.currentTarget.href;
          try {
            await flushStageSave();
            if (stage && hasPendingStageDocumentChanges(stage.id))
              throw Error('尚有未保存修改，请稍后重试。');
            location.assign(href);
          } catch (error) {
            setNotice((error as Error).message);
          }
        }}
      >
        资料与多模态服务
      </a>
      <a
        href={`/zhiban/native-archive?tenant=${tenant}&offering=${offering}${stage ? '&stage=' + encodeURIComponent(stage.id) : ''}`}
        onClick={async (e) => {
          e.preventDefault();
          const href = e.currentTarget.href;
          try {
            await flushStageSave();
            if (stage && hasPendingStageDocumentChanges(stage.id))
              throw Error('尚有未保存修改，请稍后重试。');
            location.assign(href);
          } catch (error) {
            setNotice((error as Error).message);
          }
        }}
      >
        课件归档与恢复
      </a>
      <label>
        采用范围
        <select
          aria-label="采用范围"
          value={sceneId}
          disabled={busy}
          onChange={(e) => {
            setSceneId(e.target.value);
            setPreview(null);
            setResource(null);
            setNotice('');
          }}
        >
          <option value="">{interactiveChapter ? '选择一个互动网页场景' : '整份课件'}</option>
          {eligibleScenes.map((scene) => (
            <option key={scene.id} value={scene.id}>
              {scene.title} · {sceneTypeLabels[scene.type]}
            </option>
          ))}
        </select>
      </label>
      <button
        className="adoption-check"
        disabled={!stage || busy || !eligibleSelection}
        onClick={() => run()}
      >
        {interactiveChapter || sceneId ? '核对所选场景' : '核对完整课件'}
      </button>
      <button
        className="adoption-primary"
        disabled={!stage || !preview || busy || !eligibleSelection}
        onClick={() => run(true)}
      >
        {interactiveChapter ? '保存所选场景到章节' : '采用为课程草稿'}
      </button>
      {resource && (
        <a
          href={`/zhiban/native-review?tenant=${tenant}&offering=${offering}&resource=${resource}${chapter?.suffix ?? ''}`}
        >
          {chapter ? '审核草稿并返回章节 →' : '审核并发布草稿 →'}
        </a>
      )}
      <p role="status" aria-live="polite" aria-atomic="true">
        {notice}
      </p>
    </section>
  );
}
function Root() {
  const [search, setSearch] = useState(new URLSearchParams(location.search)),
    [ready, setReady] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    const f = () => setSearch(new URLSearchParams(location.search));
    addEventListener('popstate', f);
    fetch(base)
      .then((r) => {
        if (!r.ok) throw Error('当前课程不可备课，请确认登录及任教关系。');
        setReady(true);
      })
      .catch((e) => setError(e.message));
    return () => removeEventListener('popstate', f);
  }, []);
  if (error)
    return (
      <p role="alert">
        {error} <a href={`/zhiban?space=${tenant}`}>返回工作台</a>
      </p>
    );
  if (!ready) return <p>正在核对课程备课权限…</p>;
  return (
    <AppRouterContext.Provider value={router}>
      <SearchParamsContext.Provider value={search}>
        <PathnameContext.Provider value="/workspace">
          <PathParamsContext.Provider value={{}}>
            <ThemeProvider>
              <I18nProvider initialLocale="zh-CN" initialResources={zh}>
                <ModelSettingsInit />
                <AgentRegistryInit />
                <p className="px-4 py-2 text-sm text-muted-foreground">
                  服务设置仅保存到本人当前课程备课工作区。机构服务显示为只读共享默认；个人服务及密钥不对其他教师或学生公开，部署锁定项优先。
                </p>
                <Adoption />
                <WorkspaceShell />
                <Toaster />
              </I18nProvider>
            </ThemeProvider>
          </PathParamsContext.Provider>
        </PathnameContext.Provider>
      </SearchParamsContext.Provider>
    </AppRouterContext.Provider>
  );
}
createRoot(document.getElementById('native-workbench-root')!).render(<Root />);

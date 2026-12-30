import { retryLectureImages } from './lecture-image-retry';
import { LectureNavigation } from './lecture-navigation';
import { lectureShareHref, readLectureShare } from './lecture-share';
import {
  isLecture,
  lectureFromText,
  readLecture,
  readLecturePage,
  renderLecture,
  splitLecture,
} from '@/lib/zhiban/domain/content/lecture';
import { LectureEditor, type InlineImage } from './lecture-editor';
import { InteractiveContentPanel, type InteractiveComposer } from './interactive-client';
import { publishedPlayerHref } from './published-player-link';
import { CourseMaterials } from './material-client';
import { CourseLearningCenter, learningCenterRoute } from './learning-center-client';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowLeft, BookOpen, FileText, FolderOpen, LayoutGrid, Plus } from 'lucide-react';
import { SlideCanvas } from '@openmaic/renderer';
import {
  createEditorHistory,
  createEditorTransaction,
  applyEditorTransaction,
  undoEditorTransaction,
  redoEditorTransaction,
  type EditorHistory,
  type EditorOperation,
} from '@openmaic/editor/core';
const coursePage = (
  window as Window & {
    zhibanCoursePage?: {
      query: string;
      ready: Promise<boolean>;
      setDirty(key: string, dirty: boolean, root?: HTMLElement | null): void;
    };
  }
).zhibanCoursePage;
type AuthorFlow = {
  action: string;
  adopted: boolean;
  chapter: string;
  kind: string;
  target?: string;
  initialTitle: string;
  interactive: boolean;
  backUrl: string;
  returnUrl(id: string): string;
};
const incomingAuthorFlow =
  (
    window as Window & { zhibanCurriculum?: { flow(): AuthorFlow | null } }
  ).zhibanCurriculum?.flow() ?? null;
const authorFlow = incomingAuthorFlow?.kind === 'MATERIAL' ? null : incomingAuthorFlow;
const params = new URLSearchParams(coursePage?.query ?? location.search),
  tenant = params.get('tenant'),
  offering = params.get('offering');
const base = `/api/zhiban/content/${tenant}/offerings/${offering}`;
async function lectureImagePng(file: File): Promise<File> {
  if (file.size > 12 * 1024 * 1024) throw new Error('插图原文件最多 12 MiB。');
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const tag = (start: number, end: number) => String.fromCharCode(...header.slice(start, end));
  if (
    tag(0, 8) !== '\x89PNG\r\n\x1a\n' &&
    !(header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) &&
    !['GIF87a', 'GIF89a'].includes(tag(0, 6)) &&
    !(tag(0, 4) === 'RIFF' && tag(8, 12) === 'WEBP')
  )
    throw new Error('请选择有效的 PNG、JPEG、WebP 或 GIF 图片。');
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('无法读取这张图片，请检查文件是否完整。');
  });
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(
      1,
      4096 / Math.max(bitmap.width, bitmap.height),
      Math.sqrt(4194304 / (bitmap.width * bitmap.height)),
    );
    canvas.width = Math.max(1, Math.floor(bitmap.width * scale));
    canvas.height = Math.max(1, Math.floor(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('当前浏览器无法处理图片。');
    for (;;) {
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!png) throw new Error('图片转换失败。');
      if (png.size <= 4194304) return new File([png], file.name, { type: 'image/png' });
      canvas.width = Math.max(1, Math.floor(canvas.width * 0.75));
      canvas.height = Math.max(1, Math.floor(canvas.height * 0.75));
    }
  } finally {
    bitmap.close();
  }
}
type DraftSlide = import('@/lib/zhiban/infrastructure/content/model').Draft['slides'][number];
type CanvasElement = EditorHistory['present']['canvas']['elements'][number];
type ResourceRow = {
  publication?: { publication_no: number } | null;
  revision?: string;
  id: string;
  title: string;
  state: string;
  interactive?: boolean;
  quarantined?: boolean;
  teacher?: boolean;
  draft?: { slides: DraftSlide[] };
};
const errors: Record<string, string> = {
  FORBIDDEN: '当前登录、任教或选课资格不允许此操作。',
  CONFLICT: '内容已变化，请保留输入，刷新列表后重新打开比较。',
  OUTCOME_UNKNOWN: '发布结果待核验，请勿重复发布；草稿暂时锁定。',
  INVALID_INPUT:
    '请检查内容、布局和 PNG 格式（8 位 RGB/RGBA、非交错、最多 4096 边长及 约419 万像素）。',
  TOO_LARGE: '图片最多 4 MiB；每份内容及发布版本合计最多 32 MiB。',
  UNSUPPORTED_MEDIA_TYPE: '仅支持 PNG 图片。',
  INVALID_STATE: '当前内容状态不允许此操作。',
  UNAUTHENTICATED: '请返回工作台登录。',
};
async function request(path = base, cmd?: object, key?: string, publicationId?: string) {
  const headers: Record<string, string> = { 'x-zhiban-request': 'identity-v1' };
  const pinned = /^#classroom-resource-([0-9a-f-]{36})-([1-9][0-9]{0,14})-([0-9a-f-]{36})$/.exec(
    location.hash,
  );
  if (!cmd && pinned && path === `${base}/resources/${pinned[1]}/preview?source=published`)
    headers['x-zhiban-publication-version'] = pinned[2];
  if (publicationId) headers['x-zhiban-publication-id'] = publicationId;
  if (cmd) {
    const csrf: { csrfToken: string } = await request('/api/zhiban/identity/csrf');
    headers['x-zhiban-csrf'] = csrf.csrfToken;
    headers['Content-Type'] = 'application/json';
    headers['x-zhiban-command'] = key ?? crypto.randomUUID().replaceAll('-', '');
  }
  const fetchContent = () =>
    fetch(path, {
      headers,
      cache: 'no-store',
      method: cmd ? 'POST' : 'GET',
      body: cmd ? JSON.stringify(cmd) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  let r = await fetchContent();
  if (!cmd && r.status === 503) {
    await r.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, 350));
    r = await fetchContent();
  }
  const data = await r.json();
  if (!r.ok)
    throw Object.assign(
      new Error(errors[data.error?.code] ?? '教学内容暂时不可用，请查看当前操作结果。'),
      { status: r.status },
    );
  return data;
}
const slide = (s: DraftSlide): EditorHistory['present'] => ({
  type: 'slide',
  canvas: {
    id: s.id,
    viewportSize: 960,
    viewportRatio: 0.5625,
    elements: s.elements.map((e) => ({
      id: e.id,
      ...(e.assetId
        ? { type: 'image', src: `asset:${e.assetId}`, fixedRatio: true }
        : {
            type: 'text',
            content: e.text ?? '',
            defaultFontName: 'sans-serif',
            defaultColor: '#111111',
          }),
      left: e.x,
      top: e.y,
      width: e.width,
      height: e.height,
      rotate: 0,
    })),
    background: { type: 'solid', color: '#ffffff' },
    theme: {
      backgroundColor: '#ffffff',
      themeColors: ['#111111'],
      fontColor: '#111111',
      fontName: 'sans-serif',
    },
  },
});
const dto = (h: any) => ({
  id: h.present.canvas.id,
  elements: h.present.canvas.elements.map((e: any) => ({
    id: e.id,
    ...(e.type === 'image' ? { assetId: e.src.slice(6) } : { text: e.content }),
    x: e.left,
    y: e.top,
    width: e.width,
    height: e.height,
  })),
});
const invalidLectureText = '正文每页最多 2000 字符，不支持 <、> 或 &。';
const validText = (text: string) =>
  text.length <= 2000 &&
  text.isWellFormed() &&
  !/[<>&\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(text);

const lectureText = (text: string) => ({
  id: uuid7(),
  type: 'text' as const,
  left: 30,
  top: 30,
  width: 900,
  height: 510,
  rotate: 0,
  content: text,
  defaultFontName: 'sans-serif',
  defaultColor: '#111111',
});

function lectureOperations(
  value: string,
  elements: readonly CanvasElement[] = [],
  start = elements.length,
  end = start,
) {
  const parts = isLecture(value) ? splitLecture(value) : [value];
  return [
    ...parts.flatMap<EditorOperation>((content, index) => {
      const position = start + index;
      if (position < end) {
        const current = elements[position];
        return current.type === 'text' && current.content === content
          ? []
          : [{ type: 'text.updateContent', elementId: current.id, content }];
      }
      return [
        {
          type: 'element.add',
          index: position,
          element: {
            ...lectureText(content),
            ...(index > 0 ? { left: 0, top: 0, width: 1, height: 1 } : {}),
          },
        },
      ];
    }),
    ...elements.slice(start + parts.length, end).map((element) => ({
      type: 'element.delete' as const,
      elementId: element.id,
    })),
  ];
}

function LectureBody({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onChange(value: string): boolean | void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const editor = ref.current;
    if (editor && editor.innerText !== value) editor.textContent = value;
  }, [value]);
  return (
    <div className="lecture-body-field">
      <span>{label}</span>
      <div
        ref={ref}
        className="lecture-body"
        role="textbox"
        aria-label={label}
        aria-multiline="true"
        aria-disabled={disabled}
        contentEditable={disabled ? false : 'plaintext-only'}
        onInput={(event) => {
          const editor = event.currentTarget;
          if (onChange(editor.innerText) === false) editor.textContent = value;
        }}
      />
      <small>{value.length} / 2000 字符</small>
    </div>
  );
}

function valid(s: any) {
  if (s.elements.length > 32)
    throw new Error('本页正文、图片和版面元素已达容量上限。请缩减内容或另加一页。');
  for (const e of s.elements) {
    if (
      (!e.assetId && !validText(e.text)) ||
      ![e.x, e.y, e.width, e.height].every(Number.isSafeInteger) ||
      e.x < 0 ||
      e.y < 0 ||
      e.width < 1 ||
      e.height < 1 ||
      e.x + e.width > 960 ||
      e.y + e.height > 540
    )
      throw new Error(errors.INVALID_INPUT);
  }
  readLecturePage(s.elements.map((element: DraftSlide['elements'][number]) => element.text));
}
const navigationHtml = new WeakMap<object, string | null>();

function lecturePageHtml(canvas: { elements: { type: string; content?: string }[] }) {
  const cached = navigationHtml.get(canvas);
  if (cached !== undefined) return cached;
  const rich = readLecturePage(
    canvas.elements.map((element) => (element.type === 'text' ? element.content : undefined)),
  );
  const html = rich ? renderLecture(rich.doc) : null;
  navigationHtml.set(canvas, html);
  return html;
}

function isNativeDraft(d: { slides?: { elements?: { text?: string }[] }[] }) {
  return (
    d.slides?.length === 1 &&
    d.slides[0].elements?.[0]?.text?.startsWith('原生完整课件 · 来源 SHA256 ')
  );
}

type ChapterComposer = {
  tenant: string;
  offering: string;
  close(): void;
} & (
  | { mode: 'create'; initialTitle: string; saved(id: string, title: string): Promise<void> }
  | { mode: 'edit'; resourceId: string; changed(): Promise<void> }
);

type ChapterReader = {
  tenant: string;
  offering: string;
  resourceId: string;
  publicationId: string;
};

function ReadingMark({
  reader,
  page,
  count,
  jump,
}: {
  reader: ChapterReader;
  page: number;
  count: number;
  jump: (n: number) => void;
}) {
  type Mark = { revision: string; position: number; version: string; kind: string; target: string };
  const [mark, setMark] = useState<Mark | null>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const endpoint = '/api/zhiban/workspace/' + reader.tenant + '/study';
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    request(endpoint + '?action=MARKERS&offering=' + reader.offering)
      .then(({ markers }) => {
        if (active) {
          setMark(
            markers.find((m: Mark) => m.kind === 'READ' && m.target === reader.resourceId) ?? null,
          );
          setMessage('');
        }
      })
      .catch((e) => {
        if (active && e.status !== 403) setMessage('暂时无法同步位置，仍可阅读。');
      });
    return () => {
      active = false;
    };
  }, [endpoint, reader.offering, reader.resourceId, retry]);
  const save = async () => {
    if (mark === undefined || busy) return;
    setBusy(true);
    try {
      const value = {
        action: 'MARK',
        kind: 'READ',
        offering: reader.offering,
        target: reader.resourceId,
        version: reader.publicationId,
        position: page + 1,
        step: null,
        startsAt: null,
        minutes: null,
        revision: mark?.revision ?? null,
      };
      const res = await request(endpoint, value);
      setMark({ ...value, revision: res.revision });
      setMessage('已保存第 ' + value.position + ' 页，换设备后可从此页继续。');
    } catch {
      setMark(undefined);
      setMessage('未确认保存，可能已在其他设备更新，请重新读取。');
    } finally {
      setBusy(false);
    }
  };
  if (mark === undefined && !message) return null;
  return (
    <div className="hub-actions" aria-label="本人阅读位置">
      {mark &&
        (mark.version === reader.publicationId && mark.position <= count ? (
          <button type="button" onClick={() => jump(mark.position - 1)}>
            继续阅读第 {mark.position} 页
          </button>
        ) : (
          <span>讲义已换版，请从本章重新定位。</span>
        ))}
      {mark === undefined ? (
        <button type="button" onClick={() => setRetry((n) => n + 1)}>
          重新读取位置
        </button>
      ) : (
        <button type="button" disabled={busy} onClick={save}>
          保存阅读位置
        </button>
      )}
      <span role="status">{message}</span>
    </div>
  );
}

function App({ composer, reader }: { composer?: ChapterComposer; reader?: ChapterReader }) {
  const chapter = composer ?? reader;
  const base = chapter
    ? `/api/zhiban/content/${chapter.tenant}/offerings/${chapter.offering}`
    : `/api/zhiban/content/${tenant}/offerings/${offering}`;
  const editingInChapter = composer?.mode === 'edit';
  const initialTitle =
    composer?.mode === 'create' ? composer.initialTitle : (authorFlow?.initialTitle ?? '');
  const composeDialog = useRef<HTMLDialogElement>(null);
  const [sourceDirty, setSourceDirty] = useState(false);
  const [chapterContext, setChapterContext] = useState<{
    title: string;
    publicationNo: number;
  } | null>(null);
  const [contextError, setContextError] = useState('');
  useEffect(() => {
    if (!authorFlow?.adopted) return;
    let active = true;
    request(`/api/zhiban/learning/${tenant}/offerings/${offering}/outline`)
      .then((data) => {
        const chapter = data.chapters.find((c: { id: string }) => c.id === authorFlow.chapter);
        if (!chapter || !data.canManageContent) throw Error('原章节已移除或无编辑权限。');
        if (active) setChapterContext({ title: chapter.title, publicationNo: data.publicationNo });
      })
      .catch((error) => {
        if (active) setContextError(error.message);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (composer) composeDialog.current?.showModal();
  }, [composer]);
  const lectureScope = useRef<HTMLElement>(null);
  const readerPage = useRef<HTMLDivElement>(null);
  const [shareHash, setShareHash] = useState(
    location.pathname === '/zhiban/content' ? location.hash : '',
  );
  const isSharedReader = !reader && shareHash.startsWith('#lecture-');
  const [nativeReader, setNativeReader] = useState(false);
  const shareTarget = useMemo(() => readLectureShare(shareHash), [shareHash]);
  const [loginRequired, setLoginRequired] = useState(false);
  const [shareEpoch, setShareEpoch] = useState(0);
  const [sharedHeading, setSharedHeading] = useState<{ page: number; index: number }>();
  const [resourceSection, setResourceSection] = useState(
    incomingAuthorFlow?.kind === 'MATERIAL' || location.hash.startsWith('#material-')
      ? 'materials'
      : 'lectures',
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [listed, setListed] = useState(false);
  const [list, setList] = useState<any>({ resources: [], canEdit: false }),
    [current, setCurrent] = useState<any>(null),
    [title, setTitle] = useState(''),
    [histories, setHistories] = useState<any[]>([]),
    [page, setPage] = useState(0),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [dirty, setDirty] = useState(false),
    [newTitle, setNewTitle] = useState(initialTitle),
    [newBody, setNewBody] = useState(''),
    [pngFile, setPngFile] = useState<File | null>(null),
    [pngAssets, setPngAssets] = useState<any[]>([]),
    [selectedPng, setSelectedPng] = useState(''),
    [savedImages, setSavedImages] = useState<Set<string>>(new Set()),
    [pendingOpen, setPendingOpen] = useState<string | null>(null),
    [following, setFollowing] = useState(true),
    [followEpoch, setFollowEpoch] = useState(0),
    [teacherPage, setTeacherPage] = useState<number | null>(null),
    [followStatus, setFollowStatus] = useState('正在核对课堂位置');
  useEffect(() => {
    if (location.pathname !== '/zhiban/content') return;
    const update = () => {
      setShareHash(location.hash);
      if (!location.hash.startsWith('#lecture-')) {
        setCurrent(null);
        setHistories([]);
        setNotice('');
      }
    };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  const chapterLecture = editingInChapter || authorFlow?.kind === 'LECTURE';
  const composingLecture =
    composer?.mode === 'create' ||
    (!composer && authorFlow?.kind === 'LECTURE' && authorFlow.action === 'compose' && !current);
  const composerDirty =
    sourceDirty || dirty || (composingLecture && !!(newBody || newTitle !== initialTitle));
  useEffect(() => {
    if (!composer || !(busy || composerDirty)) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [composer, busy, composerDirty]);
  const inlineUploads = useRef(new Map<string, InlineImage>());
  const createLecture = useRef<{ key: string; title: string; id?: string } | null>(null);
  const pageRef = useRef(page);
  pageRef.current = page;
  const classroomContext =
    /^#classroom-resource-([0-9a-f-]{36})-([1-9][0-9]{0,14})-([0-9a-f-]{36})$/.exec(location.hash);
  const classroomResource = classroomContext?.[1],
    classroomVersion = classroomContext?.[2],
    classroomId = classroomContext?.[3];
  const inClassroom =
    !chapter && !!classroomId && current?.id === classroomResource && current?.viewOnly;
  useEffect(() => {
    const shell = coursePage;
    shell?.setDirty(
      'content',
      dirty ||
        (!authorFlow && !!newTitle.trim()) ||
        (authorFlow?.action === 'compose' && !!(newTitle.trim() || newBody)),
      document.getElementById('root'),
    );
    return () => shell?.setDirty('content', false);
  }, [dirty, newTitle, newBody]);
  const refresh = async () => {
    const v = await request(base);
    setList(v);
    setListed(true);
    return v;
  };
  useEffect(() => {
    if (isSharedReader) return;
    let closed = false;
    if (reader) {
      request(
        `${base}/resources/${reader.resourceId}/preview?source=published`,
        undefined,
        undefined,
        reader.publicationId,
      )
        .then((preview) => {
          if (closed) return;
          if (preview.publicationId !== reader.publicationId || preview.interactive)
            throw new Error('该讲义已不可用，请刷新课程目录。');
          if (isNativeDraft(preview)) setNativeReader(true);
          else adopt({ id: reader.resourceId, viewOnly: true }, preview);
        })
        .catch((error) => {
          if (!closed)
            setNotice(
              error.status === 409 ? '讲义版本已更新或撤回，请刷新课程目录。' : error.message,
            );
        });
      return () => {
        closed = true;
      };
    }
    refresh()
      .then(async (v) => {
        if (closed) return;
        if (composer?.mode === 'create') {
          if (!v.canEdit) setNotice(errors.FORBIDDEN);
          return;
        }
        const classroom =
          /^#classroom-resource-([0-9a-f-]{36})-([1-9][0-9]{0,14})-([0-9a-f-]{36})$/.exec(
            location.hash,
          );
        const draftTarget = /^#resource-([0-9a-f-]{36})-draft$/.exec(location.hash);
        const match = draftTarget ?? /^#resource-([0-9a-f-]{36})$/.exec(location.hash) ?? classroom;
        const target = editingInChapter
          ? composer.resourceId
          : authorFlow?.action === 'edit'
            ? authorFlow.target
            : match?.[1];
        if (!target) return;
        const resource = v.resources.find((r: any) => r.id === target);
        if (editingInChapter && (!resource?.teacher || !resource.draft)) {
          setNotice(errors.FORBIDDEN);
          return;
        }
        if (resource?.interactive) {
          setNotice('该资源为离线 HTML 互动，请使用互动内容区域的已发布入口。');
          return;
        }
        if (!resource) {
          setNotice('该讲义当前不可访问，请返回课程目录刷新。');
          return;
        }
        const published =
          !editingInChapter &&
          !draftTarget &&
          authorFlow?.action !== 'edit' &&
          resource.state === 'PUBLISHED';
        const preview = await request(
          `${base}/resources/${resource.id}/preview?source=${published ? 'published' : 'draft'}`,
        );
        if (closed) return;
        if (editingInChapter && isNativeDraft(preview)) {
          setNotice('该资源为原生课件，请刷新目录后使用「审核课件」。');
          return;
        }
        adopt({ ...resource, viewOnly: published || !resource.teacher }, preview);
      })
      .catch((error) => {
        if (!closed) setNotice(error.message);
      });
    return () => {
      closed = true;
    };
  }, [isSharedReader, reader]);

  useEffect(() => {
    if (!isSharedReader) return;
    let closed = false;
    setCurrent(null);
    setHistories([]);
    setResourceSection('lectures');
    setLoginRequired(false);
    setSharedHeading(undefined);
    if (!shareTarget || !tenant || !offering) {
      setNotice('讲义分享链接无效。');
      return;
    }
    setNotice('正在核对讲义链接…');
    request(
      `${base}/resources/${shareTarget.resource}/preview?source=published`,
      undefined,
      undefined,
      shareTarget.publication,
    )
      .then((preview) => {
        if (closed) return;
        if (preview.publicationId !== shareTarget.publication || preview.interactive)
          throw new Error('链接对应的讲义版本已不可用。');
        const slide = preview.slides[shareTarget.page];
        if (!slide) throw new Error('链接中的页码不存在。');
        const rich = readLecturePage(
          slide.elements.map((element: DraftSlide['elements'][number]) => element.text),
        );
        if (shareTarget.heading !== undefined) {
          let count = 0;
          rich?.doc.descendants((node) => {
            if (node.type.name === 'heading' && node.textContent.trim()) count++;
          });
          if (shareTarget.heading >= count) throw new Error('链接中的标题不存在。');
          setSharedHeading({ page: shareTarget.page, index: shareTarget.heading });
        }
        adopt({ id: shareTarget.resource, viewOnly: true }, preview);
        setPage(shareTarget.page);
        setNotice('');
      })
      .catch((error) => {
        if (closed) return;
        setLoginRequired(error.status === 401);
        setNotice(error.status === 409 ? '链接对应的讲义版本已被替换或撤回。' : error.message);
      });
    return () => {
      closed = true;
    };
  }, [isSharedReader, shareTarget, shareEpoch]);
  // An ID is a navigation request, never an authorization capability.
  useEffect(() => {
    if (reader) return;
    const handler = (event: Event) => {
      const target = (event as CustomEvent<{ id?: unknown }>).detail?.id;
      if (typeof target === 'string' && /^[0-9a-f-]{36}$/.test(target)) setPendingOpen(target);
    };
    window.addEventListener('zhiban:open-content-draft', handler);
    return () => window.removeEventListener('zhiban:open-content-draft', handler);
  }, [reader]);
  useEffect(() => {
    if (isSharedReader || !pendingOpen || busy) return;
    const target = pendingOpen;
    setPendingOpen(null);
    void run(async () => {
      if (dirty && !confirm('当前有未保存修改，确认放弃后打开新草稿？')) {
        setNotice('已采用为草稿；当前修改已保留，可稍后打开采用草稿。');
        return;
      }
      const latest = await refresh();
      const resource = latest.resources.find((r: any) => r.id === target);
      if (!resource?.teacher) throw new Error(errors.FORBIDDEN);
      const preview = await request(`${base}/resources/${target}/preview?source=draft`);
      adopt({ ...resource, viewOnly: false }, preview);
      history.replaceState(null, '', '#resource-' + target + '-draft');
      setNotice('已打开采用草稿，请审核、保存并显式发布。');
      document.getElementById('root')?.scrollIntoView({ block: 'start' });
    });
  }, [isSharedReader, pendingOpen, dirty, busy]);
  useEffect(() => {
    if (!inClassroom) return;
    let closed = false,
      loading = false,
      healthy = false,
      lastRevision: string | null = null;
    const clear = (message: string) => {
      setCurrent(null);
      setHistories([]);
      setTeacherPage(null);
      setNotice(message);
    };
    const sync = async () => {
      if (closed || loading || document.hidden || !navigator.onLine) return;
      loading = true;
      try {
        const state = await request(
          `/api/zhiban/learning/${tenant}/offerings/${offering}/classrooms`,
        );
        if (closed) return;
        const session = state.sessions.find((x: any) => x.id === classroomId);
        const task = session?.tasks.find(
          (x: any) =>
            x.state === 'ACTIVE' &&
            x.kind === 'LECTURE' &&
            x.target_id === classroomResource &&
            x.target_version === classroomVersion,
        );
        if (!session || session.state !== 'PUBLISHED' || !task) {
          clearInterval(timer);
          clear('课堂已结束或任务已切换，请返回课堂重新进入。');
          return;
        }
        if (
          !task.available ||
          !Number.isInteger(task.current_page) ||
          task.current_page < 1 ||
          task.current_page > task.page_count
        ) {
          clear('课堂讲义版本已失效，请返回课堂重新进入。');
          return;
        }
        if (!healthy || lastRevision !== task.presentation_revision) {
          const preview = await request(
            `${base}/resources/${classroomResource}/preview?source=published`,
          );
          if (closed) return;
          if (
            preview.publicationId !== current.publicationId ||
            task.current_page > preview.slides.length
          ) {
            clear('发布版本已变化，请返回课堂重新进入。');
            return;
          }
          const keep = pageRef.current;
          adopt(current, preview);
          setPage(following ? task.current_page - 1 : Math.min(keep, preview.slides.length - 1));
        }
        setTeacherPage(task.current_page);
        setFollowStatus(
          following
            ? `已跟随教师：第 ${task.current_page} 页`
            : `自主浏览；教师当前第 ${task.current_page} 页`,
        );
        lastRevision = task.presentation_revision;
        healthy = true;
      } catch (e: any) {
        if (closed) return;
        healthy = false;
        if (e.status) clear('课堂授权或发布状态已变化，请返回课堂重新检查。');
        else setFollowStatus('连接暂时中断，保留最后已读取讲义；联网后重新核对授权和版本。');
      } finally {
        loading = false;
      }
    };
    const offline = () => {
      healthy = false;
      setFollowStatus('连接暂时中断，保留最后已读取讲义；联网后重新核对授权和版本。');
    };
    const visible = () => {
      if (!document.hidden) void sync();
    };
    const timer = setInterval(() => void sync(), 5000);
    void sync();
    window.addEventListener('online', visible);
    window.addEventListener('offline', offline);
    document.addEventListener('visibilitychange', visible);
    return () => {
      closed = true;
      clearInterval(timer);
      window.removeEventListener('online', visible);
      window.removeEventListener('offline', offline);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [
    inClassroom,
    current?.id,
    current?.publicationId,
    classroomResource,
    classroomVersion,
    classroomId,
    following,
    followEpoch,
  ]);
  useEffect(() => {
    const h = (event: PageTransitionEvent) => {
      if (location.pathname === '/zhiban/content' && location.hash.startsWith('#lecture-')) {
        if (event.persisted) setShareEpoch((epoch) => epoch + 1);
        return;
      }
      setCurrent(null);
      setHistories([]);
      setNotice('请刷新以重新检查登录和资格。');
    };
    window.addEventListener('pageshow', h);
    return () => window.removeEventListener('pageshow', h);
  }, []);
  const run = async (body: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      await body();
    } catch (e: any) {
      setNotice(e.message);
    } finally {
      setBusy(false);
    }
  };
  const adopt = (r: any, d: any) => {
    if (isNativeDraft(d)) {
      location.href = r.viewOnly
        ? `/zhiban/native-published?tenant=${tenant}&offering=${offering}&resource=${r.id}&publication=${d.publicationId}`
        : `/zhiban/native-review?tenant=${tenant}&offering=${offering}&resource=${r.id}`;
      return;
    }
    inlineUploads.current.clear();
    for (const page of d.slides) {
      const rich = readLecturePage(
        page.elements.map((element: DraftSlide['elements'][number]) => element.text),
      );
      for (const ref of rich?.images ?? []) {
        const assetId = page.elements.find(
          (candidate: DraftSlide['elements'][number]) => candidate.id === ref,
        )?.assetId;
        if (assetId) inlineUploads.current.set(ref, { ref, assetId, alt: '' });
      }
    }
    setCurrent({ ...r, publicationId: d.publicationId });
    setSavedImages(
      new Set(
        d.slides.flatMap((s: any) =>
          s.elements.filter((e: any) => e.assetId).map((e: any) => `${s.id}:${e.id}:${e.assetId}`),
        ),
      ),
    );
    setPngAssets([]);
    setSelectedPng('');
    setPngFile(null);
    if (r.pngEnabled && !r.viewOnly)
      request(`${base}/resources/${r.id}/assets`)
        .then((v) => setPngAssets(v.assets))
        .catch((e) => setNotice(e.message));
    setTitle(d.title);
    setHistories(d.slides.map((s: DraftSlide) => createEditorHistory(slide(s))));
    setPage(0);
    setDirty(false);
  };
  const open = (r: any, published = false) =>
    run(async () => {
      if (dirty && !confirm('当前有未保存修改，确认放弃后打开？')) return;
      const d = await request(
        `${base}/resources/${r.id}/preview?source=${published ? 'published' : 'draft'}`,
      );
      adopt({ ...r, viewOnly: published || !r.teacher }, d);
    });
  const edit = (operations: any[]) => {
    try {
      const hs = histories.slice();
      hs[page] = applyEditorTransaction(
        hs[page],
        createEditorTransaction({ origin: 'toolbar', operations }),
      );
      valid(dto(hs[page]));
      setHistories(hs);
      setDirty(true);
      setNotice('');
      return true;
    } catch (e: any) {
      setNotice(e.message);
      return false;
    }
  };
  const finish = async (cmd: any) => {
    await request(base, cmd);
    if (editingInChapter) await composer.changed();
    const v = await refresh(),
      r = v.resources.find((r: any) => r.id === current.id);
    if (r?.teacher && r.draft) {
      const selected = pageRef.current;
      adopt(r, r.draft);
      if (editingInChapter) setPage(Math.min(selected, r.draft.slides.length - 1));
    } else if (editingInChapter) {
      setCurrent(null);
      setDirty(false);
      throw new Error(errors.FORBIDDEN);
    }
  };
  const createLectureResource = async (heading: string) => {
    if (!heading) throw new Error('请先填写标题。');
    const attempt = (createLecture.current ??= {
      key: crypto.randomUUID().replaceAll('-', ''),
      title: heading,
    });
    if (!attempt.id) {
      const result = await request(
        base,
        { type: 'CREATE_CONTENT', title: attempt.title },
        attempt.key,
      );
      attempt.id = result.id as string;
      if (!composer)
        history.replaceState(null, '', `#edit-${authorFlow!.chapter}-LECTURE-${attempt.id}`);
    }
    return attempt.id;
  };
  const uploadPng = async (file: File, id: string, revision: string) => {
    if (file.size > 4194304) throw new Error(errors.TOO_LARGE);
    const csrf = await request('/api/zhiban/identity/csrf');
    const response = await fetch(`${base}/resources/${id}/assets?revision=${revision}`, {
      method: 'POST',
      headers: {
        'x-zhiban-request': 'identity-v1',
        'x-zhiban-csrf': csrf.csrfToken,
        'x-zhiban-command': crypto.randomUUID().replaceAll('-', ''),
        'Content-Type': 'image/png',
      },
      body: file,
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    const data = await response.json();
    if (!response.ok)
      throw new Error(errors[data.error?.code] ?? '上传失败，请重新检查当前内容状态。');
    return data.id as string;
  };
  const uploadInline = async (file: File) => {
    let uploaded: InlineImage | undefined;
    await run(async () => {
      const png = await lectureImagePng(file);
      const assetId =
        composingLecture && composer
          ? undefined
          : await uploadPng(
              png,
              current?.id ?? (await createLectureResource(newTitle.trim())),
              current?.revision ?? '1',
            );
      uploaded = {
        ref: uuid7(),
        assetId,
        file: png,
        alt:
          file.name
            .replace(/[\x00-\x1f\x7f-\x9f]/g, '')
            .slice(0, 120)
            .toWellFormed() || '讲义插图',
      };
      inlineUploads.current.set(uploaded.ref, uploaded);
    });
    return uploaded;
  };
  const inlineElement = (ref: string) => ({
    id: ref,
    type: 'image' as const,
    src: `asset:${inlineUploads.current.get(ref)!.assetId}`,
    fixedRatio: true,
    left: 0,
    top: 0,
    width: 1,
    height: 1,
    rotate: 0,
  });
  const hasLectureBody = (text: string) => {
    if (!isLecture(text)) return !!text.trim();
    const { doc, images } = readLecture(text);
    return !!doc.textContent.trim() || images.length > 0;
  };
  const saveNewLecture = () =>
    run(async () => {
      const heading = newTitle.trim();
      if (!heading || !hasLectureBody(newBody)) throw new Error('请填写标题和正文。');
      const rich = isLecture(newBody) ? readLecture(newBody) : null;
      if (!rich && !validText(newBody)) throw new Error(invalidLectureText);
      const resourceId = await createLectureResource(heading);
      const v = await refresh();
      const r = v.resources.find((resource: ResourceRow) => resource.id === resourceId);
      if (!r?.teacher || !r.draft) throw new Error(errors.FORBIDDEN);
      const first = r.draft.slides[0];
      const existingText =
        readLecturePage(
          first.elements.map((element: DraftSlide['elements'][number]) => element.text),
        )?.value ?? first.elements[0]?.text;
      if (r.revision !== '1' && (r.draft.title !== heading || existingText !== newBody))
        throw new Error(errors.CONFLICT);
      if (r.revision === '1') {
        for (const ref of rich?.images ?? []) {
          const image = inlineUploads.current.get(ref);
          if (!image) throw new Error('讲义插图不可用，请重新插入。');
          if (!image.assetId && image.file)
            image.assetId = await uploadPng(image.file, r.id, r.revision);
        }
        const h = createEditorHistory(slide({ id: first.id, elements: [] }));
        const edited = applyEditorTransaction(
          h,
          createEditorTransaction({
            origin: 'toolbar',
            operations: [
              ...lectureOperations(newBody),
              ...(rich?.images ?? []).map((ref) => ({
                type: 'element.add' as const,
                element: inlineElement(ref),
              })),
            ],
          }),
        );
        await request(base, {
          type: 'SAVE_CONTENT',
          id: r.id,
          revision: r.revision,
          title: heading,
          slides: [dto(edited)],
        });
      }
      if (composer?.mode === 'create') {
        await composer.saved(resourceId, heading);
        composer.close();
        return;
      }
      const latest = await refresh();
      const saved = latest.resources.find((resource: ResourceRow) => resource.id === resourceId);
      if (!saved?.teacher || !saved.draft) throw new Error(errors.FORBIDDEN);
      adopt(saved, saved.draft);
      setNewTitle('');
      setNewBody('');
    });
  const lecturePages = useMemo(
    () =>
      composingLecture && list.pngEnabled
        ? [renderLecture(lectureFromText(newBody))]
        : histories.map((history) => lecturePageHtml(history.present.canvas)),
    [composingLecture, histories, list.pngEnabled, newBody],
  );
  const navigateLecture = (next: number) => {
    if (inClassroom) setFollowing(false);
    setPage(next);
  };
  const s = histories[page]?.present.canvas;
  const elements = s?.elements ?? [];
  const plainIndex = elements.findIndex((element: CanvasElement) => element.type === 'text');
  const firstText = elements[plainIndex];
  const rich = readLecturePage(
    elements.map((element: CanvasElement) =>
      element.type === 'text' ? element.content : undefined,
    ),
  );
  const richIds = new Set(
    elements.slice(rich?.start ?? 0, rich?.end ?? 0).map((element: CanvasElement) => element.id),
  );
  const inlineRefs = new Set(rich?.images);
  const editLectureBody = (value: string) => {
    const next = isLecture(value) ? readLecture(value).images : [];
    const prior = rich?.images ?? [];
    if (next.some((ref) => !inlineUploads.current.has(ref))) return false;
    if (!isLecture(value) && !validText(value)) {
      setNotice(invalidLectureText);
      return false;
    }
    const start = rich?.start ?? (plainIndex < 0 ? elements.length : plainIndex);
    const end = rich?.end ?? (plainIndex < 0 ? start : start + 1);
    return edit([
      ...lectureOperations(value, elements, start, end),
      ...prior
        .filter((ref) => !next.includes(ref))
        .map((ref) => ({ type: 'element.delete', elementId: ref })),
      ...next
        .filter((ref) => !prior.includes(ref))
        .map((ref) => ({ type: 'element.add', element: inlineElement(ref) })),
    ]);
  };
  const assetUrl = (element: CanvasElement | undefined) => {
    if (element?.type !== 'image') return undefined;
    const assetId = element.src.slice(6);
    if (!assetId || !savedImages.has(`${s.id}:${element.id}:${assetId}`)) return undefined;
    return `${base}/resources/${current.id}/assets/${assetId}?source=${current.viewOnly ? 'published' : 'draft'}&version=${current.viewOnly ? current.publicationId : current.revision}&slide=${s.id}`;
  };
  const imageUrl = (ref: string) =>
    assetUrl(s?.elements.find((element: CanvasElement) => element.id === ref));
  const closeComposer = () => {
    if (composer && !busy && (!composerDirty || confirm('放弃尚未保存的图文编辑？')))
      composer.close();
  };
  const composeForm = (
    <>
      <label>
        内容标题
        <input
          maxLength={120}
          value={newTitle}
          disabled={busy}
          onChange={(e) => setNewTitle(e.target.value)}
        />
      </label>
      {list.pngEnabled ? (
        <LectureEditor
          value={newBody}
          disabled={busy}
          onChange={setNewBody}
          onUpload={uploadInline}
          imageUrl={imageUrl}
          imageFile={(ref) => inlineUploads.current.get(ref)?.file}
          onSourceDirty={(dirty) =>
            composer
              ? setSourceDirty(dirty)
              : coursePage?.setDirty('lecture-html', dirty, document.getElementById('root'))
          }
        />
      ) : (
        <LectureBody label="正文" value={newBody} disabled={busy} onChange={setNewBody} />
      )}
      <div className="content-controls">
        <button
          disabled={busy || !newTitle.trim() || !hasLectureBody(newBody)}
          onClick={saveNewLecture}
        >
          {composer ? '保存并加入章节' : '保存草稿'}
        </button>
        {composer && (
          <button type="button" disabled={busy} onClick={closeComposer}>
            取消
          </button>
        )}
      </div>
    </>
  );
  const lectureNavigation = (
    <LectureNavigation
      key={current?.id ?? 'new-lecture'}
      scope={lectureScope}
      selector={current?.viewOnly ? '.lecture-reading' : '.lecture-body[role="textbox"]'}
      pages={lecturePages}
      pageIndex={page}
      disabled={busy}
      initialHeading={sharedHeading}
      shareHref={
        current?.viewOnly && current.publicationId && tenant && offering
          ? (page, heading) =>
              lectureShareHref(tenant, offering, current.id, current.publicationId, page, heading)
          : undefined
      }
      onNavigate={navigateLecture}
    />
  );
  const pagePreview = s && (
    <div className={rich ? 'content-preview lecture-preview' : 'content-preview'}>
      {rich && (
        <article
          className="lecture-reading"
          dangerouslySetInnerHTML={{ __html: renderLecture(rich.doc, imageUrl) }}
        />
      )}
      {(!rich ||
        s.elements.some(
          (element: CanvasElement) => !richIds.has(element.id) && !inlineRefs.has(element.id),
        )) && (
        <SlideCanvas
          slide={{
            ...s,
            elements: s.elements.filter(
              (element: CanvasElement) => !richIds.has(element.id) && !inlineRefs.has(element.id),
            ),
          }}
          renderImage={(element) => {
            const src = assetUrl(element);
            return src ? (
              <img src={src} alt="课件 PNG" referrerPolicy="same-origin" />
            ) : (
              <span>保存草稿后显示 PNG</span>
            );
          }}
        />
      )}
    </div>
  );
  const existingEditor = current && (
    <>
      {!reader && (
        <p className="content-status">
          {dirty ? '未保存' : current.viewOnly ? '当前已发布版本' : '已保存'} ·{' '}
          {current.revision && `版本 ${current.revision}`}
        </p>
      )}
      {!current.viewOnly && (
        <>
          {!chapterLecture && !current.pngEnabled && (
            <p>此内容保留原文本版本；新建内容可使用 PNG 图片。</p>
          )}
          <label>
            内容标题
            <input
              aria-label="内容标题"
              value={title}
              disabled={busy || current.quarantined}
              maxLength={120}
              onChange={(e) => {
                setTitle(e.target.value);
                setDirty(true);
              }}
            />
          </label>
          {(chapterLecture || lecturePages.some((html) => html !== null)) &&
            s &&
            (current.pngEnabled ? (
              <LectureEditor
                key={s.id + ':' + current.revision}
                value={rich?.value ?? firstText?.content ?? ''}
                disabled={busy || current.quarantined}
                onChange={editLectureBody}
                onUpload={uploadInline}
                imageUrl={imageUrl}
                imageFile={(ref) => inlineUploads.current.get(ref)?.file}
                onSourceDirty={(value) => {
                  setSourceDirty(value);
                  if (!composer)
                    coursePage?.setDirty('lecture-html', value, document.getElementById('root'));
                }}
              />
            ) : (
              <LectureBody
                key={s.id}
                label="正文"
                value={firstText?.content ?? ''}
                disabled={busy || current.quarantined || (!firstText && s.elements.length >= 32)}
                onChange={editLectureBody}
              />
            ))}
          <div className="content-controls">
            <button
              disabled={busy || current.quarantined}
              onClick={() =>
                run(() =>
                  finish({
                    type: 'SAVE_CONTENT',
                    id: current.id,
                    revision: current.revision,
                    title: title.trim(),
                    slides: histories.map(dto),
                  }),
                )
              }
            >
              保存草稿
            </button>
            {!authorFlow?.adopted && (
              <button
                disabled={busy || dirty || current?.quarantined}
                onClick={() =>
                  run(() =>
                    finish({
                      type: 'PUBLISH_CONTENT',
                      id: current.id,
                      revision: current.revision,
                    }),
                  )
                }
              >
                发布保存版本
              </button>
            )}
            {current.state === 'PUBLISHED' && (
              <button
                disabled={busy || dirty || current?.quarantined}
                onClick={() =>
                  run(() =>
                    finish({
                      type: 'WITHDRAW_CONTENT',
                      id: current.id,
                      revision: current.revision,
                    }),
                  )
                }
              >
                撤回发布
              </button>
            )}
            <button
              disabled={busy || histories.length >= 32}
              onClick={() => {
                setHistories([
                  ...histories,
                  createEditorHistory(slide({ id: uuid7(), elements: [] }) as any),
                ]);
                setPage(histories.length);
                setDirty(true);
              }}
            >
              添加页面
            </button>
          </div>
        </>
      )}
      <div className="content-controls">
        {histories.map((h: any, i: number) => (
          <button
            key={h.present.canvas.id}
            aria-current={page === i ? 'page' : undefined}
            onClick={() => navigateLecture(i)}
          >
            第 {i + 1} 页
          </button>
        ))}
      </div>
      {!current.viewOnly && s && (
        <details open={chapterLecture ? undefined : true}>
          <summary>{chapterLecture ? '图片与页面布局' : '页面元素'}</summary>
          {current.pngEnabled && (
            <fieldset>
              <legend>PNG 图片资源</legend>
              <p>
                单张最多 4 MiB，8 位 RGB/RGBA、非交错、最多 400
                万像素。上传后选择加入本页，保存后预览。
              </p>
              <input
                aria-label="PNG 文件"
                type="file"
                accept="image/png,.png"
                onChange={(e) => setPngFile(e.target.files?.[0] ?? null)}
              />
              <button
                disabled={busy || !pngFile || current.quarantined}
                onClick={() =>
                  run(async () => {
                    if (!pngFile) return;
                    const assetId = await uploadPng(pngFile, current.id, current.revision);
                    const registered = await request(`${base}/resources/${current.id}/assets`);
                    setPngAssets(registered.assets);
                    setSelectedPng(assetId);
                    setPngFile(null);
                    setNotice('PNG 已登记，请加入本页并保存。');
                  })
                }
              >
                上传 PNG
              </button>
              <label>
                已登记 PNG
                <select
                  aria-label="已登记 PNG"
                  value={selectedPng}
                  onChange={(e) => setSelectedPng(e.target.value)}
                >
                  <option value="">选择图片</option>
                  {pngAssets.map((a, i) => (
                    <option key={a.id} value={a.id}>
                      PNG {i + 1} · {a.width}×{a.height} · {Math.ceil(a.size / 1024)} KiB
                    </option>
                  ))}
                </select>
              </label>
              <button
                disabled={busy || !selectedPng || s.elements.length >= 32}
                onClick={() =>
                  edit([
                    {
                      type: 'element.add',
                      element: {
                        id: uuid7(),
                        type: 'image',
                        src: `asset:${selectedPng}`,
                        fixedRatio: true,
                        left: 30,
                        top: 160,
                        width: 400,
                        height: 250,
                        rotate: 0,
                      },
                    },
                  ])
                }
              >
                添加 PNG 到本页
              </button>
            </fieldset>
          )}
          <div className="content-controls">
            <button
              onClick={() => {
                const hs = histories.slice();
                hs[page] = undoEditorTransaction(hs[page]);
                setHistories(hs);
                setDirty(true);
              }}
            >
              撤销
            </button>
            <button
              onClick={() => {
                const hs = histories.slice();
                hs[page] = redoEditorTransaction(hs[page]);
                setHistories(hs);
                setDirty(true);
              }}
            >
              重做
            </button>
            <button
              disabled={s.elements.length >= 32}
              onClick={() =>
                edit([
                  {
                    type: 'element.add',
                    element: {
                      id: uuid7(),
                      type: 'text',
                      left: 30,
                      top: 30,
                      width: 800,
                      height: 100,
                      rotate: 0,
                      content: '新文本',
                      defaultFontName: 'sans-serif',
                      defaultColor: '#111111',
                    },
                  },
                ])
              }
            >
              添加文本框
            </button>
            <button
              disabled={histories.length <= 1}
              onClick={() => {
                setHistories(histories.filter((_, i) => i !== page));
                setPage(Math.max(0, page - 1));
                setDirty(true);
              }}
            >
              删除当前页
            </button>
            <button
              disabled={page === 0}
              onClick={() => {
                const hs = histories.slice();
                [hs[page - 1], hs[page]] = [hs[page], hs[page - 1]];
                setHistories(hs);
                setPage(page - 1);
                setDirty(true);
              }}
            >
              页面上移
            </button>
            <button
              disabled={page === histories.length - 1}
              onClick={() => {
                const hs = histories.slice();
                [hs[page + 1], hs[page]] = [hs[page], hs[page + 1]];
                setHistories(hs);
                setPage(page + 1);
                setDirty(true);
              }}
            >
              页面下移
            </button>
          </div>
          {s.elements.map((e: CanvasElement, i: number) =>
            (e.type !== 'text' && e.type !== 'image') ||
            richIds.has(e.id) ||
            inlineRefs.has(e.id) ? null : (
              <fieldset key={e.id}>
                <legend>
                  {e.type === 'image' ? 'PNG 图片' : '文本框'} {i + 1}
                </legend>
                {e.type === 'text' && (
                  <label>
                    正文
                    <textarea
                      aria-label={`正文 ${i + 1}`}
                      value={e.content}
                      maxLength={2000}
                      onChange={(v) =>
                        edit([
                          {
                            type: 'text.updateContent',
                            elementId: e.id,
                            content: v.target.value,
                          },
                        ])
                      }
                    />
                  </label>
                )}
                <div className="geometry">
                  {(['left', 'top', 'width', 'height'] as const).map((k) => (
                    <label key={k}>
                      {
                        {
                          left: '横坐标',
                          top: '纵坐标',
                          width: '宽度',
                          height: '高度',
                        }[k]
                      }
                      <input
                        type="number"
                        aria-label={`${k} ${i + 1}`}
                        value={e[k]}
                        onChange={(v) =>
                          edit([
                            {
                              type: 'element.update',
                              elementId: e.id,
                              patch: { [k]: Number(v.target.value) },
                            },
                          ])
                        }
                      />
                    </label>
                  ))}
                </div>
                <button onClick={() => edit([{ type: 'element.delete', elementId: e.id }])}>
                  {e.type === 'image' ? '删除图片' : '删除文本框'}
                </button>
                <button
                  disabled={i === 0}
                  onClick={() => edit([{ type: 'element.reorder', elementId: e.id, index: i - 1 }])}
                >
                  层级上移
                </button>
                <button
                  disabled={i === s.elements.length - 1}
                  onClick={() => edit([{ type: 'element.reorder', elementId: e.id, index: i + 1 }])}
                >
                  层级下移
                </button>
              </fieldset>
            ),
          )}
        </details>
      )}
      <h3>页面预览</h3>
      {pagePreview}
    </>
  );
  const turnReaderPage = (next: number) => {
    navigateLecture(next);
    readerPage.current?.scrollTo({ top: 0 });
    readerPage.current?.scrollIntoView({ block: 'nearest' });
  };
  if (reader)
    return (
      <section className="outline-lecture-view">
        {notice ? (
          <p role="alert">{notice}</p>
        ) : nativeReader ? (
          <iframe
            className="outline-native-player"
            title="课件播放器"
            allowFullScreen
            src={`/zhiban/native-published?${new URLSearchParams({
              tenant: reader.tenant,
              offering: reader.offering,
              resource: reader.resourceId,
              publication: reader.publicationId,
              embed: 'outline',
            })}`}
          />
        ) : current ? (
          <>
            {location.pathname.startsWith('/zhiban/student/') && (
              <ReadingMark
                key={reader.resourceId + reader.publicationId}
                reader={reader}
                page={page}
                count={histories.length}
                jump={turnReaderPage}
              />
            )}
            {lecturePages[page] && location.pathname.startsWith('/zhiban/student/') && (
              <a
                href={
                  location.pathname +
                  '?space=' +
                  reader.tenant +
                  '&offering=' +
                  reader.offering +
                  '&textOnly=1'
                }
              >
                只读文字（省流量）
              </a>
            )}
            <div className="outline-lecture-page" ref={readerPage}>
              {pagePreview}
            </div>
            {histories.length > 1 && (
              <nav className="outline-lecture-pagination" aria-label="讲义翻页">
                <button
                  type="button"
                  disabled={page === 0}
                  onClick={() => turnReaderPage(page - 1)}
                >
                  上一页
                </button>
                <span aria-live="polite">
                  第 {page + 1} / {histories.length} 页
                </span>
                <button
                  type="button"
                  disabled={page === histories.length - 1}
                  onClick={() => turnReaderPage(page + 1)}
                >
                  下一页
                </button>
              </nav>
            )}
          </>
        ) : (
          <p role="status">正在读取已发布讲义…</p>
        )}
      </section>
    );
  if (composer)
    return (
      <dialog
        ref={composeDialog}
        className="lecture-compose"
        aria-labelledby="lecture-compose-heading"
        onCancel={(event) => {
          if (event.target !== event.currentTarget) return;
          event.preventDefault();
          closeComposer();
        }}
      >
        <section ref={lectureScope} className="content-editor">
          <h2 id="lecture-compose-heading">{editingInChapter ? '编辑正文' : '新建图文内容'}</h2>
          <p>
            {editingInChapter
              ? '保存草稿后，可发布保存版本供学生查看。'
              : '保存后加入本章目录草稿。发布本章后，学生可见。'}
          </p>
          {notice && <p role="alert">{notice}</p>}
          {(editingInChapter ? current : list.canEdit) ? (
            <>
              {lectureNavigation}
              {editingInChapter ? existingEditor : composeForm}
            </>
          ) : (
            !notice && <p role="status">正在核对编辑权限…</p>
          )}
          {(editingInChapter || !list.canEdit) && (
            <div className="content-controls">
              <button type="button" disabled={busy} onClick={closeComposer}>
                关闭
              </button>
            </div>
          )}
        </section>
      </dialog>
    );
  const ResourceHeading = coursePage ? 'h2' : 'h1';
  const library = !chapterLecture && !isSharedReader && !classroomContext;
  const courseResources = /^\/zhiban\/teacher\/courses\/[^/]+\/resources$/.test(location.pathname);
  const libraryItems = list.resources.filter((r: ResourceRow) => !r.interactive);
  const backToLibrary = () => {
    if (composerDirty && !confirm('放弃尚未保存的讲义修改并返回列表？')) return;
    setCurrent(null);
    setHistories([]);
    setDirty(false);
    setSourceDirty(false);
    coursePage?.setDirty('lecture-html', false);
    setNotice('');
  };
  const createFromLibrary = () =>
    run(async () => {
      const result = await request(base, { type: 'CREATE_CONTENT', title: newTitle.trim() });
      const v = await refresh();
      const draft = v.resources.find((r: ResourceRow) => r.id === result.id);
      if (!draft?.draft) throw new Error('讲义已创建，请刷新列表后打开。');
      adopt(draft, draft.draft);
      setNewTitle('');
      setCreateOpen(false);
    });

  const content = (
    <>
      <header className={library ? 'resource-heading' : 'course-subpage-header'}>
        <ResourceHeading>{chapterLecture ? '图文内容' : '课程资源'}</ResourceHeading>
        {library && courseResources && list.canEdit && (
          <a
            className="button secondary"
            href={location.pathname.replace(/resources$/, 'agents') + location.search}
          >
            前往 AI 备课
          </a>
        )}
      </header>
      {!chapterLecture && !isSharedReader && (
        <nav className="course-subpage-tabs resource-tabs" aria-label="资源分类">
          {(
            [
              ['lectures', '教学讲义', BookOpen],
              ['materials', '资料文件', FolderOpen],
              ['interactive', '互动内容', LayoutGrid],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              type="button"
              key={key}
              disabled={key === 'interactive' && !list.interactiveEnabled}
              title={
                key === 'interactive' && !list.interactiveEnabled
                  ? '当前课程尚未启用互动内容'
                  : undefined
              }
              aria-current={resourceSection === key ? 'page' : undefined}
              aria-controls={'resource-' + key}
              onClick={() => setResourceSection(key)}
            >
              <Icon aria-hidden="true" size={17} />
              {label}
            </button>
          ))}
        </nav>
      )}
      <section
        id="resource-interactive"
        hidden={resourceSection !== 'interactive'}
        aria-label="互动内容"
      >
        <InteractiveContentPanel resourceLibrary={library} />
      </section>
      <section
        id="resource-materials"
        hidden={resourceSection !== 'materials'}
        aria-label="资料文件"
      >
        <CourseMaterials tenant={tenant!} offering={offering!} compactLibrary={library} />
      </section>
      <section id="resource-lectures" hidden={resourceSection !== 'lectures'} aria-label="教学讲义">
        {authorFlow && list.canEdit && (
          <section className="content-card" aria-label="章节编辑接续">
            <a href={authorFlow.backUrl}>← 返回课程结构</a>
            {authorFlow.adopted ? (
              <p>
                {chapterContext
                  ? `采用草稿 · ${chapterContext.title}　｜　${chapterContext.publicationNo ? '学生当前可见目录 v' + chapterContext.publicationNo : '尚未发布课程目录'}`
                  : contextError || '正在读取原章节…'}
              </p>
            ) : (
              <p>
                {authorFlow.action === 'compose' ? '为原章节新建讲义。' : '编辑原章节讲义。'}
                保存后可返回原章节，目录仍需独立保存和发布。
              </p>
            )}
            {current?.teacher && !current.viewOnly && (!authorFlow.adopted || chapterContext) && (
              <>
                <a
                  className="button secondary"
                  href={
                    !busy && !composerDirty && !current.quarantined
                      ? authorFlow.returnUrl(current.id)
                      : undefined
                  }
                  aria-disabled={busy || composerDirty || current.quarantined}
                >
                  {authorFlow.adopted ? '加入原章草稿，核对发布' : '返回原章节并加入目录'}
                </a>
                {composerDirty && <p>请先保存讲义草稿，再返回原章节。</p>}
              </>
            )}
          </section>
        )}
        {!library && !isSharedReader && list.canEdit && (
          <p className="course-subpage-hint">编辑草稿后保存，再显式发布。</p>
        )}
        {notice && (
          <p role="alert" className="notice">
            {notice}
          </p>
        )}
        {isSharedReader && loginRequired && (
          <p>
            <a
              href={`/zhiban?${new URLSearchParams({ space: tenant!, offering: offering! })}${shareHash}`}
            >
              登录后继续阅读
            </a>
          </p>
        )}
        <div
          className={
            library
              ? 'resource-content'
              : chapterLecture || isSharedReader
                ? undefined
                : 'content-layout'
          }
        >
          {library && !current && (
            <>
              <div className="resource-list-toolbar">
                <h3>
                  {listed && libraryItems.length
                    ? '教学讲义 · ' + libraryItems.length + ' 份'
                    : '教学讲义'}
                </h3>
                <div className="resource-actions">
                  <button
                    type="button"
                    className="button secondary"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await refresh();
                      })
                    }
                  >
                    刷新列表
                  </button>
                  {list.canEdit && (
                    <button
                      type="button"
                      className="button primary"
                      disabled={busy}
                      aria-expanded={createOpen}
                      aria-controls="resource-create-lecture"
                      onClick={() => setCreateOpen(!createOpen)}
                    >
                      <Plus aria-hidden="true" size={16} />
                      新建讲义
                    </button>
                  )}
                </div>
              </div>
              {createOpen && list.canEdit && (
                <form
                  id="resource-create-lecture"
                  className="resource-create"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (newTitle.trim()) void createFromLibrary();
                  }}
                >
                  <label>
                    讲义标题
                    <input
                      aria-label="新内容标题"
                      required
                      autoFocus
                      value={newTitle}
                      maxLength={120}
                      onChange={(event) => setNewTitle(event.target.value)}
                    />
                  </label>
                  <div className="resource-actions">
                    <button
                      type="submit"
                      className="button primary"
                      disabled={busy || !newTitle.trim()}
                    >
                      创建讲义草稿
                    </button>
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => setCreateOpen(false)}
                    >
                      收起
                    </button>
                  </div>
                </form>
              )}
              {libraryItems.length ? (
                <ul className="resource-list" aria-label="教学讲义列表">
                  {libraryItems.map((r: ResourceRow) => (
                    <li key={r.id} className="resource-row">
                      <span className="resource-row-icon">
                        <FileText size={18} aria-hidden="true" />
                      </span>
                      <div className="resource-row-copy">
                        <h4>{r.title}</h4>
                        {r.teacher && (
                          <small>
                            {[
                              r.revision && '草稿 v' + r.revision,
                              r.publication && '发布 v' + r.publication.publication_no,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                        )}
                        <span
                          className="resource-state"
                          data-state={r.quarantined ? 'REVIEW' : r.state}
                        >
                          {r.quarantined
                            ? '待核验'
                            : r.state === 'PUBLISHED'
                              ? '已发布'
                              : r.state === 'WITHDRAWN'
                                ? '已撤回'
                                : '草稿'}
                        </span>
                      </div>
                      <div className="resource-actions">
                        {r.teacher && (
                          <button
                            type="button"
                            className="button secondary"
                            disabled={busy}
                            aria-label={`${r.draft?.slides?.[0]?.elements?.[0]?.text?.startsWith('原生完整课件 · 来源 SHA256 ') ? '审核完整课件' : '编辑草稿'}：${r.title}`}
                            onClick={() => open(r)}
                          >
                            {r.draft?.slides?.[0]?.elements?.[0]?.text?.startsWith(
                              '原生完整课件 · 来源 SHA256 ',
                            )
                              ? '审核完整课件'
                              : '编辑草稿'}
                          </button>
                        )}
                        {r.state === 'PUBLISHED' && (
                          <button
                            type="button"
                            className="button secondary"
                            disabled={busy}
                            aria-label={`查看已发布：${r.title}`}
                            onClick={() => open(r, true)}
                          >
                            查看已发布
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : !listed ? (
                !notice && <p role="status">正在读取讲义…</p>
              ) : (
                <div className="resource-empty">
                  <span className="resource-row-icon">
                    <BookOpen size={22} aria-hidden="true" />
                  </span>
                  <h4>{list.canEdit ? '还没有讲义' : '暂无可查看的讲义'}</h4>
                </div>
              )}
            </>
          )}
          {!library && !chapterLecture && !isSharedReader && (
            <aside className="content-list content-card">
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await refresh();
                  })
                }
              >
                刷新列表
              </button>
              {list.canEdit && (
                <>
                  <label>
                    新内容标题
                    <input
                      aria-label="新内容标题"
                      autoFocus={authorFlow?.action === 'compose'}
                      value={newTitle}
                      maxLength={120}
                      onChange={(e) => setNewTitle(e.target.value)}
                    />
                  </label>
                  <button
                    disabled={busy || dirty}
                    onClick={() =>
                      run(async () => {
                        const result = await request(base, {
                          type: 'CREATE_CONTENT',
                          title: newTitle.trim(),
                        });
                        const v = await refresh(),
                          r = v.resources.find((r: any) => r.id === result.id);
                        adopt(r, r.draft);
                        if (authorFlow)
                          history.replaceState(
                            null,
                            '',
                            location.pathname +
                              location.search +
                              `#edit-${authorFlow.chapter}-LECTURE-${r.id}`,
                          );
                        setNewTitle('');
                      })
                    }
                  >
                    新建内容
                  </button>
                </>
              )}
              {list.resources
                .filter((r: any) => !r.interactive)
                .map((r: any) => (
                  <article key={r.id}>
                    <h3>{r.title}</h3>
                    <small>
                      {r.quarantined
                        ? '发布待核验 · 草稿锁定'
                        : r.state === 'PUBLISHED'
                          ? '已发布'
                          : r.state === 'WITHDRAWN'
                            ? '已撤回'
                            : '草稿'}
                    </small>
                    {r.teacher && (
                      <button disabled={busy} onClick={() => open(r)}>
                        {r.draft?.slides?.[0]?.elements?.[0]?.text?.startsWith(
                          '原生完整课件 · 来源 SHA256 ',
                        )
                          ? '审核完整课件'
                          : '编辑草稿'}
                      </button>
                    )}
                    {r.state === 'PUBLISHED' && (
                      <button disabled={busy} onClick={() => open(r, true)}>
                        查看已发布
                      </button>
                    )}
                  </article>
                ))}
            </aside>
          )}
          {(!library || current) && (
            <section
              className={
                library ? 'resource-lecture-detail content-editor' : 'content-card content-editor'
              }
              ref={lectureScope}
            >
              {library && (
                <button
                  type="button"
                  className="button secondary resource-return"
                  disabled={busy}
                  onClick={backToLibrary}
                >
                  <ArrowLeft aria-hidden="true" size={16} />
                  返回讲义列表
                </button>
              )}
              {lectureNavigation}
              {composingLecture && list.canEdit ? (
                <>
                  <h2>新建图文草稿</h2>
                  {composeForm}
                </>
              ) : current ? (
                <>
                  <h2>
                    {isSharedReader
                      ? title
                      : current.viewOnly
                        ? '已发布预览'
                        : chapterLecture
                          ? '图文草稿'
                          : '内容草稿'}
                  </h2>
                  {current.viewOnly && current.publicationId && (
                    <p>
                      <a
                        className="lecture-player-link"
                        referrerPolicy="same-origin"
                        href={publishedPlayerHref(
                          tenant!,
                          offering!,
                          current.id,
                          current.publicationId,
                        )}
                      >
                        使用 OpenMAIC 原生 PPT 播放器
                      </a>
                    </p>
                  )}
                  {!current.viewOnly &&
                    current.state === 'PUBLISHED' &&
                    current.publication?.id &&
                    tenant &&
                    offering && (
                      <p>
                        <a
                          href={lectureShareHref(
                            tenant,
                            offering,
                            current.id,
                            current.publication.id,
                            0,
                          )}
                        >
                          查看已发布讲义并分享
                        </a>
                      </p>
                    )}
                  {inClassroom && (
                    <section aria-label="课堂讲义同步">
                      <p role="status">{followStatus}</p>
                      <button aria-pressed={following} onClick={() => setFollowing(!following)}>
                        {following ? '切换自主浏览' : '跟随教师翻页'}
                      </button>
                      <button onClick={() => setFollowEpoch((x) => x + 1)}>重新同步课堂讲义</button>
                      {teacherPage !== null && <span>教师位置：第 {teacherPage} 页</span>}
                      <p>翻页与跟随不产生完成率、作答或成绩。</p>
                    </section>
                  )}
                  {existingEditor}
                </>
              ) : (
                !isSharedReader && <p>选择教学内容以查看或编辑。</p>
              )}
            </section>
          )}
        </div>
      </section>
    </>
  );
  return library ? <div className="resource-workspace">{content}</div> : content;
}
function uuid7() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  let t = BigInt(Date.now());
  for (let i = 5; i >= 0; i--) {
    b[i] = Number(t & BigInt(255));
    t >>= BigInt(8);
  }
  b[6] = (b[6] & 15) | 112;
  b[8] = (b[8] & 63) | 128;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
(
  window as Window & {
    zhibanLectureComposer?: (target: HTMLElement, composer: ChapterComposer) => () => void;
  }
).zhibanLectureComposer = (target, composer) => {
  const root = createRoot(target);
  const stopImageRetries = retryLectureImages(target);
  root.render(<App composer={composer} />);
  return () => {
    stopImageRetries();
    root.unmount();
  };
};
(
  window as Window & {
    zhibanInteractiveComposer?: (target: HTMLElement, composer: InteractiveComposer) => () => void;
  }
).zhibanInteractiveComposer = (target, composer) => {
  const root = createRoot(target);
  root.render(<InteractiveContentPanel composer={composer} />);
  return () => root.unmount();
};

(
  window as Window & {
    zhibanChapterReader?: (target: HTMLElement, reader: ChapterReader) => () => void;
  }
).zhibanChapterReader = (target, reader) => {
  const root = createRoot(target);
  const stopImageRetries = retryLectureImages(target);
  root.render(<App reader={reader} />);
  return () => {
    stopImageRetries();
    root.unmount();
  };
};

void (async () => {
  const target = document.getElementById('root');
  if (!target) return;
  const shell = coursePage;
  if (shell && !(await shell.ready)) return;
  retryLectureImages(target);
  createRoot(target).render(
    learningCenterRoute(location.pathname) ? (
      <CourseLearningCenter
        renderReader={(reader) => (
          <App key={reader.resourceId + reader.publicationId} reader={reader} />
        )}
      />
    ) : incomingAuthorFlow?.interactive ? (
      <>
        <header className="course-subpage-header">
          <a href={incomingAuthorFlow.backUrl}>← 返回原章节</a>
          <h1>{incomingAuthorFlow.action === 'edit' ? '编辑互动活动' : '新建互动活动'}</h1>
        </header>
        <InteractiveContentPanel chapter={incomingAuthorFlow} />
      </>
    ) : (
      <App />
    ),
  );
})();

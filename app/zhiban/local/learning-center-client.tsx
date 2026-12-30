import { PublishedExport } from './published-export';
import { publishedPlayerHref } from './published-player-link';
import { MaterialPreview } from './material-client';
/** Course navigation adapter: published business references + public OpenMAIC SlideCanvas. */
import React, { useEffect, useRef, useState } from 'react';

type Unit = {
  id: string;
  title: string;
  kind: 'LECTURE' | 'ACTIVITY' | 'MATERIAL';
  target: string;
  chapter: string;
};
type Page = {
  id: string;
  elements: {
    id: string;
    text?: string;
    assetId?: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }[];
};
type Preview = { publicationNo: number; publicationId: string; slides: Page[]; html?: string };
type Outline = {
  canManageContent?: boolean;
  progress?: {
    publicationNo: number;
    configured: boolean;
    required: number;
    satisfied: number;
    rows: { activityId: string; complete: boolean; stale: boolean; blockedBy: string[] }[];
  };
  mode: 'TEACHER' | 'STUDENT';
  publicationNo: number;
  chapters: { title: string; units: Omit<Unit, 'chapter'>[] }[];
  published?: { title: string; units: Omit<Unit, 'chapter'>[] }[];
  resources: { id: string; state: string; quarantined: boolean }[];
  materials?: { id: string; status: string }[];
  activities: { id: string; status: string }[];
};
type LearningHost = {
  render(
    tenant: string,
    offering: { id: string; status: string },
    root: HTMLElement,
    person: (id: string) => string,
    options: { activityId: string },
  ): Promise<(() => void) | undefined>;
};
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export function learningCenterRoute(path: string) {
  const m = new RegExp(
    `^/zhiban/(teacher|student)/courses/(${uuid})/learning-center(?:/(${uuid}))?$`,
  ).exec(path);
  return m ? { role: m[1], course: m[2], unit: m[3] ?? null } : null;
}
async function read<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    headers: { 'x-zhiban-request': 'identity-v1' },
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
  });
  if (!response.ok)
    throw Error(
      response.status === 401
        ? '登录已失效，请返回工作台登录。'
        : '内容不可访问，可能已撤回或课程资格已变化。',
    );
  return (await response.json()) as T;
}
function Activity({
  tenant,
  offering,
  id,
  teacher,
  status,
}: {
  tenant: string;
  offering: string;
  id: string;
  teacher: boolean;
  status: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let cancelled = false,
      cleanup: (() => void) | undefined;
    const controller = new AbortController();
    const node = root.current!;
    if (teacher) {
      void read<{ rows: { id: string; title: string; prompt: string; activity_type?: string }[] }>(
        `/api/zhiban/learning/${tenant}/offerings/${offering}/activities?q=${id}&limit=10`,
        controller.signal,
      )
        .then((data) => {
          const activity = data.rows.find((a) => a.id === id);
          if (!activity || cancelled) return;
          if (activity.activity_type === 'QUIZ') {
            cleanup = (
              window as Window & {
                zhibanQuiz?: {
                  render: (
                    t: string,
                    o: string,
                    n: HTMLElement,
                    p: { activity: string },
                  ) => () => void;
                };
              }
            ).zhibanQuiz?.render(tenant, offering, node, { activity: id });
            if (!cleanup) node.textContent = '测验组件未加载，请刷新重试。';
            return;
          }
          const p = document.createElement('p');
          p.textContent = activity.prompt;
          node.replaceChildren(p);
        })
        .catch((e) => {
          if (!cancelled) node.textContent = String(e.message);
        });
    } else {
      const host = (window as Window & { zhibanLearning?: LearningHost }).zhibanLearning;
      if (!host) node.textContent = '作答组件未加载，请刷新重试。';
      else
        void host
          .render(tenant, { id: offering, status }, node, (x) => x, { activityId: id })
          .then((done) => {
            if (cancelled) done?.();
            else cleanup = done;
          })
          .catch((e) => {
            if (!cancelled) node.textContent = String(e.message);
          });
    }
    return () => {
      cancelled = true;
      controller.abort();
      cleanup?.();
    };
  }, [tenant, offering, id, teacher, status]);
  return <div ref={root} />;
}
export function CourseLearningCenter({
  renderReader,
}: {
  renderReader: (reader: {
    tenant: string;
    offering: string;
    resourceId: string;
    publicationId: string;
  }) => React.ReactNode;
}) {
  const route = learningCenterRoute(location.pathname)!;
  const offeringStatus =
    (window as Window & { zhibanCoursePage?: { offering?: { status: string } } }).zhibanCoursePage
      ?.offering?.status ?? 'CLOSED';
  const query = new URLSearchParams(location.search),
    tenant = query.get('space')!,
    offering = query.get('offering')!;
  const [outline, setOutline] = useState<Outline | null>(null),
    [directoryOpen, setDirectoryOpen] = useState(false),
    [units, setUnits] = useState<Unit[]>([]),
    [preview, setPreview] = useState<Preview | null>(null),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [retry, setRetry] = useState(0);
  const unit = units.find((u) => u.id === route.unit) ?? (!route.unit ? units[0] : undefined);
  const href = (u?: Unit) =>
    `/zhiban/${route.role}/courses/${route.course}/learning-center${u ? '/' + u.id : ''}?space=${tenant}&offering=${offering}`;
  useEffect(() => {
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 15000);
    void (async () => {
      const data = await read<Outline>(
        `/api/zhiban/learning/${tenant}/offerings/${offering}/outline`,
        controller.signal,
      );
      if (data.mode !== route.role.toUpperCase()) throw Error('当前身份与课程入口不匹配。');
      const chapters = data.mode === 'TEACHER' ? (data.published ?? []) : data.chapters;
      const authorized = chapters
        .flatMap((c) => c.units.map((u) => ({ ...u, chapter: c.title })))
        .filter((u) =>
          u.kind === 'LECTURE'
            ? data.resources.some(
                (r) => r.id === u.target && r.state === 'PUBLISHED' && !r.quarantined,
              )
            : u.kind === 'MATERIAL'
              ? (data.materials ?? []).some((m) => m.id === u.target && m.status === 'PUBLISHED')
              : data.activities.some((a) => a.id === u.target && a.status === 'PUBLISHED'),
        );
      setOutline(data);
      setUnits(authorized);
      const selected = route.unit ? authorized.find((u) => u.id === route.unit) : authorized[0];
      if (route.unit && !selected) throw Error('单元不存在、未发布或已不可访问，请返回课程目录。');
      if (selected?.kind === 'LECTURE')
        setPreview(
          await read<Preview>(
            `/api/zhiban/content/${tenant}/offerings/${offering}/resources/${selected.target}/preview?source=published`,
            controller.signal,
          ),
        );
    })()
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
        else setError('读取超时或页面已关闭，请刷新重试。');
      })
      .finally(() => {
        clearTimeout(timer);
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [tenant, offering, route.role, route.unit, retry]);
  if (error)
    return (
      <section role="alert">
        <p>{error}</p>
        <button
          onClick={() => {
            setLoading(true);
            setError('');
            setPreview(null);
            setRetry((n) => n + 1);
          }}
        >
          重新加载
        </button>
        <a
          href={`/zhiban/${route.role}/courses/${route.course}?space=${tenant}&offering=${offering}`}
        >
          返回课程章节
        </a>
      </section>
    );
  if (loading) return <p role="status">正在读取已发布课程单元…</p>;
  const teacher = route.role === 'teacher';
  const chaptersHref =
    '/zhiban/' +
    route.role +
    '/courses/' +
    route.course +
    '?space=' +
    tenant +
    '&offering=' +
    offering;
  const editLink =
    teacher && outline?.canManageContent === true ? (
      <a className="button primary" href={chaptersHref + '#edit-outline'}>
        去编排
      </a>
    ) : null;
  if (!unit)
    return (
      <section className={teacher ? 'published-view' : undefined}>
        <h1>{teacher ? '学生视角 · 已发布内容' : '课程学习'}</h1>
        <p>暂无已发布单元。</p>
        {editLink || <a href={chaptersHref}>返回课程章节</a>}
      </section>
    );
  const moment = (
    window as Window & {
      zhibanWorkspace?: {
        activityMoment: (tenant: string, item: Record<string, string | number>) => void;
      };
    }
  ).zhibanWorkspace?.activityMoment;
  const index = units.findIndex((u) => u.id === unit.id);
  return (
    <section className="learning-center">
      {teacher ? (
        <header className="published-view">
          <div>
            <h1>学生视角 · 已发布内容</h1>
            <p>
              目录 v{outline?.publicationNo} · {units.length} 个单元 · 只读预览
            </p>
          </div>
          {editLink}
        </header>
      ) : (
        <>
          <h1>课程学习</h1>
          <p className="muted">
            目录 v{outline?.publicationNo} · 第 {index + 1} / {units.length} 单元
            {unit.kind === 'LECTURE' && ' · 阅读不计作答或成绩'}
          </p>
        </>
      )}
      {outline?.progress?.configured && (
        <div role="status">
          <p>
            {outline.progress.required
              ? `必修活动完成 ${outline.progress.satisfied} / ${outline.progress.required}`
              : '已配置规则，尚无必修活动；不计算完成百分比。'}
          </p>
          <p>进度基于进入本页时的正式证据；提交或评分发布后可刷新查看。</p>
          {outline.progress.rows
            .filter((r) => r.activityId === unit.target)
            .map((r) => (
              <p key={r.activityId}>
                {r.stale
                  ? '规则绑定版本已过期，请联系教师更新。'
                  : r.complete
                    ? '当前活动已满足完成依据。'
                    : '当前活动尚未满足完成依据。'}
                {r.blockedBy.length > 0 &&
                  ` 新进入需先完成：${r.blockedBy.map((id) => units.find((u) => u.target === id)?.title ?? '先修活动').join('、')}。`}{' '}
                已有作答、提交与历史不受先修锁定。
              </p>
            ))}
        </div>
      )}
      {!teacher && (
        <button
          type="button"
          className="student-unit-toggle"
          aria-controls="learning-units"
          aria-expanded={directoryOpen}
          onClick={() => setDirectoryOpen(!directoryOpen)}
        >
          {directoryOpen ? '收起目录' : '单元目录'}
          <span>{unit.chapter}</span>
        </button>
      )}
      <nav id="learning-units" className="learning-unit-list" aria-label="课程单元目录">
        {units.map((u) => (
          <a key={u.id} href={href(u)} aria-current={u.id === unit.id ? 'page' : undefined}>
            {u.chapter} · {u.kind === 'LECTURE' ? '讲义' : u.kind === 'MATERIAL' ? '资源' : '活动'}{' '}
            · {u.title}
          </a>
        ))}
      </nav>
      <article>
        {teacher ? (
          <h2>{unit.title}</h2>
        ) : (
          <div className="learning-unit-heading">
            <h2>{unit.title}</h2>
            {route.role === 'student' &&
              unit.kind === 'LECTURE' &&
              preview?.publicationNo &&
              moment && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() =>
                    moment(tenant, {
                      source: preview.html === undefined ? 'LECTURE' : 'INTERACTIVE',
                      offering_id: offering,
                      id: unit.target,
                      version: preview.publicationNo,
                      title: unit.title,
                    })
                  }
                >
                  即时自评
                </button>
              )}
          </div>
        )}
        {unit.kind === 'LECTURE' &&
          preview &&
          preview.html === undefined &&
          renderReader({
            tenant,
            offering,
            resourceId: unit.target,
            publicationId: preview.publicationId,
          })}
        {unit.kind === 'LECTURE' && preview?.html !== undefined && (
          <a
            className="button primary"
            href={publishedPlayerHref(tenant, offering, unit.target, preview.publicationId)}
          >
            打开互动课件
          </a>
        )}
        {unit.kind === 'MATERIAL' && (
          <MaterialPreview key={unit.target} tenant={tenant} offering={offering} id={unit.target} />
        )}
        {unit.kind === 'ACTIVITY' && (
          <>
            <p>
              {route.role === 'teacher'
                ? '此处预览已发布任务；请从课堂与互动编辑或从学生成绩评分。'
                : '作答、保存草稿、附件和提交记录沿用本课程原规则。'}
            </p>
            <Activity
              tenant={tenant}
              offering={offering}
              id={unit.target}
              teacher={route.role === 'teacher'}
              status={offeringStatus}
            />
          </>
        )}
        {unit.kind !== 'ACTIVITY' && preview?.html === undefined && (
          <details className="student-export-options">
            <summary>下载与导出</summary>
            <PublishedExport
              key={unit.id}
              tenant={tenant}
              offering={offering}
              unit={{ ...unit, kind: unit.kind }}
            />
          </details>
        )}
      </article>
      <nav className="content-controls" aria-label="单元导航">
        {index > 0 && <a href={href(units[index - 1])}>上一单元</a>}
        {index < units.length - 1 && <a href={href(units[index + 1])}>下一单元</a>}
        <a
          href={`/zhiban/${route.role}/courses/${route.course}?space=${tenant}&offering=${offering}`}
        >
          返回课程目录
        </a>
      </nav>
    </section>
  );
}

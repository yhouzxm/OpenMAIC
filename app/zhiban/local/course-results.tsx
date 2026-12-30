/* eslint-disable @typescript-eslint/no-explicit-any -- course-bound native/academic DTO */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
const q = new URLSearchParams(location.search),
  tenant = q.get('tenant'),
  offering = q.get('offering');
if (![tenant, offering].every((v) => /^[a-f0-9-]{36}$/.test(v ?? ''))) throw Error('请选择课程');
const base = `/api/zhiban/course-results/${tenant}/offerings/${offering}`;
type ResultPage = { index: number; cursors: (string | null)[] };
type PageSet = { results: ResultPage; labs: ResultPage; shared: ResultPage };
const firstPage: ResultPage = { index: 0, cursors: [null] };
const firstPages: PageSet = { results: firstPage, labs: firstPage, shared: firstPage };
declare global {
  interface Window {
    zhibanPagination: {
      create(): {
        cancel(): void;
        render(
          nav: HTMLElement,
          options: {
            key: string;
            page: number;
            knownPages: number;
            hasNext: boolean;
            move(target: number): Promise<boolean>;
          },
        ): void;
      };
    };
  }
}
const { zhibanPagination } = window;
let token: Promise<string> | undefined;
const commands = new Map<string, string>();
const sourceLabel = (v: string) =>
  (
    ({
      NATIVE_QUIZ_SERVER_RECOMPUTED: '课堂自测',
      NATIVE_PBL_SERVER_TERMINAL: '项目学习',
      LEARNER_REFLECTION_FIXED_PUBLICATION: '课件学习反思',
    }) as Record<string, string>
  )[v] ?? v;
const points = (v: unknown) => (Number(v) / 100).toFixed(2).replace(/\.?0+$/, '');
const attemptLabel = (v: string) =>
  (({ IN_PROGRESS: '作答中', SUBMITTED: '已提交', ABANDONED: '已结束' }) as Record<string, string>)[
    v
  ] ?? '待核对';
async function api(body?: unknown, pages: PageSet = firstPages) {
  const h = new Headers({ 'x-zhiban-request': 'identity-v1' });
  if (body) {
    token ??= fetch('/api/zhiban/identity/csrf', {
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
    h.set('content-type', 'application/json');
    h.set('x-zhiban-csrf', await token!);
    const key = JSON.stringify(body);
    if (!commands.has(key)) {
      if (commands.size >= 80) commands.delete(commands.keys().next().value!);
      commands.set(key, crypto.randomUUID());
    }
    h.set('x-zhiban-command', commands.get(key)!);
  }
  const query = new URLSearchParams();
  for (const [key, param] of [
    ['results', 'before'],
    ['labs', 'labBefore'],
    ['shared', 'sharedBefore'],
  ] as const) {
    const page = pages[key];
    if (page.cursors[page.index]) query.set(param, page.cursors[page.index]!);
  }
  const r = await fetch(base + (!body && query.size ? '?' + query : ''), {
    method: body ? 'POST' : 'GET',
    headers: h,
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: 'no-store',
  });
  const v = await r.json();
  if (!r.ok)
    throw Object.assign(
      Error(
        (
          {
            INVALID_STATE: '当前成果尚未就绪、课堂未启用，或作答状态已变化，请刷新核对。',
            CONFLICT: '版本已变化，请刷新后重新选择。',
            FORBIDDEN: '当前课程资格已失效。',
            DEADLINE_PASSED: '已到截止时间。',
            NOT_FOUND: '未找到本人可用的成果。',
            COURSE_RESULT_REQUIRED: '须核验本次尝试的课堂成果后提交。',
          } as Record<string, string>
        )[v.error?.code ?? v.errorCode] ?? `操作未完成（${r.status}）`,
      ),
      { status: r.status },
    );
  return v;
}
function Root() {
  const [tab, setTab] = useState<keyof PageSet>(() =>
    location.hash === '#labs' ? 'labs' : location.hash === '#shared' ? 'shared' : 'results',
  );
  const [shareSource, setShareSource] = useState('');
  const [data, setData] = useState<any>(),
    [notice, setNotice] = useState('正在核对课程权限…'),
    [busy, setBusy] = useState(false),
    [activity, setActivity] = useState(''),
    [source, setSource] = useState(''),
    [scene, setScene] = useState(''),
    [reflection, setReflection] = useState(''),
    [current, setCurrent] = useState(q.get('attempt') ?? ''),
    [proof, setProof] = useState<any>(),
    [confirm, setConfirm] = useState(false),
    [shareTitle, setShareTitle] = useState('课堂小结'),
    [shareText, setShareText] = useState(''),
    [board, setBoard] = useState(false),
    [pages, setPages] = useState(firstPages),
    [pagination] = useState(() => zhibanPagination.create());
  const pager = useRef<HTMLElement>(null);
  const labPager = useRef<HTMLElement>(null);
  const sharedPager = useRef<HTMLElement>(null);
  const [labPagination] = useState(() => zhibanPagination.create());
  const [sharedPagination] = useState(() => zhibanPagination.create());
  const readingOrWriting = useRef(false);
  useEffect(() => {
    if (!reflection.trim() || proof) return;
    const unload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    const leave = (e: MouseEvent) => {
      const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
      if (
        a &&
        a.href !== location.href &&
        !window.confirm('本人反思尚未保存，离开将丢失本页输入。确定离开？')
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', leave, true);
    return () => {
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', leave, true);
    };
  }, [reflection, proof]);
  const readPage = useCallback(async (next: PageSet) => {
    try {
      const result = await api(undefined, next);
      setData(result);
      setPages(next);
      setNotice('');
      return true;
    } catch (e) {
      const error = e as Error & { status?: number };
      if (error.status === 401 || error.status === 403) setData(undefined);
      setNotice(error.message);
      return false;
    }
  }, []);
  const loadPage = useCallback(
    async (next: PageSet) => {
      if (readingOrWriting.current) return false;
      readingOrWriting.current = true;
      setBusy(true);
      try {
        return await readPage(next);
      } finally {
        readingOrWriting.current = false;
        setBusy(false);
      }
    },
    [readPage],
  );
  useEffect(() => {
    void loadPage(firstPages);
    return () => {
      pagination.cancel();
      labPagination.cancel();
      sharedPagination.cancel();
    };
  }, [loadPage, pagination, labPagination, sharedPagination]);
  useLayoutEffect(() => {
    if (!data) return;
    for (const [key, ref, control, next] of [
      ['results', pager, pagination, data.next],
      ['labs', labPager, labPagination, data.labNext],
      ['shared', sharedPager, sharedPagination, data.sharedNext],
    ] as const) {
      if (!ref.current) continue;
      const page = pages[key];
      control.render(ref.current, {
        key: base + key,
        page: page.index + 1,
        knownPages: page.cursors.length,
        hasNext: !!next,
        move: (target) => {
          const cursors = [...page.cursors];
          if (target === page.index + 2) cursors[target - 1] = next;
          return loadPage({ ...pages, [key]: { index: target - 1, cursors } });
        },
      });
    }
  }, [data, pages, pagination, labPagination, sharedPagination, loadPage]);
  const act = data?.activities.find((a: any) => a.id === activity),
    sharedSource = data?.choices.find((c: any) => c.resourceId === shareSource),
    src = data?.choices.find((c: any) => c.resourceId === source),
    selected = src?.scenes.find((s: any) => s.id === scene),
    attempt = data?.attempts.find((a: any) => a.id === current),
    anchorTask = data?.tasks.find(
      (t: any) =>
        t.activity_id === attempt?.activity_id && t.activity_version === attempt?.activity_version,
    );
  async function run(body: any, done?: (v: any) => void) {
    if (readingOrWriting.current) return;
    pagination.cancel();
    labPagination.cancel();
    sharedPagination.cancel();
    readingOrWriting.current = true;
    setBusy(true);
    setNotice('正在处理…');
    try {
      const v = await api(body);
      done?.(v);
      if (body.type === 'SHARE') {
        setShareText('');
        setBoard(false);
        setShareTitle('课堂小结');
      }
      if (await readPage(pages)) setNotice('已保存');
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      readingOrWriting.current = false;
      setBusy(false);
    }
  }
  const classUrl = (s: any, id?: string) =>
    `/zhiban/native-classroom?tenant=${tenant}&offering=${offering}&resource=${s.resourceId}&publication=${s.publicationId}&scene=${encodeURIComponent(s.sceneId ?? '')}${id ? '&resultAttempt=' + id : ''}`;
  return (
    <>
      <div className="result-title">
        <h2>{data?.teacher ? '课堂结果' : '课堂成果与共享结果'}</h2>
        <a href={`/zhiban/learning?tenant=${tenant}&offering=${offering}`}>活动与作答</a>
        <button
          disabled={busy}
          onClick={() => {
            pagination.cancel();
            labPagination.cancel();
            sharedPagination.cancel();
            void loadPage(pages);
          }}
        >
          刷新
        </button>
      </div>
      {data?.teacher && (
        <nav aria-label="课堂结果分类" className="result-tabs">
          {(['results', 'labs', 'shared'] as const).map((key) => (
            <button
              key={key}
              aria-current={tab === key ? 'page' : undefined}
              onClick={() => {
                setTab(key);
                history.replaceState(history.state, '', '#' + key);
              }}
            >
              {{ results: '正式成果', labs: '实验报告', shared: '课堂小结' }[key]}
            </button>
          ))}
        </nav>
      )}
      <p role="status">{notice}</p>
      {data && (
        <>
          {data.teacher ? (
            <details className="result-config" hidden={tab !== 'results'}>
              <summary>配置成果任务</summary>
              {!data.choices.length && <p>暂无可用原生课件，请先发布课件。</p>}
              <div className="grid">
                <label>
                  已发布文字活动
                  <select
                    aria-label="成果活动"
                    value={activity}
                    onChange={(e) => setActivity(e.target.value)}
                  >
                    <option value="">请选择活动</option>
                    {data.activities.map((a: any) => (
                      <option key={a.id} value={a.id}>
                        {a.title} · v{a.published_version}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  原生课件
                  <select
                    aria-label="成果课件"
                    value={source}
                    onChange={(e) => {
                      setSource(e.target.value);
                      setScene('');
                    }}
                  >
                    <option value="">请选择已发布课件</option>
                    {data.choices.map((c: any) => (
                      <option key={c.resourceId} value={c.resourceId}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  成果场景
                  <select
                    disabled={!src}
                    aria-label="成果场景"
                    value={scene}
                    onChange={(e) => setScene(e.target.value)}
                  >
                    <option value="">请选择场景</option>
                    {src?.scenes.map((s: any) => (
                      <option key={s.id} value={s.id}>
                        {s.title} ·{' '}
                        {s.kind === 'PBL' ? '自主PBL' : s.kind === 'QUIZ' ? '原生测验' : '学习反思'}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {act && (
                <p>
                  《{act.title}》v{act.published_version} ·
                  只影响新尝试。更换来源需先发布活动新版本。
                </p>
              )}
              {selected && (
                <p>
                  {selected.kind === 'PBL'
                    ? '先开始本次作答，再完成项目。'
                    : selected.kind === 'QUIZ'
                      ? '客观题自动核算，简答题由教师批改。'
                      : '学生根据该场景提交反思。'}
                </p>
              )}
              <div className="actions">
                <button
                  className="primary"
                  disabled={busy || !act || !selected}
                  onClick={() => {
                    const t = data.tasks.find(
                      (t: any) =>
                        t.activity_id === activity && t.activity_version === act.published_version,
                    );
                    if (
                      !window.confirm(
                        `发布《${act.title}》v${act.published_version} 的成果要求？场景「${selected.title}」，只影响新尝试。`,
                      )
                    )
                      return;
                    void run({
                      type: 'SET_TASK',
                      activityId: activity,
                      activityVersion: act.published_version,
                      revision: t?.revision ?? '0',
                      enabled: true,
                      spec: {
                        resourceId: source,
                        publicationId: src.publicationId,
                        sceneId: scene,
                        kind: selected.kind,
                        sourceDigest: src.sourceDigest,
                      },
                    });
                  }}
                >
                  发布成果要求
                </button>
                {src && (
                  <a className="button" href={classUrl({ ...src, sceneId: scene })}>
                    进入原生课堂／启停
                  </a>
                )}
              </div>
              {data.tasks.length > 0 && <h3>已发布要求</h3>}
              {data.tasks.map((t: any) => (
                <article key={t.activity_id + ':' + t.activity_version}>
                  <strong>
                    {data.activities.find((a: any) => a.id === t.activity_id)?.title ?? '历史活动'}
                  </strong>{' '}
                  · v{t.activity_version} ·{' '}
                  {t.spec.kind === 'QUIZ' ? '测验' : t.spec.kind === 'PBL' ? '项目' : '反思'} ·{' '}
                  {t.enabled ? '启用' : '停止新加入'}
                  <button
                    disabled={busy}
                    onClick={() =>
                      void run({
                        type: 'SET_TASK',
                        activityId: t.activity_id,
                        activityVersion: t.activity_version,
                        revision: t.revision,
                        enabled: !t.enabled,
                        spec: t.spec,
                      })
                    }
                  >
                    {t.enabled ? '停止新尝试要求' : '重新启用'}
                  </button>
                </article>
              ))}
            </details>
          ) : (
            <section>
              <h2>我的课堂成果任务</h2>
              {data.tasks
                .filter((t: any) => t.enabled)
                .map((t: any) => (
                  <article key={t.activity_id + ':' + t.activity_version}>
                    <h3>
                      {data.activities.find((a: any) => a.id === t.activity_id)?.title ??
                        '课堂成果任务'}
                    </h3>
                    <p>
                      {t.spec.kind === 'PBL'
                        ? '自主PBL：开始本次尝试后，在原生场景完成任务。'
                        : t.spec.kind === 'QUIZ'
                          ? '原生测验：开始本次尝试后作答并提交自测。'
                          : '固定课件学习反思：本人说明将明确标记为学习者报告。'}
                    </p>
                    <button
                      disabled={busy}
                      onClick={() =>
                        void run(
                          {
                            type: 'START',
                            activityId: t.activity_id,
                            activityVersion: t.activity_version,
                          },
                          (v) => {
                            setCurrent(v.id);
                            setProof(undefined);
                            setConfirm(false);
                          },
                        )
                      }
                    >
                      开始／续接成果尝试
                    </button>
                  </article>
                ))}
              {!data.tasks.some((t: any) => t.enabled) && <p>教师尚未配置成果任务。</p>}
              <label>
                本人尝试
                <select
                  aria-label="本人成果尝试"
                  value={current}
                  onChange={(e) => {
                    setCurrent(e.target.value);
                    setProof(undefined);
                    setConfirm(false);
                  }}
                >
                  <option value="">请选择</option>
                  {data.attempts.map((a: any) => (
                    <option key={a.id} value={a.id}>
                      {data.activities.find((v: any) => v.id === a.activity_id)?.title ??
                        a.activity_id}{' '}
                      · {attemptLabel(a.status)} · {a.id.slice(-6)}
                    </option>
                  ))}
                </select>
              </label>
              {attempt && (
                <>
                  <p>
                    当前尝试：{attemptLabel(attempt.status)} · 修订 {attempt.revision}
                  </p>
                  {anchorTask && (
                    <a className="button" href={classUrl(anchorTask.spec, current)}>
                      进入原生场景作答
                    </a>
                  )}
                  <label>
                    本人反思
                    <textarea
                      aria-label="本人反思"
                      maxLength={4000}
                      value={reflection}
                      onChange={(e) => {
                        setReflection(e.target.value);
                        setProof(undefined);
                        setConfirm(false);
                      }}
                    />
                  </label>
                  <button
                    disabled={
                      busy ||
                      !reflection.trim() ||
                      (attempt.status === 'SUBMITTED' && !attempt.allow_resubmit)
                    }
                    onClick={() =>
                      void run({ type: 'CAPTURE', attemptId: current, reflection }, (v) => {
                        setProof(v);
                        setConfirm(false);
                      })
                    }
                  >
                    从服务端核验并保存成果
                  </button>
                  {proof && (
                    <article>
                      <h3>提交预览</h3>
                      <p>成果来源：{sourceLabel(proof.payload.execution.source)}</p>
                      <p>本人反思：{proof.payload.reflection}</p>
                      <details>
                        <summary>查看固定成果与来源证据</summary>
                        <pre>{JSON.stringify(proof.payload, null, 2)}</pre>
                      </details>
                      <p>练习分／AI评价不会直接成为正式成绩。</p>
                      <label>
                        <input
                          style={{ width: 'auto' }}
                          type="checkbox"
                          checked={confirm}
                          onChange={(e) => setConfirm(e.target.checked)}
                        />{' '}
                        我已核对成果及本人反思，确认提交到正式活动
                      </label>
                      <button
                        className="primary"
                        disabled={busy || !confirm}
                        onClick={() =>
                          void run(
                            {
                              type: 'SUBMIT',
                              attemptId: current,
                              revision: attempt.revision,
                              proofId: proof.id,
                            },
                            () => {
                              setConfirm(false);
                              setProof(undefined);
                            },
                          )
                        }
                      >
                        确认提交成果
                      </button>
                    </article>
                  )}
                </>
              )}
              <h3>本人已核验成果</h3>
              {data.proofs.map((p: any) => (
                <article key={p.id}>
                  <span>
                    {sourceLabel(p.payload.execution.source)} ·{' '}
                    {new Date(p.created_at).toLocaleString()}
                  </span>
                  <button
                    onClick={() => {
                      setCurrent(p.attempt_id);
                      setProof(p);
                      setConfirm(false);
                    }}
                  >
                    查看／继续提交
                  </button>
                </article>
              ))}
            </section>
          )}
          <section hidden={data.teacher && tab !== 'results'} aria-label="正式成果">
            {!data.teacher && <h2>本人提交与成绩回看</h2>}
            {data.submissions.map((s: any) => (
              <article key={s.id} className={data.teacher ? 'submitted-result' : undefined}>
                <h3>{s.title}</h3>
                <p>{data.teacher ? `学生：${s.display_name ?? '姓名待核对'}` : '本人正式提交'}</p>
                <p>来源：{sourceLabel(s.result.classroomEvidence.source)}</p>
                <p>
                  {s.score_points === null
                    ? '成绩尚未发布'
                    : `已发布成绩 ${points(s.score_points)}/${points(s.max_points)} · ${s.feedback}`}
                </p>
                {!data.teacher && (
                  <p>
                    {data.progress?.rows.find((r: any) => r.activityId === s.activity_id)?.complete
                      ? '此活动当前已满足教师发布的完成规则'
                      : data.progress?.rows.some((r: any) => r.activityId === s.activity_id)
                        ? '此活动当前尚未满足教师发布的完成规则'
                        : '此活动未配置完成规则，不自动判定课程完成'}
                  </p>
                )}
                <details>
                  <summary>来源证据</summary>
                  <pre>
                    {JSON.stringify(
                      data.proofs.find((p: any) => p.id === s.result.classroomEvidence.proofId)
                        ?.payload ?? s.result.classroomEvidence,
                      null,
                      2,
                    )}
                  </pre>
                </details>
                {data.teacher && (
                  <a
                    className="button"
                    href={`/zhiban/teacher/courses/${data.courseId}/grades?space=${tenant}&offering=${offering}#hub-review-${s.submission_id}-results`}
                  >
                    {s.score_points === null ? '去批改' : '查看成绩'}
                  </a>
                )}
              </article>
            ))}
            {!data.submissions.length && <p>尚无正式成果提交。</p>}
            <nav
              hidden={!pages.results.index && !data.next}
              ref={pager}
              aria-label="正式课堂成果分页"
              aria-busy={busy}
              inert={busy}
            />
          </section>
          <section hidden={data.teacher && tab !== 'labs'} aria-label="实验报告">
            {!data.teacher && <h2>实验报告与计算来源</h2>}
            {data.labReports?.map((r: any) => (
              <article key={r.submission_id}>
                <h3>{r.title}</h3>
                <p>{r.runs.length ? '含服务端模拟计算（非仪器实测）' : '学习者填写报告'}</p>
                <p>{r.conclusion}</p>
                <p>
                  {r.score_points === null
                    ? '成绩尚未发布'
                    : `已发布成绩 ${points(r.score_points)}/${points(r.max_points)}`}
                </p>
                <details>
                  <summary>计算与来源摘要</summary>
                  <pre>{JSON.stringify(r.runs, null, 2)}</pre>
                </details>
                <a
                  className="button"
                  href={`/zhiban/flow?tenant=${tenant}&offering=${offering}&mode=${data.teacher ? 'TEACHER' : 'STUDENT'}#notebook-${r.notebook_id}`}
                >
                  查看原实验报告
                </a>
              </article>
            ))}
            {!data.labReports?.length && <p>尚无本课程实验正式报告。</p>}
            <nav
              hidden={!pages.labs.index && !data.labNext}
              ref={labPager}
              aria-label="实验报告分页"
              aria-busy={busy}
              inert={busy}
            />
          </section>
          <section hidden={data.teacher && tab !== 'shared'} aria-label="课堂小结">
            {!data.teacher && <h2>全班共享课堂小结</h2>}
            {data.teacher && (
              <details className="result-config">
                <summary>发布课堂小结</summary>
                <p>发布后全班可见，不计入成绩。</p>
                <label>
                  来源课件
                  <select
                    aria-label="共享课件"
                    value={shareSource}
                    onChange={(e) => setShareSource(e.target.value)}
                  >
                    <option value="">请选择</option>
                    {data.choices.map((c: any) => (
                      <option key={c.resourceId} value={c.resourceId}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  标题
                  <input
                    value={shareTitle}
                    onChange={(e) => setShareTitle(e.target.value)}
                    maxLength={120}
                  />
                </label>
                <label>
                  教师课堂小结
                  <textarea
                    aria-label="教师课堂小结"
                    value={shareText}
                    onChange={(e) => setShareText(e.target.value)}
                    maxLength={4000}
                  />
                </label>
                <label>
                  <input
                    style={{ width: 'auto' }}
                    type="checkbox"
                    checked={board}
                    onChange={(e) => setBoard(e.target.checked)}
                  />{' '}
                  同时发布本人原生课堂板书文字（不含脚本、媒体或私人聊天）
                </label>
                <button
                  disabled={busy || !sharedSource || !shareText.trim()}
                  onClick={() =>
                    void run({
                      type: 'SHARE',
                      resourceId: shareSource,
                      publicationId: sharedSource.publicationId,
                      title: shareTitle,
                      summary: shareText,
                      includeWhiteboard: board,
                    })
                  }
                >
                  发布全班共享小结
                </button>
              </details>
            )}
            {!data.shared.length && <p>暂无已发布的课堂小结。</p>}
            {data.shared.map((s: any) => (
              <article key={s.id}>
                <h3>{s.title}</h3>
                <p>{s.summary}</p>
                {data.teacher && (
                  <button
                    disabled={busy}
                    onClick={() => void run({ type: 'RETRACT_SHARED', sharedId: s.id })}
                  >
                    撤回此共享小结
                  </button>
                )}
                {s.whiteboard?.length > 0 && <pre>{s.whiteboard.join('\n\n')}</pre>}
                <small>发布于 {new Date(s.created_at).toLocaleString()}</small>
                <details>
                  <summary>来源版本</summary>
                  <code>{s.source_digest}</code>
                </details>
              </article>
            ))}
            <nav
              hidden={!pages.shared.index && !data.sharedNext}
              ref={sharedPager}
              aria-label="共享课堂小结分页"
              aria-busy={busy}
              inert={busy}
            />
          </section>
        </>
      )}
      {data?.teacher && (
        <details className="result-guide">
          <summary>成果来源与计分说明</summary>
          仅列正式提交的成果。模拟计算不代表仪器实测，成绩以教师发布为准。
        </details>
      )}
    </>
  );
}
void (
  window as Window & { zhibanCoursePage?: { ready: Promise<boolean> } }
).zhibanCoursePage?.ready.then((ready) => {
  if (ready) createRoot(document.getElementById('course-results-root')!).render(<Root />);
});

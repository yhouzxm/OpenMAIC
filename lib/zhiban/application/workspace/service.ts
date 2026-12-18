import { assetCommand, type AssetCommand, type TemplateContent } from './assets';
import { supportCommand, type SupportCommand } from './support';
import { canArrange, planChange, type PlanChange } from './plan';
import { createHash } from 'node:crypto';
import type { AcademicContext, AcademicStore } from '../academic/service';
import {
  academicAdmin,
  academicStudent,
  academicId,
  academicText,
  AcademicError,
  requireAcademic,
  type AcademicActor,
} from '../../domain/academic/model';
export interface WorkspaceQuery {
  kind:
    | 'courses'
    | 'roster'
    | 'teachers'
    | 'tasks'
    | 'work'
    | 'reviews'
    | 'inbox'
    | 'requests'
    | 'templates';
  q: string;
  state: 'ALL' | 'OPEN' | 'CLOSED';
  limit: number;
  offering: string | null;
  after: string | null;
  /** Server-side revalidation only; never accepted as query parameters. */
  targets?: string[];
}
export interface WorkspacePage {
  rows: Record<string, unknown>[];
  next: string | null;
}
export interface WorkspaceTransaction {
  assets?(
    actor: AcademicActor,
    context: AcademicContext,
    x: AssetCommand,
    content?: TemplateContent,
  ): Promise<unknown>;
  study?(actor: AcademicActor, input: unknown): Promise<unknown>;
  support?(actor: AcademicActor, command: SupportCommand): Promise<Record<string, unknown>>;
  arrange?(actor: AcademicActor, command: PlanChange): Promise<{ revision: string }>;
  read(actor: AcademicActor, query: WorkspaceQuery): Promise<WorkspacePage>;
}
function binding(context: AcademicContext, q: WorkspaceQuery) {
  return createHash('sha256')
    .update(JSON.stringify([context.tenantId, context.actorMembershipId, { ...q, after: null }]))
    .digest('hex');
}
export function workspaceQuery(
  context: AcademicContext,
  kind: WorkspaceQuery['kind'],
  input: Record<string, string>,
): WorkspaceQuery {
  const hub = ['tasks', 'work', 'reviews', 'inbox', 'requests'].includes(kind);
  requireAcademic(
    Object.keys(input).every((k) =>
      hub
        ? [
            'cursor',
            'limit',
            ...(['reviews', 'inbox', 'requests'].includes(kind) ? ['q'] : []),
          ].includes(k)
        : ['q', 'limit', 'cursor', ...(kind === 'courses' ? ['state'] : ['offering'])].includes(k),
    ),
  );
  const q = academicText((input.q ?? '').trim(), 120, true),
    limit = input.limit ?? '20',
    state = hub || kind === 'templates' ? 'OPEN' : (input.state ?? 'ALL');
  requireAcademic(
    q.isWellFormed() &&
      ['10', '20', '50'].includes(limit) &&
      ['ALL', 'OPEN', 'CLOSED'].includes(state),
  );
  if (['inbox', 'requests'].includes(kind))
    requireAcademic(['', 'PENDING', 'MORE', 'WAITING', 'REVIEW', 'CLOSED'].includes(q));
  const query: WorkspaceQuery = {
    kind,
    q,
    state: state as WorkspaceQuery['state'],
    limit: Number(limit),
    offering: !hub && kind !== 'courses' ? academicId(input.offering) : null,
    after: null,
  };
  if (input.cursor !== undefined) {
    requireAcademic(/^[A-Za-z0-9_-]{1,512}$/.test(input.cursor));
    const raw = Buffer.from(input.cursor, 'base64url').toString('utf8');
    requireAcademic(Buffer.from(raw).toString('base64url') === input.cursor);
    const [v, id, hash, ...extra] = raw.split(':');
    requireAcademic(v === '1' && extra.length === 0 && hash === binding(context, query));
    query.after = academicId(id);
  }
  return query;
}
export function workspaceCursor(context: AcademicContext, q: WorkspaceQuery, id: string) {
  return Buffer.from(`1:${academicId(id)}:${binding(context, q)}`).toString('base64url');
}
/** Presentation only: resource access continues to use the existing scoped checks. */
export function workspaceRoles(actor: AcademicActor): string[] {
  const roles: string[] = [];
  if (academicAdmin(actor)) roles.push('ADMIN');
  if (
    actor.grants.some(
      (g) =>
        g.roleCode === 'TEACHER' &&
        g.validFrom <= actor.now &&
        (g.validUntil === null || g.validUntil > actor.now) &&
        ((g.scopeKind === 'TENANT' && g.scopeId === null) ||
          (['COURSE', 'CLASS'].includes(g.scopeKind) && g.scopeId !== null)),
    )
  )
    roles.push('TEACHER');
  if (academicStudent(actor)) roles.push('STUDENT');
  return roles;
}
export type StudyPlanner = (
  tenant: string,
  member: string,
  prompt: string,
  signal: AbortSignal,
) => Promise<unknown>;
export class WorkspaceService {
  constructor(
    private readonly store: AcademicStore,
    private readonly planner?: StudyPlanner,
    private readonly budget = { concurrent: 2, perHour: 8, timeoutMs: 42000 },
    private readonly library?: () => TemplateContent,
  ) {}
  assets(context: AcademicContext, input: unknown) {
    const command = assetCommand(input);
    return this.store.run(context, null, async (actor, tx) => {
      requireAcademic(!academicAdmin(actor), 'FORBIDDEN');
      requireAcademic(tx.workspace?.assets, 'UNAVAILABLE');
      return tx.workspace.assets(actor, context, command, this.library?.());
    });
  }
  private inFlight = new Set<string>();
  private usage = new Map<string, number[]>();
  private async planCall(context: AcademicContext, key: string, prompt: string) {
    if (!this.planner) return null;
    const now = Date.now();
    for (const [k, v] of this.usage) if (v[v.length - 1] <= now - 3600000) this.usage.delete(k);
    const recent = (this.usage.get(key) ?? []).filter((t) => t > now - 3600000);
    if (
      this.inFlight.has(key) ||
      this.inFlight.size >= this.budget.concurrent ||
      recent.length >= this.budget.perHour
    )
      return null;
    this.inFlight.add(key);
    this.usage.set(key, [...recent, now]);
    let value: unknown;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      value = await Promise.race([
        this.planner(context.tenantId, context.actorMembershipId, prompt, controller.signal),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => {
            controller.abort();
            resolve(null);
          }, this.budget.timeoutMs);
        }),
      ]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      this.inFlight.delete(key);
    }
    return value;
  }
  async advising(context: AcademicContext, input: unknown) {
    requireAcademic(input && typeof input === 'object' && !Array.isArray(input), 'INVALID_INPUT');
    const x = input as Record<string, unknown>;
    const action = x.action;
    requireAcademic(
      typeof action === 'string' &&
        ['LIST', 'ASSIST', 'CONTACT', 'FOLLOW', 'DONE', 'REMIND', 'RECOVER', 'ACK'].includes(
          action,
        ),
      'INVALID_INPUT',
    );
    const list = action === 'LIST',
      ai = action === 'ASSIST';
    const keys = list ? ['action', 'after'] : ai ? ['action', 'id'] : ['action', 'id', 'seq'];
    requireAcademic(
      Object.keys(x).every((k) => keys.includes(k)),
      'INVALID_INPUT',
    );
    const id = list ? null : academicId(x.id),
      after = list && x.after != null ? academicId(x.after) : null;
    const seq = list || ai ? undefined : x.seq;
    requireAcademic(
      list || ai || (typeof seq === 'number' && Number.isSafeInteger(seq) && seq >= 0),
      'INVALID_INPUT',
    );
    const found = await this.store.run(context, null, async (a, t) => {
      requireAcademic(t.advising, 'UNAVAILABLE');
      const results = await t.advising.find(a, id, after);
      if (id && !results.length) await t.advising.log(a, id, 'DENIED');
      return results;
    });
    requireAcademic(list || found.length, 'FORBIDDEN');
    const rows = [];
    for (const target of found.slice(0, 8)) {
      const read = async () => {
        requireAcademic(this.store.runForRelated, 'UNAVAILABLE');
        return this.store.runForRelated(
          context,
          target.member === context.actorMembershipId ? target.advisor : target.member,
          async (a, t) => {
            requireAcademic(t.advising, 'UNAVAILABLE');
            return t.advising.access(a, target, list ? 'READ' : action, seq as number | undefined);
          },
        );
      };
      try {
        const row = await read();
        if (!ai) {
          rows.push(row);
          continue;
        }
        requireAcademic('tasks' in row && row.tasks, 'FORBIDDEN');
        const choices = [
          '联系学生确认可用时间，约定一个短学习时段。',
          '先回到未完成任务，列出一个具体困难再联系任课教师。',
          '先核对逾期任务的补学条件，再与任课教师确认可行安排。',
        ];
        const overdue = row.tasks.some((t) => t.overdue);
        const value = await this.planCall(
          context,
          'advisor:' + context.tenantId + ':' + context.actorMembershipId,
          JSON.stringify({
            intent: overdue ? '有逾期未交，选择恢复学习步骤' : '选择学习跟进步骤',
            choices: choices.map((title, i) => ({ number: i + 1, title })),
          }),
        );
        const fresh = await read();
        requireAcademic(
          'tasks' in fresh &&
            JSON.stringify(row.tasks) === JSON.stringify(fresh.tasks) &&
            fresh.seq === row.seq,
          'CONFLICT',
        );
        const n = (value as { choice?: number } | null)?.choice;
        return typeof n === 'number' && Number.isInteger(n) && choices[n - 1]
          ? { mode: 'MODEL', text: choices[n - 1] }
          : { mode: 'RULES', text: choices[overdue ? 2 : 0] };
      } catch (e) {
        if (
          !(e instanceof AcademicError) ||
          !['INACTIVE_MEMBER', 'FORBIDDEN', 'CONFLICT', 'INVALID_STATE'].includes(e.code)
        )
          throw e;
        await this.store.run(context, null, async (a, t) =>
          t.advising?.log(a, target.id, 'DENIED'),
        );
        if (!list) throw e;
      }
    }
    return { rows, next: found.length > 8 ? found[7].id : null };
  }
  async suggest(context: AcademicContext, input: unknown) {
    requireAcademic(
      input &&
        typeof input === 'object' &&
        Object.keys(input).sort().join(',') === 'intent,minutes,scope',
    );
    const x = input as Record<string, unknown>;
    const intent = academicText(x.intent, 180);
    const minutes = x.minutes;
    requireAcademic(
      typeof minutes === 'number' && Number.isInteger(minutes) && minutes >= 0 && minutes <= 720,
    );
    const query = workspaceQuery(context, 'tasks', { limit: '50' });
    requireAcademic(x.scope === binding(context, query), 'FORBIDDEN');
    const facts = (ids?: string[]) =>
      this.store.run(context, null, async (actor, tx) => {
        requireAcademic(!academicAdmin(actor) && academicStudent(actor), 'FORBIDDEN');
        requireAcademic(tx.workspace, 'UNAVAILABLE');
        // Never hold database connections or authorization locks while waiting for a provider.
        const out: Record<string, unknown>[] = [];
        let after: string | null = null;
        for (let i = 0; i < 8; i++) {
          const page: WorkspacePage = await tx.workspace.read(actor, {
            ...query,
            targets: ids,
            after,
          });
          for (const row of page.rows) {
            // An optional review can leave the recommendation pool without hiding the course.
            const practice = row.practice as
              | {
                  paused?: boolean;
                  cancelled?: boolean;
                  reviewAt?: number | null;
                  needsPractice?: boolean;
                  stage?: number;
                }
              | undefined;
            if (
              practice &&
              (practice.paused ||
                practice.cancelled ||
                (practice.reviewAt != null
                  ? practice.reviewAt > actor.now
                  : !!practice.stage && !practice.needsPractice))
            )
              continue;
            if (canArrange(row)) out.push(row);
          }
          after = page.next;
          if (!after) break;
        }
        return { rows: out, partial: !!after, now: actor.now };
      });
    const data = await facts();
    const rows = data.rows
      .sort(
        (a, b) =>
          Number(!!b.draft) - Number(!!a.draft) ||
          (Number(a.deadline_at) || Infinity) - (Number(b.deadline_at) || Infinity),
      )
      .slice(0, 20);
    const fallback = { mode: 'RULES' as const };
    if (!rows.length || !this.planner) return fallback;
    const prompt = JSON.stringify({
      intent,
      availableMinutes: minutes || null,
      choices: rows.map((r, i) => ({
        number: i + 1,
        course: r.course_name,
        chapter: r.chapter,
        objective: r.objective,
        title: r.title,
        chapterMinutes: r.estimatedMinutes,
        practice: r.practice ? { evidence: (r.practice as { status: string }).status } : undefined,
        started: r.started,
        type: r.type,
        remainingHours: r.deadline_at
          ? Math.ceil((Number(r.deadline_at) - data.now) / 3600000)
          : null,
      })),
    });
    const value = await this.planCall(context, String(x.scope), prompt);
    if (!value || typeof value !== 'object') return fallback;
    const v = value as Record<string, unknown>;
    if (
      typeof v.choice !== 'number' ||
      !Number.isInteger(v.choice) ||
      !rows[v.choice - 1] ||
      typeof v.minutes !== 'number' ||
      !Number.isInteger(v.minutes) ||
      v.minutes < 1 ||
      v.minutes > 720 ||
      typeof v.reason !== 'string' ||
      !v.reason.trim() ||
      v.reason.length > 240 ||
      /https?:|[<>\u0000-\u001f]/i.test(v.reason)
    )
      return fallback;
    const original = rows[v.choice - 1];
    const [fresh] = (await facts([String(original.id)])).rows;
    requireAcademic(
      fresh &&
        JSON.stringify(fresh.practice) === JSON.stringify(original.practice) &&
        fresh.source === original.source &&
        fresh.planRevision === original.planRevision &&
        fresh.progress === original.progress &&
        fresh.objective === original.objective &&
        fresh.chapter === original.chapter &&
        fresh.submitted === original.submitted,
      'CONFLICT',
    );
    return {
      mode: 'MODEL',
      source: fresh.source,
      id: fresh.id,
      revision: fresh.planRevision,
      minutes: Math.min(minutes || 720, v.minutes),
      reason: v.reason.trim(),
      count: rows.length,
      partial: data.partial || data.rows.length > rows.length,
    };
  }

  support(context: AcademicContext, input: unknown) {
    const command = supportCommand(input);
    return this.store.run(context, null, async (actor, tx) => {
      requireAcademic(!academicAdmin(actor), 'FORBIDDEN');
      requireAcademic(tx.workspace?.support, 'UNAVAILABLE');
      return tx.workspace.support(actor, command);
    });
  }
  study(context: AcademicContext, input: unknown) {
    return this.store.run(context, null, async (actor, tx) => {
      requireAcademic(tx.workspace?.study, 'UNAVAILABLE');
      return tx.workspace.study(actor, input);
    });
  }
  arrange(context: AcademicContext, input: unknown) {
    const command = planChange(input);
    return this.store.run(context, null, async (actor, tx) => {
      requireAcademic(academicStudent(actor) && !academicAdmin(actor), 'FORBIDDEN');
      requireAcademic(tx.workspace?.arrange, 'UNAVAILABLE');
      return tx.workspace.arrange(actor, command);
    });
  }
  read(context: AcademicContext, kind: WorkspaceQuery['kind'], input: Record<string, string>) {
    const query = workspaceQuery(context, kind, input);
    return this.store.run(context, null, async (actor, tx) => {
      if (kind === 'courses' && academicAdmin(actor))
        return {
          mode: 'ADMIN' as const,
          roles: workspaceRoles(actor),
          rows: [],
          nextCursor: null,
          asOf: actor.now,
        };
      if (['tasks', 'work', 'reviews', 'inbox', 'requests', 'templates'].includes(kind))
        requireAcademic(
          !academicAdmin(actor) &&
            workspaceRoles(actor).includes(
              ['tasks', 'requests'].includes(kind) ? 'STUDENT' : 'TEACHER',
            ),
          'FORBIDDEN',
        );
      if (!tx.workspace) throw new AcademicError('UNAVAILABLE');
      const page = await tx.workspace.read(actor, query);
      return {
        mode: 'MEMBER' as const,
        roles: workspaceRoles(actor),
        ...(['tasks', 'work', 'reviews', 'inbox', 'requests'].includes(kind)
          ? { scope: binding(context, query) }
          : {}),
        rows: page.rows,
        nextCursor: page.next ? workspaceCursor(context, query, page.next) : null,
        asOf: actor.now,
      };
    });
  }
}

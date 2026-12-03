import { createHash } from 'node:crypto';
import type { AcademicContext, AcademicStore } from '../academic/service';
import {
  classGradebookCsv,
  classGradebookQuery,
  type ClassGradebookQuery,
  type ClassGradebookRow,
} from './class-gradebook';
import {
  academicAdmin,
  academicId,
  academicText,
  AcademicError,
  requireAcademic,
  type AcademicActor,
} from '../../domain/academic/model';
/** Committed Academic command types only; other domain/security logs are outside this view. */
export const managementAuditEvents = [
  'CREATE_TERM',
  'EDIT_TERM',
  'SET_TERM_ACTIVE',
  'DELETE_TERM',
  'CREATE_COURSE',
  'EDIT_COURSE',
  'ASSIGN_COURSE_TEACHER',
  'PUBLISH_COURSE',
  'ARCHIVE_COURSE',
  'DELETE_COURSE',
  'CREATE_CLASS',
  'EDIT_CLASS',
  'SET_CLASS_ACTIVE',
  'DELETE_CLASS',
  'CLASS_MEMBER',
  'CLASS_HEAD_TEACHER',
  'CREATE_OFFERING',
  'UPDATE_OFFERING',
  'NORMALIZE_IMPORTED_OFFERING',
  'DELETE_OFFERING',
  'PREPARE_TEACHER',
  'ASSIGN_TEACHER',
  'END_TEACHER',
  'ENROLL',
  'WITHDRAW',
  'TRANSFER',
] as const;
function auditDate(value: string | undefined): number | null {
  if (value === undefined) return null;
  requireAcademic(/^\d{4}-\d{2}-\d{2}$/.test(value));
  const n = Date.parse(value + 'T00:00:00.000Z');
  requireAcademic(Number.isFinite(n) && n >= 0 && new Date(n).toISOString().slice(0, 10) === value);
  return n;
}
export interface ManagementQuery {
  kind:
    | 'offerings'
    | 'enrollments'
    | 'courses'
    | 'terms'
    | 'classes'
    | 'assignments'
    | 'class-members'
    | 'teachers'
    | 'owner-candidates'
    | 'history';
  q: string;
  admission?: string;
  studentType?: string;
  center?: string;
  branch?: string;
  major?: string;
  college?: string;
  employeeNo?: string;
  teacherName?: string;
  localSchool?: string;
  state: string;
  limit: number;
  offering: string | null;
  source: string | null;
  member: string | null;
  classId: string | null;
  after: string | null;
  event?: string;
  from?: number | null;
  through?: number | null;
  courseId?: string | null;
  purpose?: 'CREATE_COURSE' | 'EDIT_COURSE';
}
export interface ManagementPage {
  rows: Record<string, unknown>[];
  offering: Record<string, unknown> | null;
  next: string | null;
  classInfo?: Record<string, unknown> | null;
}
export interface ManagementTransaction {
  read(actor: AcademicActor, query: ManagementQuery): Promise<ManagementPage>;
  classGradebook(actor: AcademicActor, query: ClassGradebookQuery): Promise<ClassGradebookRow[]>;
}
function binding(context: AcademicContext, query: ManagementQuery) {
  const { classId, ...position } = query;
  return createHash('sha256')
    .update(
      JSON.stringify([
        context.tenantId,
        context.actorMembershipId,
        { ...position, after: null, ...(classId === null ? {} : { classId }) },
      ]),
    )
    .digest('hex');
}
/** A filter-bound continuation position; never an authorization capability or snapshot. */
export function managementQuery(
  context: AcademicContext,
  kind: ManagementQuery['kind'],
  input: Record<string, string>,
): ManagementQuery {
  requireAcademic(
    Object.keys(input).every((k) =>
      [
        'q',
        'state',
        'limit',
        'cursor',
        ...(kind === 'offerings'
          ? ['source']
          : kind === 'classes'
            ? ['admission', 'center', 'branch', 'college', 'major']
            : kind === 'enrollments'
              ? ['offering', 'member', 'admission', 'studentType', 'major']
              : kind === 'assignments'
                ? ['offering', 'member']
                : kind === 'class-members'
                  ? ['classId', 'member']
                  : kind === 'teachers'
                    ? ['offering', 'classId', 'employeeNo', 'teacherName', 'localSchool']
                    : kind === 'owner-candidates'
                      ? ['purpose', 'courseId', 'employeeNo', 'teacherName', 'localSchool']
                      : kind === 'history'
                        ? ['event', 'from', 'through', 'timeZone']
                        : []),
      ].includes(k),
    ),
  );
  let q = academicText((input.q ?? '').trim(), 120, true);
  requireAcademic(q.isWellFormed());
  if (['teachers', 'owner-candidates', 'history'].includes(kind) && /^[0-9a-f-]{36}$/i.test(q))
    q = academicId(q.toLowerCase());
  const limit = input.limit ?? '20',
    state =
      input.state ??
      (['enrollments', 'assignments', 'class-members'].includes(kind)
        ? 'ACTIVE'
        : ['teachers', 'owner-candidates'].includes(kind)
          ? 'CURRENT'
          : 'ALL');
  requireAcademic(['10', '20', '50'].includes(limit));
  requireAcademic(
    (kind === 'offerings'
      ? ['ALL', 'OPEN', 'CLOSED']
      : kind === 'enrollments'
        ? ['ALL', 'ACTIVE', 'WITHDRAWN', 'PENDING']
        : kind === 'assignments'
          ? ['ALL', 'ACTIVE', 'ENDED']
          : kind === 'class-members'
            ? ['ALL', 'ACTIVE', 'INACTIVE']
            : ['teachers', 'owner-candidates'].includes(kind)
              ? ['CURRENT']
              : kind === 'courses'
                ? ['ALL', 'DRAFT', 'PUBLISHED', 'ARCHIVED']
                : ['ALL']
    ).includes(state),
  );
  const query: ManagementQuery = {
    kind,
    q,
    state,
    limit: Number(limit),
    offering: ['enrollments', 'assignments'].includes(kind)
      ? academicId(input.offering)
      : kind === 'teachers' && input.offering !== undefined
        ? academicId(input.offering)
        : null,
    source: input.source ? academicId(input.source) : null,
    member: input.member ? academicId(input.member) : null,
    classId:
      kind === 'class-members'
        ? academicId(input.classId)
        : kind === 'teachers' && input.classId !== undefined
          ? academicId(input.classId)
          : null,
    after: null,
  };
  if (kind === 'classes') {
    if (input.admission) query.admission = academicText(input.admission.trim(), 120, true);
    for (const key of ['center', 'branch', 'major', 'college'] as const)
      if (input[key]) query[key] = academicText(input[key].trim(), 120, true);
  }
  if (kind === 'enrollments') {
    requireAcademic(state !== 'PENDING' || !query.member);
    for (const key of ['admission', 'studentType', 'major'] as const)
      if (input[key]) query[key] = academicText(input[key].trim(), 120, true);
  }
  if (kind === 'history') {
    const event = input.event ?? 'ALL',
      from = auditDate(input.from),
      through = auditDate(input.through);
    requireAcademic(event === 'ALL' || managementAuditEvents.some((e) => e === event));
    requireAcademic(from === null || through === null || from <= through);
    requireAcademic(input.timeZone === undefined || input.timeZone === 'UTC+08:00');
    const offset = input.timeZone === 'UTC+08:00' ? 8 * 60 * 60 * 1000 : 0;
    query.event = event;
    query.from = from === null ? null : from - offset;
    query.through = through === null ? null : through + 86400000 - offset;
  }
  if (kind === 'owner-candidates') {
    requireAcademic(input.purpose === 'CREATE_COURSE' || input.purpose === 'EDIT_COURSE');
    requireAcademic(
      input.purpose === 'EDIT_COURSE' ? input.courseId !== undefined : input.courseId === undefined,
    );
    query.purpose = input.purpose;
    query.courseId = input.purpose === 'EDIT_COURSE' ? academicId(input.courseId) : null;
  }
  if (
    input.employeeNo !== undefined ||
    input.teacherName !== undefined ||
    input.localSchool !== undefined
  ) {
    requireAcademic(
      ((kind === 'teachers' && (query.offering || query.classId)) ||
        (kind === 'owner-candidates' && query.courseId)) &&
        !q,
    );
    query.employeeNo = academicText((input.employeeNo ?? '').trim(), 120, true);
    query.teacherName = academicText((input.teacherName ?? '').trim(), 120, true);
    query.localSchool = input.localSchool ?? 'YES';
    requireAcademic(['YES', 'NO'].includes(query.localSchool));
  }
  if (kind === 'teachers') requireAcademic((query.offering === null) !== (query.classId === null));
  if (input.cursor !== undefined) {
    requireAcademic(/^[A-Za-z0-9_-]{1,512}$/.test(input.cursor));
    const raw = Buffer.from(input.cursor, 'base64url').toString('utf8');
    requireAcademic(Buffer.from(raw).toString('base64url') === input.cursor);
    const [version, id, hash, ...rest] = raw.split(':');
    requireAcademic(version === '1' && rest.length === 0 && hash === binding(context, query));
    query.after = academicId(id);
  }
  return query;
}
export function managementCursor(context: AcademicContext, query: ManagementQuery, id: string) {
  return Buffer.from(`1:${academicId(id)}:${binding(context, query)}`).toString('base64url');
}
export class ManagementService {
  constructor(private readonly store: AcademicStore) {}
  async exportClassGradebook(context: AcademicContext, input: Record<string, string>) {
    const query = classGradebookQuery(input);
    const rows = await this.store.run(context, null, async (actor, tx) => {
      requireAcademic(academicAdmin(actor), 'FORBIDDEN');
      if (!tx.management) throw new AcademicError('UNAVAILABLE');
      return tx.management.classGradebook(actor, query);
    });
    if (!rows.length && (query.report !== 'gradebook' || query.termId || query.courseId))
      return null;
    const names = {
      gradebook: 'zhiban-class-gradebook.csv',
      roster: 'zhiban-class-roster.csv',
      'below-passing': 'zhiban-class-below-passing.csv',
    };
    return { csv: classGradebookCsv(rows, query), filename: names[query.report] };
  }
  read(context: AcademicContext, kind: ManagementQuery['kind'], input: Record<string, string>) {
    const query = managementQuery(context, kind, input);
    return this.store.run(context, null, async (actor, tx) => {
      requireAcademic(academicAdmin(actor), 'FORBIDDEN');
      if (!tx.management) throw new AcademicError('UNAVAILABLE');
      const page = await tx.management.read(actor, query);
      return {
        mode: 'ADMIN',
        rows: page.rows,
        offering: page.offering,
        nextCursor: page.next ? managementCursor(context, query, page.next) : null,
        asOf: actor.now,
        ...(page.classInfo === undefined ? {} : { classInfo: page.classInfo }),
      };
    });
  }
}

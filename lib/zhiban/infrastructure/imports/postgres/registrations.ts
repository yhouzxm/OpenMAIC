import { createHash } from 'node:crypto';
import { v7 } from 'uuid';
import type { PoolClient } from 'pg';
import {
  academicCommand,
  academicCode,
  AcademicError,
  requireAcademic,
  type AcademicActor,
  type AcademicCommand,
} from '../../../domain/academic/model';
import type {
  RegistrationGroup,
  RegistrationRow,
} from '../../../application/imports/registrations';
import { registrationOfferingName } from '../../../application/imports/registrations';

const codeFor = (kind: string, ...parts: string[]) =>
  kind + createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32);

export class RegistrationPgTransaction {
  constructor(
    private readonly db: PoolClient,
    private readonly student: (member: string) => Promise<void>,
    private readonly teacher: (member: string) => Promise<void>,
  ) {}

  async mappings(a: AcademicActor, groups: RegistrationGroup[]) {
    const { rows } = await this.db.query(
      `SELECT input.center,input.admission,input."className",c.code AS "classCode",
              m.revision::text,c.active
         FROM jsonb_to_recordset($2::jsonb) AS input(center text,admission text,"className" text)
         JOIN zhiban_imports.registration_class_mappings m
           ON m.tenant_id=$1 AND m.center_code=input.center
          AND m.admission_term=input.admission AND m.source_class_name=input."className"
         JOIN zhiban_academic.classes c ON c.tenant_id=m.tenant_id AND c.id=m.class_id`,
      [a.tenantId, JSON.stringify(groups)],
    );
    for (const group of groups) {
      if (
        rows.some(
          (row) =>
            row.center === group.center &&
            row.admission === group.admission &&
            row.className === group.className,
        )
      )
        continue;
      const matches = await this.db.query(
        'SELECT code AS "classCode",active FROM zhiban_academic.classes WHERE tenant_id=$1 AND name=$2 LIMIT 2',
        [a.tenantId, group.className],
      );
      requireAcademic(matches.rows.length <= 1, 'CONFLICT');
      rows.push({
        ...group,
        classCode:
          matches.rows[0]?.classCode ||
          codeFor('regcls_', group.center, group.admission, group.className),
        active: matches.rows[0]?.active ?? true,
        revision: null,
      });
    }
    return { rows };
  }

  async member(a: AcademicActor, row: RegistrationRow, lock = false): Promise<string> {
    const matches = (
      await this.db.query(
        `SELECT membership_id,formal_name FROM zhiban_profile.directory_records
       WHERE tenant_id=$1 AND lower(student_no)=lower($2) AND student_no<>'' ${lock ? 'FOR SHARE' : ''}`,
        [a.tenantId, row.studentNo],
      )
    ).rows;
    if (matches.length !== 1)
      throw Object.assign(new AcademicError(matches.length ? 'CONFLICT' : 'NOT_FOUND'), {
        registrationField: 'STUDENT',
      });
    if (matches[0].formal_name !== row.studentName)
      throw Object.assign(new AcademicError('CONFLICT'), { registrationField: 'STUDENT_NAME' });
    return matches[0].membership_id;
  }

  async teacherMember(
    a: AcademicActor,
    row: RegistrationRow,
    lock = false,
  ): Promise<string | null> {
    if (!row.headTeacherNo && !row.headTeacherName) return null;
    requireAcademic(row.headTeacherNo && row.headTeacherName);
    const { rows } = await this.db.query(
      "SELECT membership_id,formal_name FROM zhiban_profile.directory_records WHERE tenant_id=$1 AND employee_no<>'' AND lower(employee_no)=lower($2)" +
        (lock ? ' FOR SHARE' : ''),
      [a.tenantId, row.headTeacherNo],
    );
    if (!rows.length) return null;
    if (rows.length !== 1 || rows[0].formal_name !== row.headTeacherName)
      throw Object.assign(new AcademicError('CONFLICT'), { registrationField: 'HEAD_TEACHER' });
    return rows[0].membership_id;
  }

  async apply(
    a: AcademicActor,
    row: RegistrationRow,
    member: string,
    execute?: (command: AcademicCommand, key: string) => Promise<void>,
    expected?: (string | null)[],
    tenantCode?: string,
  ) {
    requireAcademic(typeof tenantCode === 'string' && /^[0-9]{1,7}$/.test(tenantCode));
    const offeringName = registrationOfferingName(row.courseName, row.term);
    if (execute)
      await this.db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        'registration-import:' + a.tenantId,
      ]);
    requireAcademic((await this.member(a, row, !!execute)) === member, 'CONFLICT');
    await this.student(member);
    const run = async (command: Record<string, unknown>) => {
      requireAcademic(execute, 'UNAVAILABLE');
      await execute(academicCommand(command), 'registration_' + v7().replaceAll('-', ''));
    };
    const lock = execute ? ' FOR UPDATE' : '';
    const rows = async (sql: string, ...params: unknown[]) =>
      (await this.db.query(sql, [a.tenantId, ...params])).rows;
    const courseRows = () =>
      rows(
        'SELECT id,name,status,revision::text FROM zhiban_academic.courses WHERE tenant_id=$1 AND code=$2' +
          lock,
        row.courseCode,
      );
    const termCode = codeFor('regterm_', row.term);
    const termRows = () =>
      rows(
        'SELECT id,code,name,active,starts_on::text,ends_on::text FROM zhiban_academic.terms WHERE tenant_id=$1 AND (name=$2 OR code=$3) LIMIT 2' +
          lock,
        row.term,
        termCode,
      );
    let [course] = await courseRows();
    let terms = await termRows();
    let term = terms[0];
    if (course) {
      requireAcademic(course.name === row.courseName, 'CONFLICT');
      requireAcademic(course.status === 'PUBLISHED', 'INVALID_STATE');
    }
    requireAcademic(terms.length <= 1 && (!term || term.name === row.term), 'CONFLICT');
    requireAcademic(!term || term.active, 'INVALID_STATE');
    requireAcademic(
      !term ||
        !row.dates ||
        (term.starts_on === row.dates.startsOn && term.ends_on === row.dates.endsOn),
      'CONFLICT',
    );
    requireAcademic(!expected?.[0] || expected[0] === course?.id, 'CONFLICT');
    requireAcademic(!expected?.[1] || expected[1] === term?.id, 'CONFLICT');
    if (!term && !row.dates) return { state: 'NEED_TERM' as const };
    const createdCourse = !course,
      createdTerm = !term;
    if (execute && !course) {
      await run({
        type: 'CREATE_COURSE',
        code: row.courseCode,
        name: row.courseName,
        description: '',
        ownerMembershipId: null,
      });
      [course] = await courseRows();
      await run({ type: 'PUBLISH_COURSE', id: course.id, revision: course.revision });
    }
    if (execute && !term) {
      await run({ type: 'CREATE_TERM', code: termCode, name: row.term, ...row.dates });
      terms = await termRows();
      requireAcademic(terms.length === 1, 'CONFLICT');
      [term] = terms;
    }
    let [cls] = await rows(
      'SELECT id,name,active,head_teacher_id,revision::text FROM zhiban_academic.classes WHERE tenant_id=$1 AND code=$2' +
        lock,
      row.classCode,
    );
    requireAcademic(!cls || cls.name === row.className, 'CONFLICT');
    requireAcademic(!expected?.[2] || expected[2] === cls?.id, 'CONFLICT');
    requireAcademic(!cls || cls.active, 'INVALID_STATE');
    const createdClass = !cls;
    let teacherId: string | null = null;
    if (row.headTeacherNo || row.headTeacherName) {
      requireAcademic(row.headTeacherNo && row.headTeacherName);
      teacherId = await this.teacherMember(a, row, !!execute);
      if (teacherId) await this.teacher(teacherId);
      requireAcademic(
        !teacherId || !cls?.head_teacher_id || cls.head_teacher_id === teacherId,
        'CONFLICT',
      );
    }
    if (execute && !cls) {
      await run({ type: 'CREATE_CLASS', code: row.classCode, name: row.className });
      [cls] = await rows(
        'SELECT id,name,active,head_teacher_id,revision::text FROM zhiban_academic.classes WHERE tenant_id=$1 AND code=$2 FOR UPDATE',
        row.classCode,
      );
    }
    const headTeacherChanged = !!teacherId && cls?.head_teacher_id !== teacherId;
    if (execute && headTeacherChanged)
      await run({
        type: 'CLASS_HEAD_TEACHER',
        id: cls.id,
        revision: cls.revision,
        membershipId: teacherId,
      });
    const memberships = cls
      ? await rows(
          'SELECT id,class_id,active FROM zhiban_academic.class_members WHERE tenant_id=$1 AND membership_id=$2 AND (class_id=$3 OR active)' +
            lock,
          member,
          cls.id,
        )
      : [];
    requireAcademic(
      memberships.every((entry) => entry.class_id === cls.id && entry.active),
      'CONFLICT',
    );
    const addClassMember = memberships.length === 0;
    if (execute && addClassMember)
      await run({
        type: 'CLASS_MEMBER',
        classId: cls.id,
        membershipId: member,
        active: true,
        revision: null,
      });
    const mappingKey = [a.tenantId, row.center, row.admission, row.className];
    const [mapping] = await rows(
      'SELECT class_id,revision::text FROM zhiban_imports.registration_class_mappings ' +
        'WHERE tenant_id=$1 AND center_code=$2 AND admission_term=$3 AND source_class_name=$4' +
        lock,
      ...mappingKey.slice(1),
    );
    const mappingChanged = !cls || mapping?.class_id !== cls.id;
    if (mappingChanged)
      requireAcademic((mapping?.revision ?? null) === row.mappingRevision, 'CONFLICT');
    const saveMapping = async () => {
      if (!execute || !mappingChanged) return;
      await this.db.query(
        `INSERT INTO zhiban_imports.registration_class_mappings
         (tenant_id,center_code,admission_term,source_class_name,class_id,updated_by,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (tenant_id,center_code,admission_term,source_class_name) DO UPDATE
         SET class_id=excluded.class_id,revision=registration_class_mappings.revision+1,
             updated_by=excluded.updated_by,updated_at=excluded.updated_at`,
        [...mappingKey, cls.id, a.membershipId, a.now],
      );
    };
    const offeringRows = () =>
      rows(
        'SELECT id,code,name,capacity,status,revision::text FROM zhiban_academic.offerings WHERE tenant_id=$1 AND term_id=$2 AND course_id=$3 AND class_id=$4 LIMIT 2' +
          lock,
        term.id,
        course.id,
        cls.id,
      );
    const offerings = course && term && cls ? await offeringRows() : [];
    requireAcademic(offerings.length <= 1, 'CONFLICT');
    let offering = offerings[0];
    requireAcademic(!expected?.[3] || expected[3] === offering?.id, 'CONFLICT');
    const createdOffering = !offering;
    const metadataChanged =
      !!offering && (offering.name !== offeringName || /^reg_[0-9a-f]{32}$/.test(offering.code));
    const nextCode = async () => {
      // All registration commits for this institution already hold the transaction advisory lock.
      const prefix = tenantCode + row.courseCode;
      const existing = await rows(
        'SELECT course_id,code FROM zhiban_academic.offerings WHERE tenant_id=$1 AND left(code,length($2))=$2',
        prefix,
      );
      const used = new Set(existing.map((entry) => entry.code));
      let sequence = BigInt(0);
      for (const entry of existing) {
        const suffix = String(entry.code).slice(prefix.length);
        if (entry.course_id === course.id && /^[0-9]+$/.test(suffix)) {
          const n = BigInt(suffix);
          if (n > sequence) sequence = n;
        }
      }
      let code: string;
      do {
        code = prefix + String(++sequence).padStart(2, '0');
      } while (used.has(code));
      return academicCode(code);
    };
    if (execute && !offering) {
      await run({
        type: 'CREATE_OFFERING',
        courseId: course.id,
        termId: term.id,
        classId: cls.id,
        code: await nextCode(),
        name: offeringName,
        capacity: 1000,
      });
      const created = await offeringRows();
      requireAcademic(created.length === 1, 'CONFLICT');
      [offering] = created;
    }
    if (execute && offering && metadataChanged) {
      if (/^reg_[0-9a-f]{32}$/.test(offering.code))
        await run({
          type: 'NORMALIZE_IMPORTED_OFFERING',
          id: offering.id,
          revision: offering.revision,
          name: offeringName,
          code: await nextCode(),
        });
      else
        await run({
          type: 'UPDATE_OFFERING',
          id: offering.id,
          revision: offering.revision,
          name: offeringName,
          capacity: offering.capacity,
          status: offering.status,
        });
      [offering] = await offeringRows();
    }
    const target = JSON.stringify([row.term, row.courseCode, row.classCode]);
    let remaining = 1000;
    if (offering) {
      requireAcademic(offering.status === 'OPEN', 'INVALID_STATE');
      const [enrollment] = await rows(
        'SELECT status,valid_from,valid_until FROM zhiban_academic.enrollments WHERE tenant_id=$1 AND offering_id=$2 AND membership_id=$3' +
          lock,
        offering.id,
        member,
      );
      if (enrollment) {
        requireAcademic(
          enrollment.status === 'ACTIVE' &&
            Number(enrollment.valid_from) <= a.now &&
            enrollment.valid_until === null,
          'INVALID_STATE',
        );
        await saveMapping();
        return {
          state: 'SKIP' as const,
          mappingChanged,
          addClassMember,
          headTeacherChanged,
          createdClass,
          metadataChanged,
          offeringCode: offering.code,
          teacherBinding: teacherId,
          teacherUnmatched: !!row.headTeacherNo && !teacherId,
          bindings: [course.id, term.id, cls.id, offering.id] as string[],
        };
      }
      const [count] = await rows(
        "SELECT count(*)::int AS n FROM zhiban_academic.enrollments WHERE tenant_id=$1 AND offering_id=$2 AND status='ACTIVE'",
        offering.id,
      );
      remaining = Number(offering.capacity) - count.n;
      requireAcademic(remaining > 0, 'CAPACITY_FULL');
      if (execute)
        await run({
          type: 'ENROLL',
          offeringId: offering.id,
          membershipId: member,
          revision: null,
        });
    }
    await saveMapping();
    return {
      state: execute ? ('IMPORTED' as const) : ('READY' as const),
      createdCourse,
      createdClass,
      headTeacherChanged,
      teacherBinding: teacherId,
      teacherUnmatched: !!row.headTeacherNo && !teacherId,
      addClassMember,
      createdTerm,
      createdOffering,
      metadataChanged,
      offeringCode: offering?.code ?? null,
      target,
      remaining,
      mappingChanged,
      bindings: [course?.id ?? null, term?.id ?? null, cls?.id ?? null, offering?.id ?? null],
    };
  }
}

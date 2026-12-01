import { createHash } from 'node:crypto';
import type { PoolClient, QueryResultRow } from 'pg';
import { academicAdmin, requireAcademic, type AcademicActor } from '../../../domain/academic/model';
import type { ProfileCommand } from '../../../domain/profile/model';
import type { ProfileTransaction, MemberQuery } from '../../../application/profile/service';
import type { ReviewedStudent } from '../../../application/profile/student-links';
type Row = QueryResultRow;
export class ProfilePgTransaction implements ProfileTransaction {
  constructor(
    private readonly business: PoolClient,
    private readonly identity: PoolClient,
    private readonly activeStudent?: (membershipId: string) => Promise<void>,
  ) {}
  async rows(sql: string, args: unknown[] = []): Promise<Row[]> {
    return (await this.business.query(sql, args)).rows;
  }
  async studyIdentities(actor: AcademicActor) {
    const { rows } = await this.business.query<{
      membershipId: string;
      studentNo: string;
      primary: boolean;
    }>(
      `SELECT l.membership_id AS "membershipId",d.student_no AS "studentNo",l.membership_id=l.primary_id AS "primary"
       FROM zhiban_profile.student_link_members l JOIN zhiban_profile.directory_records d USING (tenant_id,membership_id)
       WHERE l.tenant_id=$1 AND l.primary_id=$2 AND d.student_no<>''
       AND NOT EXISTS (SELECT 1 FROM zhiban_profile.student_link_revocations r
         WHERE r.tenant_id=l.tenant_id AND r.membership_id=l.membership_id)
       ORDER BY (l.membership_id=l.primary_id) DESC,d.student_no LIMIT 1001`,
      [actor.tenantId, actor.membershipId],
    );
    requireAcademic(rows.length <= 1000, 'UNAVAILABLE');
    return rows.some((row) => !row.primary) ? rows : [];
  }
  async studyRecords(actor: AcademicActor, target: string, after: string | null) {
    // Hold the shared link barrier through commit, including the final Identity checks.
    await this.linkBarrier(actor.tenantId, true);
    const [student] = await this.rows(
      `SELECT d.student_no FROM zhiban_profile.student_link_members l
       JOIN zhiban_profile.directory_records d USING (tenant_id,membership_id)
       WHERE l.tenant_id=$1 AND l.primary_id=$2 AND l.membership_id=$3 AND d.student_no<>''
       AND NOT EXISTS (SELECT 1 FROM zhiban_profile.student_link_revocations r
         WHERE r.tenant_id=l.tenant_id AND r.membership_id=l.membership_id)`,
      [actor.tenantId, actor.membershipId, target],
    );
    requireAcademic(student, 'FORBIDDEN');
    requireAcademic(this.activeStudent, 'UNAVAILABLE');
    await this.activeStudent(target);
    const rows = await this.rows(
      `SELECT o.id,c.code AS "courseCode",c.name AS "courseName",t.name AS "termName",
        o.code AS "offeringCode",o.name AS "offeringName",g.score_points AS "totalPoints",
        g.version AS "totalVersion"
       FROM zhiban_academic.enrollments e
       JOIN zhiban_academic.offerings o ON o.tenant_id=e.tenant_id AND o.id=e.offering_id
       JOIN zhiban_academic.courses c ON c.tenant_id=o.tenant_id AND c.id=o.course_id
       JOIN zhiban_academic.terms t ON t.tenant_id=o.tenant_id AND t.id=o.term_id
       LEFT JOIN LATERAL (SELECT score_points,version FROM zhiban_finalgrade.publications p
         WHERE p.tenant_id=e.tenant_id AND p.offering_id=e.offering_id AND p.membership_id=e.membership_id
           AND p.enrollment_id=e.id AND p.enrollment_from=e.valid_from ORDER BY version DESC LIMIT 1) g ON true
       WHERE e.tenant_id=$1 AND e.membership_id=$2 AND e.status='ACTIVE'
        AND e.valid_from<=$3 AND e.valid_until IS NULL AND ($4::uuid IS NULL OR o.id>$4)
       ORDER BY o.id LIMIT 21`,
      [actor.tenantId, target, actor.now, after],
    );
    return {
      studentNo: String(student.student_no),
      courses: rows.slice(0, 20),
      next: rows.length > 20 ? String(rows[19].id) : null,
    };
  }
  private linkBarrier(tenant: string, shared = false) {
    return this.business.query(
      shared
        ? "SELECT pg_advisory_xact_lock_shared(hashtextextended('student-links:' || $1,0))"
        : "SELECT pg_advisory_xact_lock(hashtextextended('student-links:' || $1,0))",
      [tenant],
    );
  }
  async revokeStudentLink(
    actor: AcademicActor,
    primary: string,
    target: string,
    evidenceRef: string,
  ) {
    requireAcademic(academicAdmin(actor), 'FORBIDDEN');
    await this.linkBarrier(actor.tenantId);
    const [link] = await this.rows(
      `SELECT l.membership_id FROM zhiban_profile.student_link_members l
       JOIN zhiban_profile.directory_records d USING (tenant_id,membership_id)
       JOIN zhiban_profile.directory_records p ON p.tenant_id=l.tenant_id AND p.membership_id=l.primary_id
       WHERE l.tenant_id=$1 AND lower(d.student_no)=$2 AND lower(p.student_no)=$3
         AND l.membership_id<>l.primary_id
       FOR SHARE OF d,p`,
      [actor.tenantId, target, primary],
    );
    requireAcademic(link, 'NOT_FOUND');
    await this.business.query(
      `INSERT INTO zhiban_profile.student_link_revocations(tenant_id,membership_id,actor_id,evidence_ref,revoked_at)
       VALUES($1,$2,$3,$4,$5) ON CONFLICT(tenant_id,membership_id) DO NOTHING`,
      [actor.tenantId, link.membership_id, actor.membershipId, evidenceRef, actor.now],
    );
  }
  async reviewStudents(actor: AcademicActor, numbers: string[], recording: boolean) {
    requireAcademic(academicAdmin(actor), 'FORBIDDEN');
    const { rows } = await this.business.query<ReviewedStudent>(
      `SELECT student_no AS "studentNo",membership_id AS "membershipId",formal_name AS name,revision::text
       FROM zhiban_profile.directory_records WHERE tenant_id=$1 AND lower(student_no)=ANY($2::text[])
       ORDER BY membership_id ${recording ? 'FOR SHARE' : ''}`,
      [actor.tenantId, numbers],
    );
    const { rows: eligible } = await this.identity.query<{ membership_id: string }>(
      `SELECT m.membership_id FROM zhiban_identity.memberships m
       CROSS JOIN LATERAL (
         SELECT array_agg(role_code) AS roles FROM zhiban_identity.role_grants g
         WHERE g.tenant_id=m.tenant_id AND g.membership_id=m.membership_id
           AND revoked_at IS NULL AND valid_from<=$3 AND (valid_until IS NULL OR valid_until>$3)
       ) g WHERE m.tenant_id=$1 AND m.membership_id=ANY($2::uuid[]) AND m.status='ACTIVE'
         AND 'STUDENT'=ANY(g.roles) AND g.roles <@ ARRAY['STUDENT']::text[]
       ORDER BY m.membership_id ${recording ? 'FOR SHARE OF m' : ''}`,
      [actor.tenantId, rows.map((row) => row.membershipId), actor.now],
    );
    const ids = new Set(eligible.map((row) => row.membership_id));
    return rows.filter((row) => ids.has(row.membershipId));
  }
  async recordStudentLinks(
    actor: AcademicActor,
    key: string,
    digest: string,
    evidenceRef: string,
    members: { membershipId: string; primaryId: string }[],
  ) {
    requireAcademic(academicAdmin(actor), 'FORBIDDEN');
    await this.linkBarrier(actor.tenantId);
    const [prior] = await this.rows(
      `SELECT actor_id,payload_digest FROM zhiban_profile.student_link_reviews
      WHERE tenant_id=$1 AND command_key=$2`,
      [actor.tenantId, key],
    );
    if (prior) {
      requireAcademic(
        prior.actor_id === actor.membershipId && prior.payload_digest === digest,
        'CONFLICT',
      );
      return;
    }
    const current = await this.rows(
      `SELECT membership_id,primary_id FROM zhiban_profile.student_link_members
      WHERE tenant_id=$1 AND membership_id=ANY($2::uuid[])`,
      [actor.tenantId, members.map((row) => row.membershipId)],
    );
    const grouped = new Map(current.map((row) => [row.membership_id, row.primary_id]));
    requireAcademic(
      members.every(
        (row) => !grouped.has(row.membershipId) || grouped.get(row.membershipId) === row.primaryId,
      ),
      'CONFLICT',
    );
    const [revoked] = await this.rows(
      `SELECT 1 FROM zhiban_profile.student_link_revocations
      WHERE tenant_id=$1 AND membership_id=ANY($2::uuid[]) LIMIT 1`,
      [actor.tenantId, members.map((row) => row.membershipId)],
    );
    requireAcademic(!revoked, 'CONFLICT');
    await this.business.query(
      `INSERT INTO zhiban_profile.student_link_reviews
      (tenant_id,command_key,actor_id,evidence_ref,payload_digest,created_at) VALUES($1,$2,$3,$4,$5,$6)`,
      [actor.tenantId, key, actor.membershipId, evidenceRef, digest, actor.now],
    );
    const fresh = members.filter((row) => !grouped.has(row.membershipId));
    await this.business.query(
      `INSERT INTO zhiban_profile.student_link_members
      (tenant_id,membership_id,primary_id,command_key)
      SELECT $1,x.membership_id,x.primary_id,$4 FROM unnest($2::uuid[],$3::uuid[]) x(membership_id,primary_id)`,
      [
        actor.tenantId,
        fresh.map((row) => row.membershipId),
        fresh.map((row) => row.primaryId),
        key,
      ],
    );
  }
  async own(a: AcademicActor) {
    const [record] = await this.rows(
      `SELECT (SELECT jsonb_build_object('png',av.png,'revision',av.revision::text) FROM zhiban_profile.avatars av WHERE av.tenant_id=x.tenant_id AND av.membership_id=x.membership_id) AS avatar,coalesce(v.display_name,p.display_name,'') AS "displayName",coalesce(nullif(v.email,''),d.directory_email,d.imported_email,'') AS email,coalesce(d.directory_phone,d.imported_phone,'') AS phone,coalesce(v.qq,'') AS qq,coalesce(v.wechat,'') AS wechat,coalesce(v.bio,'') AS bio,v.revision::text,
      coalesce(d.formal_name,'') AS "formalName",coalesce(d.student_no,'') AS "studentNo",coalesce(d.employee_no,'') AS "employeeNo"
      FROM (SELECT $1::uuid AS tenant_id,$2::uuid AS membership_id) x
      LEFT JOIN zhiban_academic.people p USING(tenant_id,membership_id)
      LEFT JOIN zhiban_profile.profiles v USING(tenant_id,membership_id)
      LEFT JOIN zhiban_profile.directory_records d USING(tenant_id,membership_id)`,
      [a.tenantId, a.membershipId],
    );
    return {
      ...record,
      userId: a.userId,
      membershipId: a.membershipId,
      status: 'ACTIVE',
      roles: a.grants.map((g) => ({
        roleCode: g.roleCode,
        scopeKind: g.scopeKind,
        scopeId: g.scopeId,
      })),
    };
  }
  async members(a: AcademicActor, q: MemberQuery) {
    requireAcademic(academicAdmin(a), 'FORBIDDEN');
    const exact = /^[0-9a-f-]{36}$/i.test(q.q) ? q.q.toLowerCase() : null;
    // Search the tenant-scoped directory before bounding the Identity window. Otherwise a
    // name after the first 200 memberships appears missing under the ALL role filter.
    let searchWindow: string[] | null = null;
    let searchNext: string | null = null;
    if (q.q && !exact && !q.loginUserId) {
      const hits = await this.rows(
        `SELECT x.membership_id FROM (
          SELECT membership_id FROM zhiban_academic.people
          WHERE tenant_id=$1 AND strpos(lower(display_name),lower($3))>0
          UNION
          SELECT membership_id FROM zhiban_profile.directory_records
          WHERE tenant_id=$1 AND (strpos(lower(formal_name),lower($3))>0
            OR strpos(lower(student_no),lower($3))>0 OR strpos(lower(employee_no),lower($3))>0)
        ) x WHERE ($2::uuid IS NULL OR x.membership_id>$2)
        ORDER BY x.membership_id LIMIT 201`,
        [a.tenantId, q.after, q.q],
      );
      searchWindow = hits.slice(0, 200).map((row) => String(row.membership_id));
      searchNext = hits.length > 200 ? searchWindow.at(-1)! : null;
    }
    // Only bounded member IDs and permitted business columns cross the two clients.
    const candidates = (
      await this.identity.query(
        `SELECT m.membership_id AS "membershipId",m.user_id AS "userId",m.status,
      coalesce((SELECT jsonb_agg(x.role_code ORDER BY x.role_code) FROM (SELECT DISTINCT g.role_code FROM zhiban_identity.role_grants g WHERE g.tenant_id=m.tenant_id AND g.membership_id=m.membership_id AND g.revoked_at IS NULL AND g.valid_from<=$3 AND (g.valid_until IS NULL OR g.valid_until>$3)) x),'[]'::jsonb) AS roles
      FROM zhiban_identity.memberships m WHERE m.tenant_id=$1 AND ($2::uuid IS NULL OR m.membership_id>$2)
      AND ($4='ALL' OR m.status=$4) AND ($5::uuid IS NULL OR m.membership_id=$5)
      AND ($7::uuid IS NULL OR m.user_id=$7)
      AND ($8::uuid[] IS NULL OR m.membership_id=ANY($8::uuid[]))
      AND ($6='ALL' OR ($6='MEMBER' AND NOT EXISTS(SELECT 1 FROM zhiban_identity.role_grants g WHERE g.tenant_id=m.tenant_id AND g.membership_id=m.membership_id AND g.revoked_at IS NULL AND g.valid_from<=$3 AND (g.valid_until IS NULL OR g.valid_until>$3))) OR EXISTS(SELECT 1 FROM zhiban_identity.role_grants g WHERE g.tenant_id=m.tenant_id AND g.membership_id=m.membership_id AND g.role_code=$6 AND g.revoked_at IS NULL AND g.valid_from<=$3 AND (g.valid_until IS NULL OR g.valid_until>$3)))
      ORDER BY m.membership_id LIMIT 201`,
        [a.tenantId, q.after, a.now, q.state, exact, q.role, q.loginUserId ?? null, searchWindow],
      )
    ).rows;
    const window = candidates.slice(0, 200);
    if (!window.length) return { rows: [], next: searchNext };
    const names = await this.rows(
      `SELECT (SELECT jsonb_build_object('png',av.png,'revision',av.revision::text) FROM zhiban_profile.avatars av WHERE av.tenant_id=$1 AND av.membership_id=x.id) AS avatar,x.id AS "membershipId",coalesce(p.display_name,'') AS "displayName",coalesce(d.formal_name,'') AS "formalName",coalesce(d.student_no,'') AS "studentNo",coalesce(d.employee_no,'') AS "employeeNo",coalesce(d.document_type,d.identity_type,'') AS "identityType",
      CASE WHEN coalesce(d.document_type,d.identity_type)=coalesce(d.corrected_document_type,d.identity_type)
        THEN coalesce(d.corrected_document_mask,d.identity_number_mask,'') ELSE '' END AS "identityNumberMask",
      coalesce(d.directory_email,nullif(pv.email,''),d.imported_email,'') AS email,coalesce(d.directory_phone,d.imported_phone,'') AS phone,d.revision::text
      FROM unnest($2::uuid[]) x(id) LEFT JOIN zhiban_academic.people p ON p.tenant_id=$1 AND p.membership_id=x.id LEFT JOIN zhiban_profile.directory_records d ON d.tenant_id=$1 AND d.membership_id=x.id LEFT JOIN zhiban_profile.profiles pv ON pv.tenant_id=$1 AND pv.membership_id=x.id`,
      [a.tenantId, window.map((m) => m.membershipId)],
    );
    const map = new Map(names.map((n) => [n.membershipId, n]));
    const lower = q.q.toLowerCase();
    const matched = window
      .map((m) => ({ ...m, ...map.get(m.membershipId) }))
      .filter(
        (m) =>
          !lower ||
          q.loginUserId ||
          exact ||
          [m.displayName, m.formalName, m.studentNo, m.employeeNo].some((v: string) =>
            v.toLowerCase().includes(lower),
          ),
      );
    const rows = matched.slice(0, q.limit);
    return {
      rows,
      next:
        matched.length > q.limit
          ? rows.at(-1)!.membershipId
          : searchWindow !== null
            ? searchNext
            : candidates.length > 200
              ? window.at(-1)!.membershipId
              : null,
    };
  }
  async avatar(a: AcademicActor, c: Extract<ProfileCommand, { type: 'SAVE_AVATAR' }>, key: string) {
    const digest = createHash('sha256').update(JSON.stringify(c)).digest('hex');
    await this.business.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      `avatar-command:${a.tenantId}:${key}`,
    ]);
    const [prior] = await this.rows(
      'SELECT actor_id,payload_digest,result FROM zhiban_profile.avatar_commands WHERE tenant_id=$1 AND command_key=$2',
      [a.tenantId, key],
    );
    if (prior) {
      requireAcademic(
        prior.actor_id === a.membershipId && prior.payload_digest === digest,
        'CONFLICT',
      );
      return prior.result as Row;
    }
    await this.business.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      `avatar:${a.tenantId}:${a.membershipId}`,
    ]);
    const [before] = await this.rows(
      'SELECT revision::text FROM zhiban_profile.avatars WHERE tenant_id=$1 AND membership_id=$2 FOR UPDATE',
      [a.tenantId, a.membershipId],
    );
    requireAcademic((before?.revision ?? null) === c.revision, 'CONFLICT');
    const [result] = await this.rows(
      `INSERT INTO zhiban_profile.avatars(tenant_id,membership_id,png,updated_at) VALUES($1,$2,$3,$4)
      ON CONFLICT(tenant_id,membership_id) DO UPDATE SET png=excluded.png,revision=zhiban_profile.avatars.revision+1,updated_at=excluded.updated_at RETURNING revision::text`,
      [a.tenantId, a.membershipId, c.png, a.now],
    );
    await this.business.query(
      'INSERT INTO zhiban_profile.avatar_commands VALUES($1,$2,$3,$4,$5,$6)',
      [a.tenantId, key, a.membershipId, digest, JSON.stringify(result), a.now],
    );
    return result;
  }
  async execute(a: AcademicActor, c: ProfileCommand, key: string) {
    if (c.type === 'SAVE_AVATAR') return this.avatar(a, c, key);
    const own = c.type === 'SAVE_PROFILE';
    requireAcademic(own || academicAdmin(a), 'FORBIDDEN');
    const target = own ? a.membershipId : c.membershipId;
    const binding = (
      await this.identity.query(
        'SELECT membership_id FROM zhiban_identity.memberships WHERE tenant_id=$1 AND membership_id=$2',
        [a.tenantId, target],
      )
    ).rows;
    requireAcademic(binding.length === 1, 'NOT_FOUND');
    const digest = createHash('sha256').update(JSON.stringify(c)).digest('hex');
    await this.business.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      `profile-command:${a.tenantId}:${key}`,
    ]);
    const [prior] = await this.rows(
      'SELECT actor_id,target_id,payload_digest,result FROM zhiban_profile.commands WHERE tenant_id=$1 AND command_key=$2',
      [a.tenantId, key],
    );
    if (prior) {
      requireAcademic(
        prior.actor_id === a.membershipId &&
          prior.target_id === target &&
          prior.payload_digest === digest,
        'CONFLICT',
      );
      return prior.result as Row;
    }
    await this.business.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      `profile-target:${a.tenantId}:${target}:${own ? 'own' : 'directory'}`,
    ]);
    const table = own ? 'profiles' : 'directory_records';
    const [before] = await this.rows(
      `SELECT revision::text FROM zhiban_profile.${table} WHERE tenant_id=$1 AND membership_id=$2 FOR UPDATE`,
      [a.tenantId, target],
    );
    requireAcademic((before?.revision ?? null) === c.revision, 'CONFLICT');
    const now = String(
      (
        await this.rows('SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS now')
      )[0].now,
    );
    let result: Row;
    if (c.type === 'SAVE_PROFILE') {
      [result] = await this.rows(
        `INSERT INTO zhiban_profile.profiles(tenant_id,membership_id,display_name,email,qq,wechat,bio,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT(tenant_id,membership_id) DO UPDATE SET display_name=excluded.display_name,email=excluded.email,qq=excluded.qq,wechat=excluded.wechat,bio=excluded.bio,revision=zhiban_profile.profiles.revision+1,updated_at=excluded.updated_at RETURNING revision::text`,
        [a.tenantId, target, c.displayName, c.email, c.qq, c.wechat, c.bio, now],
      );
      await this.business.query(
        'INSERT INTO zhiban_academic.people(tenant_id,membership_id,display_name) VALUES($1,$2,$3) ON CONFLICT(tenant_id,membership_id) DO UPDATE SET display_name=excluded.display_name',
        [a.tenantId, target, c.displayName],
      );
    } else {
      [result] = await this.rows(
        `INSERT INTO zhiban_profile.directory_records AS prior
          (tenant_id,membership_id,formal_name,student_no,employee_no,updated_at,document_type,
           directory_phone,directory_email,corrected_document_type,corrected_document_mask)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        ON CONFLICT(tenant_id,membership_id) DO UPDATE SET formal_name=excluded.formal_name,
          student_no=excluded.student_no,employee_no=excluded.employee_no,
          document_type=coalesce(excluded.document_type,prior.document_type),
          directory_phone=coalesce(excluded.directory_phone,prior.directory_phone),
          directory_email=coalesce(excluded.directory_email,prior.directory_email),
          corrected_document_type=coalesce(excluded.corrected_document_type,prior.corrected_document_type),
          corrected_document_mask=coalesce(excluded.corrected_document_mask,prior.corrected_document_mask),
          revision=prior.revision+1,updated_at=excluded.updated_at RETURNING revision::text`,
        [
          a.tenantId,
          target,
          c.formalName,
          c.studentNo,
          c.employeeNo,
          now,
          c.documentType ?? null,
          c.phone ?? null,
          c.email ?? null,
          c.documentNumberMask ? c.documentType : null,
          c.documentNumberMask ?? null,
        ],
      );
    }
    const outcome = { membershipId: target, revision: result.revision };
    await this.business.query(
      'INSERT INTO zhiban_profile.commands(tenant_id,command_key,actor_id,target_id,payload_digest,action,result,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [a.tenantId, key, a.membershipId, target, digest, c.type, JSON.stringify(outcome), now],
    );
    return outcome;
  }
}

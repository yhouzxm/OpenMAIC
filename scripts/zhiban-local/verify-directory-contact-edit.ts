import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, type Browser } from '@playwright/test';
import type { Pool } from 'pg';
import { v7 } from 'uuid';

type Actor = { member: string; uid: string; password: string; cookie?: string; csrf?: string };
type Input<A extends Actor> = {
  admin: Pool;
  browser: Browser;
  actors: A[];
  http: (
    path: string,
    actor?: A,
    payload?: unknown,
    method?: string,
    headers?: Record<string, string>,
  ) => Promise<{ status: number; json: unknown; cookie?: string }>;
  tenant: string;
  otherTenant: string;
  origin: string;
  record: (message: string) => void;
};

export async function verifyDirectoryContactEdit<A extends Actor>(input: Input<A>) {
  const { admin, browser, actors, http, tenant, otherTenant, origin, record } = input;
  const [teacher, student, , foreign, manager] = actors;
  const name = '目录资料验收学生';
  const oldMask = '3300**********8111';
  const docPrefix = '11010120000101001';
  const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
  const card =
    docPrefix +
    '10X98765432'[weights.reduce((sum, w, i) => sum + w * Number(docPrefix[i]), 0) % 11];
  const mask = card.slice(0, 4) + '*'.repeat(10) + card.slice(-4);
  const phone = '13900000000';
  const email = 'directory@example.edu';
  const base = `/api/zhiban/profile/${tenant}`;
  await admin.query(
    `INSERT INTO zhiban_profile.directory_records
    (tenant_id,membership_id,formal_name,student_no,employee_no,updated_at,identity_type,identity_number_mask,imported_phone,imported_email)
    VALUES($1,$2,$3,'CONTACT01','',1,'身份证',$4,'13800000000','imported@example.edu')`,
    [tenant, student.member, name, oldMask],
  );
  await admin.query(
    `INSERT INTO zhiban_profile.profiles(tenant_id,membership_id,display_name,email,qq,wechat,bio,updated_at)
    VALUES($1,$2,$3,'private@example.edu','','','',1)`,
    [tenant, student.member, name],
  );
  const sql = await readFile(
    'lib/zhiban/infrastructure/profile/postgres/migrations/0006_directory_contact_edits.sql',
    'utf8',
  );
  const migration = await admin.connect();
  try {
    await migration.query('BEGIN');
    await migration.query('SET LOCAL ROLE zhiban_identity_owner');
    await migration.query(sql);
    await migration.query(`INSERT INTO zhiban_profile.schema_migrations VALUES('0006',$1)`, [
      createHash('sha256').update(sql).digest('hex'),
    ]);
    await migration.query('COMMIT');
  } catch (error) {
    await migration.query('ROLLBACK');
    throw error;
  } finally {
    migration.release();
  }
  const originalCredential = (
    await admin.query(
      `SELECT generation::text,repository_revision::text,active_credential_id
    FROM zhiban_identity.credential_slots WHERE user_id=$1`,
      [student.uid],
    )
  ).rows[0];
  const save = (actor: A, patch: Record<string, unknown>, path = base + '/members') =>
    http(path, actor, {
      type: 'SAVE_DIRECTORY',
      membershipId: student.member,
      revision: '1',
      formalName: name,
      studentNo: 'CONTACT01',
      employeeNo: '',
      documentType: '身份证',
      documentNumber: card,
      phone,
      email,
      ...patch,
    });
  for (const actor of [teacher, student, foreign])
    assert.equal((await save(actor, {})).status, 403);
  assert.equal((await save(manager, { membershipId: foreign.member })).status, 404);
  assert.equal((await save(manager, {}, `/api/zhiban/profile/${otherTenant}/members`)).status, 403);
  for (const patch of [{ documentNumber: oldMask }, { email: 'invalid' }, { phone: 'bad' }])
    assert.equal((await save(manager, patch)).status, 400);

  const context = await browser.newContext({ viewport: { width: 1200, height: 820 } });
  try {
    const [cookieName, ...cookieValue] = manager.cookie!.split('=');
    await context.addCookies([
      {
        name: cookieName,
        value: cookieValue.join('='),
        url: origin,
        httpOnly: true,
        secure: true,
        sameSite: 'Strict',
      },
    ]);
    const page = await context.newPage();
    await page.goto(`${origin}/zhiban/admin/accounts?tenant=${tenant}`);
    const member = page.getByRole('row').filter({ hasText: name });
    const open = () => member.getByRole('button', { name: '修改', exact: true }).click();
    await open();
    const dialog = page.getByRole('dialog', { name: '修改', exact: true });
    const docInput = dialog.getByLabel('证件号', { exact: true });
    const phoneInput = dialog.getByLabel('手机号', { exact: true });
    const emailInput = dialog.getByLabel('邮箱', { exact: true });
    await expect(docInput).toHaveAttribute('placeholder', oldMask);
    await expect(phoneInput).toHaveValue('13800000000');
    await expect(emailInput).toHaveValue('private@example.edu');
    await docInput.fill(card);
    await phoneInput.fill(phone);
    await emailInput.fill(email);
    await dialog.getByRole('button', { name: '保存修改', exact: true }).click();
    await expect(page.getByText('已保存。', { exact: true })).toBeVisible();
    await page.reload();
    await open();
    await expect(docInput).toHaveValue('');
    await expect(docInput).toHaveAttribute('placeholder', mask);
    await expect(phoneInput).toHaveValue(phone);
    await expect(emailInput).toHaveValue(email);
    await expect(dialog).not.toContainText(card);
    assert.equal((await save(manager, { phone: '13700000000' })).status, 409);
    record(
      'administrator edits identity number, mobile and email in Chromium; saved values survive reload and only the masked part is returned',
    );
  } finally {
    await context.close();
  }

  const read = await http(base + '/members?q=' + student.member, manager);
  assert.equal(read.status, 200);
  assert(!JSON.stringify(read.json).includes(card));
  const {
    rows: [initial],
  } = read.json as { rows: { identityNumberMask: string; revision: string }[] };
  assert.equal(initial.identityNumberMask, mask);
  const passport = 'E12345678';
  assert.equal(
    (
      await save(manager, {
        revision: initial.revision,
        documentType: '护照',
        documentNumber: passport,
        phone: '',
        email: '',
      })
    ).status,
    200,
  );
  const {
    rows: [stored],
  } = await admin.query(
    `SELECT corrected_document_mask,identity_number_mask,imported_phone,imported_email,
    directory_phone,directory_email FROM zhiban_profile.directory_records WHERE tenant_id=$1 AND membership_id=$2`,
    [tenant, student.member],
  );
  assert.deepEqual(stored, {
    corrected_document_mask: '****5678',
    identity_number_mask: oldMask,
    imported_phone: '13800000000',
    imported_email: 'imported@example.edu',
    directory_phone: '',
    directory_email: '',
  });
  const self = await http(base + '/me', student);
  assert.equal(self.status, 200);
  assert.equal((self.json as { email: string }).email, 'private@example.edu');
  const credential = (
    await admin.query(
      `SELECT generation::text,repository_revision::text,active_credential_id
    FROM zhiban_identity.credential_slots WHERE user_id=$1`,
      [student.uid],
    )
  ).rows[0];
  assert.deepEqual(credential, originalCredential);
  const receipts = await admin.query(
    `SELECT result FROM zhiban_profile.commands WHERE tenant_id=$1 AND target_id=$2`,
    [tenant, student.member],
  );
  assert.equal(receipts.rowCount, 2);
  for (const receipt of receipts.rows)
    assert.deepEqual(Object.keys(receipt.result).sort(), ['membershipId', 'revision']);
  record(
    'passport masking, contact clearing, stale edits, foreign/member denial and private profile/credentials isolation pass on PG16',
  );

  const second = actors[5],
    third = actors[6];
  for (const [actor, t, number] of [
    [second, tenant, 'PC002'],
    [third, tenant, 'PC003'],
    [foreign, otherTenant, 'FOREIGN01'],
  ] as const) {
    await admin.query(
      `INSERT INTO zhiban_profile.directory_records
      (tenant_id,membership_id,formal_name,student_no,employee_no,updated_at)
      VALUES($1,$2,'继续教育测试学员',$3,'',1)`,
      [t, actor.member, number],
    );
  }
  const linkPath = base + '/student-links';
  const prepare = (actor: A, rows: { primary: string; linked: string }[]) =>
    http(linkPath, actor, { type: 'PREVIEW_STUDENT_LINKS', rows, evidenceRef: 'REVIEW-001' });
  const group = [
    { primary: 'CONTACT01', linked: 'PC002' },
    { primary: 'CONTACT01', linked: 'PC003' },
  ];
  assert.equal((await prepare(student, group)).status, 403);
  assert.equal(
    (await prepare(manager, [{ primary: 'CONTACT01', linked: 'FOREIGN01' }])).status,
    404,
  );
  assert.equal(
    (await prepare(manager, [...group, { primary: 'PC003', linked: 'CONTACT01' }])).status,
    400,
  );
  const preflight = await prepare(manager, group);
  assert.equal(preflight.status, 200);
  const token = (preflight.json as { preview: string }).preview;
  const key = 'STUDENT_LINK_REVIEW_001';
  const saveLinks = (preview: string, rows = group, commandKey = key) =>
    http(
      linkPath,
      manager,
      {
        type: 'RECORD_STUDENT_LINKS',
        evidenceRef: 'REVIEW-001',
        rows,
        preview,
      },
      'POST',
      { 'x-zhiban-command': commandKey },
    );
  assert.equal((await saveLinks('0'.repeat(64))).status, 409);
  assert.equal((await saveLinks(token)).status, 200);
  assert.equal((await saveLinks(token)).status, 200);
  const groups = await admin.query(
    `SELECT membership_id,primary_id FROM zhiban_profile.student_link_members
    WHERE tenant_id=$1`,
    [tenant],
  );
  assert.equal(groups.rowCount, 3);
  assert(groups.rows.every((row) => row.primary_id === student.member));
  assert(groups.rows.some((row) => row.membership_id === second.member));
  assert(groups.rows.some((row) => row.membership_id === third.member));
  const conflict = [{ primary: 'PC002', linked: 'PC003' }];
  const conflicting = await prepare(manager, conflict);
  assert.equal(conflicting.status, 200);
  assert.equal(
    (
      await saveLinks(
        (conflicting.json as { preview: string }).preview,
        conflict,
        key + '_CONFLICT',
      )
    ).status,
    409,
  );
  record(
    'tenant admin records a reviewed student batch atomically; tampering, cross-tenant linking, cycles and duplicate groups are rejected',
  );
  const reviewer = await browser.newContext();
  try {
    const [name, ...value] = manager.cookie!.split('=');
    await reviewer.addCookies([
      {
        name,
        value: value.join('='),
        url: origin,
        httpOnly: true,
        secure: true,
        sameSite: 'Strict',
      },
    ]);
    const page = await reviewer.newPage();
    await page.goto(`${origin}/zhiban/admin/accounts?tenant=${tenant}`);
    await page.getByRole('button', { name: '批量核验学号关联' }).click();
    const dialog = page.getByRole('dialog', { name: '批量核验学号关联' });
    const confirm = dialog.getByRole('button', { name: '记录已核验关联' });
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel('教务核验编号').fill('REVIEW-UI-002');
    await dialog.getByLabel('主学号,关联学号（每行一组）').fill('CONTACT01,PC002\nCONTACT01,PC003');
    await dialog.getByRole('button', { name: '核对学号' }).click();
    await expect(dialog.getByRole('listitem')).toHaveCount(2);
    await confirm.click();
    await expect(dialog.getByRole('status')).toContainText('已记录 2 条核验关联');
    record('Chromium previews and records the reviewed batch through the administrator directory');
  } finally {
    await reviewer.close();
  }
  const term = v7();
  await admin.query(
    `INSERT INTO zhiban_academic.terms(tenant_id,id,code,name,starts_on,ends_on)
    VALUES($1,$2,'STUDY26','2026秋季','2026-09-01','2026-12-31')`,
    [tenant, term],
  );
  const tracks = [
    [student, 'CONTACT01', '专科数字基础', 'DIPLOMA', 8500],
    [second, 'PC002', '本科专业实践', 'DEGREE', 9150],
    [third, 'PC003', '培训网络实务', 'TRAINING', 7500],
  ] as const;
  for (const [person, , label, code, points] of tracks) {
    const course = v7(),
      offering = v7(),
      enrollment = v7();
    await admin.query(
      `INSERT INTO zhiban_academic.courses(tenant_id,id,code,name,description,status,published_version,created_at,updated_at)
      VALUES($1,$2,$3,$4,'','PUBLISHED',1,0,0)`,
      [tenant, course, code, label],
    );
    await admin.query(
      `INSERT INTO zhiban_academic.course_versions(tenant_id,id,version,name,description,published_at)
      VALUES($1,$2,1,$3,'',0)`,
      [tenant, course, label],
    );
    await admin.query(
      `INSERT INTO zhiban_academic.offerings(tenant_id,id,course_id,course_version,term_id,code,name,capacity,status)
      VALUES($1,$2,$3,1,$4,$5,$6,50,'OPEN')`,
      [tenant, offering, course, term, code, label],
    );
    await admin.query(
      `INSERT INTO zhiban_academic.enrollments(tenant_id,id,offering_id,membership_id,status,valid_from)
      VALUES($1,$2,$3,$4,'ACTIVE',0)`,
      [tenant, enrollment, offering, person.member],
    );
    await admin.query(`INSERT INTO zhiban_finalgrade.rules VALUES($1,$2,1,'[]',$3,0)`, [
      tenant,
      offering,
      teacher.member,
    ]);
    await admin.query(
      `INSERT INTO zhiban_finalgrade.publications VALUES
      ($1,$2,$3,$4,$5,0,1,1,$6,repeat('a',64),'[]','仅测试',$7,1)`,
      [tenant, offering, v7(), person.member, enrollment, points, teacher.member],
    );
  }
  const studyPath = base + '/study-identities';
  const listed = await http(studyPath, student);
  assert.equal(listed.status, 200);
  assert.equal((listed.json as { identities: unknown[] }).identities.length, 3);
  assert.equal((await http(studyPath, teacher)).status, 403);
  assert.equal(
    (await http(studyPath, second, { type: 'SWITCH_STUDY_IDENTITY', target: student.member }))
      .status,
    403,
  );
  assert.equal(
    (await http(studyPath, student, { type: 'SWITCH_STUDY_IDENTITY', target: actors[7].member }))
      .status,
    403,
  );
  let degreeLease = '';
  for (const [person, studentNo, , code, points] of tracks) {
    const switched = await http(studyPath, student, {
      type: 'SWITCH_STUDY_IDENTITY',
      target: person.member,
    });
    assert.equal(switched.status, 200, JSON.stringify(switched.json));
    const data = switched.json as {
      studentNo: string;
      lease: string;
      courses: { courseCode: string; totalPoints: number }[];
    };
    assert.equal(data.studentNo, studentNo);
    assert.deepEqual(
      data.courses.map((row) => [row.courseCode, row.totalPoints]),
      [[code, points]],
    );
    if (person === second) degreeLease = data.lease;
  }
  const reread = {
    type: 'READ_STUDY_IDENTITY',
    target: second.member,
    lease: degreeLease,
    after: null,
  };
  assert.equal((await http(studyPath, student, reread)).status, 200);
  assert.equal((await http(studyPath, student, { ...reread, target: third.member })).status, 403);
  assert.equal(
    (
      await http(studyPath, student, {
        ...reread,
        lease: degreeLease.replace(/\.[0-9a-f]+$/, '.' + '0'.repeat(64)),
      })
    ).status,
    403,
  );
  const relogin = await http('/api/zhiban/identity/login', undefined, {
    userId: student.uid,
    password: student.password,
  });
  assert.equal(relogin.status, 200);
  const newSession = { ...student, cookie: relogin.cookie };
  const csrf = await http('/api/zhiban/identity/csrf', newSession);
  newSession.csrf = (csrf.json as { csrfToken: string }).csrfToken;
  assert.equal((await http(studyPath, newSession, reread)).status, 403);
  assert.equal(
    ((await http('/api/zhiban/identity/me', student)).json as { userId: string }).userId,
    student.uid,
  );

  const learner = await browser.newContext();
  try {
    const [name, ...parts] = student.cookie!.split('=');
    await learner.addCookies([
      {
        name,
        value: parts.join('='),
        url: origin,
        secure: true,
        httpOnly: true,
        sameSite: 'Strict',
      },
    ]);
    const page = await learner.newPage();
    await page.goto(`${origin}/zhiban?space=${tenant}`);
    await page.getByRole('button', { name: '切换学号', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '学号课程与成绩' });
    for (const [person, , label, , points] of tracks) {
      await dialog.getByLabel('学号', { exact: true }).selectOption(person.member);
      await expect(dialog.getByRole('heading', { name: label })).toBeVisible();
      await expect(dialog.getByText(`已发布总评 ${(points / 100).toFixed(2)} 分`)).toBeVisible();
      for (const [, , other] of tracks)
        if (other !== label)
          await expect(dialog.getByRole('heading', { name: other })).toHaveCount(0);
    }
    await dialog.getByLabel('学号', { exact: true }).selectOption(second.member);
    await expect(dialog.getByRole('heading', { name: '本科专业实践' })).toBeVisible();
    const revoke = {
      type: 'REVOKE_STUDENT_LINK',
      primary: 'CONTACT01',
      target: 'PC002',
      evidenceRef: 'VERIFY-REVOKE',
    };
    assert.equal((await http(linkPath, student, revoke)).status, 403);
    assert.equal((await http(linkPath, manager, { ...revoke, primary: 'PC003' })).status, 404);
    const revokeContext = await browser.newContext();
    try {
      const [adminName, ...adminCookie] = manager.cookie!.split('=');
      await revokeContext.addCookies([
        {
          name: adminName,
          value: adminCookie.join('='),
          url: origin,
          httpOnly: true,
          secure: true,
          sameSite: 'Strict',
        },
      ]);
      const adminPage = await revokeContext.newPage();
      await adminPage.goto(`${origin}/zhiban/admin/accounts?tenant=${tenant}`);
      await adminPage.getByRole('button', { name: '批量核验学号关联' }).click();
      const revokeDialog = adminPage.getByRole('dialog', { name: '批量核验学号关联' });
      await revokeDialog.getByLabel('教务核验编号').fill(revoke.evidenceRef);
      await revokeDialog
        .getByLabel('主学号,关联学号（每行一组）')
        .fill(`${revoke.primary},${revoke.target}`);
      adminPage.once('dialog', (confirmation) => confirmation.accept());
      await revokeDialog.getByRole('button', { name: '撤销已登记关联' }).click();
      await expect(revokeDialog.getByRole('status')).toContainText('切换会话已失效');
    } finally {
      await revokeContext.close();
    }
    const audit = await admin.query(
      `SELECT actor_id,evidence_ref FROM zhiban_profile.student_link_revocations
       WHERE tenant_id=$1 AND membership_id=$2`,
      [tenant, second.member],
    );
    assert.deepEqual(audit.rows, [{ actor_id: manager.member, evidence_ref: revoke.evidenceRef }]);
    await dialog.getByRole('button', { name: '刷新成绩' }).click();
    await expect(dialog.getByText('学号关联已撤销或切换已过期。请重新选择学号。')).toBeVisible();
    await expect(dialog.getByRole('heading', { name: '本科专业实践' })).toHaveCount(0);
    assert.equal((await http(studyPath, student, reread)).status, 403);
    assert.equal(
      (await http(studyPath, student, { type: 'SWITCH_STUDY_IDENTITY', target: second.member }))
        .status,
      403,
    );
    const remaining = await http(studyPath, student, {
      type: 'SWITCH_STUDY_IDENTITY',
      target: third.member,
    });
    assert.equal(remaining.status, 200);
    await dialog.getByRole('button', { name: '关闭', exact: true }).click();
    await page.getByRole('button', { name: '切换学号', exact: true }).click();
    await expect(dialog.getByRole('option', { name: 'PC002', exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('option', { name: 'PC003', exact: true })).toHaveCount(1);
    record(
      'three verified student identities show isolated courses and published totals; session replay, substitution, and revoked links are refused in real HTTP and Chromium',
    );
  } finally {
    await learner.close();
  }
}

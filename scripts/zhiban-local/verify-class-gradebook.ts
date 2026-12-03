import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type { IncomingHttpHeaders } from 'node:http';
import { expect, type Browser } from '@playwright/test';
import type { Pool } from 'pg';
import { v7 } from 'uuid';

type Actor = { member: string; cookie?: string };
type Input<A extends Actor> = {
  admin: Pool;
  actors: A[];
  browser: Browser;
  http: (
    path: string,
    a?: A,
  ) => Promise<{ status: number; bytes: Buffer; headers: IncomingHttpHeaders }>;
  tenant: string;
  otherTenant: string;
  origin: string;
  record: (value: string) => void;
};

/** Run only against the catalog harness' disposable cluster. */
export async function verifyClassGradebook<A extends Actor>(input: Input<A>) {
  const { admin, actors, browser, http, tenant, otherTenant, origin, record } = input;
  const [teacher, student, , foreign, manager, unregistered] = actors;
  const main = v7(),
    second = v7(),
    foreignClass = v7(),
    course = v7(),
    term = v7(),
    offering = v7();
  const enrollment = v7(),
    completed = v7(),
    pending = v7(),
    practice = v7(),
    draft = v7();
  const secret = 'PRIVATE_ANSWERS_AND_FEEDBACK';
  const query = (sql: string, params: unknown[]) => admin.query(sql, params);
  await query(
    `INSERT INTO zhiban_academic.classes(tenant_id,id,code,name) VALUES
    ($1,$2,'GRADE01','成绩册一班'),($1,$3,'GRADE02','成绩册二班'),($4,$5,'FOREIGN','其他机构')`,
    [tenant, main, second, otherTenant, foreignClass],
  );
  await query(
    `INSERT INTO zhiban_academic.class_members(tenant_id,id,class_id,membership_id,active) VALUES
    ($1,$2,$3,$4,true),($1,$5,$6,$7,true),($1,$8,$6,$4,false)`,
    [tenant, v7(), main, student.member, v7(), second, unregistered.member, v7()],
  );
  await query(
    `INSERT INTO zhiban_profile.directory_records(tenant_id,membership_id,formal_name,student_no,employee_no,updated_at)
    VALUES($1,$2,$3,'000023','',1),($1,$4,'未选课学生','000024','',1)`,
    [tenant, student.member, '=示例"学生"', unregistered.member],
  );
  await query(
    `INSERT INTO zhiban_academic.courses(tenant_id,id,code,name,description,status,published_version,created_at,updated_at)
    VALUES($1,$2,'00023','计算机基础','','PUBLISHED',1,0,0)`,
    [tenant, course],
  );
  await query(
    `INSERT INTO zhiban_academic.course_versions(tenant_id,id,version,name,description,published_at)
    VALUES($1,$2,1,'计算机基础','',0)`,
    [tenant, course],
  );
  await query(
    `INSERT INTO zhiban_academic.terms(tenant_id,id,code,name,starts_on,ends_on)
    VALUES($1,$2,'2026F','2026年秋季','2026-09-01','2026-12-31')`,
    [tenant, term],
  );
  await query(
    `INSERT INTO zhiban_academic.offerings(tenant_id,id,course_id,course_version,term_id,code,name,capacity,status)
    VALUES($1,$2,$3,1,$4,'33008040002301','计算机基础秋季班',50,'CLOSED')`,
    [tenant, offering, course, term],
  );
  await query(
    `INSERT INTO zhiban_academic.enrollments(tenant_id,id,offering_id,membership_id,status,valid_from,valid_until)
    VALUES($1,$2,$3,$4,'ACTIVE',0,NULL),($1,$5,$3,$6,'WITHDRAWN',0,1)`,
    [tenant, enrollment, offering, student.member, v7(), unregistered.member],
  );
  await query(
    `INSERT INTO zhiban_learning.activities(tenant_id,id,offering_id,activity_type,title,prompt,
    allow_resubmit,max_attempts,status,published_version,created_at,updated_at) VALUES
    ($1,$3,$2,'TEXT_RESPONSE','已更正作业',$7,true,3,'PUBLISHED',1,0,0),
    ($1,$4,$2,'TEXT_RESPONSE','重交作业',$7,true,3,'PUBLISHED',1,0,0),
    ($1,$5,$2,'QUIZ','练习测验',$7,true,3,'PUBLISHED',1,0,0),
    ($1,$6,$2,'TEXT_RESPONSE','未发布草稿',$7,true,3,'DRAFT',0,0,0)`,
    [tenant, offering, completed, pending, practice, draft, secret],
  );
  await query(
    `INSERT INTO zhiban_learning.activity_versions(tenant_id,activity_id,version,offering_id,title,prompt,
    allow_resubmit,max_attempts,published_at) SELECT tenant_id,id,1,offering_id,title,prompt,true,3,0
    FROM zhiban_learning.activities WHERE tenant_id=$1 AND offering_id=$2 AND status='PUBLISHED'`,
    [tenant, offering],
  );
  await query(
    `INSERT INTO zhiban_learning.quiz_definitions(tenant_id,activity_id,mode,draft,draft_hash)
    VALUES($1,$2,'PRACTICE','{}',repeat('a',64))`,
    [tenant, practice],
  );
  for (const activity of [completed, pending]) {
    const attempt = v7(),
      submission = v7(),
      grade = v7();
    await query(
      `INSERT INTO zhiban_learning.attempts(tenant_id,id,offering_id,activity_id,activity_version,
      enrollment_id,membership_id,attempt_no,status,started_at,updated_at)
      VALUES($1,$2,$3,$4,1,$5,$6,1,'SUBMITTED',1,1)`,
      [tenant, attempt, offering, activity, enrollment, student.member],
    );
    await query(`INSERT INTO zhiban_learning.submissions VALUES($1,$2,$3,1,$4,1)`, [
      tenant,
      submission,
      attempt,
      secret,
    ]);
    await query(
      `INSERT INTO zhiban_assessment.grades(tenant_id,id,submission_id,score_points,max_points,feedback,
      published_version,updated_by,created_at,updated_at) VALUES($1,$2,$3,9999,10000,$4,2,$5,0,0)`,
      [tenant, grade, submission, secret, teacher.member],
    );
    await query(
      `INSERT INTO zhiban_assessment.publications VALUES
      ($1,$2,$4,$5,1,7000,10000,$6,NULL,$7,1),($1,$3,$4,$5,2,8800,10000,$6,$6,$7,2)`,
      [tenant, v7(), v7(), grade, submission, secret, teacher.member],
    );
    if (activity === pending)
      await query(`INSERT INTO zhiban_learning.submissions VALUES($1,$2,$3,2,$4,3)`, [
        tenant,
        v7(),
        attempt,
        secret,
      ]);
  }
  await query(`INSERT INTO zhiban_finalgrade.rules VALUES($1,$2,1,'[]',$3,0)`, [
    tenant,
    offering,
    teacher.member,
  ]);
  await query(
    `INSERT INTO zhiban_finalgrade.publications VALUES
    ($1,$2,$3,$5,$6,0,1,1,8000,repeat('a',64),'[]',$7,$8,0),
    ($1,$2,$4,$5,$6,0,2,1,9100,repeat('a',64),'[]',$7,$8,0)`,
    [tenant, offering, v7(), v7(), student.member, enrollment, secret, teacher.member],
  );

  const endpoint = `/api/zhiban/management/${tenant}/class-gradebook.csv`;
  const url = (...classes: string[]) =>
    `${endpoint}?${new URLSearchParams({ classes: classes.join(',') })}`;
  assert.equal((await http(url(main))).status, 401);
  for (const actor of [student, teacher, foreign])
    assert.equal((await http(url(main), actor)).status, 403);
  assert.equal((await http(url(main, foreignClass), manager)).status, 404);
  assert.equal((await http(url(main, main.toUpperCase()), manager)).status, 400);
  assert.equal((await http(endpoint, manager)).status, 400);
  const result = await http(url(main, second), manager);
  assert.equal(result.status, 200, result.bytes.toString());
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.match(result.headers['content-disposition'] ?? '', /^attachment;/);
  const csv = result.bytes.toString();
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.equal(csv.trimEnd().split('\r\n').length, 5, csv);
  assert.match(csv, /"000023","'=示例""学生""","2026年秋季","00023"/);
  assert.match(csv, /"课程总评","","","已发布成绩","91.00","100.00","2"/);
  assert.match(csv, /"已更正作业","1","已发布成绩","88.00","100.00","2"/);
  assert.match(csv, /"重交作业","1","已提交待发布成绩","","",""/);
  assert.match(csv, /"GRADE02","成绩册二班","000024","未选课学生"[^\r\n]+"无有效选课","","",""/);
  for (const excluded of [secret, '练习测验', '未发布草稿', '99.99'])
    assert(!csv.includes(excluded));
  record(
    'class gradebook includes current roster and published results, blanks pending scores, rejects other tenants and roles',
  );

  const spring = v7(),
    foreignTerm = v7(),
    otherCourse = v7(),
    foreignCourse = v7();
  await query(
    `INSERT INTO zhiban_academic.terms(tenant_id,id,code,name,starts_on,ends_on,active) VALUES
    ($1,$2,'2026S','2026年春季','2026-03-01','2026-06-30',false),
    ($3,$4,'2026S','其他机构学期','2026-03-01','2026-06-30',true)`,
    [tenant, spring, otherTenant, foreignTerm],
  );
  await query(
    `INSERT INTO zhiban_academic.courses(tenant_id,id,code,name,description,status,published_version,created_at,updated_at) VALUES
    ($1,$2,'00024','电工基础','','ARCHIVED',1,0,0),($3,$4,'00024','其他机构课程','','DRAFT',0,0,0)`,
    [tenant, otherCourse, otherTenant, foreignCourse],
  );
  await query(
    `INSERT INTO zhiban_academic.course_versions(tenant_id,id,version,name,description,published_at)
    VALUES($1,$2,1,'电工基础','',0)`,
    [tenant, otherCourse],
  );
  const springOffering = v7(),
    otherOffering = v7();
  await query(
    `INSERT INTO zhiban_academic.offerings(tenant_id,id,course_id,course_version,term_id,code,name,capacity,status) VALUES
    ($1,$2,$3,1,$4,'SPRING','计算机基础春季班',50,'CLOSED'),($1,$5,$6,1,$7,'OTHER','电工基础秋季班',50,'CLOSED')`,
    [tenant, springOffering, course, spring, otherOffering, otherCourse, term],
  );
  await query(
    `INSERT INTO zhiban_academic.enrollments(tenant_id,id,offering_id,membership_id,status,valid_from) VALUES
    ($1,$2,$3,$4,'ACTIVE',0),($1,$5,$6,$4,'ACTIVE',0)`,
    [tenant, v7(), springOffering, student.member, v7(), otherOffering],
  );

  const filtered = (filters: Record<string, string>, classes = [main, second], actor = manager) =>
    http(`${endpoint}?${new URLSearchParams({ classes: classes.join(','), ...filters })}`, actor);
  const readFiltered = async (filters: Record<string, string>, expected: string[]) => {
    const response = await filtered(filters);
    assert.equal(response.status, 200, response.bytes.toString());
    const body = response.bytes.toString();
    assert.deepEqual(
      [...body.matchAll(/"(计算机基础秋季班|计算机基础春季班|电工基础秋季班)"/g)].map(
        (match) => match[1],
      ),
      expected,
    );
    assert(!body.includes('未选课学生'));
    return response.bytes;
  };
  const autumnIntro = Array<string>(3).fill('计算机基础秋季班');
  await readFiltered({ term }, [...autumnIntro, '电工基础秋季班']);
  await readFiltered({ course }, [...autumnIntro, '计算机基础春季班']);
  await readFiltered({ term: spring, course }, ['计算机基础春季班']);
  const matching = await readFiltered({ term, course }, autumnIntro);
  assert.equal((await filtered({ term: spring, course: otherCourse })).status, 204);
  const foreignFilters: Record<string, string>[] = [
    { term: foreignTerm },
    { course: foreignCourse },
  ];
  for (const invalid of foreignFilters) assert.equal((await filtered(invalid)).status, 404);
  assert.equal((await filtered({ course: 'bad-id' })).status, 400);
  assert.equal((await filtered({ term, course }, [main, second], teacher)).status, 403);
  assert.equal(
    (await filtered({ term, course }, [main, ...Array.from({ length: 49 }, () => v7())])).status,
    404,
  );
  record(
    'term and course filters compose, include closed historical offerings, deny foreign options and report no matches',
  );

  const reportClass = v7();
  await query(
    `INSERT INTO zhiban_academic.classes(tenant_id,id,code,name) VALUES($1,$2,'REPORT','专项名单班')`,
    [tenant, reportClass],
  );
  const reportNames = [
    '低于及格线学生',
    '刚好及格学生',
    '总评待发布学生',
    '未选课在籍学生',
    '已移出班学生',
  ];
  for (const [index, studentName] of reportNames.entries()) {
    const member = actors[index + 6].member;
    const registration = v7();
    await query(
      `INSERT INTO zhiban_academic.class_members(tenant_id,id,class_id,membership_id,active)
      VALUES($1,$2,$3,$4,$5)`,
      [tenant, v7(), reportClass, member, index !== 4],
    );
    await query(
      `INSERT INTO zhiban_profile.directory_records(tenant_id,membership_id,formal_name,student_no,employee_no,updated_at)
      VALUES($1,$2,$3,$4,'',1)`,
      [tenant, member, studentName, '1000' + index],
    );
    if (index === 3) continue;
    await query(
      `INSERT INTO zhiban_academic.enrollments(tenant_id,id,offering_id,membership_id,status,valid_from)
      VALUES($1,$2,$3,$4,'ACTIVE',0)`,
      [tenant, registration, offering, member],
    );
    if (index === 2) continue;
    await query(
      `INSERT INTO zhiban_finalgrade.publications VALUES
      ($1,$2,$3,$5,$6,0,1,1,8100,repeat('a',64),'[]',$7,$8,0),
      ($1,$2,$4,$5,$6,0,2,1,$9,repeat('a',64),'[]',$7,$8,0)`,
      [
        tenant,
        offering,
        v7(),
        v7(),
        member,
        registration,
        secret,
        teacher.member,
        index === 1 ? 6000 : 5999,
      ],
    );
  }
  const rosterQuery = { report: 'roster' };
  const reviewQuery = { report: 'below-passing', term, course };
  const roster = await filtered(rosterQuery, [reportClass]);
  assert.equal(roster.status, 200);
  assert.match(roster.headers['content-disposition'] ?? '', /zhiban-class-roster\.csv/);
  const rosterCsv = roster.bytes.toString();
  assert.match(rosterCsv, /^\ufeff"行政班编码","行政班名称","学号","姓名","在籍状态"/);
  assert.equal(rosterCsv.trimEnd().split('\r\n').length, 5);
  for (const name of reportNames.slice(0, 4)) assert(rosterCsv.includes(`"${name}","在籍"`));
  assert(!rosterCsv.includes('已移出班学生'));

  const review = await filtered(reviewQuery, [reportClass]);
  assert.equal(review.status, 200);
  assert.match(review.headers['content-disposition'] ?? '', /zhiban-class-below-passing\.csv/);
  const reviewCsv = review.bytes.toString();
  assert.equal(reviewCsv.trimEnd().split('\r\n').length, 3);
  assert.match(reviewCsv, /"低于及格线学生"[^\r\n]+"未达标","59\.99","60\.00","2"/);
  assert.match(reviewCsv, /"总评待发布学生"[^\r\n]+"总评未发布","","60\.00",""/);
  for (const omitted of ['刚好及格学生', '未选课在籍学生', '已移出班学生', secret, '已更正作业'])
    assert(!reviewCsv.includes(omitted));
  const raised = await filtered({ ...reviewQuery, passingScore: '60.01' }, [reportClass]);
  assert.equal(raised.status, 200);
  assert.match(raised.bytes.toString(), /"刚好及格学生"[^\r\n]+"未达标","60\.00","60\.01","2"/);
  assert.equal((await filtered(reviewQuery, [second])).status, 204);
  assert.equal(
    (await filtered({ ...reviewQuery, passingScore: '100.01' }, [reportClass])).status,
    400,
  );
  assert.equal((await filtered({ ...rosterQuery, term }, [reportClass])).status, 400);
  assert.equal(
    (await filtered({ ...reviewQuery, course: foreignCourse }, [reportClass])).status,
    404,
  );
  for (const filters of [rosterQuery, reviewQuery]) {
    assert.equal((await filtered(filters, [reportClass, foreignClass])).status, 404);
    for (const denied of [student, teacher, foreign])
      assert.equal((await filtered(filters, [reportClass], denied)).status, 403);
  }
  record(
    'roster and review CSV include only scoped class records, preserve blanks, and honor the exact passing boundary and latest published total',
  );

  await query(
    `INSERT INTO zhiban_imports.class_archives(tenant_id,class_id,fields)
      VALUES($1,$2,'{"headTeacher":"导入班主任甲"}'),($1,$3,'{"headTeacher":"导入班主任乙"}')`,
    [tenant, main, second],
  );
  const context = await browser.newContext({ acceptDownloads: true });
  try {
    const [name, ...tail] = manager.cookie!.split('=');
    await context.addCookies([
      {
        name,
        value: tail.join('='),
        url: origin,
        httpOnly: true,
        secure: true,
        sameSite: 'Strict',
      },
    ]);
    const page = await context.newPage();
    await page.goto(`${origin}/zhiban/management?tenant=${tenant}&section=classes`);
    const exportButton = page.getByRole('button', { name: '导出班级成绩册', exact: true });
    await expect(exportButton).toBeDisabled();
    await page.getByRole('button', { name: '查询', exact: true }).click();
    await page.getByRole('checkbox', { name: '选择成绩册一班', exact: true }).check();
    await page.getByRole('checkbox', { name: '选择成绩册二班', exact: true }).check();
    await exportButton.click();
    const dialog = page.getByRole('dialog', { name: '导出班级成绩册' });
    const termSelect = dialog.getByRole('combobox', { name: '学期', exact: true });
    const courseSelect = dialog.getByRole('combobox', { name: '课程', exact: true });
    const downloadButton = dialog.getByRole('button', { name: '下载 CSV' });
    await expect(termSelect).toHaveValue('');
    await expect(courseSelect).toHaveValue('');
    const download = page.waitForEvent('download');
    await downloadButton.click();
    const file = await download;
    assert.equal(file.suggestedFilename(), '行政班成绩册.csv');
    assert.deepEqual(
      await readFile(await file.path()),
      (await http(url(main, second), manager)).bytes,
    );
    await exportButton.click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(dialog).toBeVisible();
    assert(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth));
    await dialog.getByRole('searchbox', { name: '搜索学期' }).fill('2026S');
    await dialog.getByRole('button', { name: '查询学期' }).click();
    await expect(termSelect.locator('option')).toHaveCount(2);
    await expect(dialog.getByRole('button', { name: '加载更多学期' })).toBeHidden();
    await termSelect.selectOption(spring);
    await courseSelect.selectOption(otherCourse);
    await downloadButton.click();
    await expect(dialog.getByText('所选行政班在当前筛选条件下没有有效选课。')).toBeVisible();
    await dialog.getByRole('searchbox', { name: '搜索学期' }).fill('2026F');
    await dialog.getByRole('button', { name: '查询学期' }).click();
    await termSelect.selectOption(term);
    await dialog.getByRole('searchbox', { name: '搜索课程' }).fill('00023');
    await dialog.getByRole('button', { name: '查询课程' }).click();
    await expect(courseSelect.getByRole('option', { name: '计算机基础 · 00023' })).toBeAttached();
    await courseSelect.selectOption(course);
    const filteredDownload = page.waitForEvent('download');
    await downloadButton.click();
    assert.deepEqual(await readFile(await (await filteredDownload).path()), matching);
    record(
      'desktop and narrow Chromium class export dialog supports all, searchable term/course, empty state and matching CSV downloads',
    );

    await page.getByRole('checkbox', { name: '选择成绩册一班', exact: true }).uncheck();
    await page.getByRole('checkbox', { name: '选择成绩册二班', exact: true }).uncheck();
    const rosterButton = page.getByRole('button', { name: '导出在籍正常学生名单', exact: true });
    const reviewButton = page.getByRole('button', { name: '导出成绩不及格/为空学生', exact: true });
    await expect(rosterButton).toBeDisabled();
    await expect(reviewButton).toBeDisabled();
    await page.getByRole('checkbox', { name: '选择专项名单班', exact: true }).check();
    await rosterButton.click();
    const rosterDialog = page.getByRole('dialog', { name: '导出在籍正常学生名单', exact: true });
    const rosterDownload = page.waitForEvent('download');
    await rosterDialog.getByRole('button', { name: '下载 CSV' }).click();
    const rosterFile = await rosterDownload;
    assert.equal(rosterFile.suggestedFilename(), '在籍学生名单.csv');
    assert.deepEqual(await readFile(await rosterFile.path()), roster.bytes);
    await reviewButton.click();
    const reviewDialog = page.getByRole('dialog', { name: '导出成绩不及格/为空学生', exact: true });
    await reviewDialog.getByRole('combobox', { name: '学期', exact: true }).selectOption(term);
    await reviewDialog.getByRole('combobox', { name: '课程', exact: true }).selectOption(course);
    const scoreInput = reviewDialog.getByRole('spinbutton', { name: '及格线（百分制）' });
    await expect(scoreInput).toHaveValue('60');
    await scoreInput.fill('60.01');
    assert(await reviewDialog.evaluate((node) => node.scrollWidth <= node.clientWidth));
    const reviewDownload = page.waitForEvent('download');
    await reviewDialog.getByRole('button', { name: '下载 CSV' }).click();
    const reviewFile = await reviewDownload;
    assert.equal(reviewFile.suggestedFilename(), '未达标成绩名单.csv');
    assert.deepEqual(await readFile(await reviewFile.path()), raised.bytes);
    record('administrative roster and filtered review buttons download matching CSV in Chromium');

    await page.getByRole('checkbox', { name: '选择专项名单班', exact: true }).uncheck();
    const firstClass = page.getByRole('row').filter({ hasText: 'GRADE01' });
    const secondClass = page.getByRole('row').filter({ hasText: 'GRADE02' });
    await expect(firstClass).toContainText('导入班主任甲');
    await firstClass.getByRole('checkbox').check();
    await page.getByRole('button', { name: '移除班主任', exact: true }).click();
    await page.getByRole('button', { name: '确认移除', exact: true }).click();
    await expect(firstClass).toContainText('未安排');
    await secondClass.getByRole('button', { name: '安排班主任' }).click();
    const heads = page.getByRole('dialog', { name: '当前班主任' });
    await heads.getByRole('checkbox', { name: '选择导入班主任乙' }).check();
    await heads.getByRole('button', { name: '移除班主任' }).click();
    await expect(heads.getByText('尚未安排班主任。')).toBeVisible();
    await heads.getByRole('button', { name: '确定', exact: true }).click();
    await page.reload();
    await page.getByRole('button', { name: '查询', exact: true }).click();
    await expect(firstClass).toContainText('未安排');
    await expect(secondClass).toContainText('未安排');
    const archived = await admin.query(
      'SELECT fields FROM zhiban_imports.class_archives WHERE tenant_id=$1 AND class_id=ANY($2::uuid[])',
      [tenant, [main, second]],
    );
    assert.deepEqual(
      archived.rows.map((row) => row.fields.headTeacher).sort(),
      ['导入班主任乙', '导入班主任甲'].sort(),
    );
    record(
      'imported head teachers can be cleared in class list and detail; original import stays recorded and refresh shows no appointment',
    );
  } finally {
    await context.close();
  }

  const excessStudents = Array.from({ length: 500 }, () => ({
    user: v7(),
    membership: v7(),
    id: v7(),
  }));
  await query(
    `INSERT INTO zhiban_identity.users(user_id,status,created_at,updated_at)
    SELECT r.user_id,'ACTIVE',0,0 FROM unnest($1::uuid[]) r(user_id)`,
    [excessStudents.map((row) => row.user)],
  );
  await query(
    `INSERT INTO zhiban_identity.memberships(membership_id,tenant_id,user_id,status,created_at,updated_at)
    SELECT r.membership_id,$1,r.user_id,'ACTIVE',0,0 FROM unnest($2::uuid[],$3::uuid[]) r(membership_id,user_id)`,
    [tenant, excessStudents.map((row) => row.membership), excessStudents.map((row) => row.user)],
  );
  await query(
    `INSERT INTO zhiban_academic.class_members(tenant_id,id,class_id,membership_id,active)
    SELECT $1,r.id,$2,r.membership_id,true FROM unnest($3::uuid[],$4::uuid[]) r(id,membership_id)`,
    [
      tenant,
      main,
      excessStudents.map((row) => row.id),
      excessStudents.map((row) => row.membership),
    ],
  );
  assert.equal((await http(url(main), manager)).status, 413);
  assert.deepEqual((await filtered({ term, course }, [main])).bytes, matching);
  record('student export limit applies after term and course filtering');
}

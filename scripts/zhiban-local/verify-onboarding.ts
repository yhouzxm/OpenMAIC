/** Real PG16/Identity/control journey; negative metadata and audit faults are owned-fixture only. */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile, writeFile, chmod, rename } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { v7 } from 'uuid';
import { expect } from '@playwright/test';
import type { Pool } from 'pg';
import type { prepareTrial } from './prepare-trial';
import type { MemberControlConfig, Authority } from './member-authority';
import { issueLocalAdmission } from './member-authority';
import { approveLocalAccount, loadAccountEnvelope, revokeLocalAccount } from './account-authority';
import { applyLocalAccountBatch, reviewLocalAccountBatch } from './account-batch';
import { loadOnboarding } from './onboarding';
import { OrdinaryCredentials } from '../../lib/zhiban/infrastructure/onboarding/credentials';
import { Argon2PasswordHasher } from '../../lib/zhiban/infrastructure/identity/credentials/argon2-password-hasher';
import { LocalCompromisedPasswordScreening } from '../../lib/zhiban/infrastructure/identity/credentials/password-screening';
import { userId } from '../../lib/zhiban/domain/identity';
import { createIdentityComposition } from '../../lib/zhiban/infrastructure/identity/composition/root';
import { localAuthorityStore } from './member-authority';
type Input = Parameters<typeof prepareTrial>[0] & {
  trial: Awaited<ReturnType<typeof prepareTrial>>;
  businessPool: Pool;
  authPool: Pool;
  tenantPool: Pool;
  control: Pool;
  authority: Authority;
  ordinaryCredentials: OrdinaryCredentials;
};
// Fixture response projection only; authorization and secrets never derive from this cast.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type View = Record<string, any>;
export async function verifyOnboarding(input: Input) {
  const {
    admin,
    businessPool,
    authPool,
    tenantPool,
    control,
    authority,
    ordinaryCredentials,
    browser,
    http,
    actors: [teacher, student, outsider, foreign, manager],
    tenant: t,
    origin,
    record,
    trial,
  } = input;
  const base = `/api/zhiban/onboarding/${t}/requests`,
    setup = '/api/zhiban/onboarding/claim';
  const cfg = JSON.parse(
      await readFile(join(authority.root, 'member-control.json'), 'utf8'),
    ) as MemberControlConfig,
    pools = { auth: authPool, tenant: tenantPool, control, business: businessPool };
  const cast = (v: unknown) => v as View;
  const ok = async (
    path: string,
    actor: typeof manager | undefined,
    body?: unknown,
    extra: Record<string, string> = {},
  ) => {
    const r = await http(path, actor, body, body ? 'POST' : 'GET', extra);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r as typeof r & { cookie?: string };
  };
  const request = async (name: string) =>
    cast(
      (
        await ok(base, manager, {
          type: 'REQUEST_ACCOUNT',
          name,
          subjectReference: 'LOCAL-SYNTHETIC-' + name,
          requestedRole: 'STUDENT',
        })
      ).json,
    );
  const point = async (id: string) =>
    (await admin.query('SELECT *,revision::text FROM zhiban_onboarding.requests WHERE id=$1', [id]))
      .rows[0];
  const approve = (id: string, reissue = false) => approveLocalAccount(cfg, pools, id, reissue);
  const delivery = async (file: string) =>
    JSON.parse(await readFile(file, 'utf8')) as { ticket: string };
  const inspect = async (ticket: string) => {
    const r = await ok(setup, undefined, { type: 'INSPECT', ticket });
    assert.ok(r.cookie);
    return { data: cast(r.json), cookie: r.cookie };
  };
  const set = (
    ticket: string,
    p: { data: View; cookie: string },
    password: string,
    extra: Record<string, string> = {},
  ) =>
    http(
      setup,
      undefined,
      {
        type: 'SET_PASSWORD',
        ticket,
        revision: p.data.revision,
        proof: p.data.proof,
        password,
        confirmPassword: password,
      },
      'POST',
      { cookie: p.cookie, ...extra },
    );
  const secret = () => randomBytes(24).toString('base64url');
  const slotCount = async (uid: string) =>
    Number(
      (
        await admin.query(
          'SELECT count(*) AS n FROM zhiban_identity.credential_slots WHERE user_id=$1',
          [uid],
        )
      ).rows[0].n,
    );
  const signins = async (uid: string, password: string) => {
    const r = await ok('/api/zhiban/identity/login', undefined, { userId: uid, password });
    assert.ok(r.cookie);
    const a = {
      uid: userId(uid),
      password,
      member: '',
      grant: '',
      tenant: t,
      cookie: r.cookie,
      csrf: '',
    };
    const csrf = await ok('/api/zhiban/identity/csrf', a);
    a.csrf = cast(csrf.json).csrfToken;
    return a;
  };
  async function activateStudent(who: Awaited<ReturnType<typeof signins>>) {
    const originalComposition = await createIdentityComposition(
      { auth: pools.auth, tenant: pools.tenant, control: pools.control },
      {
        ...cfg.composition,
        admission: {
          ...cfg.composition.admission,
          hmacKey: Buffer.from(cfg.composition.admission.hmacKey, 'hex'),
        },
        membership: {
          policy: cfg.composition.membership.policy,
          operator: localAuthorityStore(cfg.authority),
        },
      },
    );
    const admission = await issueLocalAdmission(
        authority,
        originalComposition,
        control,
        cfg.operator,
        t,
        who.uid,
        'INVITE',
        null,
      ),
      identity = `/api/zhiban/identity/tenants/${t}`;
    const managerPoint = cast(
      (
        await ok(
          `${identity}/memberships/${manager.member}?actorMembershipId=${manager.member}`,
          manager,
        )
      ).json,
    );
    const env = (p: View) => ({
      actorMembershipId: manager.member,
      expectedActorRevision: p.actorRevision,
      expectedActorAuthorizationVersion: p.actorAuthorizationVersion,
      expectedTenantRevision: p.tenantRevision,
    });
    const invitation = cast(
      (
        await ok(
          identity + '/invitations',
          manager,
          { ...env(managerPoint), admissionId: admission, password: manager.password },
          { 'idempotency-key': v7() },
        )
      ).json,
    );
    who.member = invitation.effects[0].membershipId;
    const consentContext = cast(
      (await ok(identity + '/consent-context?admissionId=' + admission, who)).json,
    );
    await ok(
      identity + '/consents',
      who,
      {
        admissionId: admission,
        expectedMemberRevision: consentContext.expectedMemberRevision,
        expectedAuthorizationVersion: consentContext.expectedAuthorizationVersion,
      },
      { 'idempotency-key': v7() },
    );
    const pending = cast(
      (
        await ok(
          `${identity}/memberships/${who.member}?actorMembershipId=${manager.member}&consentPurpose=ACTIVATE`,
          manager,
        )
      ).json,
    );
    assert.equal(pending.status, 'PENDING');
    await ok(
      `${identity}/memberships/${who.member}/activate`,
      manager,
      {
        ...env(pending),
        expectedRevision: pending.revision,
        expectedAuthorizationVersion: pending.authorizationVersion,
        admissionId: admission,
        consentId: pending.consent.consentId,
        grants: [{ roleCode: 'STUDENT', scope: { type: 'SELF', scopeId: null }, validUntil: null }],
        password: manager.password,
      },
      { 'idempotency-key': v7() },
    );
  }
  const bc = await browser.newContext();
  const errors: string[] = [];
  try {
    if (process.argv.includes('--onboarding-batch-only')) {
      const space = cast((await ok('/api/zhiban/identity/spaces', manager)).json).spaces.find(
        (row: { tenantId: string }) => row.tenantId === t,
      );
      assert.ok(space?.displayName);
      if (process.argv.includes('--account-opening-focus')) {
        const opening = '/api/zhiban/account-opening/' + t;
        const platform = await signins(cfg.operator.uid, cfg.operator.password);
        const platformStatus = cast((await ok(opening, platform)).json);
        const managerStatus = cast((await ok(opening, manager)).json);
        assert.equal(platformStatus.mode, 'DIRECT');
        assert.equal(managerStatus.mode, 'REQUEST');
        assert.equal((await http(opening, teacher)).status, 403);
        assert.equal(
          (await http('/api/zhiban/account-opening/' + foreign.tenant, manager)).status,
          403,
        );
        const roster = (loginName: string) => ({
          organization: space.displayName,
          name: loginName,
          loginName,
          role: '学生',
          status: '正常',
        });
        const submission = (access: View, names: string[]) => ({
          type: 'SUBMIT',
          mode: access.mode,
          revision: access.revision,
          rows: names.map(roster),
        });
        const otherOpening = '/api/zhiban/account-opening/' + foreign.tenant;
        assert.equal(
          (await http(otherOpening, manager, submission(managerStatus, ['opening-foreign'])))
            .status,
          403,
        );
        assert.equal(
          (
            await http(base, manager, {
              type: 'COMMIT_IMPORT',
              rows: [roster('opening-legacy-bypass')],
            })
          ).status,
          409,
        );
        const queued = cast(
          (await ok(opening, manager, submission(managerStatus, ['opening-pending']))).json,
        ).rows[0];
        assert.equal(queued.state, 'PENDING');
        assert.equal((await http(opening, manager, { type: 'PENDING', after: null })).status, 403);
        const pending = cast((await ok(opening, platform, { type: 'PENDING', after: null })).json)
          .rows[0];
        assert.equal(pending.id, queued.id);
        const approval = { type: 'APPROVE', requestId: queued.id, revision: pending.revision };
        assert.equal((await http(opening, manager, approval)).status, 403);
        const opened = cast((await ok(opening, platform, approval)).json);
        assert.equal(opened.state, 'READY');
        const proof = await inspect(opened.ticket);
        const accountSecret = secret();
        assert.equal((await set(opened.ticket, proof, accountSecret)).status, 200);
        await signins(opened.userId, accountSecret);
        const setPermission = (
          enabled: boolean,
          revision: string | null,
          roleGrant: string,
          memberId = manager.member,
        ) => ({
          type: 'SET_PERMISSION',
          memberId,
          enabled,
          revision,
          expectedRoleGrantId: roleGrant,
        });
        const target = cast(
          (
            await ok(opening, platform, {
              type: 'PERMISSION',
              memberId: manager.member,
            })
          ).json,
        );
        const permissionWrite = setPermission(true, null, target.roleGrantId);
        assert.equal((await http(opening, undefined, permissionWrite)).status, 401);
        assert.equal((await http(opening, manager, permissionWrite)).status, 403);
        assert.equal(
          (
            await http(opening, platform, permissionWrite, 'POST', {
              'x-zhiban-csrf': 'invalid',
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await http(
              opening,
              platform,
              setPermission(true, null, target.roleGrantId, foreign.member),
            )
          ).status,
          404,
        );
        const loginInBrowser = async (actor: typeof manager) => {
          const [name, value] = actor.cookie!.split('=');
          await bc.clearCookies();
          await bc.addCookies([
            { name, value, url: origin, httpOnly: true, secure: true, sameSite: 'Strict' },
          ]);
        };
        await loginInBrowser(platform);
        const page = await bc.newPage();
        await page.goto(origin + '/zhiban/platform');
        await page.getByLabel('开户机构').selectOption(t);
        await expect(page.getByRole('heading', { name: '待审批开户申请' })).toBeVisible();
        const listMembers = (query: string) => ({ type: 'PLATFORM_MEMBERS', query, after: null });
        assert.equal((await http(opening, manager, listMembers(''))).status, 403);
        assert.deepEqual(
          cast((await ok(opening, platform, listMembers(foreign.member))).json).rows,
          [],
        );
        const issuedRow = cast((await ok(opening, platform, listMembers('opening-pending'))).json)
          .rows[0];
        assert.equal(issuedRow.userId, opened.userId);
        assert.equal(issuedRow.memberId, null);
        assert.equal(issuedRow.eligible, false);
        await page.getByRole('link', { name: '用户管理', exact: true }).click();
        await page.getByLabel('机构', { exact: true }).selectOption(t);
        await page.getByLabel('用户', { exact: true }).fill(manager.uid);
        await page.getByRole('button', { name: '搜索', exact: true }).click();
        const managerRow = page.getByRole('row').filter({ hasText: manager.uid });
        await managerRow.getByRole('button', { name: /设置权限/ }).click();
        const permissionCard = page.getByRole('dialog', { name: '设置权限' });
        await permissionCard.getByLabel('开户权限').selectOption('on');
        await expect(permissionCard.locator('input[type=password]')).toHaveCount(0);
        await permissionCard.getByRole('button', { name: '保存权限' }).click();
        await expect(managerRow.getByText('可直接开户', { exact: true })).toBeVisible();

        await page.setViewportSize({ width: 390, height: 844 });
        const menu = page.getByRole('button', { name: '打开或关闭导航菜单' });
        await menu.click();
        await page.getByRole('link', { name: '用户管理', exact: true }).click();
        await expect(menu).toHaveAttribute('aria-expanded', 'false');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.setViewportSize({ width: 1280, height: 800 });
        const delegation = cast(
          (await ok(opening, platform, { type: 'PERMISSION', memberId: manager.member })).json,
        );
        assert.equal(
          (
            await http(opening, platform, {
              ...setPermission(false, delegation.revision, v7()),
            })
          ).status,
          409,
        );

        const direct = cast((await ok(opening, manager)).json);
        assert.equal(direct.mode, 'DIRECT');
        const bulk = submission(direct, ['opening-bulk-a', 'opening-bulk-b']);
        const concurrentSession = await signins(manager.uid, manager.password);
        const [first, repeat] = await Promise.all([
          ok(opening, manager, bulk),
          ok(opening, concurrentSession, bulk),
        ]);
        const firstOpening = cast(first.json);
        const repeatOpening = cast(repeat.json);
        assert.deepEqual(repeatOpening.rows, firstOpening.rows);
        assert.equal(firstOpening.rows.length, 2);
        assert(firstOpening.rows.every((row: View) => row.state === 'READY' && row.ticket));
        assert.equal(
          (await http(opening, manager, submission(direct, ['opening-dupe', 'OPENING-DUPE'])))
            .status,
          409,
        );
        const usersOnly = process.argv.includes('--platform-users-focus');
        if (!usersOnly) {
          await loginInBrowser(manager);
          await page.goto(origin + '/zhiban/admin/import?tenant=' + t + '&kind=users');
          const xlsx = createRequire(import.meta.url)(
            resolve('app/zhiban/local/imports-sheetjs.js'),
          );
          const book = xlsx.utils.book_new();
          xlsx.utils.book_append_sheet(
            book,
            xlsx.utils.aoa_to_sheet([
              [
                '所属机构',
                '姓名',
                '登录名',
                '手机号',
                '邮箱',
                '证件类型',
                '证件号码',
                '身份',
                '状态',
              ],
              [
                space.displayName,
                '批量浏览器验证',
                'opening-browser',
                '',
                '',
                '',
                '',
                '学生',
                '正常',
              ],
            ]),
            '用户数据',
          );
          const file = {
            name: '开户验证.xlsx',
            mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            buffer: Buffer.from(xlsx.write(book, { type: 'buffer', bookType: 'xlsx' })),
          };
          for (let attempt = 0; attempt < 2; attempt++) {
            await page.locator('input[type=file]').setInputFiles(file);
            await page.getByRole('button', { name: '预览并保存批次' }).click();
            await expect(page.getByLabel('本人当前密码')).toHaveCount(0);
            await page.getByRole('button', { name: '确认批量开户' }).click();
            await expect(page.getByRole('link', { name: '下载本人设密凭证' })).toHaveCount(1);
            if (!attempt) await page.getByRole('button', { name: '更换文件' }).click();
          }
        }
        const platformOpened = cast(
          (await ok(opening, platform, submission(platformStatus, ['opening-platform']))).json,
        );
        assert.equal(platformOpened.rows[0].state, 'READY');
        const issued = platformOpened.rows[0];
        const grantHistory = cast(
          (await ok(opening, platform, { type: 'MINE', after: null })).json,
        );
        const issuedRevision = grantHistory.rows.find((row: View) => row.id === issued.id).revision;
        const renewed = cast(
          (
            await ok(opening, platform, {
              type: 'REISSUE',
              requestId: issued.id,
              revision: issuedRevision,
            })
          ).json,
        );
        assert.equal(renewed.userId, issued.userId);
        assert.notEqual(renewed.ticket, issued.ticket);
        assert.equal(
          (await http(setup, undefined, { type: 'INSPECT', ticket: issued.ticket })).status,
          403,
        );
        await inspect(renewed.ticket);
        await loginInBrowser(platform);
        await page.goto(origin + '/zhiban/platform');
        await page.getByRole('link', { name: '用户管理', exact: true }).click();
        await page.getByLabel('机构', { exact: true }).selectOption(t);
        await page.getByLabel('用户', { exact: true }).fill(manager.uid);
        await page.getByRole('button', { name: '搜索', exact: true }).click();
        await managerRow.getByRole('button', { name: /设置权限/ }).click();
        await permissionCard.getByLabel('开户权限').selectOption('off');
        await expect(permissionCard.locator('input[type=password]')).toHaveCount(0);
        await permissionCard.getByRole('button', { name: '保存权限' }).click();
        await expect(managerRow.getByText('需审批', { exact: true })).toBeVisible();
        assert.equal(
          (
            await http(
              opening,
              platform,
              setPermission(true, delegation.revision, delegation.roleGrantId),
            )
          ).status,
          409,
        );
        assert.equal(
          (await http(opening, manager, submission(direct, ['opening-after-revoke']))).status,
          409,
        );
        const revoked = cast((await ok(opening, manager)).json);
        assert.equal(revoked.mode, 'REQUEST');
        assert.equal(
          cast((await ok(opening, manager, submission(revoked, ['opening-after-revoke']))).json)
            .rows[0].state,
          'PENDING',
        );
        if (usersOnly) {
          const audit = await admin.query(
            "SELECT action FROM zhiban_account_opening.events WHERE tenant_id=$1 AND target_id=$2 AND action IN ('GRANT','REVOKE') ORDER BY id",
            [t, manager.member],
          );
          assert.deepEqual(
            audit.rows.map(({ action }) => action),
            ['GRANT', 'REVOKE'],
          );
          record(
            'Platform user directory: real browser search, grant and revoke; mobile navigation, cross-tenant and non-platform refusal, stale permission and submission rejection, and grant/revoke audit',
          );
          return;
        }
        await ok(opening, manager, submission(revoked, ['opening-batch-approval']));
        await loginInBrowser(platform);
        await page.goto(origin + '/zhiban/platform');
        await page.getByLabel('开户机构').selectOption(t);
        await page.getByLabel(/opening-after-revoke/).check();
        await page.getByLabel(/opening-batch-approval/).check();
        const approvalSection = page.getByRole('button', { name: '批准选中申请' }).locator('..');
        await expect(approvalSection.getByLabel('本人当前密码')).toHaveCount(0);
        await approvalSection.getByRole('button', { name: '批准选中申请' }).click();
        await expect(page.getByRole('link', { name: '下载本人设密凭证' })).toHaveCount(2);
        await expect(page.getByText('当前没有申请。', { exact: true })).toBeVisible();
        const evidence = await admin.query(
          'SELECT action,count(*)::int AS count FROM zhiban_account_opening.events WHERE tenant_id=$1 GROUP BY action',
          [t],
        );
        const counts = Object.fromEntries(evidence.rows.map((row) => [row.action, row.count]));
        assert.deepEqual(counts, {
          GRANT: 1,
          REVOKE: 1,
          REQUEST: 3,
          APPROVE: 3,
          CLAIM: 1,
          DIRECT: 4,
          REISSUE: 1,
        });
        record(
          'Platform user directory: real browser search, grant and revoke; cross-tenant and non-platform refusal, stale authorization/submission rejection, batch approval, concurrent import replay and account delivery',
        );
        return;
      }
      const xlsx = createRequire(import.meta.url)(resolve('app/zhiban/local/imports-sheetjs.js'));
      const stem = '11010119901207001';
      const idNumber =
        stem +
        '10X98765432'[
          [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2].reduce(
            (sum, weight, index) => sum + weight * Number(stem[index]),
            0,
          ) % 11
        ];
      const idLogin = 'batch-local-id';
      const excelRows = [
        ['所属机构', '姓名', '登录名', '手机号', '邮箱', '证件类型', '证件号码', '身份', '状态'],
        [space.displayName, idLogin, idLogin, '', '', '居民身份证', idNumber, '学生', '正常'],
        [
          space.displayName,
          'batch-local-d',
          'batch-local-d',
          '',
          '',
          '居民身份证',
          idNumber.slice(0, -1) + (idNumber.endsWith('0') ? '1' : '0'),
          '学生',
          '正常',
        ],
      ];
      const workbook = (rows: string[][], bookType: 'xlsx' | 'biff8' = 'xlsx'): Buffer => {
        const book = xlsx.utils.book_new();
        xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet(rows), '用户数据');
        return Buffer.from(xlsx.write(book, { type: 'buffer', bookType }));
      };
      const requests = cast(
        (
          await ok(base, manager, {
            type: 'COMMIT_IMPORT',
            rows: ['batch-local-a', 'batch-local-b', 'batch-local-c', 'batch-local-d', idLogin].map(
              (loginName) => ({
                organization: space.displayName,
                name: loginName,
                loginName,
                role: '学生',
                status: '正常',
              }),
            ),
          })
        ).json,
      );
      const ids = requests.rows.map((row: { requestId: string }) => row.requestId);
      const selection = {
        kind: 'ZHIBAN_ACCOUNT_IMPORT_SELECTION_V1',
        tenantId: t,
        requestIds: ids.slice(0, 4),
      };
      await bc.addCookies([
        {
          name: manager.cookie!.split('=')[0],
          value: manager.cookie!.split('=').slice(1).join('='),
          url: origin,
          httpOnly: true,
          secure: true,
          sameSite: 'Strict',
        },
      ]);
      const page = await bc.newPage();
      await page.goto(origin + '/zhiban/admin/onboarding?tenant=' + t);
      const selections = page.getByRole('checkbox', { name: '纳入平台核验清单' });
      await expect(selections).toHaveCount(5);
      await selections.first().check();
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: '下载本页所选平台核验清单' }).click();
      const exported = JSON.parse(await readFile((await (await download).path())!, 'utf8'));
      assert.deepEqual(exported, {
        ...selection,
        requestIds: [await selections.first().inputValue()],
      });
      await assert.rejects(() =>
        reviewLocalAccountBatch(cfg, pools, { ...selection, tenantId: v7() }),
      );
      const review = await reviewLocalAccountBatch(cfg, pools, selection);
      assert.equal(review.rows.length, 4);
      assert(review.rows.every((row) => !row.approved && row.state === 'REQUESTED'));
      await assert.rejects(() => applyLocalAccountBatch(cfg, pools, review));
      const approved = {
        ...review,
        rows: review.rows.map((row, i) => ({ ...row, approved: i !== 2 })),
      };
      const tampered = {
        ...approved,
        rows: [{ ...approved.rows[0], name: '变更姓名' }, ...approved.rows.slice(1)],
      };
      await ok(base, manager, { type: 'WITHDRAW_REQUEST', id: ids[1], revision: '1' });
      assert.deepEqual(
        (await applyLocalAccountBatch(cfg, pools, tampered)).rows.map((row) => row.status),
        ['REVIEW_REQUIRED', 'WITHDRAWN', 'NOT_APPROVED', 'READY'],
      );
      const lock = await control.connect();
      try {
        await lock.query('SELECT pg_advisory_lock(hashtextextended($1,0))', [
          'onboarding-platform:' + ids[0],
        ]);
        assert.equal(
          (await applyLocalAccountBatch(cfg, pools, approved)).rows[0].status,
          'CHECK_AND_RESUME',
        );
        assert.equal((await point(ids[0])).state, 'REQUESTED');
      } finally {
        lock.release(true);
      }
      const first = await applyLocalAccountBatch(cfg, pools, approved);
      assert.deepEqual(
        first.rows.map((row) => row.status),
        ['READY', 'WITHDRAWN', 'NOT_APPROVED', 'READY'],
      );
      const [item, , , other] = first.rows;
      assert('claimId' in item && 'claimId' in other);
      assert(item.claimId && item.deliveryFile && item.userId);
      assert.notEqual(item.claimId, other.claimId);
      const file = await delivery(item.deliveryFile);
      assert.equal(JSON.stringify(first).includes(file.ticket), false);
      await rename(item.deliveryFile, item.deliveryFile + '.held');
      try {
        const missing = await applyLocalAccountBatch(cfg, pools, approved);
        assert.equal(missing.rows[0].status, 'CHECK_AND_RESUME');
        assert.equal((await point(ids[0])).claim_id, item.claimId);
      } finally {
        await rename(item.deliveryFile + '.held', item.deliveryFile);
      }
      const repeat = await applyLocalAccountBatch(cfg, pools, approved);
      assert.deepEqual(repeat.rows[0], item);
      await rename(item.deliveryFile, item.deliveryFile + '.held');
      try {
        await writeFile(
          item.deliveryFile,
          JSON.stringify({
            ...file,
            ticket: item.claimId + '.' + randomBytes(32).toString('base64url'),
          }),
          { mode: 0o400, flag: 'wx' },
        );
        const corrupt = await applyLocalAccountBatch(cfg, pools, approved);
        assert.equal(corrupt.rows[0].status, 'CHECK_AND_RESUME');
        assert.equal((await point(ids[0])).claim_id, item.claimId);
      } finally {
        await rename(item.deliveryFile + '.held', item.deliveryFile);
      }
      assert.equal((await point(ids[2])).state, 'REQUESTED');
      assert.equal(await slotCount(item.userId), 0);
      const inspected = await inspect(file.ticket);
      const password = secret();
      assert.equal((await set(file.ticket, inspected, password)).status, 200);
      assert.equal(await slotCount(item.userId), 1);
      await signins(item.userId, password);
      assert.equal(
        (await applyLocalAccountBatch(cfg, pools, approved)).rows[0].status,
        'ALREADY_CLAIMED',
      );
      const birthSelection = { ...selection, requestIds: [ids[4], ids[3]] };
      assert.deepEqual(
        (
          await reviewLocalAccountBatch(cfg, pools, birthSelection, workbook(excelRows, 'biff8'))
        ).rows.map((row) => row.initialPassword),
        ['ID_BIRTH_DATE', 'SETUP_TICKET'],
      );
      const bytes = workbook(excelRows);
      const birthReview = await reviewLocalAccountBatch(cfg, pools, birthSelection, bytes);
      birthReview.rows[0].approved = true;
      assert(!JSON.stringify(birthReview).includes(idNumber));
      assert(!JSON.stringify(birthReview).includes('19901207'));
      const changed = excelRows.map((row) => [...row]);
      changed[1][6] = '';
      await assert.rejects(() =>
        applyLocalAccountBatch(cfg, pools, birthReview, workbook(changed)),
      );
      const initial = (await applyLocalAccountBatch(cfg, pools, birthReview, bytes)).rows[0];
      assert.equal(initial.status, 'INITIAL_PASSWORD_SET');
      assert(initial.userId && !('deliveryFile' in initial && initial.deliveryFile));
      assert.equal(
        (await applyLocalAccountBatch(cfg, pools, birthReview, bytes)).rows[0].status,
        'ALREADY_CLAIMED',
      );
      const enrolled = await signins(initial.userId, 'Ouchn@19901207');
      await activateStudent(enrolled);
      const imports = `/api/zhiban/imports/${t}`;
      const batch = cast(
        (
          await ok(imports, manager, {
            type: 'PREVIEW',
            kind: 'CLASSES',
            csv: 'code,name,center,year,season\nCHAIN_CLASS,接续验证班,0009,2026,春季',
          })
        ).json,
      );
      await ok(imports + '/' + batch.id, manager, { type: 'COMMIT' });
      const mapped = cast(
        (
          await ok(imports, manager, {
            type: 'LOOKUP_REGISTRATION_CLASSES',
            groups: [{ center: '0009', admission: '2026春季', className: '接续验证班' }],
          })
        ).json,
      );
      assert.equal(mapped.rows[0].classCode, 'CHAIN_CLASS');
      const directory = cast(
        (
          await ok(imports, manager, {
            type: 'PREVIEW',
            kind: 'DIRECTORY',
            csv: `membershipId,formalName,studentNo,employeeNo\n${enrolled.member},${idLogin},00090001,`,
          })
        ).json,
      );
      await ok(imports + '/' + directory.id, manager, { type: 'COMMIT' });
      const rows = [
        {
          term: '2026春季',
          admission: '2026春季',
          center: '0009',
          className: '接续验证班',
          classCode: mapped.rows[0].classCode,
          mappingRevision: mapped.rows[0].revision,
          studentNo: '00090001',
          studentName: idLogin,
          courseCode: 'CHAIN_COURSE',
          courseName: '接续验证课程',
          status: '成功',
          confirmed: '已确认',
        },
      ];
      const terms = [{ name: '2026春季', startsOn: '2026-03-01', endsOn: '2026-07-01' }];
      const preview = cast(
        (await ok(imports, manager, { type: 'PREVIEW_REGISTRATIONS', rows, terms, plan: null }))
          .json,
      );
      assert.equal(preview.rows[0].state, 'READY');
      assert.equal(preview.rows[0].addClassMember, true);
      const result = cast(
        (
          await ok(imports, manager, {
            type: 'COMMIT_REGISTRATIONS',
            rows,
            terms,
            plan: preview.plan,
          })
        ).json,
      );
      assert.equal(result.rows[0].state, 'IMPORTED');
      assert.equal(
        result.rows[0].createdCourse &&
          result.rows[0].createdTerm &&
          result.rows[0].createdOffering &&
          result.rows[0].addClassMember,
        true,
      );
      const repeated = cast(
        (await ok(imports, manager, { type: 'PREVIEW_REGISTRATIONS', rows, terms, plan: null }))
          .json,
      );
      assert.equal(repeated.rows[0].state, 'SKIP');
      assert.equal((await http(`/api/zhiban/profile/${t}/me`, enrolled)).status, 200);
      assert.equal(
        (
          await http(
            `/api/zhiban/learning/${t}/offerings/${result.rows[0].bindings[3]}/activities`,
            enrolled,
          )
        ).status,
        200,
      );
      record(
        'PASS user import, account activation, class mapping and registration created term, course, offering, class membership and enrollment',
      );
      const fresh = secret();
      const initialBrowser = await browser.newContext();
      try {
        const home = await initialBrowser.newPage();
        await home.goto(origin + '/zhiban');
        await home.getByLabel('账号', { exact: true }).fill(initial.userId);
        await home.getByLabel('密码', { exact: true }).fill('Ouchn@19901207');
        await home.getByRole('button', { name: '登录', exact: true }).click();
        await expect(home.getByText('你正在使用初始密码，建议尽快修改。')).toBeVisible();
        await home.getByRole('button', { name: '稍后', exact: true }).click();
        await expect(home.getByText('我的空间', { exact: true })).toBeVisible();
        await expect(home.getByText('你正在使用初始密码，建议尽快修改。')).toHaveCount(0);
        await home.getByRole('button', { name: '退出', exact: true }).click();
        await home.getByLabel('账号', { exact: true }).fill(initial.userId);
        await home.getByLabel('密码', { exact: true }).fill('Ouchn@19901207');
        await home.getByRole('button', { name: '登录', exact: true }).click();
        await home.getByRole('button', { name: '现在修改' }).click();
        const dialog = home.getByRole('dialog');
        await dialog.getByLabel('当前密码', { exact: true }).fill('Ouchn@19901207');
        await dialog.getByLabel('新密码（至少 8 个字符）', { exact: true }).fill(fresh);
        await dialog.getByLabel('确认新密码', { exact: true }).fill(fresh);
        await dialog.getByRole('button', { name: '修改并重新登录' }).click();
        await expect(home.getByRole('button', { name: '登录', exact: true })).toBeVisible();
      } finally {
        await initialBrowser.close();
      }
      assert.equal(
        (
          await http('/api/zhiban/identity/login', undefined, {
            userId: initial.userId,
            password: 'Ouchn@19901207',
          })
        ).status,
        401,
      );
      await signins(initial.userId, fresh);
      record(
        'batch Excel account requests: explicit per-row review, tenant/digest checks, lock refusal, protected delivery, replay, first password and login',
      );
      console.log(
        'PASS LOCAL account batch review, selective execution, retry and recipient login',
      );
      return;
    }
    assert.equal((await http(base)).status, 401);
    for (const a of [teacher, student, foreign]) assert.equal((await http(base, a)).status, 403);
    assert.equal(
      (
        await http(base, manager, {
          type: 'REQUEST_ACCOUNT',
          name: '拒绝',
          subjectReference: 'LOCAL',
          requestedRole: 'TENANT_ADMIN',
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await http(base, manager, {
          type: 'REQUEST_ACCOUNT',
          name: '拒绝',
          subjectReference: 'LOCAL',
          requestedRole: 'STUDENT',
          password: 'not-accepted',
        })
      ).status,
      400,
    );
    assert.equal((await http(base, outsider)).status, 200); // Another current same-tenant admin may submit requests, never global approval.
    const cancelled = await request('撤回样例');
    await ok(base, manager, {
      type: 'WITHDRAW_REQUEST',
      id: cancelled.id,
      revision: cancelled.revision,
    });
    await assert.rejects(() => approve(cancelled.id));
    await bc.addCookies([
      {
        name: manager.cookie!.split('=')[0],
        value: manager.cookie!.split('=').slice(1).join('='),
        url: origin,
        httpOnly: true,
        secure: true,
        sameSite: 'Strict',
      },
    ]);
    const page = await bc.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${origin}/zhiban?space=${t}`);
    await page.getByRole('link', { name: '普通账户开通', exact: true }).click();
    await expect(page.getByRole('heading', { name: '普通账户开通', exact: true })).toBeVisible();
    await page.getByLabel('新账户姓名', { exact: true }).fill('开户旅程林同学');
    await page.getByLabel('受控名册引用', { exact: true }).fill('LOCAL-ROSTER-LIN');
    const saving = page.waitForResponse(
      (r) => new URL(r.url()).pathname === base && r.request().method() === 'POST',
    );
    await page.getByRole('button', { name: '提交开户申请', exact: true }).click();
    const sr = await saving;
    assert.equal(sr.status(), 200);
    const req = cast(await sr.json());
    const submitted = sr.request().postDataJSON(),
      command = sr.request().headers()['x-zhiban-command'];
    assert.deepEqual(
      cast((await ok(base, manager, submitted, { 'x-zhiban-command': command })).json),
      req,
    );
    assert.equal(
      (
        await http(base, manager, { ...submitted, name: '不能替换原命令' }, 'POST', {
          'x-zhiban-command': command,
        })
      ).status,
      409,
    );

    await expect(page.locator('#onboarding')).toContainText('等待平台独立核验');
    const beforeUsers = Number(
      (await admin.query('SELECT count(*) AS n FROM zhiban_identity.users')).rows[0].n,
    );
    const issued = await approve(req.id),
      file = await delivery(issued.deliveryFile);
    assert.equal(await slotCount(issued.userId), 0);
    assert.equal(
      Number((await admin.query('SELECT count(*) AS n FROM zhiban_identity.users')).rows[0].n),
      beforeUsers + 1,
    );
    assert.equal(
      Number(
        (
          await admin.query(
            'SELECT count(*) AS n FROM zhiban_identity.memberships WHERE user_id=$1',
            [issued.userId],
          )
        ).rows[0].n,
      ),
      0,
    );
    assert.equal(
      Number(
        (
          await admin.query(
            'SELECT count(*) AS n FROM zhiban_identity.system_admin_grants WHERE user_id=$1',
            [issued.userId],
          )
        ).rows[0].n,
      ),
      0,
    );
    await assert.rejects(() =>
      approveLocalAccount(
        { ...cfg, operator: { ...cfg.operator, password: secret() } },
        pools,
        req.id,
        true,
      ),
    );
    const same = await approve(req.id);
    assert.equal(same.claimId, issued.claimId);
    assert.equal((await delivery(same.deliveryFile)).ticket, file.ticket);
    const source = (await point(req.id)).source_ref,
      sourcePath = join(authority.root, 'account-approvals', source + '.json'),
      original = await readFile(sourcePath);
    try {
      const tampered = JSON.parse(original.toString());
      tampered.manifest.kind = 'FIRST_PLATFORM_ADMIN';
      await chmod(sourcePath, 0o600);
      await writeFile(sourcePath, JSON.stringify(tampered));
      await assert.rejects(() => loadAccountEnvelope(cfg, source));
    } finally {
      await writeFile(sourcePath, original);
      await chmod(sourcePath, 0o400);
    }
    const inspected = await inspect(file.ticket);
    assert.equal(inspected.data.userId, issued.userId);
    assert.equal(inspected.data.state, 'READY');
    const noCookie = await http(setup, undefined, {
      type: 'SET_PASSWORD',
      ticket: file.ticket,
      revision: inspected.data.revision,
      proof: inspected.data.proof,
      password: secret(),
      confirmPassword: 'mismatch',
    });
    assert.equal(noCookie.status, 400);
    assert.equal((await set(file.ticket, inspected, secret(), { cookie: '' })).status, 403);
    assert.equal((await set(file.ticket, inspected, 'local-compromised-vector')).status, 400);
    const pw = secret(),
      race = await Promise.all([set(file.ticket, inspected, pw), set(file.ticket, inspected, pw)]);
    assert.equal(race.filter((r) => r.status === 200).length, 1);
    assert.ok(race.some((r) => [403, 409].includes(r.status)));
    assert.equal(await slotCount(issued.userId), 1);
    assert.equal((await inspect(file.ticket)).data.state, 'CLAIMED');
    assert.ok([403, 409].includes((await set(file.ticket, inspected, secret())).status));
    await assert.rejects(() => approve(req.id, true));
    assert.equal(
      Number(
        (
          await admin.query(
            "SELECT count(*) AS n FROM zhiban_identity.audit_events WHERE event_type='CREDENTIAL_CREATED' AND subject_user_id=$1",
            [issued.userId],
          )
        ).rows[0].n,
      ),
      1,
    );
    const who = await signins(issued.userId, pw);
    assert.equal((await http('/api/zhiban/identity/spaces', who)).status, 200);
    assert.equal(cast((await http('/api/zhiban/identity/spaces', who)).json).spaces.length, 0);
    assert.equal(
      (await http(`/api/zhiban/learning/${t}/offerings/${trial.offeringId}/activities`, who))
        .status,
      403,
    );
    await activateStudent(who);
    assert.equal(cast((await ok('/api/zhiban/identity/spaces', who)).json).spaces.length, 1);
    assert.equal(
      (await http(`/api/zhiban/learning/${t}/offerings/${trial.offeringId}/activities`, who))
        .status,
      403,
    );
    await page.getByRole('button', { name: '刷新申请状态', exact: true }).click();
    await expect(page.locator('#onboarding')).toContainText('密码已设置');
    await page.screenshot({ path: 'docs/v2/evidence/onboarding/directed-admin.png' });
    record(
      'Ordinary account: independent signed USER_CREATE -> recipient first credential -> original login -> no automatic membership/grants/Enrollment -> original invite/consent/admin activation; tenant UI never gets ticket/password',
    );
    const partial = await request('部分交付接续');
    await chmod(join(authority.root, 'account-delivery'), 0o500);
    await assert.rejects(() => approve(partial.id));
    const partialState = await point(partial.id);
    assert.equal(partialState.state, 'APPROVED');
    assert.ok(partialState.planned_user_id);
    assert.equal(await slotCount(partialState.planned_user_id), 0);
    await chmod(join(authority.root, 'account-delivery'), 0o700);
    const resumed = await approve(partial.id);
    assert.equal(resumed.userId, partialState.planned_user_id);
    assert.equal(
      Number(
        (
          await admin.query(
            "SELECT count(*) AS n FROM zhiban_identity.audit_events WHERE subject_user_id=$1 AND event_type='USER_CREATED'",
            [resumed.userId],
          )
        ).rows[0].n,
      ),
      1,
    );
    const rd = await delivery(resumed.deliveryFile),
      rp = await inspect(rd.ticket);
    await admin.query(
      `CREATE FUNCTION public.onboarding_fault() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.subject_user_id='${resumed.userId}'::uuid AND NEW.event_type='CREDENTIAL_CREATED' THEN RAISE EXCEPTION 'LOCAL audit fault';END IF;RETURN NEW;END$$;CREATE TRIGGER onboarding_fault BEFORE INSERT ON zhiban_identity.audit_events FOR EACH ROW EXECUTE FUNCTION public.onboarding_fault()`,
    );
    assert.equal((await set(rd.ticket, rp, secret())).status, 503);
    assert.equal(await slotCount(resumed.userId), 0);
    assert.equal((await point(partial.id)).state, 'READY');
    await admin.query(
      'DROP TRIGGER onboarding_fault ON zhiban_identity.audit_events;DROP FUNCTION public.onboarding_fault()',
    );
    const acknowledged = secret();
    assert.equal((await set(rd.ticket, rp, acknowledged)).status, 200);
    assert.equal((await inspect(rd.ticket)).data.state, 'CLAIMED');
    await signins(resumed.userId, acknowledged);
    record(
      'Ordinary account partial failure: committed User stays without credentials; same signed control receipt and protected file resume once; credential audit failure rolls everything back; explicit CLAIMED read/login confirms discarded ACK',
    );
    const revoked = await request('撤销与重发');
    const rev = await approve(revoked.id),
      oldTicket = await delivery(rev.deliveryFile);
    await revokeLocalAccount(cfg, pools, revoked.id);
    assert.equal(
      (await http(setup, undefined, { type: 'INSPECT', ticket: oldTicket.ticket })).status,
      403,
    );
    const replacement = await approve(revoked.id, true);
    assert.equal(replacement.userId, rev.userId);
    assert.notEqual(replacement.claimId, rev.claimId);
    const newTicket = await delivery(replacement.deliveryFile);
    await inspect(newTicket.ticket);
    assert.equal(
      (await http(setup, undefined, { type: 'INSPECT', ticket: oldTicket.ticket })).status,
      403,
    );
    const realHasher = new Argon2PasswordHasher(
      new LocalCompromisedPasswordScreening(cfg.composition.corpus.values),
    );
    async function gatedSet(ticket: string, mutate: () => Promise<void>) {
      let entered!: () => void, release!: () => void;
      const enteredP = new Promise<void>((r) => (entered = r)),
        gate = new Promise<void>((r) => (release = r));
      const gated = new OrdinaryCredentials(
        authPool,
        {
          hash: async (s) => {
            const v = await realHasher.hash(s);
            entered();
            await gate;
            return v;
          },
          verify: realHasher.verify.bind(realHasher),
          needsRehash: realHasher.needsRehash.bind(realHasher),
          rehashVerified: realHasher.rehashVerified.bind(realHasher),
        },
        true,
      );
      const current = await ordinaryCredentials.inspect(ticket),
        promise = gated.set(ticket, current.revision, secret());
      await enteredP;
      await mutate();
      release();
      await assert.rejects(() => promise);
    }
    await gatedSet(newTicket.ticket, async () => {
      await admin.query('UPDATE zhiban_onboarding.claims SET expires_at=issued_at+1 WHERE id=$1', [
        replacement.claimId,
      ]);
    });
    assert.equal(await slotCount(replacement.userId), 0);
    const disabled = await request('停用屏障');
    const di = await approve(disabled.id),
      dt = await delivery(di.deliveryFile);
    await gatedSet(dt.ticket, async () => {
      await admin.query(
        "UPDATE zhiban_identity.users SET status='DISABLED',repository_revision=repository_revision+1,updated_at=$2,disabled_at=$2,disabled_reason='ADMIN_REQUEST' WHERE user_id=$1",
        [di.userId, Date.now()],
      );
    });
    assert.equal(await slotCount(di.userId), 0);
    assert.equal(
      (
        await http(setup, undefined, {
          type: 'INSPECT',
          ticket: manager.uid + '.' + randomBytes(32).toString('base64url'),
        })
      ).status,
      403,
    );
    const roles = await request('平台撤权屏障');
    const gi = await approve(roles.id),
      gt = await delivery(gi.deliveryFile);
    const elevated = await authPool.connect();
    try {
      await elevated.query('BEGIN');
      await assert.rejects(() => elevated.query('SELECT * FROM zhiban_onboarding.claims'));
    } finally {
      await elevated.query('ROLLBACK');
      elevated.release();
    }
    assert.equal(await loadOnboarding(businessPool), true);
    await admin.query(
      'GRANT EXECUTE ON FUNCTION zhiban_onboarding.lock_claim(uuid,text,bigint) TO PUBLIC',
    );
    try {
      await assert.rejects(() => loadOnboarding(businessPool));
    } finally {
      await admin.query(
        'REVOKE EXECUTE ON FUNCTION zhiban_onboarding.lock_claim(uuid,text,bigint) FROM PUBLIC',
      );
    }
    assert.equal(await loadOnboarding(businessPool), true);
    await gatedSet(gt.ticket, async () => {
      await admin.query(
        'UPDATE zhiban_identity.system_admin_grants SET revoked_at=$2,repository_revision=repository_revision+1 WHERE grant_id=$1',
        [cfg.operator.grant, Date.now()],
      );
    });
    assert.equal(await slotCount(gi.userId), 0);
    const acl = await businessPool.connect();
    try {
      await acl.query('BEGIN');
      await acl.query("SELECT set_config('app.tenant_id',$1,true)", [foreign.tenant]);
      assert.equal(
        Number(
          (
            await acl.query(
              'SELECT count(*) AS n FROM zhiban_onboarding.requests WHERE tenant_id=$1',
              [t],
            )
          ).rows[0].n,
        ),
        0,
      );
    } finally {
      await acl.query('ROLLBACK');
      acl.release();
    }
    assert.deepEqual(errors, []);
    record(
      'First-password boundary: expired/revoked/replaced ticket, disabled target, revoked platform authority during real KDF, permanent slot, auth helper ACL and source/profile drift refuse; old bootstrap/recovery untouched',
    );
    await writeFile(
      'docs/v2/evidence/onboarding/directed-journey.json',
      JSON.stringify(
        {
          evidenceOrigin: 'LOCAL',
          githubActions: false,
          status: 'PASS',
          scope:
            'ORDINARY_GLOBAL_USER_CREATE_RECIPIENT_FIRST_PASSWORD_ORIGINAL_LOGIN_AND_EXPLICIT_MEMBERSHIP_JOIN',
          syntheticAuthority: true,
          humanIdentityVerification: false,
          originalControlUserCreate: true,
          recipientChoosesPassword: true,
          tenantAdminReceivesPasswordOrTicket: false,
          noAutomaticMembershipRoleEnrollment: true,
          canonicalRequestReplay: true,
          oneCredentialRace: true,
          credentialAuditRollback: true,
          partialCreationAndDeliveryResume: true,
          discardedAckReadAndLogin: true,
          revokeAndSupersedingDelivery: true,
          kdfExpiryTargetAndAuthorityBarriers: true,
          rlsAclAndExpectedProfile: true,
          bootstrapAndRecoveryReused: false,
          realPg55432Or55433: false,
        },
        null,
        2,
      ) + '\n',
    );
  } finally {
    await bc.close();
  }
}

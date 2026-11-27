/** Private platform handoff for Excel account requests in the owned LOCAL installation. */
import { academicId, academicRevision, requireAcademic } from '@/lib/zhiban/domain/academic/model';
import { exact, excelSubjectPrefix } from '@/lib/zhiban/domain/onboarding/model';
import { withLocalAccountOperator } from './account-authority';
import { readAccountWorkbook } from './account-import-workbook';
import type { withAccountControl } from './account-control';

type Work = Parameters<typeof withAccountControl>[0];
type Config = Parameters<Work>[0];
type Pools = Parameters<Work>[1];
const selectionKind = 'ZHIBAN_ACCOUNT_IMPORT_SELECTION_V1';
const reviewKind = 'ZHIBAN_LOCAL_ACCOUNT_IMPORT_REVIEW_V1';
type Workbook = ReturnType<typeof readAccountWorkbook>;

async function matchWorkbook(
  control: Pools['control'],
  tenantId: string,
  requests: Iterable<{ name: string; subjectReference: string; role: string }>,
  workbook?: Workbook,
) {
  if (!workbook) return;
  const { rows } = await control.query<{ display_name: string }>(
    "SELECT display_name FROM zhiban_identity.tenants WHERE tenant_id=$1 AND status='ACTIVE'",
    [tenantId],
  );
  for (const request of requests) {
    const source = workbook.rows.get(request.subjectReference.slice(excelSubjectPrefix.length));
    requireAcademic(
      source &&
        source.organization === rows[0]?.display_name &&
        source.name === request.name &&
        source.role === request.role,
      'CONFLICT',
    );
  }
}

function selection(value: unknown) {
  exact(value, ['kind', 'tenantId', 'requestIds']);
  requireAcademic(value.kind === selectionKind);
  requireAcademic(
    Array.isArray(value.requestIds) && value.requestIds.length > 0,
  );
  const ids = value.requestIds.map(academicId);
  requireAcademic(new Set(ids).size === ids.length);
  return { tenantId: academicId(value.tenantId), ids };
}

async function readRequests(control: Pools['control'], tenantId: string, ids: string[]) {
  const { rows } = await control.query<{
    id: string;
    name: string;
    subjectReference: string;
    role: 'STUDENT' | 'TEACHER';
    requestDigest: string;
    userId: string | null;
    revision: string;
    state: string;
    expired: boolean;
  }>(
    `SELECT id,name,subject_reference AS "subjectReference",requested_role AS role,
       request_digest AS "requestDigest",planned_user_id AS "userId",revision::text,state,
       coalesce(expires_at <= floor(extract(epoch FROM clock_timestamp())*1000),false) AS expired
     FROM zhiban_onboarding.requests WHERE tenant_id=$1 AND id=ANY($2::uuid[])
     AND left(subject_reference,$3)=$4`,
    [tenantId, ids, excelSubjectPrefix.length, excelSubjectPrefix],
  );
  return new Map(rows.map((row) => [row.id, row]));
}

export async function reviewLocalAccountBatch(
  cfg: Config,
  pools: Pools,
  input: unknown,
  bytes?: Buffer,
) {
  const { tenantId, ids } = selection(input);
  return withLocalAccountOperator(cfg, pools, async () => {
    const rows = await readRequests(pools.control, tenantId, ids);
    requireAcademic(rows.size === ids.length, 'NOT_FOUND');
    const workbook = bytes && readAccountWorkbook(bytes, cfg.composition.admission.hmacKey);
    await matchWorkbook(pools.control, tenantId, rows.values(), workbook);
    return {
      kind: reviewKind,
      evidenceOrigin: 'LOCAL',
      environment: cfg.authority.environment,
      tenantId,
      ...(workbook ? { workbookPin: workbook.pin } : {}),
      rows: ids.map((id) => {
        const { name, subjectReference, role, requestDigest, revision, state, expired } =
          rows.get(id)!;
        return {
          id,
          name,
          subjectReference,
          role,
          requestDigest,
          revision,
          state,
          expired,
          ...(workbook
            ? {
                initialPassword: workbook.rows.get(
                  subjectReference.slice(excelSubjectPrefix.length),
                )?.password
                  ? 'ID_BIRTH_DATE'
                  : 'SETUP_TICKET',
              }
            : {}),
          approved: false,
        };
      }),
    };
  });
}

function reviewedSelection(input: unknown, cfg: Config, workbook?: Workbook) {
  exact(input, [
    'kind',
    'evidenceOrigin',
    'environment',
    'tenantId',
    'rows',
    ...(workbook ? ['workbookPin'] : []),
  ]);
  requireAcademic(
    input.kind === reviewKind &&
      input.evidenceOrigin === 'LOCAL' &&
      input.environment === cfg.authority.environment &&
      input.workbookPin === workbook?.pin,
  );
  requireAcademic(Array.isArray(input.rows));
  const reviewed = input.rows.map((row) => {
    exact(row, [
      'id',
      'name',
      'subjectReference',
      'role',
      'requestDigest',
      'revision',
      'state',
      'expired',
      'approved',
      ...(workbook ? ['initialPassword'] : []),
    ]);
    requireAcademic(
      typeof row.approved === 'boolean' &&
        typeof row.requestDigest === 'string' &&
        /^[a-f0-9]{64}$/.test(row.requestDigest),
    );
    return {
      id: academicId(row.id),
      name: row.name,
      subjectReference: row.subjectReference,
      role: row.role,
      requestDigest: row.requestDigest,
      revision: academicRevision(row.revision),
      state: row.state,
      approved: row.approved,
      initialPassword: row.initialPassword,
    };
  });
  const { tenantId, ids } = selection({
    kind: selectionKind,
    tenantId: input.tenantId,
    requestIds: reviewed.map((row) => row.id),
  });
  requireAcademic(reviewed.some((row) => row.approved));
  return { tenantId, ids, reviewed };
}

export async function applyLocalAccountBatch(
  cfg: Config,
  pools: Pools,
  input: unknown,
  bytes?: Buffer,
) {
  const workbook = bytes && readAccountWorkbook(bytes, cfg.composition.admission.hmacKey);
  const { tenantId, ids, reviewed } = reviewedSelection(input, cfg, workbook);
  return withLocalAccountOperator(cfg, pools, async (approve) => {
    const current = await readRequests(pools.control, tenantId, ids);
    await matchWorkbook(pools.control, tenantId, current.values(), workbook);
    // Reconcile each approved row against its immutable request and current disposition.
    const rows = [];
    for (const selected of reviewed) {
      const id = selected.id;
      if (!selected.approved) {
        rows.push({ id, status: 'NOT_APPROVED' });
        continue;
      }
      const row = current.get(id);
      if (
        !row ||
        row.requestDigest !== selected.requestDigest ||
        row.name !== selected.name ||
        row.subjectReference !== selected.subjectReference ||
        row.role !== selected.role ||
        BigInt(row.revision) < BigInt(selected.revision) ||
        !['REQUESTED', 'APPROVED', 'READY', 'CLAIMED'].includes(String(selected.state))
      ) {
        rows.push({ id, status: 'REVIEW_REQUIRED' });
        continue;
      }
      if (row.state === 'CLAIMED') {
        rows.push({ id, status: 'ALREADY_CLAIMED', userId: row.userId });
        continue;
      }
      if (row.state === 'WITHDRAWN' || row.state === 'REVOKED' || row.expired) {
        rows.push({ id, status: row.expired && row.state === 'READY' ? 'EXPIRED' : row.state });
        continue;
      }
      try {
        const initialPassword = workbook?.rows.get(
          row.subjectReference.slice(excelSubjectPrefix.length),
        )?.password;
        if (
          workbook &&
          selected.initialPassword !== (initialPassword ? 'ID_BIRTH_DATE' : 'SETUP_TICKET')
        ) {
          rows.push({ id, status: 'REVIEW_REQUIRED' });
          continue;
        }
        const delivery = await approve(id, false, {
          tenantId,
          requestDigest: row.requestDigest,
          ...(initialPassword ? { initialPassword, workbookPin: workbook!.pin } : {}),
        });
        rows.push({
          id,
          status: initialPassword ? 'INITIAL_PASSWORD_SET' : 'READY',
          userId: delivery.userId,
          ...(!initialPassword
            ? {
                claimId: delivery.claimId,
                deliveryFile: delivery.deliveryFile,
                expiresAt: delivery.expiresAt,
              }
            : {}),
        });
      } catch {
        // A commit ACK may have been lost. The original request and its protected file are the retry source.
        rows.push({ id, status: 'CHECK_AND_RESUME' });
      }
    }
    return {
      kind: 'ZHIBAN_LOCAL_ACCOUNT_IMPORT_RESULT_V1',
      evidenceOrigin: 'LOCAL',
      tenantId,
      rows,
    };
  });
}

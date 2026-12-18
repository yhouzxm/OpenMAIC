import type { PoolClient } from 'pg';

// Resolve on the same bridge connection so the visibility check and quota
// decision use the same tenant. Existing installations may lack template tables.
export async function visibleDrafts(c: PoolClient) {
  const installed = (
    await c.query(
      "SELECT 1 FROM pg_catalog.pg_class r JOIN pg_catalog.pg_namespace n ON n.oid=r.relnamespace WHERE n.nspname='zhiban_curriculum' AND r.relname='template_stages'",
    )
  ).rowCount;
  return installed
    ? ` AND NOT EXISTS(SELECT 1 FROM zhiban_curriculum.template_stages s
      WHERE s.tenant_id=r.tenant_id AND s.resource_id=r.id AND NOT EXISTS(
       SELECT 1 FROM zhiban_curriculum.template_releases a WHERE a.tenant_id=s.tenant_id AND a.resource_id=s.resource_id))`
    : '';
}

export async function remainingContentSlots(c: PoolClient, tenant: string, offering: string) {
  // Keep the lock until the academic release commits, not just until the
  // separate Content transaction finishes staging the new resources.
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
    'asset-quota:' + tenant + ':' + offering,
  ]);
  const count = await c.query(
    'SELECT count(*)::int AS n FROM zhiban_content.resources r WHERE tenant_id=$1 AND offering_id=$2' +
      (await visibleDrafts(c)),
    [tenant, offering],
  );
  return 100 - count.rows[0].n;
}

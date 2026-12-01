import { applyHostSchemaMigrations as applySchemaMigrations } from '@/lib/persistence/installed-schema';
import type { Pool } from 'pg';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import {
  deploymentConfig,
  withModelSettingsDeployment,
  configureHostWorkspaceLayer,
} from '@/lib/server/model-config/runtime';
import { currentServiceTenant } from '@/lib/server/service-scope';
import {
  readWorkspaceModelConfig,
  ensureWorkspaceModelConfigSchema,
} from '@/lib/persistence/workspace-model-config';
import { lockingNode } from '@/lib/server/model-config/resolve-slot';
import { isSlotId } from '@/lib/config/model-slots';
let nativePool: Pool | undefined;
/** Institution settings are read-only defaults in a teacher's native settings UI.
 * Personal saves still write only the server-derived course/teacher owner row.
 */
export async function withInstitutionSettings<T>(
  tenant: string,
  work: () => Promise<T>,
): Promise<T> {
  if (!nativePool) throw Error('Service center unavailable');
  const shared = await readWorkspaceModelConfig(nativePool, serviceOwner(tenant));
  if (shared?.unreadableSecrets.length) throw Error('Institution service secrets unreadable');
  if (!shared) return work();
  const base = deploymentConfig();
  const defaults = Object.fromEntries(
    Object.entries(shared.config.slots ?? {}).filter(
      ([slot]) => isSlotId(slot) && lockingNode(base.layer?.config, slot) === undefined,
    ),
  );
  return withModelSettingsDeployment(
    {
      ...base,
      layer: {
        source: 'deployment',
        config: {
          ...base.layer?.config,
          providers: { ...shared.config.providers, ...base.layer?.config.providers },
          slots: { ...base.layer?.config.slots, ...defaults },
        },
      },
    },
    work,
  );
}

export async function registerServiceOwner(owner: string, tenant: string) {
  if (!nativePool) return;
  const r = await nativePool.query(
    `INSERT INTO zhiban_service_owners(owner_id,tenant_id) VALUES($1,$2)
    ON CONFLICT(owner_id) DO UPDATE SET owner_id=excluded.owner_id WHERE zhiban_service_owners.tenant_id=excluded.tenant_id RETURNING owner_id`,
    [owner, tenant],
  );
  if (r.rowCount !== 1) throw Error('Native service tenant binding rejected');
}
export const serviceOwner = (tenant: string) => `zhiban-services:${tenant}`;
export async function initializeServiceCenter(pool: Pool) {
  await ensureWorkspaceModelConfigSchema(pool);
  const sql = await readFile('lib/zhiban/infrastructure/service-center/schema.sql', 'utf8');
  await applySchemaMigrations(pool, {
    store: 'zhiban-service-center',
    migrations: [{ version: 1, name: 'service-audit', up: sql }],
  });
  nativePool = pool;
  configureHostWorkspaceLayer(async (owner) => {
    const tenant =
      currentServiceTenant() ??
      (await pool.query('SELECT tenant_id FROM zhiban_service_owners WHERE owner_id=$1', [owner]))
        .rows[0]?.tenant_id;
    if (!tenant) return undefined;
    const shared = await readWorkspaceModelConfig(pool, serviceOwner(tenant));
    const personal =
      owner === serviceOwner(tenant) ? null : await readWorkspaceModelConfig(pool, owner);
    if (shared?.unreadableSecrets.length || personal?.unreadableSecrets.length)
      throw Error('Service configuration secrets unreadable');
    if (!shared && !personal) return null;
    // Space providers are authoritative for their ids. Existing personal slot choices remain choices.
    return {
      source: 'workspace',
      config: {
        providers: { ...personal?.config.providers, ...shared?.config.providers },
        slots: { ...shared?.config.slots, ...personal?.config.slots },
      },
    };
  });
  return createHash('sha256').update(sql).digest('hex');
}

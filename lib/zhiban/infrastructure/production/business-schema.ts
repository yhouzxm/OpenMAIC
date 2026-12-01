/** Installation-only SQL, source checksums preserved. Never invoked by application startup. */
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
export const businessContexts = [
  'identity',
  'academic',
  'learning',
  'assessment',
  'curriculum',
  'classroom',
  'learning-files',
  'discussion',
  'profile',
  'material',
  'teaching',
  'followup',
  'reminder',
  'remediation',
  'risk',
  'concept',
  'learner',
  'tutor',
  'onboarding',
  'account-opening',
  'login-identifiers',
  'imports',
  'finalgrade',
  'flow',
  'pbl',
  'ema',
  'attainment',
  'autograde',
] as const;
export async function installFreshBusinessSchema(pool: Pool, major: 16 | 18 = 18) {
  const c = await pool.connect();
  try {
    const actualMajor = Math.floor(
      Number((await c.query('SHOW server_version_num')).rows[0].server_version_num) / 10000,
    );
    if (actualMajor !== major) throw Error('Business schema PostgreSQL major mismatch');
    const found = await c.query("SELECT 1 FROM pg_namespace WHERE nspname LIKE 'zhiban_%' LIMIT 1");
    if (found.rowCount)
      throw Error('Fresh business installation requires empty schemas; partial target retained');
    for (const context of businessContexts) {
      const directory = `lib/zhiban/infrastructure/${context}/postgres/migrations`;
      for (const file of (await readdir(directory)).filter((n) => n.endsWith('.sql')).sort()) {
        const sql = await readFile(directory + '/' + file, 'utf8');
        await c.query('BEGIN');
        try {
          await c.query('SET LOCAL ROLE zhiban_identity_owner');
          await c.query(sql);
          await c.query(
            `INSERT INTO zhiban_${context.replaceAll('-', '_')}.schema_migrations(version,checksum) VALUES($1,$2)`,
            [file.slice(0, 4), digest(sql)],
          );
          await c.query('COMMIT');
        } catch (e) {
          await c.query('ROLLBACK');
          throw e;
        }
      }
    }
    let content = '';
    for (const file of [
      'docs/v2/candidates/m5-content/01-schema.sql',
      'docs/v2/candidates/m5-content/02-helpers-and-guards.sql',
      'docs/v2/candidates/m5-content/03-acl.sql',
      major === 18
        ? 'docs/v2/candidates/pg18-provider-v1/0002-png.pg18.sql'
        : 'docs/v2/candidates/m5-png/0002-png.sql',
      major === 18
        ? 'docs/v2/candidates/pg18-provider-v1/0003-interactive.pg18.sql'
        : 'docs/v2/candidates/p4-interactive/0003-interactive.sql',
      major === 18
        ? 'docs/v2/candidates/pg18-provider-v1/0004-attempt-runtime.pg18.sql'
        : 'docs/v2/candidates/p4-attempt-runtime/0004-attempt-runtime.sql',
      major === 18
        ? 'docs/v2/candidates/pg18-provider-v1/0005-joint-classroom.pg18.sql'
        : 'docs/v2/candidates/p4-joint-classroom/0005-joint-classroom.sql',
      'docs/v2/candidates/course-teacher-roles/0006-course-teacher-roles.sql',
    ]) {
      const sql = await readFile(file, 'utf8');
      await c.query('BEGIN');
      try {
        await c.query('SET LOCAL ROLE zhiban_identity_owner');
        await c.query(sql);
        if (file.includes('/m5-content/')) {
          content += sql;
          if (file.endsWith('03-acl.sql'))
            await c.query(
              "INSERT INTO zhiban_content.schema_migrations(version,checksum) VALUES('0001',$1)",
              [digest(content)],
            );
        } else {
          const name = file.includes('0006-')
            ? 'teacher_role'
            : file.includes('0002-')
              ? 'png'
              : file.includes('0003-')
                ? 'interactive'
                : file.includes('0004-')
                  ? 'attempt_runtime'
                  : 'joint';
          await c.query(
            `INSERT INTO zhiban_content.${name ? name + '_' : ''}schema_migrations(version,checksum) VALUES($1,$2)`,
            [file.split('/').at(-1)!.slice(0, 4), digest(sql)],
          );
        }
        await c.query('COMMIT');
      } catch (e) {
        await c.query('ROLLBACK');
        throw e;
      }
    }
    // Separate installation overlay: read-only provenance, no access to Identity data.
    // Exact static UNION; no caller identifiers, dynamic SQL, or writable surface.
    await c.query('BEGIN');
    try {
      await c.query('SET LOCAL ROLE zhiban_identity_owner');
      await c.query('CREATE SCHEMA zhiban_installation AUTHORIZATION zhiban_identity_owner');
      await c.query('REVOKE ALL ON SCHEMA zhiban_installation FROM PUBLIC');
      await c.query(installationLedgerDefinition());
      await c.query('REVOKE ALL ON FUNCTION zhiban_installation.schema_ledger() FROM PUBLIC');
      await c.query('GRANT USAGE ON SCHEMA zhiban_installation TO zhiban_control_runtime');
      await c.query(
        'GRANT EXECUTE ON FUNCTION zhiban_installation.schema_ledger() TO zhiban_control_runtime',
      );
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    }
  } finally {
    c.release(true);
  }
}

/** Fixed installation provenance surface shared by fresh install and checked additive upgrade. */
export function installationLedgerDefinition() {
  const ledgers = [
    ...businessContexts.map((name) => ['zhiban_' + name.replaceAll('-', '_'), 'schema_migrations']),
    ...[
      'schema_migrations',
      'png_schema_migrations',
      'interactive_schema_migrations',
      'attempt_runtime_schema_migrations',
      'joint_schema_migrations',
      'teacher_role_schema_migrations',
    ].map((name) => ['zhiban_content', name]),
  ];
  return `CREATE OR REPLACE FUNCTION zhiban_installation.schema_ledger()
        RETURNS TABLE(schema_name text,ledger_name text,version text,checksum text)
        LANGUAGE SQL STABLE SECURITY DEFINER SET search_path=pg_catalog AS $ledger$
        ${ledgers.map(([schema, table]) => `SELECT '${schema}'::text,'${table}'::text,version::text,checksum::text FROM ${schema}.${table}`).join(' UNION ALL ')}
        $ledger$`;
}

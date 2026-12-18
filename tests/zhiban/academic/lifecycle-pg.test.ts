import { afterAll, beforeAll, expect, it } from 'vitest';
import { Pool, type PoolClient } from 'pg';
import { AcademicPgTransaction } from '@/lib/zhiban/infrastructure/academic/postgres/store';
import { academicCommand } from '@/lib/zhiban/domain/academic/model';

const database = process.env.ZHIBAN_LIFECYCLE_TEST_DATABASE;
const socket = process.env.ZHIBAN_LIFECYCLE_TEST_SOCKET;
const suite = database?.startsWith('zhiban_lifecycle_') && socket ? it : it.skip;
let pool: Pool;
beforeAll(() => {
  if (database && socket)
    pool = new Pool({ host: socket, port: 56773, database, user: 'postgres', max: 2 });
});
afterAll(async () => {
  await pool?.end();
});

suite(
  'rejects new offerings after term or class deactivation while preserving relationships',
  async () => {
    const c: PoolClient = await pool.connect();
    try {
      await c.query('BEGIN');
      const row = (
        await c.query(`SELECT o.tenant_id, o.course_id, o.term_id, o.class_id,
      (SELECT m.membership_id FROM zhiban_identity.memberships m WHERE m.tenant_id=o.tenant_id LIMIT 1) AS member
      FROM zhiban_academic.offerings o WHERE o.class_id IS NOT NULL LIMIT 1`)
      ).rows[0];
      expect(row).toBeTruthy();
      await c.query(
        "UPDATE zhiban_academic.courses SET status='PUBLISHED' WHERE tenant_id=$1 AND id=$2",
        [row.tenant_id, row.course_id],
      );
      const actor = {
        tenantId: row.tenant_id,
        membershipId: row.member,
        userId: row.member,
        grants: [],
        now: Date.now(),
        expiresAt: Date.now() + 60000,
      };
      const tx = new AcademicPgTransaction(c, c, actor, new Map(), c);
      const make = () =>
        academicCommand({
          type: 'CREATE_OFFERING',
          courseId: row.course_id,
          termId: row.term_id,
          classId: row.class_id,
          code: 'LIFECYCLE_CHECK',
          name: '验证',
          capacity: 5,
        });
      const before = await c.query(
        'SELECT count(*)::int AS n FROM zhiban_academic.offerings WHERE tenant_id=$1 AND term_id=$2',
        [row.tenant_id, row.term_id],
      );
      for (const table of ['terms', 'classes'] as const) {
        const id = table === 'terms' ? row.term_id : row.class_id;
        await c.query(
          `UPDATE zhiban_academic.${table} SET active=false WHERE tenant_id=$1 AND id=$2`,
          [row.tenant_id, id],
        );
        await expect(tx.execute(actor, make(), 'lifecycle_test_12345')).rejects.toThrow(
          'INVALID_STATE',
        );
        await c.query(
          `UPDATE zhiban_academic.${table} SET active=true WHERE tenant_id=$1 AND id=$2`,
          [row.tenant_id, id],
        );
      }
      const after = await c.query(
        'SELECT count(*)::int AS n FROM zhiban_academic.offerings WHERE tenant_id=$1 AND term_id=$2',
        [row.tenant_id, row.term_id],
      );
      expect(after.rows[0].n).toBe(before.rows[0].n);
    } finally {
      await c.query('ROLLBACK');
      c.release();
    }
  },
);

suite('serializes deactivation with competing row locks', async () => {
  const first = await pool.connect();
  const second = await pool.connect();
  try {
    await first.query('BEGIN');
    await second.query('BEGIN');
    const row = (
      await first.query('SELECT tenant_id,id FROM zhiban_academic.terms LIMIT 1 FOR UPDATE')
    ).rows[0];
    await second.query("SET LOCAL lock_timeout='150ms'");
    await expect(
      second.query('UPDATE zhiban_academic.terms SET active=false WHERE tenant_id=$1 AND id=$2', [
        row.tenant_id,
        row.id,
      ]),
    ).rejects.toMatchObject({ code: '55P03' });
  } finally {
    await first.query('ROLLBACK');
    await second.query('ROLLBACK');
    first.release();
    second.release();
  }
});

import { progressBarrier, progressSnapshot } from './progress';
import type { PoolClient } from 'pg';
import { createHash } from 'node:crypto';
import { v7 } from 'uuid';
import { requireAcademic, type AcademicActor } from '@/lib/zhiban/domain/academic/model';
import {
  curriculumCommand,
  type CurriculumChapter,
  type CurriculumCommand,
} from '@/lib/zhiban/domain/curriculum/model';
import { LearningPgTransaction } from '../../learning/postgres/transaction';
// Publication events contain the server-written outline and version in the same transaction.
const publicationVersion = "(facts #> '{result,publicationNo}')";
const publicationEvents = `FROM zhiban_academic.audit_events
  WHERE tenant_id=$1 AND event_type='CURRICULUM_PUBLISH_OUTLINE'
    AND facts->>'offeringId'=$2 AND jsonb_typeof(${publicationVersion})='number'
    AND jsonb_typeof(facts->'publishedChapters')='array'`;
export class CurriculumPgTransaction {
  constructor(private readonly client: PoolClient) {}
  async read(actor: AcademicActor, offering: string) {
    await progressBarrier(this.client, actor, offering);
    const { mode, canManageContent, teacherRole } = await new LearningPgTransaction(
      this.client,
    ).access(actor, offering);
    const row = (
      await this.client.query(
        'SELECT revision::text,publication_no,draft,published FROM zhiban_curriculum.outlines WHERE tenant_id=$1 AND offering_id=$2',
        [actor.tenantId, offering],
      )
    ).rows[0];
    const activities = (await new LearningPgTransaction(this.client).read(actor, offering))
      .activities;
    const chapters: CurriculumChapter[] = row ? row[canManageContent ? 'draft' : 'published'] : [];
    return {
      mode,
      canManageContent,
      teacherRole,
      revision: canManageContent ? (row?.revision ?? '1') : null,
      publicationNo: row?.publication_no ?? 0,
      chapters,
      progress: mode === 'STUDENT' ? await progressSnapshot(this.client, actor, offering) : null,
      activities: activities.map((a) => ({
        id: a.id,
        title: a.title,
        status: a.status,
        publishedVersion: a.published_version,
        activityType: a.activity_type,
        ...(canManageContent ? { revision: a.revision } : {}),
      })),
      published: mode === 'TEACHER' ? (row?.published ?? []) : undefined,
    };
  }
  private async publication(actor: AcademicActor, offering: string, version: number) {
    const { rows } = await this.client.query(
      `SELECT occurred_at AS "publishedAt", facts->'publishedChapters' AS chapters
       ${publicationEvents} AND ${publicationVersion}=to_jsonb($3::integer) LIMIT 2`,
      [actor.tenantId, offering, version],
    );
    requireAcademic(rows.length > 0, 'NOT_FOUND');
    requireAcademic(rows.length === 1, 'UNAVAILABLE');
    return {
      version,
      publishedAt: rows[0].publishedAt,
      chapters: rows[0].chapters as CurriculumChapter[],
    };
  }
  async history(
    actor: AcademicActor,
    offering: string,
    selection: { version: number } | { before: number | null },
  ) {
    await new LearningPgTransaction(this.client).authorAccess(actor, offering);
    if ('version' in selection) return this.publication(actor, offering, selection.version);
    const { rows } = await this.client.query(
      `SELECT ${publicationVersion} AS version, occurred_at AS "publishedAt",
              jsonb_array_length(facts->'publishedChapters') AS "chapterCount"
       ${publicationEvents} AND ($3::integer IS NULL OR ${publicationVersion}<to_jsonb($3::integer))
       ORDER BY ${publicationVersion} DESC LIMIT 21`,
      [actor.tenantId, offering, selection.before],
    );
    return { versions: rows.slice(0, 20), next: rows.length === 21 ? rows[19].version : null };
  }
  async execute(
    actor: AcademicActor,
    offering: string,
    command: CurriculumCommand,
    key: string,
    lectureIds: Set<string>,
    materialsEnabled = true,
  ) {
    await progressBarrier(this.client, actor, offering);
    const { offering: o } = await new LearningPgTransaction(this.client).authorAccess(
      actor,
      offering,
    );
    requireAcademic(o.status === 'OPEN', 'INVALID_STATE');
    const digest = createHash('sha256').update(JSON.stringify({ offering, command })).digest('hex');
    await this.client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      `academic-command:${actor.tenantId}:${key}`,
    ]);
    const old = (
      await this.client.query(
        'SELECT c.actor_id,c.payload_digest,a.facts FROM zhiban_academic.commands c JOIN zhiban_academic.audit_events a ON a.tenant_id=c.tenant_id AND a.command_key=c.command_key WHERE c.tenant_id=$1 AND c.command_key=$2',
        [actor.tenantId, key],
      )
    ).rows[0];
    if (old) {
      requireAcademic(
        old.actor_id === actor.membershipId && old.payload_digest === digest,
        'CONFLICT',
      );
      return old.facts.result;
    }
    await this.client.query(
      'INSERT INTO zhiban_curriculum.outlines(tenant_id,offering_id,updated_at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
      [actor.tenantId, offering, actor.now],
    );
    const row = (
      await this.client.query(
        'SELECT revision::text,draft,published FROM zhiban_curriculum.outlines WHERE tenant_id=$1 AND offering_id=$2 FOR UPDATE',
        [actor.tenantId, offering],
      )
    ).rows[0];
    requireAcademic(row.revision === command.revision, 'CONFLICT');
    const restore = command.type === 'RESTORE_OUTLINE';
    const requiresPublished = restore || command.type === 'PUBLISH_OUTLINE';
    const chapters: CurriculumChapter[] =
      command.type === 'SAVE_OUTLINE'
        ? command.chapters
        : restore
          ? (await this.publication(actor, offering, command.version)).chapters
          : row.draft;
    const published = (row.published as CurriculumChapter[]).flatMap((chapter) => chapter.units);
    const units = chapters.flatMap((chapter) => chapter.units);
    if (command.type === 'REPLACE_UNIT') {
      const unit = units.find((u) => u.id === command.unitId);
      const original = published.find((u) => u.id === command.unitId);
      requireAcademic(unit && original, 'NOT_FOUND');
      requireAcademic(
        unit.kind === original.kind &&
          unit.kind === command.kind &&
          unit.target === command.fromTarget,
        'CONFLICT',
      );
      requireAcademic(
        !unit.progress && !units.some((u) => u.progress?.requires.includes(unit.target)),
        'INVALID_STATE',
      );
      requireAcademic(
        command.target === original.target ||
          ![...units, ...published].some(
            (u) => u.id !== unit.id && u.kind === unit.kind && u.target === command.target,
          ),
        'INVALID_STATE',
      );
      unit.target = command.target;
      unit.title = command.title;
    }
    curriculumCommand({ type: 'SAVE_OUTLINE', revision: command.revision, chapters });
    if (requiresPublished) {
      for (const unit of units.filter((u) => u.progress)) {
        const a = (
          await this.client.query(
            `SELECT a.status,a.published_version,q.mode FROM zhiban_learning.activities a LEFT JOIN zhiban_learning.quiz_definitions q ON q.tenant_id=a.tenant_id AND q.activity_id=a.id WHERE a.tenant_id=$1 AND a.offering_id=$2 AND a.id=$3`,
            [actor.tenantId, offering, unit.target],
          )
        ).rows[0];
        requireAcademic(
          !!a &&
            a.status === 'PUBLISHED' &&
            Number(a.published_version) === unit.progress!.version &&
            a.mode !== 'PRACTICE',
          'INVALID_STATE',
        );
      }
    }
    for (const chapter of chapters)
      for (const unit of chapter.units) {
        if (unit.kind === 'LECTURE') requireAcademic(lectureIds.has(unit.target), 'INVALID_STATE');
        else if (unit.kind === 'MATERIAL') {
          requireAcademic(!restore || materialsEnabled, 'UNAVAILABLE');
          const material = (
            await this.client.query(
              'SELECT created_by,published_revision,archived FROM zhiban_material.resources WHERE tenant_id=$1 AND offering_id=$2 AND id=$3 FOR SHARE',
              [actor.tenantId, offering, unit.target],
            )
          ).rows[0];
          requireAcademic(
            !!material &&
              !material.archived &&
              (requiresPublished
                ? material.published_revision !== null
                : material.created_by === actor.membershipId ||
                  material.published_revision !== null),
            'INVALID_STATE',
          );
        } else {
          const a = (
            await this.client.query(
              'SELECT status FROM zhiban_learning.activities WHERE tenant_id=$1 AND offering_id=$2 AND id=$3 FOR SHARE',
              [actor.tenantId, offering, unit.target],
            )
          ).rows[0];
          requireAcademic(!!a && (!requiresPublished || a.status === 'PUBLISHED'), 'INVALID_STATE');
        }
      }
    const result = (
      await this.client.query(
        command.type !== 'PUBLISH_OUTLINE'
          ? 'UPDATE zhiban_curriculum.outlines SET draft=$4,revision=revision+1,updated_at=$3 WHERE tenant_id=$1 AND offering_id=$2 RETURNING revision::text,publication_no AS "publicationNo"'
          : 'UPDATE zhiban_curriculum.outlines SET published=draft,publication_no=publication_no+1,revision=revision+1,updated_at=$3 WHERE tenant_id=$1 AND offering_id=$2 RETURNING revision::text,publication_no AS "publicationNo"',
        command.type !== 'PUBLISH_OUTLINE'
          ? [actor.tenantId, offering, actor.now, JSON.stringify(chapters)]
          : [actor.tenantId, offering, actor.now],
      )
    ).rows[0];
    await this.client.query('INSERT INTO zhiban_academic.commands VALUES($1,$2,$3,$4,$5)', [
      actor.tenantId,
      key,
      actor.membershipId,
      digest,
      actor.now,
    ]);
    await this.client.query(
      'INSERT INTO zhiban_academic.audit_events(tenant_id,id,actor_id,command_key,event_type,occurred_at,facts) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [
        actor.tenantId,
        v7(),
        actor.membershipId,
        key,
        `CURRICULUM_${command.type}`,
        actor.now,
        JSON.stringify({
          offeringId: offering,
          result,
          ...(command.type === 'PUBLISH_OUTLINE'
            ? {
                publishedChapters: chapters,
                replacements: units.flatMap((unit) => {
                  const from = published.find((entry) => entry.id === unit.id);
                  return from && (from.target !== unit.target || from.kind !== unit.kind)
                    ? [
                        {
                          unitId: unit.id,
                          from: { kind: from.kind, target: from.target },
                          to: { kind: unit.kind, target: unit.target },
                        },
                      ]
                    : [];
                }),
              }
            : restore
              ? { restoredFrom: command.version, reason: command.reason }
              : command.type === 'REPLACE_UNIT'
                ? {
                    replacement: {
                      unitId: command.unitId,
                      fromTarget: command.fromTarget,
                      target: command.target,
                    },
                  }
                : {}),
        }),
      ],
    );
    return result;
  }
}

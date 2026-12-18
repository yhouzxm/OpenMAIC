import { academicId, requireAcademic } from '../../domain/academic/model';

export interface PlanChange {
  id: string;
  offering: string;
  source: string;
  revision: string | null;
  startsAt: number | null;
  minutes: number | null;
}
export function planChange(input: unknown): PlanChange {
  requireAcademic(input && typeof input === 'object' && !Array.isArray(input));
  const x = input as Record<string, unknown>;
  requireAcademic(
    Object.keys(x).sort().join(',') === 'id,minutes,offering,revision,source,startsAt',
  );
  const { revision, source, startsAt, minutes } = x;
  requireAcademic(typeof source === 'string' && /^[a-f0-9]{64}$/.test(source));
  requireAcademic(
    revision === null ||
      (typeof revision === 'string' &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(revision)),
  );
  if (startsAt === null) requireAcademic(minutes === null && revision !== null);
  else
    requireAcademic(
      typeof startsAt === 'number' &&
        Number.isSafeInteger(startsAt) &&
        startsAt % 60000 === 0 &&
        typeof minutes === 'number' &&
        Number.isInteger(minutes) &&
        minutes >= 1 &&
        minutes <= 720,
    );
  return {
    id: academicId(x.id),
    offering: academicId(x.offering),
    source,
    revision,
    startsAt: startsAt as number | null,
    minutes: minutes as number | null,
  };
}
export function canArrange(r: Record<string, unknown>) {
  return (
    !r.expired &&
    !r.blocked &&
    !r.changed &&
    (!r.submitted || Boolean(r.allow_resubmit && (r.draft || r.feedback)))
  );
}

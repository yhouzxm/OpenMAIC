import { requireAcademic } from '../../domain/academic/model';

export function studentLinkNumber(n: unknown) {
  requireAcademic(
    typeof n === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}(?![\s\S])/.test(n.trim()),
  );
  return n.trim().toLowerCase();
}

export function studentLinkBatch(input: unknown) {
  requireAcademic(input && typeof input === 'object' && !Array.isArray(input));
  const value = input as Record<string, unknown>;
  requireAcademic(value.type === 'PREVIEW_STUDENT_LINKS' || value.type === 'RECORD_STUDENT_LINKS');
  const recording = value.type === 'RECORD_STUDENT_LINKS';
  const fields = recording
    ? ['type', 'rows', 'evidenceRef', 'preview']
    : ['type', 'rows', 'evidenceRef'];
  requireAcademic(
    Object.keys(value).length === fields.length && fields.every((f) => Object.hasOwn(value, f)),
  );
  const { rows, evidenceRef, preview } = value;
  requireAcademic(
    typeof evidenceRef === 'string' &&
      /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}(?![\s\S])/.test(evidenceRef),
  );
  requireAcademic(Array.isArray(rows) && rows.length > 0 && rows.length <= 50);
  requireAcademic(
    !recording || (typeof preview === 'string' && /^[0-9a-f]{64}(?![\s\S])/.test(preview)),
  );
  const groups = new Map<string, string>();
  for (const row of rows) {
    requireAcademic(
      row &&
        typeof row === 'object' &&
        !Array.isArray(row) &&
        Object.keys(row).length === 2 &&
        Object.hasOwn(row, 'primary') &&
        Object.hasOwn(row, 'linked'),
    );
    const primary = studentLinkNumber(row.primary),
      linked = studentLinkNumber(row.linked);
    requireAcademic(primary !== linked && !groups.has(linked));
    groups.set(linked, primary);
  }
  requireAcademic([...groups.values()].every((primary) => !groups.has(primary)));
  const pairs = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  const numbers = [...new Set(pairs.flat())].sort();
  return { evidenceRef, pairs, numbers, preview: recording ? (preview as string) : null };
}

export type StudentLinkBatch = ReturnType<typeof studentLinkBatch>;
export type ReviewedStudent = {
  studentNo: string;
  membershipId: string;
  name: string;
  revision: string;
};

import {
  academicCode,
  academicDate,
  academicRevision,
  academicText,
  requireAcademic,
} from '../../domain/academic/model';

function exact(value: unknown, fields: string[]): asserts value is Record<string, unknown> {
  requireAcademic(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).sort().join(',') === fields.sort().join(','),
  );
}
const safeText = (value: unknown) => {
  const text = academicText(value);
  requireAcademic(text.isWellFormed());
  return text;
};

export function registrationOfferingName(courseName: string, term: string) {
  return academicText(`${courseName} · ${term}`);
}

export function registrationGroup(value: unknown) {
  exact(value, ['center', 'admission', 'className']);
  return {
    center: academicCode(value.center),
    admission: safeText(value.admission),
    className: safeText(value.className),
  };
}

export function registrationMappingInput(value: unknown) {
  exact(value, ['type', 'groups']);
  requireAcademic(value.type === 'LOOKUP_REGISTRATION_CLASSES');
  requireAcademic(
    Array.isArray(value.groups) && value.groups.length > 0 && value.groups.length <= 50,
  );
  return value.groups.map(registrationGroup);
}

export function registrationInput(value: unknown) {
  exact(value, ['type', 'rows', 'terms', 'plan']);
  requireAcademic(value.type === 'PREVIEW_REGISTRATIONS' || value.type === 'COMMIT_REGISTRATIONS');
  requireAcademic(
    value.type === 'PREVIEW_REGISTRATIONS'
      ? value.plan === null
      : typeof value.plan === 'string' && /^[a-f0-9]{64}$/.test(value.plan),
  );
  requireAcademic(Array.isArray(value.rows) && value.rows.length > 0 && value.rows.length <= 50);
  requireAcademic(Array.isArray(value.terms) && value.terms.length <= 50);
  const dates = new Map<string, { startsOn: string; endsOn: string }>();
  for (const term of value.terms) {
    exact(term, ['name', 'startsOn', 'endsOn']);
    const name = safeText(term.name);
    const startsOn = academicDate(term.startsOn),
      endsOn = academicDate(term.endsOn);
    requireAcademic(!dates.has(name) && startsOn <= endsOn);
    dates.set(name, { startsOn, endsOn });
  }
  const names = new Map<string, string>();
  const classes = new Map<string, string>();
  const rows = value.rows.map((row, index) => {
    requireAcademic(row && typeof row === 'object' && !Array.isArray(row));
    exact(row, [
      'term',
      'admission',
      'center',
      'className',
      'classCode',
      'mappingRevision',
      'studentNo',
      'studentName',
      'courseCode',
      'courseName',
      'status',
      'confirmed',
      ...(Object.hasOwn(row as object, 'headTeacherNo')
        ? ['headTeacherNo', 'headTeacherName']
        : []),
    ]);
    requireAcademic(row.status === '成功' && row.confirmed === '已确认');
    const term = safeText(row.term);
    const courseCode = academicCode(row.courseCode),
      courseName = safeText(row.courseName);
    requireAcademic(!names.has(courseCode) || names.get(courseCode) === courseName);
    names.set(courseCode, courseName);
    const classCode = academicCode(row.classCode);
    const mappingRevision =
      row.mappingRevision === null ? null : academicRevision(row.mappingRevision);
    const source = registrationGroup({
      center: row.center,
      admission: row.admission,
      className: row.className,
    });
    const group = JSON.stringify(source);
    const target = JSON.stringify([classCode, mappingRevision]);
    requireAcademic(!classes.has(group) || classes.get(group) === target);
    classes.set(group, target);
    const studentNo = academicText(row.studentNo, 64);
    requireAcademic(/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(studentNo));
    return {
      line: index + 2,
      term,
      dates: dates.get(term),
      classCode,
      mappingRevision,
      ...source,
      studentNo,
      studentName: safeText(row.studentName),
      courseCode,
      courseName,
      headTeacherNo: row.headTeacherNo ? academicText(row.headTeacherNo, 64) : '',
      headTeacherName: row.headTeacherName ? safeText(row.headTeacherName) : '',
    };
  });
  const keys = rows.map((row) =>
    JSON.stringify([row.term, row.courseCode, row.studentNo.toLowerCase()]),
  );
  requireAcademic(new Set(keys).size === keys.length, 'CONFLICT');
  return { commit: value.type === 'COMMIT_REGISTRATIONS', rows, plan: value.plan };
}

export type RegistrationRow = ReturnType<typeof registrationInput>['rows'][number];
export type RegistrationGroup = ReturnType<typeof registrationGroup>;

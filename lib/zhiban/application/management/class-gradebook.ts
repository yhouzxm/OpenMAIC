import { academicId, requireAcademic } from '../../domain/academic/model';
import { GRADEBOOK_EXPORT_LIMITS } from '../assessment/gradebook';
import { csvField } from '../assessment/gradebook-csv';

export const classGradebookLimits = { ...GRADEBOOK_EXPORT_LIMITS, classes: 50 };

export interface ClassGradebookRow {
  class_code: string;
  class_name: string;
  student_no: string | null;
  student_name: string | null;
  term_name: string | null;
  course_code: string | null;
  course_name: string | null;
  offering_code: string | null;
  offering_name: string | null;
  activity_title: string | null;
  activity_version: number | null;
  kind: 'ROSTER' | 'UNENROLLED' | 'TOTAL' | 'ACTIVITY';
  state:
    | 'ENROLLED'
    | 'UNENROLLED'
    | 'NOT_STARTED'
    | 'IN_PROGRESS'
    | 'AWAITING_GRADE'
    | 'PUBLISHED'
    | 'AWAITING_TOTAL';
  score_points: number | null;
  max_points: number | null;
  grade_version: number | null;
}

export interface ClassGradebookQuery {
  classIds: string[];
  termId: string | null;
  courseId: string | null;
  report: 'gradebook' | 'roster' | 'below-passing';
  passingPoints: number | null;
}

export function classGradebookQuery(input: Record<string, string>): ClassGradebookQuery {
  const { classes, term, course, report = 'gradebook', passingScore } = input;
  requireAcademic(report === 'gradebook' || report === 'roster' || report === 'below-passing');
  requireAcademic(report !== 'roster' || (term === undefined && course === undefined));
  requireAcademic(report === 'below-passing' || passingScore === undefined);
  const score = passingScore ?? '60';
  requireAcademic(
    score === score.trim() && /^(?:\d{1,2}|100)(?:\.\d{1,2})?$/.test(score) && Number(score) <= 100,
  );
  requireAcademic(typeof classes === 'string' && classes.length > 0);
  const ids = classes.split(',');
  requireAcademic(ids.length <= classGradebookLimits.classes);
  const unique = new Set(ids.map(academicId));
  requireAcademic(unique.size === ids.length);
  return {
    classIds: [...unique],
    termId: term === undefined ? null : academicId(term),
    courseId: course === undefined ? null : academicId(course),
    report,
    passingPoints: report === 'below-passing' ? Math.round(Number(score) * 100) : null,
  };
}

const states: Record<ClassGradebookRow['state'], string> = {
  ENROLLED: '在籍',
  UNENROLLED: '无有效选课',
  NOT_STARTED: '未开始',
  IN_PROGRESS: '已开始未提交',
  AWAITING_GRADE: '已提交待发布成绩',
  PUBLISHED: '已发布成绩',
  AWAITING_TOTAL: '待发布总评',
};
const kinds: Record<ClassGradebookRow['kind'], string> = {
  ROSTER: '',
  UNENROLLED: '',
  TOTAL: '课程总评',
  ACTIVITY: '活动成绩',
};

export function classGradebookCsv(rows: ClassGradebookRow[], query: ClassGradebookQuery): string {
  requireAcademic(rows.length <= classGradebookLimits.records, 'EXPORT_LIMIT');
  const identityColumns = ['行政班编码', '行政班名称', '学号', '姓名'];
  const offeringColumns = ['学期', '课程编号', '课程名称', '教学班号', '教学班名称'];
  const columns =
    query.report === 'roster'
      ? [...identityColumns, '在籍状态']
      : query.report === 'below-passing'
        ? [...identityColumns, ...offeringColumns, '状态', '课程总评', '及格线', '成绩版本']
        : [
            ...identityColumns,
            ...offeringColumns,
            '成绩类型',
            '活动名称',
            '活动版本',
            '状态',
            '得分',
            '满分',
            '成绩版本',
          ];
  const points = (value: number | null) => (value === null ? '' : (value / 100).toFixed(2));
  const lines = [columns.map(csvField).join(',')];
  for (const row of rows) {
    const student = [row.class_code, row.class_name, row.student_no, row.student_name];
    const offering = [
      row.term_name,
      row.course_code,
      row.course_name,
      row.offering_code,
      row.offering_name,
    ];
    const fields =
      query.report === 'roster'
        ? [...student, states[row.state]]
        : query.report === 'below-passing'
          ? [
              ...student,
              ...offering,
              row.score_points === null ? '总评未发布' : '未达标',
              points(row.score_points),
              points(query.passingPoints),
              row.grade_version,
            ]
          : [
              ...student,
              ...offering,
              kinds[row.kind],
              row.activity_title,
              row.activity_version,
              states[row.state],
              points(row.score_points),
              points(row.max_points),
              row.grade_version,
            ];
    lines.push(fields.map(csvField).join(','));
  }
  const csv = '\ufeff' + lines.join('\r\n') + '\r\n';
  requireAcademic(Buffer.byteLength(csv, 'utf8') <= classGradebookLimits.bytes, 'EXPORT_LIMIT');
  return csv;
}

import { validateRules, type CompletionRule } from '../progress/rules';
import { academicId, academicRevision, requireAcademic } from '../academic/model';
import { learningText } from '../learning/model';
export interface CurriculumUnit {
  id: string;
  title: string;
  kind: 'LECTURE' | 'ACTIVITY' | 'MATERIAL';
  target: string;
  progress?: CompletionRule;
}
export interface ChapterStudyPlan {
  objective?: string;
  deliverable?: string;
  criteria?: string;
  minutes?: number;
  device?: 'PHONE' | 'COMPUTER' | 'EITHER';
  reteaching?: {
    activityId: string;
    version: number;
    guidance: string;
  };
}

function validateStudyPlan(plan: unknown) {
  requireAcademic(!!plan && typeof plan === 'object' && !Array.isArray(plan));
  const entries = Object.entries(plan);
  requireAcademic(entries.length > 0);
  for (const [field, value] of entries) {
    if (field === 'objective' || field === 'deliverable' || field === 'criteria')
      learningText(value, 240);
    else if (field === 'minutes')
      requireAcademic(
        typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 1440,
      );
    else if (field === 'device')
      requireAcademic(value === 'PHONE' || value === 'COMPUTER' || value === 'EITHER');
    else if (field === 'reteaching') {
      requireAcademic(!!value && typeof value === 'object' && !Array.isArray(value));
      const plan = value as Record<string, unknown>;
      requireAcademic(Object.keys(plan).sort().join(',') === 'activityId,guidance,version');
      academicId(plan.activityId);
      curriculumVersion(plan.version);
      learningText(plan.guidance, 600);
    } else requireAcademic(false);
  }
}

export interface CurriculumChapter {
  id: string;
  title: string;
  units: CurriculumUnit[];
  studyPlan?: ChapterStudyPlan;
}
export type CurriculumCommand =
  | { type: 'SAVE_OUTLINE'; revision: string; chapters: CurriculumChapter[] }
  | { type: 'PUBLISH_OUTLINE'; revision: string }
  | { type: 'RESTORE_OUTLINE'; revision: string; version: number; reason: string }
  | {
      type: 'REPLACE_UNIT';
      revision: string;
      unitId: string;
      kind: CurriculumUnit['kind'];
      fromTarget: string;
      target: string;
      title: string;
    };
const outlineId = /^[0-9a-f]{8}-[0-9a-f]{4}-[47][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function curriculumVersion(value: unknown): number {
  requireAcademic(
    typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2147483647,
  );
  return value;
}

export function curriculumCommand(input: unknown): CurriculumCommand {
  requireAcademic(!!input && typeof input === 'object' && !Array.isArray(input));
  const v = input as Record<string, unknown>;
  academicRevision(v.revision);
  if (v.type === 'RESTORE_OUTLINE') {
    requireAcademic(Object.keys(v).sort().join(',') === 'reason,revision,type,version');
    curriculumVersion(v.version);
    learningText(v.reason, 240);
    return v as CurriculumCommand;
  }
  if (v.type === 'REPLACE_UNIT') {
    requireAcademic(
      Object.keys(v).sort().join(',') === 'fromTarget,kind,revision,target,title,type,unitId',
    );
    requireAcademic(typeof v.unitId === 'string' && outlineId.test(v.unitId));
    requireAcademic(v.kind === 'LECTURE' || v.kind === 'ACTIVITY' || v.kind === 'MATERIAL');
    const fromTarget = academicId(v.fromTarget),
      target = academicId(v.target);
    requireAcademic(fromTarget !== target);
    learningText(v.title, 120);
    return { ...v, fromTarget, target } as CurriculumCommand;
  }
  requireAcademic(v.type === 'SAVE_OUTLINE' || v.type === 'PUBLISH_OUTLINE');
  requireAcademic(
    Object.keys(v).sort().join(',') ===
      (v.type === 'SAVE_OUTLINE' ? 'chapters,revision,type' : 'revision,type'),
  );
  if (v.type === 'PUBLISH_OUTLINE') return v as CurriculumCommand;
  requireAcademic(Array.isArray(v.chapters) && v.chapters.length <= 50);
  const ids = new Set<string>();
  let total = 0;
  const unique = (id: unknown) => {
    requireAcademic(typeof id === 'string' && outlineId.test(id));
    requireAcademic(!ids.has(id));
    ids.add(id);
  };
  for (const chapter of v.chapters) {
    requireAcademic(!!chapter && typeof chapter === 'object' && !Array.isArray(chapter));
    requireAcademic(
      Object.keys(chapter).sort().join(',') ===
        (chapter.studyPlan === undefined ? 'id,title,units' : 'id,studyPlan,title,units'),
    );
    if (chapter.studyPlan !== undefined) validateStudyPlan(chapter.studyPlan);
    unique(chapter.id);
    learningText(chapter.title, 120);
    requireAcademic(Array.isArray(chapter.units));
    total += chapter.units.length;
    requireAcademic(total <= 200);
    for (const unit of chapter.units) {
      requireAcademic(!!unit && typeof unit === 'object' && !Array.isArray(unit));
      requireAcademic(
        Object.keys(unit).sort().join(',') ===
          (unit.progress === undefined ? 'id,kind,target,title' : 'id,kind,progress,target,title'),
      );
      unique(unit.id);
      learningText(unit.title, 120);
      academicId(unit.target);
      requireAcademic(['LECTURE', 'ACTIVITY', 'MATERIAL'].includes(unit.kind));
    }
    if (chapter.studyPlan?.reteaching) {
      requireAcademic(!!chapter.studyPlan.objective);
      requireAcademic(
        chapter.units.some(
          (unit: CurriculumUnit) =>
            unit.kind === 'ACTIVITY' && unit.target === chapter.studyPlan.reteaching.activityId,
        ),
      );
    }
  }
  validateRules((v.chapters as CurriculumChapter[]).flatMap((c) => c.units));
  return v as CurriculumCommand;
}

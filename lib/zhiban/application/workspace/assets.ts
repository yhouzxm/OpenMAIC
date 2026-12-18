import {
  academicId,
  academicRevision,
  academicText,
  requireAcademic,
} from '../../domain/academic/model';
import type { CurriculumChapter } from '../../domain/curriculum/model';
import type { AcademicContext } from '../academic/service';

export type TemplateScope = 'CHAPTER' | 'UNIT' | 'COURSE';
type Selection = { source: string; publication: number; scope: TemplateScope; selection: string };
export type AssetCommand = { target: string } & (
  | { action: 'LIBRARY'; q: string; after: string | null }
  | { action: 'RECEIPTS' }
  | ({ action: 'INSPECT' } & Selection)
  | ({ action: 'SAVE'; fingerprint: string } & Selection)
  | { action: 'PREVIEW'; template: string }
  | {
      action: 'IMPORT';
      template: string;
      revision: string;
      fingerprint: string;
      key: string;
      destination: string | null;
    }
);
export type NativePin = {
  resource: string;
  publication: string;
  version: number;
  title: string;
  pages: number;
  interactive: boolean;
  native?: boolean;
};
export interface TemplateContent {
  verify(context: AcademicContext, source: string, resource: string): Promise<NativePin>;
  stage(
    context: AcademicContext,
    source: string,
    target: string,
    items: (NativePin & { id: string })[],
    key: string,
  ): Promise<void>;
}
const outlineId = (v: unknown) => {
  requireAcademic(
    typeof v === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[47][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v),
  );
  return v;
};
export function assetCommand(input: unknown): AssetCommand {
  requireAcademic(input && typeof input === 'object' && !Array.isArray(input));
  const x = input as Record<string, unknown>;
  const keys = (...fields: string[]) =>
    requireAcademic(
      Object.keys(x).sort().join(',') === ['action', 'target', ...fields].sort().join(','),
    );
  const target = academicId(x.target),
    action = x.action;
  const fingerprint = () => {
    requireAcademic(typeof x.fingerprint === 'string' && /^[a-f0-9]{64}$/.test(x.fingerprint));
    return x.fingerprint;
  };
  if (action === 'LIBRARY') {
    keys('q', 'after');
    return {
      action,
      target,
      q: academicText(x.q, 120, true),
      after: x.after === null ? null : academicId(x.after),
    };
  }
  if (action === 'RECEIPTS') {
    keys();
    return { action, target };
  }
  if (action === 'PREVIEW') {
    keys('template');
    return { target, action, template: academicId(x.template) };
  }
  if (action === 'IMPORT') {
    keys('template', 'revision', 'key', 'fingerprint', 'destination');
    return {
      action,
      target,
      template: academicId(x.template),
      revision: academicRevision(x.revision),
      fingerprint: fingerprint(),
      key: outlineId(x.key),
      destination: x.destination === null ? null : outlineId(x.destination),
    };
  }
  requireAcademic(action === 'SAVE' || action === 'INSPECT');
  keys(
    'source',
    'publication',
    'scope',
    'selection',
    ...(action === 'SAVE' ? ['fingerprint'] : []),
  );
  const { scope, publication } = x;
  requireAcademic(scope === 'CHAPTER' || scope === 'UNIT' || scope === 'COURSE');
  requireAcademic(
    typeof publication === 'number' &&
      Number.isSafeInteger(publication) &&
      publication > 0 &&
      publication <= 2147483647,
  );
  if (scope === 'COURSE') requireAcademic(x.selection === '');
  const selection: Selection = {
    source: academicId(x.source),
    scope,
    publication,
    selection: scope === 'COURSE' ? '' : outlineId(x.selection),
  };
  return action === 'SAVE'
    ? { action, target, ...selection, fingerprint: fingerprint() }
    : { action, target, ...selection };
}

// Explicit allow-list: completion gates, old evidence pins and reteaching cohorts
// never become a rule in the receiving class.
export function selectedDesign(
  published: CurriculumChapter[],
  which: Pick<Selection, 'scope' | 'selection'>,
) {
  const rows: CurriculumChapter[] = [];
  const warnings = new Set<string>();
  for (const chapter of published) {
    if (which.scope === 'CHAPTER' && chapter.id !== which.selection) continue;
    const units = chapter.units.filter((u) => which.scope !== 'UNIT' || u.id === which.selection);
    if (which.scope === 'UNIT' && !units.length) continue;
    const plan = chapter.studyPlan;
    const studyPlan: CurriculumChapter['studyPlan'] = {};
    if (which.scope !== 'UNIT' && plan) {
      for (const field of ['criteria', 'deliverable', 'objective', 'device', 'minutes'] as const)
        if (plan[field] !== undefined) Object.assign(studyPlan, { [field]: plan[field] });
      if (plan.reteaching) warnings.add('补讲绑定须按目标班的新活动版本重新设置。');
    }
    if (units.some((u) => u.progress))
      warnings.add('完成规则及先修条件不随模板生效，请在目标班重新核对。');
    rows.push({
      id: chapter.id,
      title: chapter.title,
      ...(Object.keys(studyPlan).length ? { studyPlan } : {}),
      units: units.map(({ id, kind, title, target }) => ({ id, kind, title, target })),
    });
  }
  requireAcademic(rows.length > 0, 'NOT_FOUND');
  return { rows, warnings: [...warnings] };
}

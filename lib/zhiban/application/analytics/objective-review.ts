import { academicId, requireAcademic } from '../../domain/academic/model';
import { curriculumVersion } from '../../domain/curriculum/model';

export interface ObjectiveSelection {
  chapter: string;
  activity: string;
  publication: number;
  version: number;
  after: string | null;
  reviewOnly: boolean;
  comparison: boolean;
}

export function objectiveSelection(input: Record<string, string>): ObjectiveSelection | null {
  if (!Object.keys(input).length) return null;
  requireAcademic(
    Object.keys(input).every((key) =>
      ['chapter', 'activity', 'publication', 'version', 'after', 'review', 'comparison'].includes(
        key,
      ),
    ),
  );
  const chapter = input.chapter;
  requireAcademic(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[47][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(chapter),
  );
  const version = (value: string) => {
    requireAcademic(/^[1-9][0-9]{0,9}$/.test(value));
    return curriculumVersion(Number(value));
  };
  requireAcademic(input.review === undefined || input.review === '1');
  requireAcademic(
    input.comparison === undefined || (input.comparison === '1' && input.review === undefined),
  );
  return {
    chapter,
    activity: academicId(input.activity),
    publication: version(input.publication),
    version: version(input.version),
    after: input.after === undefined ? null : academicId(input.after),
    reviewOnly: input.review === '1',
    comparison: input.comparison === '1',
  };
}

export interface ObjectiveActivity {
  chapterId: string;
  chapterTitle: string;
  objective: string;
  criteria: string | null;
  activityId: string;
  activityType: string;
  title: string;
  version: number;
  thresholdBps: number | null;
}
interface PublishedScore {
  version: number;
  score: number;
  maximum: number;
  feedback: string;
  publishedAt: number;
}
interface ObjectiveSubmission {
  id: string;
  attempt: number;
  version: number;
  at: number;
  grade: PublishedScore | null;
}
export interface ObjectiveStudent {
  member: string;
  name: string | null;
  first: ObjectiveSubmission | null;
  latest: ObjectiveSubmission | null;
  feedbackBeforeRetry: boolean;
  scoreChange: number | null;
  belowThreshold: boolean;
  remediation: {
    id: string;
    state: string;
    outcome: string | null;
    reviewedAt: number | null;
  } | null;
  needsReview: boolean;
}
export interface ObjectiveReviewPage {
  publication: number;
  asOf: number;
  remediationAvailable: boolean;
  canManageContent: boolean;
  comparison: boolean;
  reteaching: { guidance: string; startedAt: number; publication: number } | null;
  targets: ObjectiveActivity[];
  selected: ObjectiveActivity | null;
  counts: {
    enrolled: number;
    submitted: number;
    graded: number;
    latestFeedback: number;
    retried: number;
    afterFeedback: number;
    improved: number;
    belowThreshold: number;
    remediation: number;
    needsReview: number;
    baseline: number;
    paired: number;
    ratedPairs: number;
  };
  students: ObjectiveStudent[];
  next: string | null;
}

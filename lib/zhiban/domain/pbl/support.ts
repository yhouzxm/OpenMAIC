import { parseMoment, type Moment } from './moments';
import { category, recoveryCommand } from './recovery';
import { academicId, academicRevision, requireAcademic } from '../academic/model';
import { exact } from '../quiz/model';
import { discussionText } from '../discussion/model';

export const supportTypes = [
  'LEARNING_MOMENT',
  'RECOVERY_STEP',
  'REQUEST_SUPPORT',
  'REPLY_SUPPORT',
  'CHECK_SUPPORT',
  'REVIEW_SUPPORT',
  'SET_SUPPORT_POLICY',
  'CHOOSE_SUPPORT',
  'SET_SUPPORT_ROUTE',
] as const;
export function isSupportType(type: unknown): boolean {
  return supportTypes.includes(type as (typeof supportTypes)[number]);
}
export type SupportCommand =
  | Moment
  | ReturnType<typeof recoveryCommand>
  | {
      type: 'SET_SUPPORT_POLICY';
      id: string;
      revision: string;
      enabled: boolean;
      stuckThreshold: number;
    }
  | {
      type: 'CHOOSE_SUPPORT';
      policyRevision: string;
      expectedRoute: 'NONE' | 'PEER' | 'TUTOR' | 'TEACHER';
      id: string;
      request: string;
      revision: string;
      choice: 'ACCEPT' | 'DECLINE' | 'TEACHER';
      message: string;
    }
  | {
      type: 'SET_SUPPORT_ROUTE';
      policyRevision: string;
      id: string;
      request: string;
      revision: string;
      route: 'NONE' | 'PEER' | 'TUTOR' | 'TEACHER';
      message: string;
    }
  | {
      type: 'REVIEW_SUPPORT';
      submission?: string;
      minutes?: number;
      id: string;
      request: string;
      revision: string;
      outcome: 'CONFIRMED' | 'FOLLOW_UP';
      message: string;
    }
  | {
      type: 'REQUEST_SUPPORT';
      id: string;
      milestone: string;
      moment: 'START' | 'FEEDBACK' | 'RETRY' | 'OTHER';
      difficulty: string;
      category?: string | null;
      confidence: 'LOW' | 'UNSURE' | 'READY';
      preference: 'EXAMPLE' | 'TUTOR' | 'TEACHER';
    }
  | { type: 'REPLY_SUPPORT'; id: string; request: string; revision: string; message: string }
  | {
      type: 'CHECK_SUPPORT';
      id: string;
      request: string;
      revision: string;
      outcome: 'RESUMED' | 'STUCK';
      confidence?: 'LOW' | 'UNSURE' | 'READY';
      message: string;
    };
export function supportCommand(x: Record<string, unknown>): SupportCommand {
  const type = x.type;
  if (type === 'LEARNING_MOMENT') return parseMoment(x);
  if (type === 'RECOVERY_STEP') return recoveryCommand(x);
  if (type === 'SET_SUPPORT_POLICY') {
    exact(x, ['type', 'id', 'revision', 'enabled', 'stuckThreshold']);
    requireAcademic(
      typeof x.enabled === 'boolean' &&
        Number.isInteger(x.stuckThreshold) &&
        Number(x.stuckThreshold) >= 1 &&
        Number(x.stuckThreshold) <= 5,
    );
    requireAcademic(
      typeof x.revision === 'string' &&
        (x.revision === '0' || /^[1-9][0-9]{0,14}$/.test(x.revision)),
    );
    return { ...x, id: academicId(x.id) } as SupportCommand;
  }
  if (type === 'CHOOSE_SUPPORT' || type === 'SET_SUPPORT_ROUTE') {
    exact(x, [
      'type',
      'id',
      'request',
      'revision',
      'message',
      'policyRevision',
      ...(type === 'CHOOSE_SUPPORT' ? ['expectedRoute'] : []),
      type === 'CHOOSE_SUPPORT' ? 'choice' : 'route',
    ]);
    requireAcademic(
      type === 'CHOOSE_SUPPORT'
        ? ['ACCEPT', 'DECLINE', 'TEACHER'].includes(x.choice as string)
        : ['NONE', 'PEER', 'TUTOR', 'TEACHER'].includes(x.route as string),
    );
    requireAcademic(
      typeof x.policyRevision === 'string' && /^(0|[1-9][0-9]{0,14})$/.test(x.policyRevision),
    );
    if (type === 'CHOOSE_SUPPORT')
      requireAcademic(['NONE', 'PEER', 'TUTOR', 'TEACHER'].includes(x.expectedRoute as string));
    return {
      ...x,
      id: academicId(x.id),
      request: academicId(x.request),
      revision: academicRevision(x.revision),
      message: discussionText(x.message, 2000),
    } as SupportCommand;
  }

  if (type === 'REQUEST_SUPPORT') {
    exact(x, [
      'type',
      'id',
      'milestone',
      'moment',
      'difficulty',
      'confidence',
      'preference',
      ...(Object.hasOwn(x, 'category') ? ['category'] : []),
    ]);
    requireAcademic(typeof x.milestone === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x.milestone));
    requireAcademic(['START', 'FEEDBACK', 'RETRY', 'OTHER'].includes(x.moment as string));
    requireAcademic(['LOW', 'UNSURE', 'READY'].includes(x.confidence as string));
    requireAcademic(['EXAMPLE', 'TUTOR', 'TEACHER'].includes(x.preference as string));
    return {
      ...x,
      id: academicId(x.id),
      difficulty: discussionText(x.difficulty, 1000),
      ...(Object.hasOwn(x, 'category') ? { category: category(x.category) } : {}),
    } as SupportCommand;
  }
  requireAcademic(
    type === 'REPLY_SUPPORT' || type === 'CHECK_SUPPORT' || type === 'REVIEW_SUPPORT',
  );
  exact(
    x,
    type === 'REPLY_SUPPORT'
      ? ['type', 'id', 'request', 'revision', 'message']
      : [
          'type',
          'id',
          'request',
          'revision',
          'outcome',
          'message',
          ...(type === 'REVIEW_SUPPORT'
            ? ['submission', 'minutes'].filter((k) => Object.hasOwn(x, k))
            : []),
          ...(type === 'CHECK_SUPPORT' && Object.hasOwn(x, 'confidence') ? ['confidence'] : []),
        ],
  );
  if (type === 'REVIEW_SUPPORT' && Object.hasOwn(x, 'submission')) academicId(x.submission);
  if (type === 'REVIEW_SUPPORT' && Object.hasOwn(x, 'minutes'))
    requireAcademic(
      Number.isInteger(x.minutes) && Number(x.minutes) > 0 && Number(x.minutes) <= 1440,
    );
  if (Object.hasOwn(x, 'confidence'))
    requireAcademic(['LOW', 'UNSURE', 'READY'].includes(x.confidence as string));
  if (type === 'CHECK_SUPPORT') requireAcademic(['RESUMED', 'STUCK'].includes(x.outcome as string));
  if (type === 'REVIEW_SUPPORT')
    requireAcademic(['CONFIRMED', 'FOLLOW_UP'].includes(x.outcome as string));
  return {
    ...x,
    id: academicId(x.id),
    request: academicId(x.request),
    revision: academicRevision(x.revision),
    message: discussionText(x.message, 2000),
  } as SupportCommand;
}

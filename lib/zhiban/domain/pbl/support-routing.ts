/** Teaching support states derived from explicit learner reports and teacher review. */
export type SupportRoute = 'NONE' | 'PEER' | 'TUTOR' | 'TEACHER';
export interface SupportPolicy {
  revision: string;
  enabled: boolean;
  stuckThreshold: number;
}
export interface SupportHistory {
  id: string;
  action: string;
  at: string;
  message: string;
  outcome?: string;
  confidence?: string;
  choice?: string;
  move?: string;
  route?: SupportRoute;
  actor?: string;
  policyRevision?: string;
}
export function supportRouting(
  facts: { preference: string; confidence: string },
  history: SupportHistory[],
  policy: SupportPolicy,
) {
  const restart = history
    .filter(
      (h) =>
        h.action === 'RECOVERY_STEP' &&
        ['OFFER', 'CORRECT', 'PAUSE', 'STOP'].includes(h.move ?? ''),
    )
    .at(-1);
  const current = history.filter((h) => !restart || h.id > restart.id);
  const reports = current.filter((h) => h.action === 'CHECK_SUPPORT');
  const latestReport = reports.at(-1);
  const latestReview = current.filter((h) => h.action === 'REVIEW_SUPPORT').at(-1);
  const choice = history.filter((h) => h.action === 'CHOOSE_SUPPORT').at(-1);
  const directTeacher =
    choice?.choice === 'TEACHER' &&
    (!latestReview || choice.id > latestReview.id) &&
    (!latestReport || choice.id > latestReport.id);
  const resolved =
    latestReview?.outcome === 'CONFIRMED' &&
    (!latestReport || latestReview.id > latestReport.id) &&
    !directTeacher;
  const resumed = latestReport?.outcome === 'RESUMED';
  let route: SupportRoute = 'NONE';
  const reasons: string[] = [];
  if (directTeacher) {
    route = 'TEACHER';
    reasons.push('学员主动请求教师帮助');
  } else if (resolved) reasons.push('教师已对照后续作品确认可以继续');
  else if (
    resumed &&
    (!latestReview || latestReport!.id > latestReview.id || latestReview.outcome !== 'FOLLOW_UP')
  )
    reasons.push('学员表示已能继续，等待后续作品复核');
  else if (
    facts.preference === 'TEACHER' ||
    history.some((h) => h.action === 'CHOOSE_SUPPORT' && h.choice === 'TEACHER')
  ) {
    route = 'TEACHER';
    reasons.push('学员主动请求教师帮助');
  } else if (latestReview?.outcome === 'FOLLOW_UP') {
    route = 'TEACHER';
    reasons.push('教师对照作品后要求继续跟进');
  } else if (policy.enabled) {
    const stuck = reports.filter((h) => h.outcome === 'STUCK').length;
    if (stuck >= policy.stuckThreshold) {
      route = 'TEACHER';
      reasons.push(
        `学员已有 ${stuck} 次反馈仍有困难，达到本组 ${policy.stuckThreshold} 次的接手条件`,
      );
    } else if (
      facts.preference === 'TUTOR' ||
      (latestReport?.confidence ?? facts.confidence) === 'LOW'
    ) {
      route = 'TUTOR';
      reasons.push(facts.preference === 'TUTOR' ? '学员选择知识辅导' : '学员表示对下一步把握较低');
    } else {
      route = 'PEER';
      reasons.push('先协助梳理已尝试的方法和可做的下一步');
    }
  } else reasons.push('教师尚未开启本组分级建议，可继续联系教师');
  const decision = history.filter((h) => h.action === 'SET_SUPPORT_ROUTE').at(-1);
  const newEvidence = history.some(
    (h) =>
      decision &&
      h.id > decision.id &&
      (h === restart ||
        ['CHECK_SUPPORT', 'REVIEW_SUPPORT'].includes(h.action) ||
        (h.action === 'CHOOSE_SUPPORT' && h.choice === 'TEACHER')),
  );
  const decisionCurrent =
    !!decision && decision.policyRevision === policy.revision && !newEvidence && !resolved;
  if (decisionCurrent) {
    route = decision.route!;
    reasons.splice(0, reasons.length, `教师审阅：${decision.message}`);
  }
  return {
    route,
    reasons,
    policyRevision: policy.revision,
    resolved,
    resumed,
    teacher: decisionCurrent && route === 'TEACHER' ? decision.actor : null,
    decisionStale: !!decision && !decisionCurrent,
    declined:
      choice?.choice === 'DECLINE' &&
      choice.policyRevision === policy.revision &&
      (!decision || choice.id > decision.id) &&
      (!latestReport || choice.id > latestReport.id) &&
      (!latestReview || choice.id > latestReview.id),
  };
}

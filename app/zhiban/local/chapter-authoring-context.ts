const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Carry navigation context through the native editor. Each host still checks its own access. */
export function chapterAuthoringContext(query: URLSearchParams) {
  const tenant = query.get('tenant');
  const offering = query.get('offering');
  const course = query.get('returnCourse');
  const chapter = query.get('returnChapter');
  if (
    !tenant ||
    !offering ||
    !course ||
    !chapter ||
    ![tenant, offering, course, chapter].every((value) => uuid.test(value)) ||
    ['tenant', 'offering', 'returnCourse', 'returnChapter'].some(
      (key) => query.getAll(key).length !== 1,
    )
  )
    return null;
  const base = `/zhiban/teacher/courses/${course}?space=${tenant}&offering=${offering}`;
  const activity = query.getAll('chapterActivity').length === 1 && query.get('chapterActivity');
  const isPbl = activity === 'pbl';
  const isInteractive = activity === 'interactive';
  return {
    isPbl,
    isInteractive,
    suffix: `&returnCourse=${course}&returnChapter=${chapter}${isPbl || isInteractive ? '&chapterActivity=' + activity : ''}`,
    back: `${base}#chapter-${chapter}`,
    attach(resource: string) {
      return uuid.test(resource)
        ? `${base}#attach-${chapter}-LECTURE-${resource}`
        : `${base}#chapter-${chapter}`;
    },
  };
}

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const fragment = new RegExp(
  `^#lecture-(${uuid})-(${uuid})-p([1-9][0-9]?)(?:-h([1-9][0-9]{0,3}))?$`,
);

export function readLectureShare(hash: string) {
  const parts = fragment.exec(hash);
  if (!parts || Number(parts[3]) > 32 || Number(parts[4]) > 2000) return null;
  return {
    resource: parts[1],
    publication: parts[2],
    page: Number(parts[3]) - 1,
    heading: parts[4] ? Number(parts[4]) - 1 : undefined,
  };
}

export function lectureShareHref(
  tenant: string,
  offering: string,
  resource: string,
  publication: string,
  page: number,
  heading?: number,
) {
  const query = new URLSearchParams({ tenant, offering });
  return `/zhiban/content?${query}#lecture-${resource}-${publication}-p${page + 1}${heading === undefined ? '' : `-h${heading + 1}`}`;
}

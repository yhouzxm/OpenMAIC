import { requireAcademic } from '../academic/model';
/** Optional source contacts; omitted/blank values never erase existing directory data. */
export function importedContact(phone: unknown, email: unknown) {
  const text = (value: unknown, max: number) => {
    requireAcademic(value === undefined || typeof value === 'string');
    const v = (value as string | undefined)?.trim() || null;
    requireAcademic(v === null || (v.length <= max && !/[\x00-\x1f\x7f]/.test(v)));
    return v;
  };
  const p = text(phone, 32),
    e = text(email, 254);
  requireAcademic(p === null || /^[+0-9][0-9 ()-]{2,31}$/.test(p));
  requireAcademic(e === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
  return { phone: p, email: e };
}

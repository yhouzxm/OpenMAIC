import { academicId, academicRevision, requireAcademic } from '../academic/model';
import { importedIdentitySummary } from '../onboarding/birth-password';
import { importedContact } from '../onboarding/imported-contact';
export const documentTypes = [
  '',
  '身份证',
  '护照',
  '港澳居民来往内地通行证',
  '台湾居民来往大陆通行证',
  '港澳台居民居住证',
  '其他',
] as const;
type DocumentType = (typeof documentTypes)[number];

export type ProfileCommand =
  | { type: 'SAVE_AVATAR'; revision: string | null; png: string | null }
  | {
      type: 'SAVE_PROFILE';
      revision: string | null;
      displayName: string;
      email: string;
      qq: string;
      wechat: string;
      bio: string;
    }
  | {
      type: 'SAVE_DIRECTORY';
      membershipId: string;
      revision: string | null;
      formalName: string;
      studentNo: string;
      employeeNo: string;
      documentType?: DocumentType;
      documentNumberMask?: string;
      phone?: string;
      email?: string;
    };
function text(value: unknown, max: number, empty = true, multiline = false): string {
  requireAcademic(typeof value === 'string');
  const v = value.trim();
  requireAcademic(v.isWellFormed() && v.length <= max && (empty || v.length > 0));
  requireAcademic(
    !(multiline ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/).test(
      v,
    ),
  );
  return v;
}
export function profileCommand(input: unknown): ProfileCommand {
  requireAcademic(!!input && typeof input === 'object' && !Array.isArray(input));
  const v = input as Record<string, unknown>;
  requireAcademic(
    v.type === 'SAVE_PROFILE' || v.type === 'SAVE_DIRECTORY' || v.type === 'SAVE_AVATAR',
  );
  if (v.type === 'SAVE_AVATAR') {
    requireAcademic(
      Object.keys(v).length === 3 && Object.hasOwn(v, 'revision') && Object.hasOwn(v, 'png'),
    );
    requireAcademic(
      v.png === null ||
        (typeof v.png === 'string' &&
          v.png.length <= 16384 &&
          /^[A-Za-z0-9+/]+={0,2}$/.test(v.png)),
    );
    return {
      type: 'SAVE_AVATAR',
      revision: v.revision === null ? null : academicRevision(v.revision),
      png: v.png as string | null,
    };
  }
  const fields =
    v.type === 'SAVE_PROFILE'
      ? ['type', 'revision', 'displayName', 'email', 'qq', 'wechat', 'bio']
      : ['type', 'revision', 'membershipId', 'formalName', 'studentNo', 'employeeNo'];
  const editingDirectory = v.type === 'SAVE_DIRECTORY';
  const optional = ['documentType', 'documentNumber', 'phone', 'email'];
  if (editingDirectory) fields.push(...optional.filter((k) => Object.hasOwn(v, k)));
  requireAcademic(
    Object.keys(v).length === fields.length && fields.every((k) => Object.hasOwn(v, k)),
  );
  const revision = v.revision === null ? null : academicRevision(v.revision);
  if (v.type === 'SAVE_PROFILE') {
    const email = text(v.email, 254);
    requireAcademic(email === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
    return {
      type: v.type,
      revision,
      displayName: text(v.displayName, 120, false),
      email,
      qq: text(v.qq, 32),
      wechat: text(v.wechat, 100),
      bio: text(v.bio, 2000, true, true),
    };
  }
  const number = (n: unknown) => {
    const s = text(n, 64);
    requireAcademic(s === '' || /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(s));
    return s;
  };
  const documentType = v.documentType as DocumentType | undefined;
  requireAcademic(
    !Object.hasOwn(v, 'documentType') || documentTypes.includes(documentType as DocumentType),
  );
  let documentNumberMask: string | undefined;
  if (Object.hasOwn(v, 'documentNumber')) {
    requireAcademic(documentType);
    const number = text(v.documentNumber, 64, false);
    if (documentType === '身份证') {
      const identity = importedIdentitySummary(documentType, number);
      requireAcademic(identity);
      documentNumberMask = identity.identityNumberMask;
    } else {
      requireAcademic(/^[A-Za-z0-9][A-Za-z0-9.-]{0,63}$/.test(number));
      const shown = Math.min(4, Math.max(0, number.length - 4));
      documentNumberMask = '****' + number.slice(number.length - shown).toUpperCase();
    }
  }
  const contacts = importedContact(v.phone, v.email);
  return {
    type: v.type,
    revision,
    ...(documentType === undefined ? {} : { documentType }),
    ...(documentNumberMask === undefined ? {} : { documentNumberMask }),
    ...(Object.hasOwn(v, 'phone') ? { phone: contacts.phone ?? '' } : {}),
    ...(Object.hasOwn(v, 'email') ? { email: contacts.email ?? '' } : {}),
    membershipId: academicId(v.membershipId),
    formalName: text(v.formalName, 120, false),
    studentNo: number(v.studentNo),
    employeeNo: number(v.employeeNo),
  };
}

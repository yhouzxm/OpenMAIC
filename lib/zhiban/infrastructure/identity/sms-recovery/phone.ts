import { createHmac } from 'node:crypto';

export function mainlandMobile(value: unknown) {
  return typeof value === 'string' && /^(?:\+86)?1[3-9][0-9]{9}$/.test(value.trim())
    ? value.trim().slice(-11)
    : null;
}

export function verifiedPhoneDigest(key: Uint8Array, phone: string) {
  return createHmac('sha256', key)
    .update(JSON.stringify(['phone', phone]))
    .digest('hex');
}

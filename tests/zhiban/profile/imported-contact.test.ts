import { expect, it } from 'vitest';
import { importedContact } from '@/lib/zhiban/domain/onboarding/imported-contact';
it('accepts optional contacts without making blanks into erasing writes', () => {
  expect(importedContact(undefined, '')).toEqual({ phone: null, email: null });
  expect(importedContact(' +86 13800000000 ', ' teacher@example.edu ')).toEqual({
    phone: '+86 13800000000',
    email: 'teacher@example.edu',
  });
});
it('rejects malformed and non-text contact data before account mutation', () => {
  for (const [phone, email] of [
    [123, ''],
    ['abc', ''],
    ['13800000000', 'invalid'],
    ['', 'a\n@example.edu'],
    ['', 'a'.repeat(255) + '@example.edu'],
  ])
    expect(() => importedContact(phone, email)).toThrow();
});

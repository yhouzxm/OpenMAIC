/** Derive only from a valid 18-digit mainland identity card. Never persist the number. */
export function birthPassword(type: unknown, number: unknown): string | null {
  if (
    typeof type !== 'string' ||
    typeof number !== 'string' ||
    !['身份证', '居民身份证', '中华人民共和国居民身份证'].includes(type) ||
    !/^[1-9][0-9]{16}[0-9Xx]$/.test(number)
  )
    return null;
  const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
  const sum = weights.reduce((total, weight, index) => total + Number(number[index]) * weight, 0);
  if (number[17].toUpperCase() !== '10X98765432'[sum % 11]) return null;
  const birth = number.slice(6, 14);
  const iso = birth.slice(0, 4) + '-' + birth.slice(4, 6) + '-' + birth.slice(6);
  const date = new Date(iso);
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== iso || +date > Date.now())
    return null;
  return 'Ouchn@' + birth;
}

/** Directory display only: never retain the raw identity number or its birth date. */
export function importedIdentitySummary(type: unknown, number: unknown) {
  if (!birthPassword(type, number)) return null;
  const value = (number as string).toUpperCase();
  return {
    identityType: '身份证',
    identityNumberMask: value.slice(0, 4) + '*'.repeat(10) + value.slice(-4),
  };
}

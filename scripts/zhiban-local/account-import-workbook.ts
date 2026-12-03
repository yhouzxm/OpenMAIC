import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const headers = [
  '所属机构',
  '姓名',
  '登录名',
  '手机号',
  '邮箱',
  '证件类型',
  '证件号码',
  '身份',
  '状态',
];
const identityTypes = new Set(['身份证', '居民身份证', '中华人民共和国居民身份证']);
const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];

function birthDate(type: string, number: string) {
  if (!identityTypes.has(type) || !/^[1-9][0-9]{16}[0-9Xx]$/.test(number)) return null;
  const sum = weights.reduce((total, weight, index) => total + Number(number[index]) * weight, 0);
  if (number[17].toUpperCase() !== '10X98765432'[sum % 11]) return null;
  const date = number.slice(6, 14);
  const iso = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`;
  const parsed = new Date(iso);
  if (
    !Number.isFinite(+parsed) ||
    parsed.toISOString().slice(0, 10) !== iso ||
    +parsed > Date.now()
  )
    return null;
  return date;
}

export function readAccountWorkbook(bytes: Buffer, key: string) {
  const xlsx = require(resolve('app/zhiban/local/imports-sheetjs.js'));
  const fileType = bytes.subarray(0, 8).toString('hex');
  if (
    bytes.length > 8 * 1024 * 1024 ||
    !(
      fileType.startsWith('504b0304') ||
      fileType === 'd0cf11e0a1b11ae1' ||
      ([9, 25, 41, 73].includes(bytes[0]) && bytes[1] === 0)
    )
  )
    throw Error('Excel workbook required');
  const book = xlsx.read(bytes, { sheets: 0, cellHTML: false });
  if (fileType.startsWith('504b0304') && book.bookType !== 'xlsx')
    throw Error('Unsupported account workbook');
  const sheet = book.Sheets[book.SheetNames[0]];
  const range = xlsx.utils.decode_range(sheet['!fullref'] || sheet['!ref']);
  if (range.e.r < 1 || range.e.c !== headers.length - 1)
    throw Error('Account workbook dimensions rejected');
  const cell = (r: number, c: number) => sheet[xlsx.utils.encode_cell({ r, c })];
  if (
    !headers.every(
      (header, c) =>
        (cell(0, c)?.v === header ||
          (c === 2 && ['学号', '工号', '学号／工号', '学号/工号'].includes(cell(0, c)?.v))) &&
        !cell(0, c)?.f,
    )
  )
    throw Error('Account workbook headers rejected');
  const rows = new Map<
    string,
    { organization: string; name: string; role: string; password: string | null }
  >();
  for (let r = 1; r <= range.e.r; r++) {
    const cells = headers.map((_, c) => cell(r, c));
    if (cells.every((entry) => entry?.v === undefined || entry.v === '')) continue;
    if (cells.some((entry) => entry?.f || entry?.F || entry?.t === 'e'))
      throw Error('Fixed workbook cell values required');
    const [organization, name, login, , , type, number, role, status] = cells.map((entry) =>
      typeof entry?.v === 'string' ? entry.v.trim() : '',
    );
    const id = login.toLowerCase();
    if (
      !organization ||
      !name ||
      !/^@?[a-z0-9][a-z0-9._-]{0,62}$/.test(id) ||
      rows.has(id) ||
      !['学生', '教师'].includes(role) ||
      status !== '正常'
    )
      throw Error('Account workbook row rejected');
    const date = birthDate(type, number);
    rows.set(id, {
      organization,
      name,
      role: role === '学生' ? 'STUDENT' : 'TEACHER',
      password: date ? 'Ouchn@' + date : null,
    });
  }
  return { pin: createHmac('sha256', key).update(bytes).digest('hex'), rows };
}

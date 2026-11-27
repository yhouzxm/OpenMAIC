import { lstat } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import {
  privateBytes,
  privateDirectory,
  saveJson,
} from '@/lib/zhiban/infrastructure/production/files';
import { withAccountControl } from './account-control';
import { applyLocalAccountBatch, reviewLocalAccountBatch } from './account-batch';

async function main() {
  const [action, source, output, workbookFile, ...extra] = process.argv.slice(2);
  if (
    !['review', 'apply'].includes(action) ||
    !source ||
    !output ||
    extra.length ||
    ![source, output, ...(workbookFile ? [workbookFile] : [])].every(
      (file) => isAbsolute(file) && resolve(file) === file,
    )
  )
    throw Error(
      'Usage: approve-account-batch.ts review|apply ABSOLUTE_INPUT ABSOLUTE_NEW_OUTPUT [ABSOLUTE_EXCEL]',
    );

  await privateDirectory(dirname(output));
  const existing = await lstat(output).catch((error) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (existing) throw Error('Output already exists');
  const file = await lstat(source);
  if (!file.isFile() || file.uid !== process.getuid?.() || file.mode & 0o077)
    throw Error('Private input required');
  const input: unknown = JSON.parse((await privateBytes(source)).toString());
  let workbook: Buffer | undefined;
  if (workbookFile) {
    const info = await lstat(workbookFile);
    if (
      !info.isFile() ||
      info.uid !== process.getuid?.() ||
      info.mode & 0o077 ||
      info.size > 8 * 1024 * 1024
    )
      throw Error('Private Excel workbook required');
    workbook = await privateBytes(workbookFile);
  }
  if (action === 'review') {
    const report = await withAccountControl((cfg, pools) =>
      reviewLocalAccountBatch(cfg, pools, input, workbook),
    );
    await saveJson(output, report, true);
    console.log(JSON.stringify({ status: 'REVIEW_REQUIRED', count: report.rows.length, output }));
  } else {
    const report = await withAccountControl((cfg, pools) =>
      applyLocalAccountBatch(cfg, pools, input, workbook),
    );
    await saveJson(output, report, true);
    const remaining = report.rows.filter(
      (row) =>
        !['READY', 'INITIAL_PASSWORD_SET', 'ALREADY_CLAIMED', 'NOT_APPROVED'].includes(row.status),
    ).length;
    console.log(JSON.stringify({ status: remaining ? 'PARTIAL' : 'COMPLETE', remaining, output }));
    if (remaining) process.exitCode = 2;
  }
}
void main().catch(() => {
  console.error(
    'LOCAL batch refused or result unconfirmed. Review the original request statuses before retrying.',
  );
  process.exitCode = 1;
});

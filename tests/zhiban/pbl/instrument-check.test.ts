import { it, expect } from 'vitest';
import { instrumentCheck } from '@/lib/zhiban/domain/pbl/study';
it('suppresses small or invalid cohorts, accounts for reverse items and undefined variance', () => {
  const items = [
    { id: 'x', prompt: 'a', reverse: false },
    { id: 'y', prompt: 'b', reverse: true },
  ];
  const rows = [1, 2, 3, 4, 5].map((x) => ({ x, y: 6 - x }));
  expect(instrumentCheck(items, rows)).toEqual({ n: 5, constant: 0, alpha: 1 });
  expect(instrumentCheck(items, [...rows.slice(1), { x: 6, y: 2 }, { x: 1 }])).toBeNull();
  expect(
    instrumentCheck(
      items,
      rows.map((r) => ({ ...r, y: r.x })),
    )?.alpha,
  ).toBeNull();
  expect(
    instrumentCheck(
      items,
      rows.map((r) => ({ ...r, y: 3 })),
    )?.constant,
  ).toBe(1);
  expect(
    instrumentCheck(
      items.slice(0, 1),
      rows.map(({ x }) => ({ x })),
    )?.alpha,
  ).toBeNull();
});

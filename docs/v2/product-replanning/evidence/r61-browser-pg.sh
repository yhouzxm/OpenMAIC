#!/usr/bin/env bash
set -euo pipefail
# Inject extra unit checks into the unchanged R4.1 journey.
python3 - <<'PYTHON' | bash
from pathlib import Path
source = Path('docs/v2/product-replanning/evidence/r41-browser-pg.sh').read_text()
marker = "  await board.getByLabel('记录来源').selectOption('B');"
assert source.count(marker) == 1
review="  await click(reviewed, '进入个人迁移');"
assert source.count(review)==1
source=source.replace(review, '''  await expect(reviewed.locator('.pbl-board')).toContainText('请补充核对单位的方法');
  await expect(reviewed.getByText('核对已评价作品')).toHaveCount(1);
  console.log('PASS voltage conversion, incompatible units, published evaluation linked to original work');
''' + review)
print(source.replace(marker, '''  await board.getByLabel('读数单位').selectOption('scale');
  await board.getByLabel('第二次读数').fill('22000');
  await click(board, '运行模拟');
  await expect(board.locator('output')).toContainText('22000 mV = 22 V');
  await expect(board.locator('output')).toContainText('与预期一致');
  await board.getByLabel('读数单位').selectOption('incompatible');
  await expect(board.getByText('追加模拟记录')).toBeDisabled();
  await click(board, '运行模拟');
  await expect(board.locator('output')).toContainText('不能相减');
  await board.getByLabel('读数单位').selectOption('same');
  await board.getByLabel('第二次读数').fill('22');
''' + marker))
PYTHON

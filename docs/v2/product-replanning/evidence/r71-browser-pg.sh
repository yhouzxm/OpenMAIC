#!/usr/bin/env bash
# Extend the established R4.1 journey without changing its original evidence.
set -euo pipefail
unset R41_ANSWER
dir=docs/v2/product-replanning/evidence
sed -e '/const hash = .*group-/r docs/v2/product-replanning/evidence/r71-moments.inc.js' \
    -e '/const reviewed = await open/a\  await verifyFeedback(reviewed);' \
    -e '/await reviewed.close();/r docs/v2/product-replanning/evidence/r71-cohort.inc.js' \
    -e '/assert.deepEqual(errors/i\  await revoke();' \
    -e '/errors.push(e.message);$/a\      console.error(e);' "$dir/r41-browser-pg.sh" | bash -eo pipefail

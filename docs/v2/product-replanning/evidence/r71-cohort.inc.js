// This file runs only in the temporary cluster opened by r71-browser-pg.sh.
const volunteers = Array.from({ length: 5 }, () => ({ ...a, membershipId: id() }));
await c.query('RESET ROLE');
for (const who of volunteers) {
  await c.query('INSERT INTO zhiban_identity.memberships VALUES($1,$2)', [
    tenantId,
    who.membershipId,
  ]);
  await c.query("INSERT INTO zhiban_academic.enrollments VALUES($1,$2,$3,$4,1,NULL,'ACTIVE')", [
    tenantId,
    id(),
    source,
    who.membershipId,
  ]);
}
await c.query('SET ROLE zhiban_academic_runtime');
const cohortDb = new PblPgTransaction(c, async (m) =>
  assert(volunteers.some((w) => w.membershipId === m)),
);
const actAs = async (who, command) => {
  await c.query('BEGIN');
  try {
    const out = await cohortDb.execute(who, source, pblCommand(command), id());
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  }
};
const team = await actAs(prof, {
  type: 'CREATE_GROUP',
  projectId: project.id,
  name: '合成研究组',
  members: volunteers.map((w) => w.membershipId),
});
const cohortRead = (who, kind = 'STUDY') =>
  cohortDb.read(who, source, { kind, group: team.id, after: null });
const nextStudy = await actAs(prof, { ...create, id: team.id, revision: '1' });
const ref = { id: team.id, study: nextStudy.study };
const asTeacher = async (fields) =>
  actAs(prof, { ...ref, revision: (await cohortRead(prof)).study.revision, ...fields });
await asTeacher({ type: 'SET_STUDY_ARM', arm: 'USUAL' });
for (const who of volunteers)
  await actAs(who, { ...ref, type: 'STUDY_CONSENT', armRevision: '1', revision: '1' });
await asTeacher({ type: 'SET_STUDY_PHASE', phase: 'ACTIVE' });
for (const who of volunteers) {
  const put = async (decision, ratings) =>
    actAs(who, {
      ...attempt,
      id: team.id,
      decision,
      ratings,
      token: (await cohortRead(who, 'DETAIL')).moments.token,
    });
  await put('BEGIN', null);
  const received = await put('ANSWER', attempt.ratings);
  await actAs(who, { ...share, ...ref, sample: received.id });
}
assert.equal((await cohortRead(prof)).moments, undefined);
await asTeacher({ type: 'SET_STUDY_PHASE', phase: 'POST' });
await asTeacher({ type: 'SET_STUDY_PHASE', phase: 'CLOSED' });
const aggregate = await cohortRead(prof);
assert.equal(aggregate.participants, 5);
assert.deepEqual(aggregate.moments[0], { stage: 'START', n: 5, ...attempt.ratings });
assert.equal(aggregate.pairedMoments, null);
assert(!JSON.stringify(aggregate.rows).includes('mood'));
await actAs(volunteers[0], { ...ref, type: 'STUDY_WITHDRAW', revision: '2' });
const suppressed = await cohortRead(prof);
assert.equal(suppressed.participants, 4);
assert.deepEqual(suppressed.moments[0], { stage: 'START', n: null });
assert.notEqual(suppressed.datasetDigest, aggregate.datasetDigest);
console.log(
  'PASS study aggregate only at close, 5 donors -> withdraw -> 4 suppressed, no individual EMA data in rows',
);

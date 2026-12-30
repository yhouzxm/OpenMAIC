const view = (who, kind = 'DETAIL') => db.read(who, source, { kind, group: g.id, after: null });
const research = (who) => view(who, 'STUDY');
const create = {
  type: 'CREATE_STUDY',
  id: g.id,
  revision: '0',
  moments: true,
  title: '合成项目观察',
  purpose: '技术验证',
  invitation: '自愿参与，可退出',
  instrument: '合成观察项目',
  items: [{ id: 'q1', prompt: '我能继续', reverse: false }],
  plan: {
    version: 'v1',
    dimensions: ['HELP'],
    condition: 'USUAL',
    scope: '合成课程',
    retention: '隔离验证结束销毁',
    limits: '不能推断因果',
    approved: true,
  },
};
await send(prof, create);
const study = (await research(prof)).study.id;
const advance = async (phase) =>
  send(prof, {
    type: 'SET_STUDY_PHASE',
    id: g.id,
    study,
    phase,
    revision: (await research(prof)).study.revision,
  });
await send(prof, {
  type: 'SET_STUDY_ARM',
  id: g.id,
  study,
  arm: 'USUAL',
  revision: (await research(prof)).study.revision,
});
for (const who of [a, b]) {
  const r = await research(who);
  await send(who, {
    type: who === a ? 'STUDY_CONSENT' : 'STUDY_DECLINE',
    id: g.id,
    study,
    revision: r.study.phaseRevision,
    armRevision: r.arm.revision,
  });
}
await advance('ACTIVE');
const m0 = (await view(a)).moments;
assert.equal(m0.stage, 'START');
const attempt = {
  type: 'LEARNING_MOMENT',
  id: g.id,
  token: m0.token,
  decision: 'ANSWER',
  ratings: { confidence: 2, mood: 3, difficulty: 5 },
};
for (const user of [prof, b]) await assert.rejects(() => send(user, attempt));
await assert.rejects(() => send(a, attempt, target));
const mobile = await open(a, 375, hash);
await assert.rejects(() => send(a, attempt));
await click(mobile, '开始即时自评');
for (const [label, val] of [
  ['对下一步的把握', 2],
  ['此刻的心情', 3],
  ['当前任务难度', 5],
])
  await mobile.getByRole('radio', { name: label + ' ' + val, exact: true }).check();
await click(mobile, '记录此刻');
await expect(mobile.locator('.pbl-now')).toContainText('今天已记录');
await mobile.getByText('我的学习韧性热力图', { exact: true }).click();
await mobile.locator('.pbl-heat button').first().click();
await expect(mobile.locator('.pbl-heat output')).toContainText('心情 3');
assert(await mobile.locator('.pbl-now').evaluate((n) => n.scrollWidth <= n.clientWidth + 1));
await click(mobile, '请教师帮助');
await expect(mobile.getByLabel('希望获得的帮助')).toHaveValue('TEACHER');
await expect(mobile.getByLabel('哪一步卡住了')).toHaveValue('');
await mobile.close();
const sample = (await view(a)).moments.rows[0].id;
assert.equal((await view(b)).moments.rows.length, 0);
assert.equal((await view(prof)).moments, undefined);
assert(!(await research(a)).participant.shared.length);
await assert.rejects(() => send(a, attempt));
const share = { type: 'STUDY_MOMENT', confirmed: true, id: g.id, study, sample, revision: '1' };
await assert.rejects(() => send(b, share));
await assert.rejects(() => send(a, { ...share, sample: id() }));
const sharing = await open(a, 1440, hash);
await sharing.locator('.pbl-study summary').first().click();
await click(sharing, '仅分享所选自评');
await expect(sharing.locator('.pbl-study')).toContainText('已自愿分享 1 条');
await sharing.close();
assert.deepEqual((await research(a)).participant.shared, [sample]);
await assert.rejects(() => send(a, { ...share, revision: '2' }));
assert(!JSON.stringify(await research(prof)).includes(sample));
await advance('POST');
await advance('CLOSED');
const closed = await research(prof);
assert(closed.moments.every((x) => x.n === null));
await send(a, { type: 'STUDY_WITHDRAW', id: g.id, study, revision: '2' });
assert.notEqual(closed.datasetDigest, (await research(prof)).datasetDigest);
assert.equal((await view(a)).moments.rows.length, 1);
const peerPage = await open(b, 375, hash);
await click(peerPage, '今天跳过');
await expect(peerPage.locator('.pbl-now')).toContainText('今天已跳过');
await peerPage.close();
const ask = await send(a, {
  type: 'REQUEST_SUPPORT',
  id: g.id,
  milestone: project.design.milestones[0].id,
  moment: 'START',
  difficulty: '示例第一步怎么做',
  confidence: 'LOW',
  preference: 'TEACHER',
  category: 'TIME',
});
assert.equal((await view(a)).moments.activity[0].requests, 1);
const staff = await open(prof, 1440, hash);
await expect(staff.locator('.pbl-heat')).toContainText('班级韧性热力图');
await staff.locator('.pbl-heat button').nth(2).click();
await expect(staff.locator('.pbl-heat output')).toContainText('时间安排 1 次');
assert.equal(await staff.locator('.pbl-now').count(), 0);
await staff.close();
const supportView = async () => (await view(prof, 'SUPPORT')).rows[0];
const supportAction = async (who, type, extra) =>
  send(who, {
    type,
    id: g.id,
    request: ask.id,
    message: '先核对一项记录',
    revision: (await supportView()).revision,
    ...extra,
  });
await supportAction(prof, 'REPLY_SUPPORT', {});
await supportAction(a, 'CHECK_SUPPORT', { outcome: 'STUCK' });
assert.equal((await view(prof, 'SUPPORT')).classTrend.rows[0].stuck, 1);
await supportAction(prof, 'RECOVERY_STEP', {
  move: 'OFFER',
  strategy: 'PLAN',
  intensity: '轻提示',
});
await supportAction(a, 'RECOVERY_STEP', { move: 'ADOPT' });
await supportAction(a, 'CHECK_SUPPORT', { outcome: 'RESUMED' });
await assert.rejects(() => supportAction(prof, 'REVIEW_SUPPORT', { outcome: 'CONFIRMED' }));
assert(!JSON.stringify(await view(prof, 'SUPPORT')).includes('ratings'));
assert.equal((await view(b, 'SUPPORT')).rows.length, 0);
console.log(
  'PASS mobile sample, skip, authorization, teacher heat, explicit donation, rejection, withdrawal and small cell suppression',
  process.env.MAJOR,
);
const verifyFeedback = async (page) => {
  await expect(page.locator('.pbl-now')).toContainText('收到评价');
  await supportAction(prof, 'REVIEW_SUPPORT', {
    outcome: 'CONFIRMED',
    submission: submitted.id,
    minutes: 2,
  });
  const tr = (await view(prof, 'SUPPORT')).classTrend.rows[0];
  assert.equal(tr.resumed, 1);
  assert.equal(tr.reviewed, 1);
  const m = (await view(a)).moments;
  assert.equal(m.stage, 'FEEDBACK');
  assert.equal(m.activity[0].submitted, 1);
  assert(m.activity[0].edits >= 1);
  assert.equal((await view(b)).moments.status, 'SKIPPED');
  await send(a, { ...attempt, decision: 'BEGIN', ratings: null, token: m.token });
  const key = id(),
    cmd = { ...attempt, token: (await view(a)).moments.token };
  const race = async (k) => {
    const other = new Client();
    await other.connect();
    try {
      await other.query(
        "SET app.tenant_id='" + tenantId + "'; SET ROLE zhiban_academic_runtime;BEGIN",
      );
      const result = await new PblPgTransaction(other, async () => {}).execute(
        a,
        source,
        pblCommand(cmd),
        k,
      );
      await other.query('COMMIT');
      return result;
    } catch (e) {
      await other.query('ROLLBACK');
      throw e;
    } finally {
      await other.end();
    }
  };
  const [result, second] = await Promise.all([race(key), race(key)]);
  assert.deepEqual(second, result);
  assert.equal((await view(a)).moments.rows.length, 2);
  assert.deepEqual(await send(a, cmd, source, key), result);
  assert.equal((await view(a)).moments.next, 'TEACHER');
  await assert.rejects(() => send(a, cmd));
  console.log(
    'PASS edit/submit linkage, feedback, repeated difficulty, replay and duplicate guards',
    process.env.MAJOR,
  );
};

const revoke = async () => {
  await c.query(
    "UPDATE zhiban_academic.enrollments SET status='WITHDRAWN' WHERE membership_id=$1",
    [learner],
  );
  await assert.rejects(
    () => view(a),
    (e) => e.code === 'FORBIDDEN',
  );
  await assert.rejects(
    () => send(a, attempt),
    (e) => e.code === 'FORBIDDEN',
  );
  await c.query('UPDATE zhiban_academic.courses SET owner_membership_id=$1 WHERE id=$2', [
    tutor,
    course,
  ]);
  await assert.rejects(
    () => view(prof, 'SUPPORT'),
    (e) => e.code === 'FORBIDDEN',
  );
  await assert.rejects(
    () => research(prof),
    (e) => e.code === 'FORBIDDEN',
  );
  console.log('PASS revoked student and revoked owner blocked; no grade or access rule changed');
};

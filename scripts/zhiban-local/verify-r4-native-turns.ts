/** Opt-in local verification. Synthetic native projects only, no database or user session. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createOpenAI } from '@ai-sdk/openai';
import { runInstructorTurn } from '../../lib/pbl/v2/agents/instructor';
import { runSimulatorTurn } from '../../lib/pbl/v2/agents/simulator';
import { autonomousProject } from '../../tests/zhiban/classroom-ai/pbl-fixtures';

async function verify(scenario: boolean) {
  const project = autonomousProject(scenario);
  project.uiPhase = 'workspace';
  if (scenario) project.milestones[0].status = 'completed';
  const stage = project.milestones[scenario ? 1 : 0];
  stage.status = 'active';
  stage.microtasks[0].status = 'in_progress';
  const endpoint = process.env.GLM_BASE_URL;
  const apiKey = process.env.GLM_API_KEY;
  assert(endpoint?.replace(/\/$/, '') === 'https://open.bigmodel.cn/api/paas/v4' && apiKey);
  let calls = 0,
    ok = 0;
  const start = Date.now();
  const provider = createOpenAI({
    baseURL: endpoint,
    apiKey,
    fetch: async (input, init) => {
      assert.equal(String(input), 'https://open.bigmodel.cn/api/paas/v4/chat/completions');
      assert(calls < (scenario ? 2 : 1), 'Unexpected retry');
      const payload = JSON.parse(String(init?.body));
      assert.equal(payload.model, 'glm-5.3');
      calls++;
      const response = await fetch(input, {
        ...init,
        redirect: 'error',
        body: JSON.stringify({ ...payload, reasoning_effort: 'low', max_tokens: 512 }),
      });
      if (response.ok) ok++;
      console.log('NATIVE_HTTP', scenario ? 'scenario' : 'project', response.status);
      return response;
    },
  });
  const args = {
    project,
    languageModel: provider.chat('glm-5.3'),
    signal: AbortSignal.timeout(60000),
  };
  const stream = scenario
    ? runSimulatorTurn({
        ...args,
        userMessage: '王老师，您看到投影仪的指示灯有什么变化？',
        phase: 'instructing',
      })
    : runInstructorTurn({ ...args, userMessage: '', phase: 'greeting' });
  let done = false,
    answer = '';
  for await (const event of stream) {
    if (event.type === 'error') throw Error(event.code);
    if (event.type === 'done') done = true;
    if (
      event.type === 'project_patch' &&
      event.patch.kind === 'message' &&
      event.patch.message.roleType === (scenario ? 'simulator' : 'instructor')
    )
      answer += event.patch.message.content;
  }
  assert(done && ok > 0 && ok === calls && answer.length > 0);
  assert.match(answer, scenario ? /投影|指示灯|亮|电源|灯光/ : /能耗|电量|教室|节能|用电|灯/);
  assert.equal(project.evaluations.length, 0);
  assert.equal(project.submissions.length, 0);
  console.log(
    'PASS F56',
    scenario ? 'scenario' : 'project',
    'glm-5.3',
    calls,
    Date.now() - start,
    answer.length,
    createHash('sha256').update(answer).digest('hex'),
  );
}
async function main() {
  assert(process.argv.includes('--local-real-model'));
  for (const scenario of [false, true])
    try {
      await verify(scenario);
    } catch (e) {
      console.error(
        'FAIL F56',
        scenario ? 'scenario' : 'project',
        e instanceof Error ? e.name : 'unknown',
      );
      process.exitCode = 1;
    }
}
void main();

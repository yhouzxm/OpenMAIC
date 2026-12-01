import { afterEach, expect, it } from 'vitest';
import {
  deploymentConfig,
  setDeploymentConfigForTests,
  withModelSettingsDeployment,
} from '@/lib/server/model-config/runtime';
import { modelSettingsView, applyModelSettingsChange } from '@/lib/server/model-config/settings';
afterEach(() => setDeploymentConfigForTests());
it('keeps concurrent institution defaults isolated, masked and immutable to personal edits', async () => {
  const base = {
    layer: { source: 'deployment' as const, config: { allowUserKeys: true } },
    legacy: false,
    notices: [],
  };
  setDeploymentConfigForTests(base);
  await Promise.all(
    ['school-a', 'school-b'].map((id) =>
      withModelSettingsDeployment(
        {
          ...base,
          layer: {
            source: 'deployment',
            config: {
              allowUserKeys: true,
              providers: {
                [id]: {
                  preset: 'openai',
                  apiKey: 'institution-private-secret',
                  models: ['gpt-4o-mini'],
                },
              },
              slots: { llm: id + ':gpt-4o-mini' },
            },
          },
        },
        async () => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          const view = modelSettingsView(null);
          expect(view.providers.some((p) => p.id === id)).toBe(true);
          expect(
            view.providers.some((p) => p.id === (id === 'school-a' ? 'school-b' : 'school-a')),
          ).toBe(false);
          expect(JSON.stringify(view)).not.toContain('institution-private-secret');
          await expect(
            applyModelSettingsChange(null, {
              kind: 'provider',
              id,
              preset: 'openai',
              apiKey: 'overwrite',
            }),
          ).rejects.toMatchObject({ code: 'PROVIDER_RESERVED' });
          const personal = await applyModelSettingsChange(null, {
            kind: 'slots',
            set: { llm: id + ':gpt-4o-mini' },
          });
          expect(personal.providers ?? {}).not.toHaveProperty(id);
        },
      ),
    ),
  );
  expect(deploymentConfig()).toBe(base);
});

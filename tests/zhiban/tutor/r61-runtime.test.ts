import { it, expect, vi } from 'vitest';
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';
import { nativeTutorEngine } from '@/lib/zhiban/infrastructure/tutor/native';
import { tutorContent } from '@/lib/zhiban/infrastructure/tutor/content';
import type { ContentService } from '@/lib/zhiban/infrastructure/content/service';
import type { AcademicContext } from '@/lib/zhiban/application/academic/service';

vi.mock('@/lib/server/resolve-model', () => ({
  resolveModel: async () => ({ providerId: 'fixture', modelId: 'controlled' }),
}));
vi.mock('@/lib/agent/runtime/stream-fn', async (original) => ({
  ...(await original<typeof import('@/lib/agent/runtime/stream-fn')>()),
  createCallLlmStreamFn: () => () => {
    const stream = createAssistantMessageEventStream();
    queueMicrotask(() =>
      stream.push({
        type: 'done',
        reason: 'stop',
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: '核对读数' }],
          api: 'test',
          provider: 'fixture',
          model: 'controlled',
          timestamp: 1,
          stopReason: 'stop',
          usage: {
            input: 0,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            totalTokens: 0,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
          },
        },
      }),
    );
    return stream;
  },
}));
const { published, query } = vi.hoisted(() => ({ published: vi.fn(), query: vi.fn() }));
vi.mock('@/lib/persistence/server-provider', () => ({
  getServerPersistenceProvider: async () => ({ pool: { query } }),
}));
vi.mock('@/lib/zhiban/infrastructure/authoring/snapshot', () => ({
  AuthoringSnapshots: class {
    published = published;
  },
}));
it('counts real child runtime steps with controlled transport, no messages or identities in diagnostics', async () => {
  const result = await nativeTutorEngine.generate(
    'owner',
    {
      turnId: 'private',
      sessionId: 'session',
      policyRevision: '1',
      guidance: '',
      question: 'private prompt',
      history: [],
      source: null,
    },
    new AbortController().signal,
  );
  expect(result.model).toEqual({
    provider: 'fixture',
    model: 'controlled',
    toolExecutions: 0,
    providerTransports: 1,
    steps: 1,
    allowedTools: [],
  });
});
it('pins the authorized snapshot, separates shared notes and fails closed on mixed scenes', async () => {
  const service = {
    preview: async () => ({ publicationId: 'published', publicationNo: 1, title: '演练' }),
  } as unknown as ContentService;
  const x = {} as AcademicContext;
  const load = tutorContent(service).load;
  const scenes = ['甲', '乙'].map((title) => ({
    title,
    type: 'slide',
    content: {
      type: 'slide',
      canvas: { elements: [{ type: 'table', data: [[{ text: '测量' }]] }] },
    },
  }));
  published.mockResolvedValue({ document: { scenes }, assets: [] });
  query.mockResolvedValue({ rows: [{ id: 'shared', summary: '小结' }] });
  const index = (knowledge: boolean) => ({
    knowledge,
    native: false,
    pages: [] as { page: number; offset: number }[],
  });
  const k = index(true);
  const src = await load(x, 'course', 'resource', k);
  expect(published).toHaveBeenCalledWith(expect.anything(), 'resource', 'published');
  expect(src.text.slice(k.pages[1].offset)).toBe('乙\n\n测量');
  expect(query).not.toHaveBeenCalled();
  const t = index(false);
  const chat = await load(x, 'course', 'resource', t);
  expect(t.pages.map((p) => p.page)).toEqual([1, 2, 0]);
  expect(chat.text.slice(t.pages[2].offset)).toContain('小结');
  published.mockResolvedValue({
    document: { scenes: [...scenes, { type: 'quiz', answer: 'private' }] },
    assets: [],
  });
  await expect(load(x, 'course', 'resource', index(true))).rejects.toThrow();
});

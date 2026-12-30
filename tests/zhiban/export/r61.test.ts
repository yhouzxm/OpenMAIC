import { it, expect, vi, afterEach } from 'vitest';
import { exportPublished } from '@/app/zhiban/local/published-export';
import JSZip from 'jszip';
const unit = { id: 'u', target: 'm', title: '测试材料', kind: 'MATERIAL' as const };
const outline = { mode: 'STUDENT', publicationNo: 3, chapters: [{ units: [unit] }] };
const material = {
  publicationNo: 2,
  digest: 'abc',
  text: '模拟演练 <img src="https://example.invalid/"> 复核',
};
afterEach(() => vi.unstubAllGlobals());
function run(format: 'txt' | 'pptx', change = false) {
  const f = vi.fn();
  for (const item of [
    outline,
    material,
    change ? { ...material, digest: 'changed' } : material,
    outline,
  ])
    f.mockResolvedValueOnce(Response.json(item));
  vi.stubGlobal('fetch', f);
  return exportPublished('t', 'o', unit, format, new AbortController().signal);
}
it('exports pinned plain text, preserving literal content', async () => {
  const result = await run('txt');
  expect(result.name).toBe('测试材料-v2.txt');
  expect(await result.blob.text()).toContain(material.text);
  expect(fetch).toHaveBeenCalledTimes(4);
});
it('uses the native SDK for text-only sources without external media', async () => {
  const result = await run('pptx');
  const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
  expect(await zip.file('ppt/slides/slide1.xml')!.async('string')).toContain('模拟演练');
  expect(fetch).toHaveBeenCalledTimes(4);
});
it.each(['txt', 'pptx'] as const)(
  'rejects replaced content before returning %s',
  async (format) => {
    await expect(run(format, true)).rejects.toThrow('资源发布版本已变化');
  },
);
it('keeps original lecture page boundaries without requesting image bytes', async () => {
  const lecture = { ...unit, kind: 'LECTURE' as const };
  const plan = { ...outline, chapters: [{ units: [lecture] }] };
  const doc = {
    publicationId: 'v',
    slides: [{ elements: [{ assetId: 'img' }] }, { elements: [{ text: '核对读数' }] }],
  };
  const f = vi.fn();
  for (const item of [plan, doc, doc, plan]) f.mockResolvedValueOnce(Response.json(item));
  vi.stubGlobal('fetch', f);
  const result = await exportPublished('t', 'o', lecture, 'txt', new AbortController().signal);
  expect(await result.blob.text()).toContain('第 2 页\n核对读数');
  expect(f).toHaveBeenCalledTimes(4);
});

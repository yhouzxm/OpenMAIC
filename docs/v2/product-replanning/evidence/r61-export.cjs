// Run from repository root. Verify production browser resolution and read back actual PPTX bytes.
const { chromium, expect } = require('@playwright/test');
const { createRequire } = require('node:module');
const { build } = createRequire(require.resolve('tsx'))('esbuild');
const JSZip = require('jszip');
(async () => {
  const options = {
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
    alias: { '#pptxgenjs': 'pptxgenjs' },
  };
  const full = await build({
    ...options,
    entryPoints: ['app/zhiban/local/content-client.tsx'],
    outfile: 'content-client.js',
  });
  console.log('PASS browser bundle bytes', full.outputFiles[0].contents.length);
  const entry = await build({
    ...options,
    entryPoints: ['app/zhiban/local/published-export.tsx'],
    globalName: 'published',
    outfile: 'export.js',
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const unit = { id: 'u', title: '传感器', kind: 'MATERIAL', target: 'm' };
    const calls = [];
    await page.route('**/*', (r) => {
      if (r.request().isNavigationRequest())
        return r.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
      const path = new URL(r.request().url()).pathname;
      calls.push(path);
      if (path === '/api/zhiban/learning/t/offerings/o/outline')
        return r.fulfill({
          json: { mode: 'STUDENT', publicationNo: 1, chapters: [{ units: [unit] }] },
        });
      if (path === '/api/zhiban/materials/t/offerings/o/m')
        return r.fulfill({
          json: {
            publicationNo: 2,
            digest: 'abc',
            text: '电压读数 22V <img src="https://example.invalid/">',
          },
        });
      return r.abort();
    });
    await page.goto('http://localhost/');
    await page.addScriptTag({ content: entry.outputFiles[0].text });
    const bytes = await page.evaluate(async (unit) => {
      const result = await window.published.exportPublished(
        't',
        'o',
        unit,
        'pptx',
        new AbortController().signal,
      );
      return [...new Uint8Array(await result.blob.arrayBuffer())];
    }, unit);
    const zip = await JSZip.loadAsync(Uint8Array.from(bytes));
    expect(await zip.file('ppt/slides/slide1.xml').async('string')).toContain('电压读数');
    expect(calls).toHaveLength(4);
    console.log('PASS Chromium PPTX round trip, no external fetch, authorization recheck');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

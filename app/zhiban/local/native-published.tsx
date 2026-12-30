import React from 'react';
import { createRoot } from 'react-dom/client';
import { STANDALONE_MEDIA_TABLE_ELEMENT_ID } from '@/lib/export/standalone-html/contract';
import { App } from '@/lib/standalone-player/App';
import zh from '@/lib/i18n/locales/zh-CN.json';
import { chapterAuthoringContext } from './chapter-authoring-context';
const q = new URLSearchParams(location.search),
  tenant = q.get('tenant'),
  offering = q.get('offering'),
  resource = q.get('resource'),
  publication = q.get('publication');
const isDraft = q.get('source') === 'draft',
  revision = q.get('revision');
const embedded = q.get('embed') === 'outline';
if (embedded) document.body.classList.add('published-player-embedded');
if (!embedded && !isDraft) {
  const entry = document.getElementById('native-ai') as HTMLAnchorElement;
  entry.hidden = false;
  entry.href = `/zhiban/native-classroom?tenant=${tenant}&offering=${offering}&resource=${resource}&publication=${publication}`;
}
const url = isDraft
  ? `/api/zhiban/authoring/${tenant}/offerings/${offering}/draft/${resource}/document?revision=${revision}`
  : `/api/zhiban/authoring/${tenant}/offerings/${offering}/published/${resource}?publication=${publication}`;
const root = createRoot(document.getElementById('openmaic-player')!),
  status = document.getElementById('player-status')!;
const chapter = chapterAuthoringContext(q);
(document.getElementById('native-return') as HTMLAnchorElement).href = chapter
  ? isDraft
    ? chapter.back
    : chapter.back.split('#')[0]
  : `/zhiban/content?tenant=${tenant}&offering=${offering}`;
let live = true,
  shown = false;
async function read() {
  try {
    const r = await fetch(url, {
      headers: { 'x-zhiban-request': 'identity-v1' },
      cache: 'no-store',
    });
    if (!r.ok) throw Error('当前发布或课程资格不可用');
    const data = await r.json();
    if (!live) return;
    if (!embedded && !isDraft) {
      const entry = document.getElementById('native-ai') as HTMLAnchorElement;
      const syncScene = () => {
        const url = new URL(entry.href);
        const page = /^#scene-([1-9]\d*)$/.exec(location.hash);
        const id = page && data.manifest.scenes[Number(page[1]) - 1]?.id;
        if (typeof id === 'string' && id) url.searchParams.set('scene', id);
        else url.searchParams.delete('scene');
        entry.href = url.href;
      };
      entry.onclick = syncScene;
      entry.onpointerdown = syncScene;
      syncScene();
      const permission = await fetch(`/api/zhiban/authoring/${tenant}/offerings/${offering}`, {
        headers: { 'x-zhiban-request': 'identity-v1' },
        cache: 'no-store',
      });
      const link = document.getElementById('native-archive') as HTMLAnchorElement;
      link.hidden = !permission.ok;
      if (permission.ok)
        link.href = `/zhiban/native-archive?tenant=${tenant}&offering=${offering}&resource=${resource}&publication=${publication}`;
    }
    if (!shown) {
      let table = document.getElementById(STANDALONE_MEDIA_TABLE_ELEMENT_ID);
      if (!table) {
        table = document.createElement('script');
        table.id = STANDALONE_MEDIA_TABLE_ELEMENT_ID;
        (table as HTMLScriptElement).type = 'application/json';
        document.body.append(table);
      }
      table.textContent = JSON.stringify(data.mediaTable);
      root.render(
        <App
          startInBrowseMode={
            embedded &&
            data.manifest.scenes.length === 1 &&
            data.manifest.scenes[0].type === 'interactive'
          }
          data={{
            manifest: data.manifest,
            scenes: data.manifest.scenes,
            config: {
              strings: zh.export.htmlPlayer,
              interactiveSourceUrl: data.frameUrl,
              interactiveSandbox: 'allow-scripts',
            },
          }}
        />,
      );
      shown = true;
    }
    status.textContent = isDraft
      ? `待发布固定草稿 ${revision} · ${data.manifest.scenes.length} 个原生场景`
      : '';
    status.hidden = !isDraft;
  } catch {
    if (live) {
      root.render(null);
      shown = false;
      status.textContent = embedded
        ? '课件暂不可用，请收起后重试。'
        : '当前发布版本已撤回、课程资格已变化或连接暂不可用，请返回课程核对。';
      status.hidden = false;
    }
  }
}
void read();
const timer = setInterval(() => {
  if (document.visibilityState === 'visible') void read();
}, 5000);
addEventListener(
  'pagehide',
  () => {
    live = false;
    clearInterval(timer);
    root.unmount();
  },
  { once: true },
);

#!/usr/bin/env bash
# UI-only check, no account, host or database. Real storage tests live in verify-learning-hub.
set -eu
node <<'JS'
const fs=require('node:fs'), assert=require('node:assert/strict');
const esbuild=require('node:module').createRequire(require.resolve('tsx'))('esbuild');
const {chromium,expect}=require('@playwright/test');
const src=fs.readFileSync('app/zhiban/local/content-client.tsx','utf8');
const part=src.slice(src.indexOf('function ReadingMark('),src.indexOf('function App({ composer'));
assert(part.includes('mark.version'));
const app=esbuild.buildSync({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
import React, {useState,useEffect} from 'react';
import {createRoot} from 'react-dom/client';
let reading='old';
const request=async(path,payload)=>{
 if (!path.includes('action=MARKERS')) throw Error('stale revision');
 return {markers:[{kind:'READ',target:'item',version:reading,position:2,revision:'first'}]};
};
${part}
const root=createRoot(document.body.appendChild(document.createElement('main')));
window.show=(key,version,count)=>{
 reading=version;
 root.render(<ReadingMark key={key} reader={{resourceId:'item',publicationId:'current'}} page={0} count={count} jump={n=>window.jumped=n}/>);
};`},write:false,bundle:true,platform:'browser',define:{'process.env.NODE_ENV':'"production"'}});
(async()=>{
 const browser=await chromium.launch();
 try{
  const p=await browser.newPage({viewport:{width:375,height:812}});
  await p.goto('about:blank');
  await p.addScriptTag({content:app.outputFiles[0].text});
  for(const [version,count] of [['old',3],['current',1]]){
   await p.evaluate(([v,n])=>window.show(v+n,v,n),[version,count]);
   await expect(p.getByText(/讲义已换版/)).toBeVisible();
   await expect(p.getByText(/继续阅读第/)).toHaveCount(0);
  }
  await p.evaluate(()=>window.show('valid','current',2));
  await p.getByText('继续阅读第 2 页').click();
  assert.equal(await p.evaluate(()=>window.jumped),1);
  await p.getByText('保存阅读位置').click();
  await expect(p.getByText('重新读取位置')).toBeVisible();
  await expect(p.getByText(/继续阅读第/)).toHaveCount(0);
  console.log('PASS UI fixture only: new publication, out-of-range page, valid resume, stale write');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
JS

#!/usr/bin/env bash
# Synthetic network responses only. The actual workspace runs in Chromium.
set -euo pipefail
node <<'JS'
const { chromium,expect }=require('@playwright/test');
(async()=>{
const browser=await chromium.launch();
try{
for(const width of [390,1440]){
 const p=await browser.newPage({viewport:{width,height:850}});
 p.setDefaultTimeout(6000);
 const calls=[],errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',r=>{
 const req=r.request();
 if(req.isNavigationRequest())return r.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'});
 const b=req.postDataJSON()||{};
 calls.push(b);
 const json=req.url().endsWith('/csrf')?{csrfToken:'x'}:
 b.action?{title:'合成测验',token:'x',activity_type:'QUIZ',offering_name:'合成班'}:
 b.type?{id:'session'}:{policy:{enabled:true},capability:{ready:true},resources:[],session:{revision:1},rows:[{state:'COMPLETED',answer:'测试线索\n求助摘要：仅供选择'}]};
 return r.fulfill({json});
 });
 await p.goto('https://fixture.invalid/');
 await p.addScriptTag({path:'app/zhiban/local/workspace.js'});
 await p.evaluate(()=>window.zhibanWorkspace.activitySupport(crypto.randomUUID(),{offering_id:crypto.randomUUID(),id:crypto.randomUUID(),version:1}));
 for(const [mode,fragment] of Object.entries({QUESTION:'只用一个问题',CLUE:'只指出一个',CASE:'虚构生活',CHECK:'一个反例'})){
 await p.getByText('先请 AI 给提示（可选）').click();
 await p.getByLabel('提示方式').selectOption(mode);
 await p.getByLabel('我的问题').fill('怎样核对数据？');
 await p.getByText('获取提示').click();
 await expect(p.locator('.support-hint')).toBeVisible();
 expect(calls.filter(c=>c.type==='ASK').at(-1).message).toContain(fragment);
 await p.getByText('收起提示').click();
 await expect(p.locator('.support-hint')).toHaveCount(0);
 await expect(p.getByLabel('发给教师的问题摘要')).toHaveValue('');
 }
 expect(calls.some(c=>c.action==='SEND')).toBe(false);
 expect(errors).toEqual([]);
 console.log('PASS four activity hint modes, close and no automatic handoff',width);
 await p.close();
}
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
JS

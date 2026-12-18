#!/usr/bin/env bash
# Render the actual Tutor against synthetic course responses; never call a provider.
set -euo pipefail
node <<'JS'
const {chromium,expect}=require('@playwright/test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
(async()=>{
 const browser=await chromium.launch();
 try{
 for(const width of [390,1440]){
 const page=await browser.newPage({viewport:{width,height:840}});
 const requests=[],errors=[];
 const pin='fixed',source={id:randomUUID(),pin,text:'比较两个条件的差异。',title:'讲义',version:2};
 let conflict=false;
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{
 const req=r.request();
 if(req.isNavigationRequest())return r.fulfill({contentType:'text/html',body:'<main id="tutor"></main>'});
 const x=req.postDataJSON()||{};
 requests.push(x);
 if(req.url().endsWith('/csrf'))return r.fulfill({json:{csrfToken:'csrf'}});
 if(x.type==='PRACTICE_PATH')return r.fulfill({json:{causes:['条件'],phases:['首题','巩固','迁移'],paths:[{
 id:source.id,pin,chapter:'一',title:'辨别条件',objective:'识别条件',summary:{status:'复练'},history:[{text:'原题',choice:'甲'}],
 evidence:{cause:'条件',steps:[{correct:true,at:1}]},question:{text:'新情境的问题',options:['乙','丙']}
 }]}});
 if(x.action==='PLAN')return r.fulfill({json:{sources:[source],conflict}});
 return r.fulfill({json:{rows:[],resources:[],policy:{enabled:false},capability:{ready:false}}})
 });
 await page.goto('https://fixture.invalid/?role=student&tenant='+randomUUID()+'&course='+randomUUID()+'&offering='+randomUUID());
 await page.addScriptTag({path:'app/zhiban/local/tutor.js'});
 const click=name=>page.getByText(name,{exact:true}).first().click({timeout:4000});
 await click('目标练习与复习');
 await click('先想一想，再看提示');
 const input=page.locator('.kb-scaffold textarea');
 await input.fill('仅本人可见');
 await expect(page.getByText(source.text)).toHaveCount(0);
 await expect(page.getByText('先用自己的话解释关键词。')).toHaveCount(0);
 await click('给我一条线索');
 await expect(page.getByText('先用自己的话解释关键词。')).toBeVisible();
 await click('对照课程依据');
 await expect(page.getByText(source.text)).toBeVisible();
 await click('试试新的情境');
 await expect(input).toHaveValue('');
 await expect(page.locator('.kb-question')).toBeFocused();
 conflict=true;
 await click('先想一想，再看提示');
 await click('给我一条线索');
 await click('对照课程依据');
 await expect(page.getByText(/依据不可用或存在冲突/)).toBeVisible();
 await expect(page.getByText(source.text)).toHaveCount(0);
 await click('收起提示，独立练习');
 await expect(page.getByText('新情境的问题')).toBeVisible();
 assert(!JSON.stringify(requests).includes('仅本人可见'));
 assert(!requests.some(x=>x.action&&!['PLAN','LIST','CATALOG'].includes(x.action)));
 assert.deepEqual(errors,[]);
 console.log('PASS tutor hints, source conflict, local scratchpad, independent return',width);
 await page.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
JS

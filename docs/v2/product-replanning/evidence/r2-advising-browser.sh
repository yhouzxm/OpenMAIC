#!/usr/bin/env bash
# Isolated workbench component only. Synthetic projections, no live service.
set -euo pipefail
node <<'JS'
const {chromium,expect}=require('@playwright/test');
const assert=require('node:assert/strict');
const src=require('node:fs').readFileSync('app/zhiban/local/workspace.js','utf8');
(async()=>{
 const browser=await chromium.launch();
 try{
 const p=await browser.newPage({viewport:{width:375,height:812}});
 p.setDefaultTimeout(5000);
 const rows=[1,2].map(i=>({id:crypto.randomUUID(),seq:i,group:'one',className:'行政班',person:String(i),name:'同名学员',course:'课程'+i,offeringName:'教学班',outreach:true,assist:true,tasks:[{overdue:true,title:'作业'}],issues:[],history:[]}));
 const commands=[];
 let allowed=true;
 await p.route('**/*',route=>{
 const req=route.request();
 if(req.isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<main></main>'});
 if(req.url().endsWith('/csrf'))return route.fulfill({json:{csrfToken:'csrf'}});
 const x=req.postDataJSON();
 if(x.action==='LIST')return route.fulfill({json:{rows:allowed?rows:[],next:null}});
 commands.push(x);
 return route.fulfill({status:x.id===rows[0].id?200:403,json:{}})
 });
 await p.goto('https://fixture.invalid/');
 await p.evaluate(()=>window.zhibanPagination={create:()=>({})});
 await p.addScriptTag({content:src.replace("root.replaceChildren(el('p', '正在加载我的课程…', 'muted'));","advisingPanel();return;")});
 await p.evaluate(id=>window.zhibanWorkspace.render(id,document.querySelector('main')),crypto.randomUUID());
 await p.getByText('班级学习支持').click();
 for(const c of await p.getByRole('checkbox').all())await c.check();
 const send=p.getByRole('button',{name:/批量提醒/});
 p.once('dialog',d=>d.dismiss());await send.click();
 assert.equal(commands.length,0);
 p.once('dialog',d=>d.accept());await send.click();
 await expect(p.getByText(/已处理 1 项，未处理 1 项/)).toBeVisible();
 assert.deepEqual(commands,rows.map(r=>({action:'REMIND',id:r.id,seq:r.seq})));
 allowed=false;
 await p.getByText('刷新学情').click();
 await expect(p.locator('.advisor-panel')).toBeHidden();
 assert(!/同名学员/.test(await p.locator('main').textContent()));
 console.log('PASS synthetic mobile component: cancel, same name, mixed batch result, clear on scope loss');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
JS

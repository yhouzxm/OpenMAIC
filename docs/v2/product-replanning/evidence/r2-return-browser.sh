#!/usr/bin/env bash
# Component fixture. Simulate changing projections; no actual identities or API.
set -eu
node <<'JS'
const {chromium,expect}=require('@playwright/test');
const fs=require('node:fs'),assert=require('node:assert/strict');
const src=fs.readFileSync('app/zhiban/local/workspace.js','utf8');
(async()=>{
 const browser=await chromium.launch();
 try {
  const p=await browser.newPage({viewport:{width:375,height:812}});
  const ids=Array.from({length:6},()=>crypto.randomUUID());
  const course={id:ids[1],course_id:ids[2],course_name:'课程甲',name:'班乙',pending:11};
  let revoked=false;
  await p.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<main></main>'});
    const second=u.searchParams.has('cursor');
    const json={rows:[],scope:'teacher',asOf:Date.now()};
    if(!revoked&&u.pathname.endsWith('/work'))json.rows=[course];
    if(!revoked&&u.pathname.endsWith('/reviews')){
      json.rows=[{...course,id:ids[second?4:3],offering_id:course.id,title:second?'第二页作品':'第一页作品',student_name:'仅本次返回',submitted_at:Date.now(),submitted:2}];
      if(!second)json.nextCursor='second';
    }
    return route.fulfill({json});
  });
  async function show(fragment){
    await p.goto('https://fixture.invalid/'+fragment);await p.reload();
    await p.evaluate(()=>window.zhibanPagination={create:()=>({})});
    await p.addScriptTag({content:src.replace("root.replaceChildren(el('p', '正在加载我的课程…', 'muted'));","taskHub('work');return;")});
    await p.evaluate(id=>window.zhibanWorkspace.render(id,document.querySelector('main')),ids[0]);
  }
  p.setDefaultTimeout(6000);
  await show('');
  await p.getByText('查看各班',{exact:true}).click();
  await p.getByLabel('课程或教学班').fill('课程甲');
  await p.getByLabel('任务范围').selectOption('reviews');
  await p.getByRole('button',{name:'下一页'}).click();
  await expect(p.getByText('第二页作品')).toBeVisible();
  await p.getByText('打开评分').evaluate(a=>{a.addEventListener('click',e=>e.preventDefault());a.click()});
  const cache=await p.evaluate(()=>JSON.stringify(sessionStorage));
  assert(!/课程甲|仅本次返回|第二页作品/.test(cache));
  await show('#hub-work');
  await expect(p.getByText('第二页作品')).toBeVisible();
  await expect(p.getByLabel('课程或教学班')).toHaveValue('课程甲');
  revoked=true;
  await show('#hub-work');
  await expect(p.getByText('当前范围没有待评分作品。')).toBeVisible();
  await expect(p.getByLabel('课程或教学班')).toHaveValue('');
  await expect(p.getByText('第二页作品')).toHaveCount(0);
  console.log('PASS teacher UI fixture: exact course filter, second page restored via fresh cursors, no names cached, empty after loss of scope');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
JS

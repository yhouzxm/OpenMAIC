#!/usr/bin/env bash
set -euo pipefail
# Component fixture. No external API, model, credentials or real students.
node <<'JS'
const {chromium,expect}=require('@playwright/test');
const assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch();
 try{
  const p=await b.newPage({viewport:{width:390,height:844}});
  const mutations=[],errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>{
    if(r.request().method()!=='GET')mutations.push(r.request().method());
    if(r.request().isNavigationRequest())return r.fulfill({contentType:'text/html',body:'<main></main>'});
    return r.fulfill({json:{
     mode:'TEACHER',title:'试题',answers:{q:'练习'},
     content:{type:'quiz',questions:[{id:'q',type:'short_answer',question:'说明思路',points:5}]},
     gradeMarks:{q:300},grade:{feedback:'已有评语'},evaluation:{objectivePoints:0,results:[]},
     aiAdvice:[{id:'a',status:'PENDING',result:{model:'fixture',marks:{q:4},feedback:'请比较两次读数'}}]
    }});
  });
  await p.goto('https://fixture.invalid/');
  await p.addScriptTag({path:'app/zhiban/local/quiz-client.js'});
  await p.evaluate(()=>window.zhibanQuiz.render('test','offering',document.querySelector('main'),{submission:'submission'}));
  await p.getByRole('button',{name:/只追加评语/}).click({timeout:6000});
  const text=p.locator('#quiz-feedback');
  await expect(text).toHaveValue('已有评语\n请比较两次读数');
  await text.fill('核对单位后再比较。');
  await expect(p.getByLabel('评分-q')).toHaveValue('3');
  assert.deepEqual(mutations,[]);assert.deepEqual(errors,[]);
  console.log('PASS UI fixture: feedback appends, editable, unchanged mark, zero writes');
 } finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
JS

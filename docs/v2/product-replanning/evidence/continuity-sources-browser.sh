#!/usr/bin/env bash
# Synthetic UI projection only. Host permissions and real publications are checked separately.
set -eu
node <<'JS'
const {chromium,expect}=require('@playwright/test');
const fs=require('node:fs'),assert=require('node:assert/strict');
const src=fs.readFileSync('app/zhiban/local/workspace.js','utf8');
(async()=>{
 const browser=await chromium.launch();
 try {
 const p=await browser.newPage({viewport:{width:375,height:812}});
 const ids=Array.from({length:10},()=>crypto.randomUUID());
 let excluded=false,unavailable=false;
 await p.route('**/*',async route=>{
   const url=new URL(route.request().url()),path=url.pathname;
   if(path==='/')return route.fulfill({contentType:'text/html',body:'<main></main>'});
   let json={rows:[],mode:'STUDENT'};
   const c=(i)=>({id:ids[i],course_id:ids[i],course_name:'课程'+i,name:'教学班'+i,mode:'STUDENT'});
   if(path.endsWith('/csrf'))json={csrfToken:'ui'};
   if(path.endsWith('/tasks'))json={scope:'one',rows:[],asOf:Date.now()};
   if(path.endsWith('/study'))json={markers:[]};
   if(path.endsWith('/courses'))json=url.searchParams.has('cursor')?{rows:[c(2)]}:{rows:excluded?[]:[c(1)],nextCursor:'page2'};
   if(path.endsWith('/outline'))json={...json,chapters:[],resources:[]};
   if(path.endsWith('/classrooms'))json={...json,sessions:[]};
   if(path.endsWith(ids[1])&&path.includes('/flow/'))json.rows=[{id:ids[3],title:'实验记录',revision:'2'}];
   if(path.endsWith(ids[2])&&path.includes('/remediation/')){
     if(unavailable)return route.fulfill({status:503,json:{}});
     json.rows=[{id:ids[4],title:'到期巩固',state:'ACTIVE',due_at:Date.now()+50000,revision:'3'}];
   }
   return route.fulfill({json});
 });
 await p.goto('https://fixture.invalid/');
 await p.evaluate(()=>window.zhibanPagination={create:()=>({})});
 await p.addScriptTag({content:src.replace("root.replaceChildren(el('p', '正在加载我的课程…', 'muted'));","taskHub('tasks');return;")});
 await p.evaluate(id=>window.zhibanWorkspace.render(id,document.querySelector('main')),ids[0]);
 await p.getByText('全部任务',{exact:true}).click({timeout:4000});
 const box=p.locator('.hub-continuity');
 await box.locator('summary').first().click();
 await expect(box.getByRole('status')).toContainText('共 2 项');
 await expect(box.locator('details summary').first()).toContainText('到期巩固');
 assert((await box.getByText('打开原内容').first().getAttribute('href')).endsWith('#plan-'+ids[4]));
 assert((await box.getByText('打开原内容').last().getAttribute('href')).endsWith('#notebook-'+ids[3]));
 excluded=true;
 await box.getByText('重新核对',{exact:true}).click();
 await expect(box.getByRole('status')).toContainText('共 1 项');
 await expect(box).not.toContainText('实验记录');
 unavailable=true;
 await box.getByText('重新核对',{exact:true}).click();
 await expect(box.getByRole('status')).toContainText('未能读取');
 await expect(box).not.toContainText('到期巩固');
 console.log('PASS UI fixture only: second catalog page, remediation priority, notebook links, removal and source failure');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
JS

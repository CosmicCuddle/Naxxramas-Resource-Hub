'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.NAXX_PLAYWRIGHT||'playwright');
const {inventory,norm}=require('./pilot-anchors.cjs');
const root=fs.realpathSync('.');
const origin='https://offline.invalid',prefix='/Naxxramas-Resource-Hub/';
async function run(){
 const browser=await chromium.launch({headless:true});
 try{
 for(const width of [1440,390])for(const [i,slug] of ['patches/','change-notes/'].entries()){
  const expected=inventory()[i];
  const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
  try{
   await ctx.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin||!u.pathname.startsWith(prefix)||!['GET','HEAD'].includes(route.request().method()))return route.abort();
    try{
     let p=path.resolve(root,decodeURIComponent(u.pathname.slice(prefix.length)));
     if(fs.statSync(p).isDirectory())p=path.join(p,'index.html');
     p=fs.realpathSync(p);if(!p.startsWith(root+path.sep))throw Error('outside root');
     const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.json':'application/json','.css':'text/css'};
     return route.fulfill({body:fs.readFileSync(p),contentType:types[path.extname(p)]||'application/octet-stream'});
    }catch{return route.fulfill({status:404,body:'Not found'});}
   });
   const page=await ctx.newPage();
   await page.goto(origin+prefix+slug,{waitUntil:'domcontentloaded',timeout:90000});
   const index=page.locator('[id=" resource-placeholder"]'.replace(' resource-placeholder','resource-'+expected.legacyId+'-index'));
   await index.waitFor({state:'attached',timeout:90000});
   const actual=await index.evaluate((el,id)=>{
    const card=el.closest('.resource-card')||el.parentElement;
    const headings=Array.from(document.querySelectorAll('[id^="resource-'+id+'-section-"]')).map(h=>({id:h.id,label:h.textContent}));
    const buttons=Array.from(el.querySelectorAll('.change-note-index-button')).map(b=>({label:b.textContent.trim(),unmatched:b.classList.contains('unmatched')}));
    return {headings,buttons};
   },expected.legacyId);
   assert.deepEqual(actual.headings.map(h=>[h.id,norm(h.label)]),expected.headings.map(h=>[h.legacyAnchor,norm(h.label)]));
   assert.deepEqual(actual.buttons.map(b=>[b.label,b.unmatched]),expected.index.map(b=>[b.label,b.match==='unmatched']));
   console.log(JSON.stringify({width,slug,headings:actual.headings.length,buttons:actual.buttons.length,unmatched:actual.buttons.filter(b=>b.unmatched).length}));
  }finally{await ctx.close();}
 }
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});

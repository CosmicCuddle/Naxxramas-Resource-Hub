'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.NAXX_PLAYWRIGHT||'playwright');
const {norm}=require('./pilot-anchors.cjs');
const {navigation}=require('./historical-navigation.cjs');
const {catalog}=require('./historical-catalog.cjs');
const root=fs.realpathSync('.');
const origin='https://offline.invalid',prefix='/Naxxramas-Resource-Hub/';
async function run(){
 const c=catalog(),n=navigation(c);
 const originals=new Map(c.candidates.flatMap(v=>v.records.map(r=>[r.id,r.occurrences[0].row])));
 const owners=new Map([...originals].map(([id,r])=>[id,r.section]));
 const browser=await chromium.launch({headless:true});
 try{
 for(const width of [1440,390])for(const slug of ['patches/','change-notes/']){
  const records=n.records.filter(r=>owners.get(r.legacyId)===(slug==='patches/'?'Patches':'Change Notes'));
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
   await page.locator('#resourceGrid').waitFor({state:'attached',timeout:90000});
   for(const expected of records){
    const id=expected.legacyId;
    const title=originals.get(id).title;
    const exactTitles=await page.locator('#resourceGrid h2').evaluateAll((els,title)=>els.filter(e=>e.textContent===title&&e.parentElement.querySelector(':scope > .rich')).length,title);
    assert.equal(exactTitles,1,id+' exact rendered card title');
    const actual=await page.evaluate(id=>{
     const el=document.getElementById('resource-'+id+'-index');
     return {hasIndex:!!el,headings:Array.from(document.querySelectorAll('[id^="resource-'+id+'-section-"]')).map(h=>({id:h.id,label:h.textContent})),buttons:el?Array.from(el.querySelectorAll('.change-note-index-button')).map(b=>({label:b.textContent.trim(),unmatched:b.classList.contains('unmatched')})):[]};
    },id);
    assert.equal(actual.hasIndex,expected.index.length>0,id+' index presence');
    assert.deepEqual(actual.headings.map(h=>[h.id,norm(h.label)]),expected.headings.map(h=>[h.legacyAnchor,norm(h.label)]),id+' headings');
    assert.deepEqual(actual.buttons.map(b=>[b.label,b.unmatched]),expected.index.map(b=>[b.label,b.match==='unmatched']),id+' buttons');
    // Verify one representative native click per indexed record, including fallback where present.
    const i=expected.index.findIndex(x=>x.match==='fallback');
    const j=i>=0?i:expected.index.findIndex(x=>x.target);
    if(j>=0){
     const target=expected.headings.find(h=>h.target===expected.index[j].target);
     assert.ok(target);
     await page.locator('[id="resource-'+id+'-index"] .change-note-index-button').nth(j).evaluate(b=>b.click());
     assert.equal(await page.locator('[id="'+target.legacyAnchor+'"]').evaluate(e=>e.classList.contains('change-note-section-highlight')),true,id+' native click target');
    }
    console.log(JSON.stringify({width,slug,id,headings:actual.headings.length,buttons:actual.buttons.length,cardPresent:true,clickChecked:j>=0}));
   }
  }finally{await ctx.close();}
 }
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});

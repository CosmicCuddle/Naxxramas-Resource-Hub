'use strict';
// Isolated browser acceptance on the pinned public website. No external
// network, no real editor session, no source text or screenshots in logs.
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require(process.env.NAXX_PLAYWRIGHT||'playwright');
const {buildFixture,readPinned}=require('./performance-fixture.cjs');
const {splitPayload}=require('../naxx-patch-manager/archive-publication-review.cjs');
const origin='https://offline.invalid',prefix='/Naxxramas-Resource-Hub/';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.avif':'image/avif','.gif':'image/gif','.svg':'image/svg+xml','.woff2':'font/woff2'};
async function run(){
 const {candidate}=buildFixture(),overlay=new Map(candidate.files.map(f=>[f.path,Buffer.isBuffer(f.bytes)?f.bytes:Buffer.from(f.text,'utf8')]));
 const manifest=splitPayload(overlay.get('patch-notes/preview.js').toString('utf8'),'const inputs=','; if(typeof __naxxPatchSearchData').value.manifest;
 const old=manifest.releases[1],results=[],cache=new Map();
 const browser=await chromium.launch({headless:true});
 try{
  for(const width of [1440,390]){
   const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
   const requests=[],errors=[];let bytes=0,failOnce=false,useCandidate=false;
   try{
    await ctx.route('**/*',async route=>{
     const u=new URL(route.request().url());
     if(u.origin!==origin||!u.pathname.startsWith(prefix)||!['GET','HEAD'].includes(route.request().method()))return route.abort();
     let p=decodeURIComponent(u.pathname.slice(prefix.length));
     if(!p||p.endsWith('/'))p+='index.html';
     if(!/^[a-zA-Z0-9_.\/-]+$/.test(p)||p.split('/').some(s=>s==='..'||s==='.'))return route.abort();
     requests.push(p);
     if(p===old.path&&failOnce){failOnce=false;return route.fulfill({status:503,body:'Synthetic retry'});}
     let body=(useCandidate?overlay.get(p):null)??cache.get(p);
     if(!body){try{body=readPinned(p);cache.set(p,body);}catch{return route.fulfill({status:404,body:'Not found'});}}
     bytes+=body.length;
     return route.fulfill({body,contentType:types[path.extname(p)]||'application/octet-stream'});
    });
    let page=await ctx.newPage();
    page.on('pageerror',()=>errors.push('pageerror'));
    const baselineStart=performance.now();
    await page.goto(origin+prefix+'patch-notes/',{waitUntil:'domcontentloaded',timeout:90000});
    await page.locator('[id="'+manifest.latest+'"]').waitFor({state:'attached',timeout:90000});
    const baselineReadyMs=Math.round(performance.now()-baselineStart),baselineBytes=bytes;
    assert.ok(requests.includes('patches/content.html'),'Baseline did not fetch native source');
    await page.close();useCandidate=true;requests.length=0;errors.length=0;bytes=0;
    page=await ctx.newPage();page.on('pageerror',()=>errors.push('pageerror'));
    const start=performance.now();
    await page.goto(origin+prefix+'patch-notes/',{waitUntil:'domcontentloaded',timeout:90000});
    await page.locator('[id="'+manifest.latest+'"]').waitFor({state:'attached',timeout:90000});
    const readyMs=Math.round(performance.now()-start),initialBytes=bytes;
    assert.equal(requests.filter(p=>p.startsWith('patch-notes/data/releases/')).length,1);
    assert.ok(!requests.includes('patches/content.html'),'Large native source fetched');
    assert.ok(requests.some(p=>p.startsWith('patch-notes/data/shell/')));
    assert.ok(await page.evaluate(()=>document.body.classList.contains('runeforged-steel-ui')));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+3),'Initial horizontal overflow');
    assert.ok(initialBytes<baselineBytes,'Candidate served bytes did not decrease');
    // Mobile global search may be collapsed; exercise its native input handler
    // without assuming that the desktop search strip is visible.
    for(const query of ['spell id 14251','ripotse']){
     await page.evaluate(q=>{const input=document.getElementById('searchInput');input.value=q;input.dispatchEvent(new Event('input',{bubbles:true}));},query);
     await page.locator('#globalSearchResults .global-search-result').first().waitFor({state:'attached',timeout:15000});
     assert.ok((await page.locator('#globalSearchResults .global-search-result').first().textContent()).includes('Riposte'));
    }
    await page.evaluate(()=>closeGlobalSearch(true));
    await page.locator('.unified-advanced-search summary').click();
    const first=page.locator('.unified-filter-options input[type=checkbox]').first();
    await first.check();
    assert.ok(new URL(page.url()).searchParams.has('pn-category'));
    await page.locator('#patch-query').fill('ripotse');
    assert.equal(new URL(page.url()).searchParams.get('pn-q'),'ripotse');
    await page.locator('#patch-clear').click();
    assert.ok(!new URL(page.url()).searchParams.has('pn-q'));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+3),'Filter horizontal overflow');
    failOnce=true;
    await page.locator('.unified-release-index a').nth(1).click();
    await page.getByRole('button',{name:'Retry patch '+old.version}).waitFor({timeout:30000});
    await page.getByRole('button',{name:'Retry patch '+old.version}).click();
    await page.locator('[id="'+old.id+'"]').waitFor({state:'attached',timeout:90000});
    assert.equal(new URL(page.url()).hash,'#'+old.id);
    assert.equal(requests.filter(p=>p===old.path).length,2);
    assert.equal(requests.filter(p=>p.startsWith('patch-notes/data/releases/')&&p!==old.path).length,1);
    assert.equal(errors.length,0);
    results.push({width,baselineReadyMs,baselineBytes,readyMs,initialBytes,servedBytes:bytes,latestOnly:true,retry:true,filterUrl:true,globalSearch:true,theme:true});
   }finally{await ctx.close();}
  }
 }finally{await browser.close();}
 console.log(JSON.stringify({mode:'offline intercepted paired comparison (HTTP cache disabled, baseline then candidate)',results,canPublish:false}));
}
run().catch(()=>{console.error('Public performance browser acceptance failed; inspect isolated fixture locally.');process.exitCode=1;});

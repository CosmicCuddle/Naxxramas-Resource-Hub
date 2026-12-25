'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.NAXX_PLAYWRIGHT||'playwright');
const {start}=require('./local-review.cjs');
async function run(){
 const review=await start(0);
 let browser;
 try{
  const origin=new URL(review.url).origin;
  assert.equal((await fetch(review.url,{method:'POST'})).status,405);
  assert.equal((await fetch(origin+'/manifest.json')).status,404);
  assert.equal((await fetch(review.url+'patch-notes/preview.js',{method:'HEAD'})).status,200);
  const response=await fetch(review.url+'apply/');
  assert.ok(response.headers.get('content-security-policy').includes("form-action 'none'"));
  assert.ok(response.headers.get('content-security-policy').includes("frame-src 'none'"));
  browser=await chromium.launch({headless:true});
  for(const width of [1440,390]){
   const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
   try{
    let external=0;
    await ctx.route('**/*',route=>{if(new URL(route.request().url()).origin!==origin){external++;return route.abort();}return route.continue();});
    const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message.split('\n')[0]));
    const anchor='historical-1.0.6.8.4';
    for(const route of ['patches/index.html?qa=1#'+anchor,'change-notes/#'+anchor,'?section=Change%20Notes#'+anchor,'patch-notes/index.html#'+anchor]){
     await page.goto(review.url+route,{waitUntil:'domcontentloaded',timeout:90000});
     await page.waitForURL(u=>u.pathname.endsWith('/patch-notes/'),{timeout:90000});
     await page.locator('#unified-patch-preview').waitFor({state:'attached',timeout:90000});
     assert.equal(new URL(page.url()).hash,'#'+anchor);
     assert.equal(await page.locator('[id="'+anchor+'"]').count(),1);
     assert.equal(await page.locator('#unified-patch-preview article.card').count(),7);
     assert.equal(await page.evaluate(()=>NaxxEasySavePublicMode.supported(location)),false);
     if(route.includes('qa=1'))assert.equal(new URL(page.url()).searchParams.get('qa'),'1');
    }
    await page.locator('#patch-query').fill('Wrack');
    assert.ok(await page.locator('#patch-results a').count()>0);
    await page.reload({waitUntil:'domcontentloaded',timeout:90000});
    await page.locator('#unified-patch-preview').waitFor({state:'attached',timeout:90000});
    assert.equal(await page.locator('#unified-patch-preview').count(),1);
    // Capture only clean public views, without account data, forms or editor sessions.
    if(process.env.NAXX_VISUAL_DIR){
     const out=path.resolve(process.env.NAXX_VISUAL_DIR);
     fs.mkdirSync(out,{recursive:true});
     await page.goto(review.url+'patch-notes/',{waitUntil:'domcontentloaded',timeout:90000});
     await page.locator('#unified-patch-preview').waitFor({state:'attached',timeout:90000});
     await page.evaluate(()=>document.fonts.ready);
     await page.screenshot({path:path.join(out,'patch-notes-landing-'+width+'.png'),animations:'disabled'});
     await page.locator('#patch-query').fill('Wrack');
     assert.ok(await page.locator('#patch-results a').count()>0);
     await page.locator('.unified-search-panel').scrollIntoViewIfNeeded();
     await page.screenshot({path:path.join(out,'patch-notes-search-'+width+'.png'),animations:'disabled'});
     await page.locator('#patch-clear').click();
     await page.locator('.unified-release-card').first().locator('h2').first().scrollIntoViewIfNeeded();
     await page.screenshot({path:path.join(out,'patch-notes-reading-'+width+'.png'),animations:'disabled'});
    }
    await page.goto(review.url+'new-players/',{waitUntil:'domcontentloaded',timeout:90000});
    await page.locator('[data-naxx-guide-content="new-players"]').waitFor({state:'attached',timeout:90000});
    await page.waitForFunction(()=>document.querySelector('#mainNav button[data-section="Patches"] .nav-button-main > span:last-child')?.textContent.trim()==='Patch Notes',null,{timeout:90000});
    await page.goto(review.url+'talents/',{waitUntil:'domcontentloaded',timeout:90000});
    await page.waitForFunction(()=>document.getElementById('class')?.options.length>1,null,{timeout:90000});
    assert.equal(await page.locator('.toplinks a[href="../patch-notes/"]').count(),1);
    assert.deepEqual(errors,[]);
    assert.equal(external,0,'CSP allowed an external resource request');
    console.log(JSON.stringify({width,materialized:true,legacyRoutes:4,search:true,reload:true,guide:true,calculator:true,externalRequests:external}));
   }finally{await ctx.close();}
  }
 }finally{if(browser)await browser.close();await review.close();}
}
run().catch(e=>{console.error(String(e.message).split('\n')[0]);console.error(String(e.stack||'').split('\n').find(l=>l.includes('local-review-browser.cjs:'))||'');process.exitCode=1;});

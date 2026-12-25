'use strict';
// All requests intercepted, no real application submissions or live website writes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.NAXX_PLAYWRIGHT||'playwright');
const {fixture,presentationSource}=require('./route-fixture.cjs');
const {bundle}=require('./preview-bundle.cjs');
const root=fs.realpathSync('.'),origin='https://offline.invalid',prefix='/Naxxramas-Resource-Hub/';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp'};
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const loader=read('patches/index.html'),rootLoader=read('index.html'),changeLoader=read('change-notes/index.html'),css=read('tools/website-revamp/native-preview.css'),presentation=presentationSource(),source=bundle()+';';
const crossPage={guideEntries:Object.fromEntries(['new-players','rules','apply'].map(slug=>[slug,read(slug+'/index.html')])),guideBootstrap:read('assets/naxx-three-page-bootstrap.js'),talentEntry:read('talents/index.html')};
async function run(){
 const browser=await chromium.launch({headless:true});
 try{
  for(const width of [1440,390]){
   const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
   try{
    await ctx.route('**/*',async route=>{
     const u=new URL(route.request().url());
     if(!['GET','HEAD'].includes(route.request().method()))return route.abort();
     if(u.hostname==='tally.so')return route.fulfill({status:200,contentType:u.pathname.endsWith('.js')?'text/javascript':'text/html',body:u.pathname.endsWith('.js')?'window.Tally={loadEmbeds(){}};':'<!doctype html><p>QA only</p>'});
     if(u.origin!==origin||!u.pathname.startsWith(prefix))return route.abort();
     const f=fixture(u.href,loader,rootLoader,css,source,presentation,{changeLoader,crossPage});
     if(f)return route.fulfill({...f,contentType:f.contentType||types['.html']});
     try{
      let p=path.resolve(root,decodeURIComponent(u.pathname.slice(prefix.length)));
      if(fs.statSync(p).isDirectory())p=path.join(p,'index.html');
      p=fs.realpathSync(p);if(!p.startsWith(root+path.sep))throw Error('outside root');
      return route.fulfill({body:fs.readFileSync(p),contentType:types[path.extname(p)]||'application/octet-stream'});
     }catch{return route.fulfill({status:404,body:'Not found'});}
    });
    const page=await ctx.newPage(),errors=[];page.on('pageerror',()=>errors.push('pageerror'));
    for(const slug of ['new-players','rules','apply']){
     await page.goto(origin+prefix+slug+'/',{waitUntil:'domcontentloaded',timeout:90000});
     await page.waitForFunction(slug=>document.querySelector('[data-naxx-guide-content="'+slug+'"]')&&typeof buildGlobalSearchIndex==='function'&&document.getElementById('unified-public-navigation')&&['mainNav','mobileNav'].every(id=>document.getElementById(id)?.querySelector('button[data-section="Patches"] .nav-button-main > span:last-child')?.textContent.trim()==='Patch Notes'),slug,{timeout:90000});
     const state=await page.evaluate(slug=>({
      theme:document.body.classList.contains('runeforged-steel-ui'),
      guide:!!document.querySelector('[data-naxx-guide-content="'+slug+'"]'),
      nav:['mainNav','mobileNav'].map(id=>{const n=document.getElementById(id);return {patch:n.querySelectorAll('[data-section="Patches"]').length,old:n.querySelectorAll('[data-section="Change Notes"]').length,optional:n.querySelectorAll('[data-section="Optional Patches"]').length};}),
      unified:buildGlobalSearchIndex().filter(r=>r.kind==='unifiedPatch').length,
      optional:buildGlobalSearchIndex().some(r=>r.section==='Optional Patches'),
      application:slug==='apply'?!document.getElementById('naxx-tally-live-application').hidden:true
     }),slug);
     assert.equal(state.theme,true);assert.equal(state.guide,true);assert.equal(state.unified,13);assert.equal(state.optional,true);assert.equal(state.application,true);
     for(const n of state.nav)assert.deepEqual(n,{patch:1,old:0,optional:1});
     if(width===390)await page.locator('.mobile-top button').first().click();
     await page.locator((width===1440?'#mainNav':'#mobileNav')+' button[data-section="Patches"]').click();
     await page.waitForURL(u=>u.pathname===prefix+'patch-notes/',{timeout:90000});
     await page.locator('#unified-patch-preview').waitFor({state:'attached',timeout:90000});
     console.log(JSON.stringify({width,slug,...state,canonicalNavigation:true}));
    }
    await page.goto(origin+prefix+'talents/',{waitUntil:'domcontentloaded',timeout:90000});
    await page.waitForFunction(()=>document.getElementById('class')?.options.length>1,{},{timeout:90000});
    assert.equal(await page.locator('.toplinks a[href="../patch-notes/"]').count(),1);
    assert.equal(await page.locator('.toplinks a[href="../change-notes/"],.toplinks a[href="../patches/"]').count(),0);
    assert.equal(await page.locator('#remaining').textContent(),'51');
    await page.locator('.toplinks a[href="../patch-notes/"]').click();
    await page.waitForURL(u=>u.pathname===prefix+'patch-notes/',{timeout:90000});
    await page.locator('#unified-patch-preview').waitFor({state:'attached',timeout:90000});
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({width,calculatorNavigation:true,calculatorDataLoaded:true,pageErrors:errors.length}));
   }finally{await ctx.close();}
  }
 }finally{await browser.close();}
}
run().catch(e=>{console.error(String(e.message).split('\n')[0]);console.error(String(e.stack||'').split('\n').find(l=>l.includes('cross-page-browser.cjs:'))||'');process.exitCode=1;});

'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.NAXX_PLAYWRIGHT||'playwright');
const {mountPreview,previewInputs}=require('./preview-mount.cjs');
const {bindLocalLinks}=require('./local-navigation.cjs');
const {payload,mount}=require('./search-controls.cjs');
const {matchRecords}=require('./display-search.cjs');
const root=fs.realpathSync('.');
const origin='https://offline.invalid',prefix='/Naxxramas-Resource-Hub/';
async function run(){
 const inputs=previewInputs(),browser=await chromium.launch({headless:true});
 try{
 for(const width of [1440,390]){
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

 const page=await ctx.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.text().startsWith('PREVIEW_REPLACEMENT'))console.log(m.text());});
 page.on('framenavigated',frame=>{if(frame===page.mainFrame())console.log('MAIN_FRAME '+frame.url());});
 await page.goto(origin+prefix+'patches/',{waitUntil:'domcontentloaded',timeout:90000});
 await page.waitForLoadState('load',{timeout:90000});
 await page.locator('#resourceGrid .card').first().waitFor({state:'attached',timeout:90000});
 await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,0)));
 const before=await page.evaluate(()=>({theme:document.body.classList.contains('runeforged-steel-ui'),nav:document.querySelectorAll('.side-nav button').length}));
 assert.ok(before.theme);assert.ok(before.nav>0);
 await page.evaluate(({source,search,matcher,links,inputs})=>{
 const script=document.createElement('script');
 script.textContent='window.__isolatedPreviewDispose=('+source+')(document.getElementById("resourceGrid"),'+JSON.stringify(inputs.html).replace(/</g,'\\u003c')+','+JSON.stringify(inputs.data).replace(/</g,'\\u003c')+',('+search+'),('+matcher+'),('+links+'));';
 document.head.append(script);script.remove();
 },{source:mountPreview.toString(),search:mount.toString(),matcher:matchRecords.toString(),links:bindLocalLinks.toString(),inputs});
 await page.addStyleTag({content:fs.readFileSync(path.join(__dirname,'native-preview.css'),'utf8')});
 const geometry=await page.locator('.unified-release-index').evaluate(el=>{
  const rect=el.getBoundingClientRect();
  const rows=[...el.children].map(a=>a.getBoundingClientRect());
  return {visible:rows.filter(r=>r.top>=rect.top-1&&r.bottom<=rect.bottom+1).length,scrollable:el.scrollHeight>el.clientHeight,height:el.clientHeight};
 });
 assert.equal(geometry.visible,5);assert.equal(geometry.scrollable,true);
 await page.locator('.unified-release-index a').last().focus();
 assert.ok(await page.locator('.unified-release-index').evaluate(el=>el.scrollTop>0));
 await page.locator('.unified-release-index').evaluate(el=>{el.scrollTop=0;});
 const result=await page.evaluate(()=>({theme:document.body.classList.contains('runeforged-steel-ui'),nav:document.querySelectorAll('.side-nav button').length,cards:document.querySelectorAll('#unified-patch-preview article.card').length,versions:document.querySelectorAll('.unified-release-index a').length,overflow:document.documentElement.scrollWidth>innerWidth}));
 assert.equal(result.theme,true);assert.equal(result.nav,before.nav);assert.equal(result.cards,12);assert.equal(result.versions,7);
 await page.locator('.unified-release-index a').first().click();
 assert.equal(new URL(page.url()).hash,'#historical-1.0.6.8.4');
 assert.equal(new URL(page.url()).pathname,prefix+'patches/');
 assert.equal(await page.locator('#unified-patch-preview').count(),1,'Preview root replaced by native rendering');
 assert.equal(await page.locator('#unified-patch-preview details').count(),11,'Historical details missing from mounted preview');
 const original=page.locator('#unified-patch-preview details').first();
 await original.locator('summary').click();
 assert.equal(await original.evaluate(el=>el.open),true);
 await original.locator('summary').click();
 assert.equal(await original.evaluate(el=>el.open),false);
 const anchors=await page.locator('#unified-patch-preview .legacy-anchor').evaluateAll(els=>els.map(el=>el.id));
 assert.equal(anchors.length,341);
 assert.equal(new Set(anchors).size,341);
 for(const id of [anchors[0],anchors.at(-1)]){
  await page.evaluate(id=>{location.hash=id;},id);
  await page.waitForFunction(id=>location.hash==='#'+id&&!!document.getElementById(id),id);
 }
 assert.equal(result.overflow,false);
 await page.locator('#patch-query').fill('ZZZ_FIXTURE_NOT_PRESENT');
 assert.equal(await page.locator('#patch-count').textContent(),'0 matching records');
 await page.locator('#patch-query').fill('Wrack Shadow Mastery');
 await page.locator('#patch-scope').selectOption('current');
 await page.locator('#patch-version').selectOption('historical-1.0.6.8.4');
 assert.ok(await page.locator('#patch-results a').count()>0);
 await page.locator('#patch-results a').first().click();
 assert.ok(await page.evaluate(()=>!!document.getElementById(location.hash.slice(1))));
 assert.equal(new URL(page.url()).pathname,prefix+'patches/');
 await page.locator('#patch-query').fill('');
 await page.locator('#patch-scope').selectOption('archive');
 assert.equal(await page.locator('#patch-results a').count(),12);
 await page.evaluate(()=>window.__isolatedPreviewDispose());
 assert.equal(await page.locator('#unified-patch-preview').count(),0);
 assert.ok(await page.locator('#resourceGrid .card').count()>0);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({width,...result,clickVerified:true,indexGeometry:geometry,keyboardScrollVerified:true,editorialToggleVerified:true,anchorCount:anchors.length,searchVerified:true,restoreVerified:true}));
 }finally{await ctx.close();}
 }
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});

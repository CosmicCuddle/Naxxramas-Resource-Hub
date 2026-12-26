'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.NAXX_PLAYWRIGHT||'playwright');
const {bundle}=require('./preview-bundle.cjs');
const {fixture,presentationSource}=require('./route-fixture.cjs');
const crypto=require('node:crypto');
const root=fs.realpathSync('.');
const origin='https://offline.invalid',prefix='/Naxxramas-Resource-Hub/';
async function verifyPublicNav(page){
 // The original index loader fetches content and document.write()s it
 // asynchronously; load can describe the temporary loader document.
 await page.waitForFunction(()=>document.getElementById('unified-public-navigation')&&typeof buildGlobalSearchIndex==='function'&&['mainNav','mobileNav'].every(id=>{
  const root=document.getElementById(id);
  return root?.querySelector('button[data-section="Patches"] .nav-button-main > span:last-child')?.textContent.trim()==='Patch Notes'&&!root.querySelector('button[data-section="Change Notes"]');
 }),null,{timeout:90000});
 const nav=await page.evaluate(()=>['mainNav','mobileNav'].map(id=>{
  const root=document.getElementById(id);
  const patches=[...root.querySelectorAll('button[data-section="Patches"]')];
  return {count:patches.length,label:patches[0]?.querySelector('.nav-button-main > span:last-child')?.textContent.trim(),old:root.querySelectorAll('button[data-section="Change Notes"]').length,optional:root.querySelectorAll('button[data-section="Optional Patches"]').length};
 }));
 for(const n of nav)assert.deepEqual(n,{count:1,label:'Patch Notes',old:0,optional:1});
 const top=await page.locator('[aria-label="Updates menu"] .wh-pro-dropdown-item').evaluateAll(buttons=>buttons.filter(b=>getComputedStyle(b).display!=='none').map(b=>[...b.querySelectorAll('.wh-pro-dropdown-text > span')].filter(t=>getComputedStyle(t).display!=='none').map(t=>t.textContent.trim()).join('')));
 assert.deepEqual(top,['Patch Notes','Optional Patches']);
}
async function run(){
 const source=bundle(),loader=fs.readFileSync('patches/index.html','utf8'),rootLoader=fs.readFileSync('index.html','utf8'),changeLoader=fs.readFileSync('change-notes/index.html','utf8'),presentation=presentationSource(),css=fs.readFileSync(path.join(__dirname,'native-preview.css'),'utf8'),browser=await chromium.launch({headless:true});
 try{
 for(const width of [1440,390]){
 const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
 try{
   await ctx.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin||!u.pathname.startsWith(prefix)||!['GET','HEAD'].includes(route.request().method()))return route.abort();
    const response=fixture(u.href,loader,rootLoader,css,'window.__isolatedPreviewDispose='+source+';',presentation,{changeLoader});
    if(response)return route.fulfill({...response,contentType:response.contentType||'text/html; charset=utf-8'});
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
 await page.goto(origin+prefix+(width===1440?'patches/':'change-notes/')+'#historical-1.0.6.8.4',{waitUntil:'domcontentloaded',timeout:90000});
 await page.waitForURL(u=>u.pathname===prefix+'patch-notes/',{timeout:90000});
 await page.waitForLoadState('load',{timeout:90000});
 await page.locator('#resourceGrid .card').first().waitFor({state:'attached',timeout:90000});
 await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,0)));
 const before=await page.evaluate(()=>({theme:document.body.classList.contains('runeforged-steel-ui'),nav:document.querySelectorAll('.side-nav button').length}));
 assert.ok(before.theme);assert.ok(before.nav>0);
 await page.locator('#unified-patch-preview').waitFor({state:'attached',timeout:90000});
 assert.equal(new URL(page.url()).pathname,prefix+'patch-notes/');
 assert.equal(new URL(page.url()).hash,'#historical-1.0.6.8.4');
 await verifyPublicNav(page);
 assert.equal(await page.locator('#sectionHeading').textContent(),'Patch Notes');
 // Check actual response bytes, not only the embedded DATA or DOM.
 for(const raw of ['patches/content.html','patches/update-1.0.6.8.4.json','site-content.html']){
  const expected=crypto.createHash('sha256').update(fs.readFileSync(raw)).digest('hex');
  const actual=await page.evaluate(async url=>{
   const response=await fetch(url,{cache:'no-store'});
   if(!response.ok)throw Error('Raw source unavailable');
   return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await response.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
  },origin+prefix+raw);
  assert.equal(actual,expected,'Raw source changed: '+raw);
 }

 await page.waitForFunction(()=>{const el=document.getElementById('historical-1.0.6.8.4');if(!el)return false;const r=el.getBoundingClientRect();return r.top>=-2&&r.top<innerHeight;});
 const globalIndex=await page.evaluate(()=>buildGlobalSearchIndex().map(({kind,section,target})=>({kind,section,target})));
 assert.equal(globalIndex.filter(r=>r.kind==='unifiedPatch').length,13);
 assert.ok(globalIndex.some(r=>r.section==='Optional Patches'));
 assert.ok(globalIndex.some(r=>r.section==='Class Handbooks'));
 await page.locator('#searchInput').fill('Wrack Shadow Mastery');
 const globalResult=page.locator('#globalSearchResults .global-search-result').filter({hasText:'Patch Notes'}).first();
 await globalResult.waitFor({state:'visible'});
 await globalResult.click();
 await page.waitForFunction(()=>location.hash.length>1&&!!document.getElementById(location.hash.slice(1)));
 assert.equal(new URL(page.url()).pathname,prefix+'patch-notes/');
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
 assert.equal(result.theme,true);assert.equal(result.nav,before.nav);assert.equal(result.cards,7);assert.equal(result.versions,7);
 await page.locator('.unified-release-index a').first().click();
 assert.equal(new URL(page.url()).hash,'#historical-1.0.6.8.4');
 assert.equal(new URL(page.url()).pathname,prefix+'patch-notes/');
 assert.equal(await page.locator('#unified-patch-preview').count(),1,'Preview root replaced by native rendering');
 assert.equal(await page.locator('#unified-patch-preview .unified-source-content').count(),12);
 assert.equal(await page.locator('#unified-patch-preview .unified-release-navigation').count(),7);
 assert.equal(await page.locator('#unified-patch-preview .unified-change-body > details').count(),11,'Historical details missing from mounted preview');
 const original=page.locator('#unified-patch-preview .unified-change-body > details').first();
 await original.locator('summary').click();
 assert.equal(await original.evaluate(el=>el.open),true);
 await original.locator('summary').click();
 assert.equal(await original.evaluate(el=>el.open),false);
 const firstCard=page.locator('.unified-release-card').first();
 const allChanges=firstCard.locator('.unified-change-details');
 assert.ok(await allChanges.count()>5);
 async function pressExpand(expand){
  const button=firstCard.locator('[data-patch-expand="'+expand+'"]');
  // Position the real control in the available viewport, not under native chrome.
  await button.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await button.click();
 }
 const scrollStyle=await page.evaluate(()=>({behavior:getComputedStyle(document.documentElement).scrollBehavior,top:parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop),bottom:parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom)}));
 assert.equal(scrollStyle.behavior,'auto');assert.ok(scrollStyle.top>=12);assert.ok(scrollStyle.bottom>=12);
 await pressExpand(false);
 assert.equal(await firstCard.locator('.unified-change-details[open]').count(),0);
 const firstHeading=firstCard.locator('.unified-heading-index a').first();
 const headingTarget=await firstHeading.evaluate(a=>decodeURIComponent(new URL(a.href).hash.slice(1)));
 await firstHeading.click();
 await page.waitForFunction(id=>{
  const target=document.getElementById(id),section=target?.closest('.unified-change-section');
  return !!section?.querySelector(':scope > details[open]');
 },headingTarget);
 assert.equal(decodeURIComponent(new URL(page.url()).hash.slice(1)),headingTarget);
 await pressExpand(true);
 assert.equal(await firstCard.locator('.unified-change-details[open]').count(),await allChanges.count());
 await pressExpand(false);
 // Clicking the same heading again must reveal it even without hashchange.
 await firstHeading.click();
 await page.waitForFunction(id=>!!document.getElementById(id)?.closest('.unified-change-section')?.querySelector(':scope > details[open]'),headingTarget);
 await pressExpand(false);
 // A distinct fragment is required for the hashchange case.
 const deepId=await firstCard.locator('.unified-change-section .legacy-anchor').evaluateAll((els,previous)=>els.map(el=>el.id).find(id=>id!==previous),headingTarget);
 assert.ok(deepId&&deepId!==headingTarget);
 await page.evaluate(id=>{location.hash=id;},deepId);
 await page.waitForFunction(id=>!!document.getElementById(id)?.closest('.unified-change-section')?.querySelector(':scope > details[open]'),deepId);
 await pressExpand(false);
 await page.goBack();
 await page.waitForFunction(id=>decodeURIComponent(location.hash.slice(1))===id&&!!document.getElementById(id)?.closest('.unified-change-section')?.querySelector(':scope > details[open]'),headingTarget);
 await pressExpand(false);
 await page.goForward();
 await page.waitForFunction(id=>decodeURIComponent(location.hash.slice(1))===id&&!!document.getElementById(id)?.closest('.unified-change-section')?.querySelector(':scope > details[open]'),deepId);
 await pressExpand(true);
 console.log(JSON.stringify({width,expandCollapseVerified:true,headingTargetExpanded:true,legacyTargetExpanded:true,fragmentHistoryVerified:true}));
 const anchors=await page.locator('#unified-patch-preview .legacy-anchor').evaluateAll(els=>els.map(el=>el.id));
 assert.equal(anchors.length,341);
 assert.equal(new Set(anchors).size,341);
 for(const id of [anchors[0],anchors.at(-1)]){
  await page.evaluate(id=>{location.hash=id;},id);
  await page.waitForFunction(id=>location.hash==='#'+id&&!!document.getElementById(id),id);
 }
 assert.equal(result.overflow,false);
 await page.locator('#patch-query').fill('ZZZ_FIXTURE_NOT_PRESENT');
 assert.equal(await page.locator('#patch-count').textContent(),'0 matching changes');
 await page.locator('#patch-query').fill('Wrack Shadow Mastery');
 await page.locator('#patch-scope').selectOption('current');
 await page.locator('.unified-advanced-search > summary').click();
 await page.locator('#patch-version').selectOption('historical-1.0.6.8.4');
 assert.ok(await page.locator('#patch-results a').count()>0);
 await page.locator('#patch-results a').first().click();
 assert.ok(await page.evaluate(()=>!!document.getElementById(location.hash.slice(1))));
 assert.equal(new URL(page.url()).pathname,prefix+'patch-notes/');
 await page.locator('#patch-query').fill('');
 await page.locator('#patch-category').selectOption('classes-abilities');
 await page.locator('#patch-update-type').selectOption('server-client');
 assert.equal(await page.locator('#patch-results a').count(),2);
 assert.equal(await page.locator('#patch-results a').first().evaluate(a=>!!document.getElementById(new URL(a.href).hash.slice(1))),true);
 await page.locator('#patch-category').selectOption('unknown');
 await page.locator('#patch-update-type').selectOption('unknown');
 await page.locator('#patch-scope').selectOption('archive');
 assert.equal(await page.locator('#patch-results a').count(),20);
 await page.locator('#patch-more').click();
 assert.equal(await page.locator('#patch-results a').count(),40);
 await page.locator('#patch-clear').click();
 assert.equal(await page.locator('#patch-results a').count(),0);
 assert.equal(await page.locator('#patch-results').isVisible(),false);
 const layout=await page.evaluate(()=>{
  const grid=document.getElementById('resourceGrid').getBoundingClientRect(),root=document.getElementById('unified-patch-preview').getBoundingClientRect();
  const archive=document.querySelector('.unified-archive-panel').getBoundingClientRect(),body=document.querySelector('.unified-archive-content').getBoundingClientRect();
  const input=document.getElementById('patch-query'),style=getComputedStyle(input),row=getComputedStyle(document.querySelector('.unified-release-index a'));
  return {fullWidth:root.width>=grid.width-3,darkInput:style.backgroundColor==='rgb(14, 13, 11)',inputHeight:input.getBoundingClientRect().height,archiveFont:row.fontSize,contentFullWidth:body.width>=root.width-3,stacked:body.top>=archive.bottom-1,duplicateTitle:document.querySelectorAll('#unified-patch-preview > h1').length};
 });
 assert.equal(layout.fullWidth,true);assert.equal(layout.darkInput,true);assert.ok(layout.inputHeight>=42);
 assert.equal(layout.archiveFont,'13px');assert.equal(layout.duplicateTitle,0);
 assert.equal(layout.stacked,true);assert.equal(layout.contentFullWidth,true);
 assert.equal(await page.locator('.unified-latest-kicker').count(),1);
 assert.equal(await page.locator('.unified-year-heading').first().textContent(),'2026');
 const headingIndex=await page.locator('.unified-heading-index').first().evaluate(el=>({height:el.clientHeight,scrollable:el.scrollHeight>el.clientHeight}));
 assert.equal(headingIndex.height,220);assert.equal(headingIndex.scrollable,true);
 const headingRows=await page.locator('.unified-heading-index').first().evaluate(el=>{
  el.scrollTop=0;
  const r=el.getBoundingClientRect();
  return [...el.children].filter(a=>{const b=a.getBoundingClientRect();return b.top>=r.top-1&&b.bottom<=r.bottom+1;}).length;
 });
 assert.equal(headingRows,5,'Five complete heading rows must be visible');
 console.log(JSON.stringify({width,visualLayout:layout}));
 await page.evaluate(()=>window.__isolatedPreviewDispose());
 assert.equal(await page.locator('#unified-patch-preview').count(),0);
 assert.equal(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--naxx-patch-scroll-top')),'');
 assert.equal(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--naxx-patch-scroll-bottom')),'');
 assert.ok(await page.locator('#resourceGrid .card').count()>0);
 await page.goto(origin+prefix,{waitUntil:'load',timeout:90000});
 await page.waitForFunction(()=>typeof buildGlobalSearchIndex==='function'&&buildGlobalSearchIndex().some(r=>r.kind==='unifiedPatch'));
 await verifyPublicNav(page);
 await page.locator('#searchInput').fill('Wrack Shadow Mastery');
 const input=page.locator('#searchInput');
 await input.fill('Optional Patches');
 await page.locator('#globalSearchResults .global-search-result').filter({hasText:'Optional Patches'}).first().waitFor({state:'visible'});
 await input.fill('Wrack Shadow Mastery');
 await page.locator('#globalSearchResults .global-search-result').first().waitFor({state:'visible'});
 await input.press('ArrowDown');
 const selected=await page.evaluate(()=>globalSearchResultsCache[globalSearchActiveIndex]);
 assert.ok(selected);
 // Navigate to a unified result using the original keyboard handler.
 for(let i=0;i<50;i++){
  if(await page.evaluate(()=>globalSearchResultsCache[globalSearchActiveIndex]?.kind==='unifiedPatch'))break;
  await input.press('ArrowDown');
 }
 assert.equal(await page.evaluate(()=>globalSearchResultsCache[globalSearchActiveIndex]?.kind),'unifiedPatch');
 await input.press('Enter');
 await page.waitForURL(u=>u.pathname===prefix+'patch-notes/'&&u.hash.length>1,{timeout:90000});
 await page.locator('#unified-patch-preview').waitFor({state:'attached',timeout:90000});
 await page.waitForFunction(()=>!!document.getElementById(location.hash.slice(1)));
 await page.goto(origin+prefix,{waitUntil:'load',timeout:90000});
 await page.locator('#searchInput').fill('Optional Patches');
 const optional=page.locator('#globalSearchResults .global-search-result').filter({hasText:'Optional Patches'}).first();
 await optional.waitFor({state:'visible'});
 await optional.click();
 await page.waitForFunction(()=>document.querySelector('#resourceGrid')?.textContent.includes('Optional Patches')||document.querySelector('#resourceGrid')?.textContent.includes('Optional Patch')||document.title.includes('Optional Patches'));
 assert.equal(await page.locator('#unified-patch-preview').count(),0);
 await page.locator('#searchInput').fill('the');
 await page.locator('#globalSearchResults .global-search-result').first().waitFor({state:'visible'});
 assert.ok(await page.locator('#globalSearchResults .global-search-result').count()<=50);
 await page.goto(origin+prefix,{waitUntil:'load',timeout:90000});
 await verifyPublicNav(page);
 // The pinned Runeforged Steel v18 CSS intentionally disables the
 // old header on desktop; mobile CSS hides it too. Never force it visible.
 assert.equal(await page.locator('#whProGlobalBar').isVisible(),false);
 if(width===1440){
  await page.locator('#mainNav button[data-section="Patches"]').click();
 }else{
  await page.locator('.mobile-top button').first().click();
  await page.locator('#mobileNav button[data-section="Patches"]').click();
 }
 await page.waitForURL(u=>u.pathname===prefix+'patch-notes/',{timeout:90000});
 await page.locator('#unified-patch-preview').waitFor({state:'attached',timeout:90000});
 await verifyPublicNav(page);
 // Exercise native rerender and visual editor transitions in the offline
 // fixture only. No credentials, export, save or remote writes.
 await page.evaluate(()=>showSection('Patches'));
 await page.locator('#unified-patch-preview').waitFor({state:'attached'});
 assert.equal(await page.locator('#unified-patch-preview article.card').count(),7);
 const originalRecords=await page.evaluate(()=>JSON.stringify(DATA.resources.filter(r=>['Patches','Change Notes','Optional Patches'].includes(r.section))));
 await page.evaluate(()=>enterVisualAdminMode());
 await page.locator('#unified-patch-preview').waitFor({state:'detached'});
 assert.equal(await page.evaluate(()=>isVisualAdminMode()),true);
 assert.ok(await page.locator('#resourceGrid .card').count()>0);
 assert.equal(await page.locator('#mainNav button[data-section="Change Notes"]').count(),1);
 assert.equal(await page.locator('#mainNav button[data-section="Patches"]').count(),1);
 await page.evaluate(()=>leaveVisualAdminMode());
 await page.locator('#unified-patch-preview').waitFor({state:'attached'});
 assert.equal(await page.locator('#unified-patch-preview article.card').count(),7);
 await verifyPublicNav(page);
 assert.equal(await page.evaluate(()=>JSON.stringify(DATA.resources.filter(r=>['Patches','Change Notes','Optional Patches'].includes(r.section)))),originalRecords);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({width,...result,clickVerified:true,indexGeometry:geometry,keyboardScrollVerified:true,editorialToggleVerified:true,anchorCount:anchors.length,searchVerified:true,restoreVerified:true,legacyRouteVerified:true,initialFragmentVisible:true,globalSearchVerified:true,homeSearchVerified:true,globalKeyboardVerified:true,optionalSearchVisible:true,optionalNavigationVerified:true,searchLimitVerified:true,publicSidebarVerified:true,legacyDropdownLabelsVerified:true,legacyHeaderHiddenVerified:true,publicMenuNavigationVerified:true,nativeRerenderVerified:true,visualAdminTransitionVerified:true,rawSourceBytesVerified:true}));
 }finally{await ctx.close();}
 }
 }finally{await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});

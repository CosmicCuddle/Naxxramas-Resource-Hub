'use strict';
// Exercise the exact accepted website tree with two in-memory replacements.
// Synthetic content only. No public network, writes, deployment or credentials.
const {test}=require('node:test'),assert=require('node:assert/strict'),cp=require('node:child_process'),path=require('node:path'),{createHash}=require('node:crypto');
const {chromium}=require(process.env.NAXX_PLAYWRIGHT||'playwright');
const m=require('./draft-model.cjs'),{loadArchive,openHistoricalDraft}=require('./historical-adapter.cjs'),{prepareCandidate}=require('./publication-review.cjs'),{prepareArchiveReview,LIVE}=require('./archive-publication-review.cjs');
const {prepareQuietEdit,verifyQuietEdit}=require('./quiet-edit-review.cjs');
const root=path.resolve(__dirname,'../..'),origin='https://offline.invalid',prefix='/Naxxramas-Resource-Hub/';
const git=args=>cp.execFileSync('git',args,{cwd:root,maxBuffer:32*1024*1024});
const digest=b=>createHash('sha256').update(b).digest('hex');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json','.css':'text/css; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp','.woff':'font/woff','.woff2':'font/woff2','.ico':'image/x-icon'};
function fixture(){
 let d=m.createDraft({version:'1.0.7.0.0',title:'Synthetic release verification',entryDate:'2026-12-28'});
 d=m.editRelease(d,0,{updateType:'server',classifications:['Gameplay']});
 d=m.acceptTextImport(d,1,m.previewTextImport('# Synthetic archive beacon\nPRIVATE ORIGINAL TEST MARKER'));
 d=m.editChange(d,2,d.changeIds[0],{description:'Synthetic archive verification body <script>never execute</script>',primaryCategoryId:'general',updateType:'server',changeType:'Fixed'});
 const baseline={sourceCommit:LIVE,publishedVersions:loadArchive().approved.releases.map(r=>r.version)};
 const approval={candidateSha256:prepareCandidate(d,baseline).candidateSha256,ownerReference:'Synthetic review only',confirmed:true};
 return {d,result:prepareArchiveReview(d,approval)};
}
async function exerciseCandidate(result,exercise){
 const entries=new Map(git(['ls-tree','-rz',LIVE]).toString('utf8').split('\0').filter(Boolean).map(x=>{
  const m=/^(\d+) blob ([0-9a-f]{40})\t(.+)$/.exec(x);assert.ok(m,'Unexpected pinned tree entry');return [m[3],{mode:m[1],sha:m[2]}];
 }));
 const replacements=new Map(result.files.map(f=>[f.path,Buffer.from(f.text,'utf8')]));
 for(const f of result.files)assert.equal(digest(replacements.get(f.path)),f.candidateSha256);
 const cache=new Map();
 function pinned(file){
  const entry=entries.get(file);if(!entry||entry.mode!=='100644')return null;
  if(!cache.has(file))cache.set(file,git(['cat-file','blob',entry.sha]));
  return cache.get(file);
 }
 const browser=await chromium.launch({headless:true});
 try{
  for(const width of [1440,390]){
   const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
   try{
    const served=new Set(),errors=[],writes=[];
    await ctx.route('**/*',async route=>{
     const req=route.request(),u=new URL(req.url());
     if(!['GET','HEAD'].includes(req.method())){writes.push(req.method());return route.abort();}
     if(u.origin!==origin||!u.pathname.startsWith(prefix))return route.abort();
     let file;
     try{file=decodeURIComponent(u.pathname.slice(prefix.length));}catch{return route.abort();}
     if(file===''||file.endsWith('/'))file+='index.html';
     if(!/^[a-zA-Z0-9_.\/-]+$/.test(file)||file.split('/').some(x=>!x||x==='.'||x==='..'))return route.abort();
     // Do not serve repository documentation, tools or unrelated hidden paths.
     if(!/^(index\.html|site-content\.html|(?:patches|change-notes|patch-notes|assets|new-players|rules|apply|talents)\/.+)$/.test(file))return route.fulfill({status:404,body:'Not found'});
     const body=replacements.get(file)||pinned(file);
     if(!body)return route.fulfill({status:404,body:'Not found'});
     served.add(file);
     return route.fulfill({status:200,body:req.method()==='HEAD'?Buffer.alloc(0):body,contentType:types[path.extname(file)]||'application/octet-stream'});
    });
    const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
    const ready=async()=>page.locator('#unified-patch-preview').waitFor({state:'attached',timeout:90000});
    async function checkLocalTarget(link,id){
     const actual=new URL(await link.getAttribute('href'),page.url()),expected=new URL(page.url());
     expected.hash=id;
     assert.equal(actual.href,expected.href,'Link must retain exact origin, route, query and target');
    }
    await exercise({page,ready,checkLocalTarget,width});
    for(const f of result.files)assert.ok(served.has(f.path),'Candidate asset not served');
    for(const file of ['patches/content.html','patches/update-1.0.6.8.4.json','site-content.html']){
     // Hash the actual full HTTP response inside Chromium. Transfer only the
     // 32-byte digest, not millions of individual JS numbers over Playwright.
     const actual=await page.evaluate(async url=>{
      const response=await fetch(url,{cache:'no-store'});
      if(!response.ok)throw Error('Raw source unavailable');
      const hash=await crypto.subtle.digest('SHA-256',await response.arrayBuffer());
      return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
     },origin+prefix+file);
     assert.equal(actual,digest(pinned(file)),'Original source bytes changed');
    }
    assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
    console.log(JSON.stringify({width,scenario:result.manifest.operation||"first-publication",archiveSearch:true,globalSearch:true,legacyNavigation:true,rawSourcesUnchanged:true}));
   }finally{await ctx.close();}
  }
 }finally{await browser.close();}
}
test('native accepted website displays and searches a reviewed synthetic first release',{timeout:240000},async()=>{
 const {d,result}=fixture(),releaseId='draft-release-'+d.id,changeId='draft-change-'+d.changeIds[0],recordId='draft-record-'+d.id;
 await exerciseCandidate(result,async({page,ready,checkLocalTarget})=>{
    await page.goto(origin+prefix+'patches/#historical-1.0.6.8.4',{waitUntil:'domcontentloaded',timeout:90000});
    await page.waitForURL(u=>u.pathname===prefix+'patch-notes/',{timeout:90000});await ready();
    assert.equal(new URL(page.url()).hash,'#historical-1.0.6.8.4');
    assert.equal(await page.locator('#historical-1\\.0\\.6\\.8\\.4').count(),1);
    assert.equal(await page.locator('#unified-patch-preview article.card').count(),8);
    assert.equal(await page.locator('.unified-release-index a').count(),8);
    await checkLocalTarget(page.locator('.unified-release-index a').first(),releaseId);
    assert.ok(await page.evaluate(()=>document.body.classList.contains('runeforged-steel-ui')));
    assert.equal(await page.locator('#unified-patch-preview .legacy-anchor').count(),341);
    assert.equal(await page.locator('#unified-patch-preview .unified-change-body > details').count(),11);
    const change=page.locator('[id="'+changeId+'"]');
    assert.equal(await change.count(),1);
    assert.ok((await change.textContent()).includes('Synthetic archive verification body <script>never execute</script>'));
    assert.equal(await change.locator('script').count(),0);
    assert.ok(!(await page.locator('#unified-patch-preview').textContent()).includes('PRIVATE ORIGINAL TEST MARKER'));
    await page.locator('#patch-query').fill('Synthetic archive beacon');
    assert.equal(await page.locator('#patch-results a').count(),1);
    await checkLocalTarget(page.locator('#patch-results a').first(),changeId);
    // Require the focused query to retain its result during blur and a real click.
    assert.equal(await page.locator('#patch-query').evaluate(el=>el===document.activeElement),true);
    await page.evaluate(()=>{const link=document.querySelector('#patch-results a');window.__naxxClickedResult=link;});
    await page.locator('#patch-results a').first().click();
    assert.equal(await page.evaluate(()=>window.__naxxClickedResult===document.querySelector('#patch-results a')),true,'Search result was replaced during click');
    await page.waitForURL(u=>u.origin===origin&&u.pathname===prefix+'patch-notes/'&&u.hash==='#'+changeId,{timeout:30000});
    await page.locator('#patch-category').selectOption('general');
    assert.equal(await page.locator('#patch-results a').count(),1);
    await page.locator('#patch-update-type').selectOption('server');
    assert.equal(await page.locator('#patch-results a').count(),1);
    await page.locator('#patch-clear').click();
    await page.locator('#patch-query').fill('Wrack');
    assert.ok(await page.locator('#patch-results a').count()>0);
    await page.locator('#patch-clear').click();
    assert.equal(await page.locator('#patch-results a').count(),0);
    const search=await page.evaluate(()=>buildGlobalSearchIndex().filter(r=>r.kind==='unifiedPatch').map(r=>r.target));
    assert.ok(search.includes(recordId));assert.equal(search.length,14);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    // Global search on a separate native page uses the same generated index.
    await page.goto(origin+prefix,{waitUntil:'domcontentloaded',timeout:90000});
    await page.waitForFunction(()=>typeof buildGlobalSearchIndex==='function'&&buildGlobalSearchIndex().some(r=>r.kind==='unifiedPatch'),null,{timeout:90000});
    // Heading-only term must be present in actual native global search data.
    const entry=await page.evaluate(id=>buildGlobalSearchIndex().find(r=>r.kind==='unifiedPatch'&&r.target===id),recordId);
    assert.ok(entry&&entry.haystack.includes('synthetic archive beacon'),'Native global search omitted change heading');
    await page.locator('#searchInput').fill('Synthetic archive beacon');
    const hit=page.locator('#globalSearchResults .global-search-result').filter({hasText:'Synthetic release verification'}).first();
    await hit.waitFor({state:'visible',timeout:30000});await hit.click();
    await page.waitForURL(u=>u.pathname===prefix+'patch-notes/'&&u.hash==='#'+recordId,{timeout:90000});
    await ready();assert.equal(await page.locator('[id="'+recordId+'"]').count(),1);
    await page.reload({waitUntil:'domcontentloaded',timeout:90000});await ready();
    assert.equal(await page.locator('#unified-patch-preview').count(),1);
 });
});

test('native accepted website displays a quiet historical correction and addition without another release',{timeout:240000},async()=>{
 const archive=loadArchive(),original=openHistoricalDraft(archive,'historical-1.0.6.8.4'),releaseId=original.historicalOrigin.releaseId;
 const mapping=original.historicalOrigin.mappings.find(x=>x.publicTarget==='warlock-wrack');
 let d=m.editChange(original,0,mapping.changeId,{description:'Synthetic quiet correction <script>literal</script>'});
 d=m.addChange(d,1,{title:'Synthetic forgotten heading',description:'Synthetic appended detail',primaryCategoryId:'general',updateType:'server',changeType:'Added'});
 const result=prepareQuietEdit(d),approval={manifestSha256:result.manifestSha256,ownerReference:'Synthetic quiet review only',confirmed:true};
 assert.equal(verifyQuietEdit(d,approval).manifestSha256,result.manifestSha256);
 assert.equal(result.manifest.announcement,'suppressed-historical');assert.equal(result.canAnnounce,false);
 const changeId=result.manifest.addedTargets[0],recordId='draft-record-'+d.id;
 const originalRelease=archive.approved.releases.find(r=>r.releaseId===releaseId);
 await exerciseCandidate(result,async({page,ready,checkLocalTarget})=>{
  await page.goto(origin+prefix+'change-notes/#warlock-wrack',{waitUntil:'domcontentloaded',timeout:90000});
  await page.waitForURL(u=>u.pathname===prefix+'patch-notes/',{timeout:90000});await ready();
  assert.equal(new URL(page.url()).hash,'#warlock-wrack');
  assert.equal(await page.locator('#unified-patch-preview article.card').count(),7);
  assert.equal(await page.locator('.unified-release-index a').count(),7);
  await checkLocalTarget(page.locator('.unified-release-index a').first(),releaseId);
  const release=page.locator('[id="'+releaseId+'"]');
  assert.equal(await release.locator('.unified-release-date').textContent(),originalRelease.dates.join(' / '));
  assert.ok(await page.evaluate(()=>document.body.classList.contains('runeforged-steel-ui')));
  assert.equal(await page.locator('#unified-patch-preview .legacy-anchor').count(),341);
  assert.equal(await page.locator('#unified-patch-preview .unified-change-body > details').count(),11);
  const group=page.locator('#warlock-wrack');
  assert.equal(await group.count(),1);
  const groupBody=group.locator('..');
  assert.ok((await groupBody.textContent()).includes('Synthetic quiet correction <script>literal</script>'));
  assert.equal(await groupBody.locator('script').count(),0);
  const added=page.locator('[id="'+changeId+'"]');
  assert.equal(await release.locator('[id="'+changeId+'"]').count(),1);
  assert.ok((await added.textContent()).includes('Synthetic appended detail'));
  await page.locator('#patch-query').fill('Synthetic quiet correction');
  assert.equal(await page.locator('#patch-results a').count(),1);
  await checkLocalTarget(page.locator('#patch-results a').first(),'warlock-wrack');
  await page.locator('#patch-query').fill('Synthetic forgotten heading');
  await page.locator('#patch-category').selectOption('general');
  await page.locator('#patch-update-type').selectOption('server');
  assert.equal(await page.locator('#patch-results a').count(),1);
  await checkLocalTarget(page.locator('#patch-results a').first(),changeId);
  await page.locator('#patch-results a').first().click();
  await page.waitForURL(u=>u.pathname===prefix+'patch-notes/'&&u.hash==='#'+changeId,{timeout:30000});
  await page.locator('#patch-clear').click();
  assert.equal(await page.locator('#patch-results a').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.goto(origin+prefix,{waitUntil:'domcontentloaded',timeout:90000});
  await page.waitForFunction(()=>typeof buildGlobalSearchIndex==='function'&&buildGlobalSearchIndex().some(r=>r.kind==='unifiedPatch'),null,{timeout:90000});
  const row=await page.evaluate(id=>buildGlobalSearchIndex().find(r=>r.kind==='unifiedPatch'&&r.target===id),recordId);
  assert.ok(row&&row.haystack.includes('synthetic forgotten heading'));
  await page.locator('#searchInput').fill('Synthetic forgotten heading');
  const hit=page.locator('#globalSearchResults .global-search-result').filter({hasText:'Additional changes'}).first();
  await hit.waitFor({state:'visible',timeout:30000});await hit.click();
  await page.waitForURL(u=>u.pathname===prefix+'patch-notes/'&&u.hash==='#'+recordId,{timeout:90000});
  await ready();assert.equal(await page.locator('[id="'+recordId+'"]').count(),1);
  await page.reload({waitUntil:'domcontentloaded',timeout:90000});await ready();
  assert.equal(await page.locator('#unified-patch-preview').count(),1);
  assert.equal(await page.locator('#unified-patch-preview article.card').count(),7);
 });
});

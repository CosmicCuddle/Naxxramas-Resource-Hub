// Candidate integration QA derived from unchanged native Easy Save baseline. All requests intercepted; no live writes.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process');
const {chromium}=require(process.env.NAXX_PLAYWRIGHT||'playwright');
const {fixture,presentationSource}=require('./route-fixture.cjs');
const {bundle}=require('./preview-bundle.cjs');
const {assemble}=require('./assemble-preview.cjs');
let candidate=null;
const root=path.resolve(__dirname,'../..'),origin='https://cosmiccuddle.github.io',prefix='/Naxxramas-Resource-Hub/',url=origin+prefix;
const head=cp.execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
let remoteHead=head;
const files=['site-content.html','patches/content.html','change-notes/content.html','patches/update-1.0.6.8.4.json','change-notes/update-1.0.6.8.4.json','new-players/content.html','rules/content.html','apply/content.html'];
const tree=files.map(p=>({path:p,type:'blob',size:fs.statSync(path.join(root,p)).size,sha:cp.execFileSync('git',['rev-parse',head+':'+p],{cwd:root,encoding:'utf8'}).trim()}));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp'};
const loader=fs.readFileSync(path.join(root,'patches/index.html'),'utf8'),rootLoader=fs.readFileSync(path.join(root,'index.html'),'utf8'),changeLoader=fs.readFileSync(path.join(root,'change-notes/index.html'),'utf8'),css=fs.readFileSync(path.join(__dirname,'native-preview.css'),'utf8'),presentation=presentationSource(),preview=bundle()+';';
const crossPage={guideEntries:Object.fromEntries(['new-players','rules','apply'].map(slug=>[slug,fs.readFileSync(path.join(root,slug,'index.html'),'utf8')])),guideBootstrap:fs.readFileSync(path.join(root,'assets/naxx-three-page-bootstrap.js'),'utf8'),talentEntry:fs.readFileSync(path.join(root,'talents/index.html'),'utf8')};
let apiReads=0;
let deniedWrites=0;
let corruptRulesOnce=false,corruptionCount=0;
async function intercept(route){
 const u=new URL(route.request().url());
 if(!['GET','HEAD'].includes(route.request().method())){deniedWrites++;return route.abort();}
 if(u.hostname==='api.github.com'){
  apiReads++;
  if(u.pathname.endsWith('/git/ref/heads/main'))return route.fulfill({json:{object:{sha:remoteHead}},headers:{'access-control-allow-origin':'*'}});
  if(u.pathname.endsWith('/git/trees/'+head))return route.fulfill({json:{tree,truncated:false},headers:{'access-control-allow-origin':'*'}});
  return route.abort();
 }
 if(u.origin===origin&&u.pathname.startsWith(prefix)){
  const response=candidate?null:fixture(u.href,loader,rootLoader,css,preview,presentation,{changeLoader,interceptedEditorQA:true,crossPage});
  if(response)return route.fulfill({...response,contentType:response.contentType||'text/html; charset=utf-8'});
  if(corruptRulesOnce&&u.pathname===prefix+'rules/content.html'){
   corruptRulesOnce=false;corruptionCount++;
   const bytes=fs.readFileSync(path.join(root,'rules/content.html'));
   bytes[0]^=1; // Same length, wrong fingerprint. Never write to disk.
   return route.fulfill({body:bytes,contentType:'text/html; charset=utf-8'});
  }
  const servingRoot=candidate?candidate.out:root;
  let file=path.resolve(servingRoot,decodeURIComponent(u.pathname.slice(prefix.length)));
  if(file!==servingRoot&&!file.startsWith(servingRoot+path.sep))return route.abort();
  try{if(fs.statSync(file).isDirectory())file=path.join(file,'index.html');return route.fulfill({path:file,contentType:types[path.extname(file)]||'application/octet-stream'});}catch(_){return route.fulfill({status:404,body:'Not found'});}
 }
 if(u.hostname==='tally.so')return route.fulfill({status:200,contentType:u.pathname.endsWith('.js')?'text/javascript':'text/html',body:u.pathname.endsWith('.js')?'window.Tally={loadEmbeds(){}};':'<!doctype html><p>QA only</p>'});
 return route.abort();
}
async function ready(page,slug,editing){
 await page.waitForFunction(({slug,editing})=>location.pathname.endsWith(slug?'/'+slug+'/':'/Naxxramas-Resource-Hub/')&&!!document.getElementById('resourceGrid')&&!!document.body&&document.body.classList.contains('visual-admin-active')===editing&&(!editing||window.NaxxEasySaveEditorReady===true)&&(!['new-players','rules','apply'].includes(slug)||!!document.querySelector('[data-naxx-guide-content="'+slug+'"]')),{slug,editing},{timeout:90000});
}
async function run(){
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'naxx-public-qa-'));
 try{
  if(process.env.NAXX_MATERIALIZED_EDITOR==='1'){candidate=assemble();console.log('Editor QA serving materialized static candidate: '+candidate.manifest.developmentCommit);}
  const ctx=await browser.newContext({serviceWorkers:'block',acceptDownloads:true,viewport:{width:1440,height:1000}});
  await ctx.route('**/*',intercept);
  const page=await ctx.newPage();page.setDefaultTimeout(90000);
  const dialogs=[];
  page.on('dialog',d=>{dialogs.push(d.message());return d.accept();});
  await page.goto(url+'patch-notes/',{waitUntil:'domcontentloaded'});await ready(page,'patch-notes',false);
  await page.locator('#unified-patch-preview').waitFor({state:'attached'});
  await page.waitForFunction(()=>typeof NaxxEasySavePublicPage!=='undefined'&&typeof unlockAdmin==='function'&&document.readyState==='complete');
  assert.equal(apiReads,0,'Visitor must not query GitHub');
  assert.equal(await page.locator('[data-naxx-guide-pencil]').count(),0);
  await page.evaluate(()=>openAdmin());
  await page.evaluate(()=>{document.getElementById('adminPasswordInput').value='__QA_WRONG_PASSWORD__';unlockAdmin();});
  assert.equal(apiReads,0,'Wrong password must not query GitHub');
  // Use the existing native check inside this isolated browser; no password is printed or exported.
  await page.evaluate(()=>{document.getElementById('adminPasswordInput').value=DATA.adminPassword;unlockAdmin();});
  await ready(page,'patches',true);
  assert.equal(await page.locator('#unified-patch-preview').count(),0);
  assert.equal(await page.evaluate(()=>NaxxEasySaveSource.route),'patches');
  assert.ok(apiReads>=2,'Correct native password must verify revision');
  await page.goto(url+'new-players/',{waitUntil:'domcontentloaded'});await ready(page,'new-players',true);
  await page.locator('[data-naxx-guide-pencil]').first().click();
  const field=page.locator('dialog textarea').first();await field.waitFor();
  await field.fill((await field.inputValue())+' RELEASE-QA-TEXT');
  await page.getByRole('button',{name:'Apply text edit'}).click();
  await page.getByRole('button',{name:'Save Website Changes'}).click();
  await page.getByText('Your combined website update is ready!').waitFor();
  assert.ok(await page.locator('[data-naxx-easy-save-runtime]').innerText().then(t=>t.includes('new-players/content.html')));
  for(const slug of ['rules','apply','patches','change-notes','']){
   await page.goto(url+(slug?slug+'/':''),{waitUntil:'domcontentloaded'});await ready(page,slug,true);
   await page.getByText('Your combined website update is ready!').waitFor();
   if(slug==='apply'){
    assert.equal(await page.locator('#naxx-tally-live-application').evaluate(x=>x.hidden),true);
    assert.equal(await page.locator('#naxx-application-demo input').evaluate(x=>x.disabled),true);
   }
  }
  await page.goto(url+'patch-notes/',{waitUntil:'domcontentloaded'});await ready(page,'patches',true);
  assert.equal(await page.locator('#unified-patch-preview').count(),0);
  await page.getByText('Your combined website update is ready!').waitFor();
  await page.goto(url+'new-players/',{waitUntil:'domcontentloaded'});await ready(page,'new-players',true);
  assert.ok((await page.locator('[data-naxx-guide-content]').innerText()).includes('RELEASE-QA-TEXT'));
  // Round-trip both real historical source owners with disposable QA edits.
  const fixtures=[
   {slug:'patches',id:'rmv1303z7h8u6',path:'patches/update-1.0.6.8.4.json',suffix:'\n\nWP03-PATCH-ROUNDTRIP-QA'},
   {slug:'change-notes',id:'rmv12o4jgmo0k',path:'change-notes/update-1.0.6.8.4.json',suffix:'\n\nWP03-CHANGE-NOTES-ROUNDTRIP-QA'}
  ].map(f=>({...f,original:JSON.parse(fs.readFileSync(path.join(root,f.path),'utf8'))}));
  let previous=await page.evaluate(()=>NaxxEasySaveSession.load());
  assert.deepEqual(Object.keys(previous.files),['new-players/content.html']);
  const expectedFiles={...previous.files};
  for(const record of fixtures){
   await page.goto(url+record.slug+'/',{waitUntil:'domcontentloaded'});await ready(page,record.slug,true);
   assert.equal(await page.evaluate(()=>NaxxEasySaveSource.route),record.slug);
   assert.deepEqual(await page.evaluate(id=>DATA.resources.find(r=>r.id===id),record.id),record.original);
   await page.evaluate(id=>openContextResourceModal(id),record.id);
   assert.equal(await page.locator('#contextResourceId').inputValue(),record.id);
   await page.locator('#contextContent').fill(record.original.content+record.suffix);
   await page.locator('#contextResourceModal button[onclick="saveContextResourceModal()"]').click();
   const expected={...record.original,content:record.original.content+record.suffix};
   const actual=await page.evaluate(id=>DATA.resources.find(r=>r.id===id),record.id);
   // Report field names and types only. Never print source content, URLs or credentials.
   const mismatched=[...new Set([...Object.keys(expected),...Object.keys(actual||{})])].filter(k=>!require('node:util').isDeepStrictEqual(expected[k],actual?.[k]));
   if(mismatched.length)console.log('EDITOR_DIFF '+JSON.stringify({route:record.slug,mode:process.env.NAXX_MATERIALIZED_EDITOR==='1'?'materialized':'fixture',fields:mismatched.map(k=>({field:k,expectedType:typeof expected[k],actualType:typeof actual?.[k],expectedLength:typeof expected[k]==='string'?expected[k].length:undefined,actualLength:typeof actual?.[k]==='string'?actual[k].length:undefined}))}));
   assert.deepEqual(actual,expected,'Native modal changed additional resource fields');
   await page.getByRole('button',{name:'Save Website Changes'}).click();
   await page.waitForFunction(rev=>NaxxEasySaveSession.load().then(s=>s.revision===rev+1),previous.revision,{timeout:90000});
   await page.getByText('Your combined website update is ready!').waitFor();
   const state=await page.evaluate(()=>NaxxEasySaveSession.load());
   assert.equal(state.pin,previous.pin);
   assert.deepEqual(JSON.parse(state.files[record.path]),expected);
   expectedFiles[record.path]=state.files[record.path];
   assert.deepEqual(state.files,expectedFiles,'Unexpected changed source');
   previous=state;
  }
  for(const record of fixtures){
   await page.goto(url+record.slug+'/',{waitUntil:'domcontentloaded'});await ready(page,record.slug,true);
   assert.deepEqual(await page.evaluate(id=>DATA.resources.find(r=>r.id===id),record.id),{...record.original,content:record.original.content+record.suffix});
  }
  await page.goto(url+'patch-notes/',{waitUntil:'domcontentloaded'});await ready(page,'patches',true);
  assert.deepEqual(await page.evaluate(()=>NaxxEasySaveSession.load()),previous);
  await page.goto(url+'new-players/',{waitUntil:'domcontentloaded'});await ready(page,'new-players',true);
  await page.getByText('Your combined website update is ready!').waitFor();
  const download=page.waitForEvent('download',{timeout:90000});await page.getByRole('button',{name:'Download All Website Changes (.zip)'}).click();
  const zip=path.join(temp,'update.zip');await (await download).saveAs(zip);
  cp.execFileSync('unzip',['-t',zip],{stdio:'pipe'});
  const paths=cp.execFileSync('unzip',['-Z1',zip],{encoding:'utf8'}).trim().split('\n').sort();
  assert.deepEqual(paths,['COPY-INTO-REPOSITORY/new-players/content.html',...fixtures.map(f=>'COPY-INTO-REPOSITORY/'+f.path),'UPLOAD-INSTRUCTIONS.txt'].sort());
  for(const record of fixtures){
   const exported=cp.execFileSync('unzip',['-p',zip,'COPY-INTO-REPOSITORY/'+record.path],{encoding:'utf8'});
   assert.equal(exported,expectedFiles[record.path]);
   assert.deepEqual(JSON.parse(exported),{...record.original,content:record.original.content+record.suffix});
  }
  const saved=cp.execFileSync('unzip',['-p',zip,'COPY-INTO-REPOSITORY/new-players/content.html'],{encoding:'utf8'});
  assert.equal(saved.replace(' RELEASE-QA-TEXT',''),fs.readFileSync(path.join(root,'new-players/content.html'),'utf8'));
  const visitor=await browser.newContext({serviceWorkers:'block'});await visitor.route('**/*',intercept);const v=await visitor.newPage();
  await v.goto(url+'new-players/',{waitUntil:'domcontentloaded'});await ready(v,'new-players',false);
  assert.ok(!(await v.locator('[data-naxx-guide-content]').innerText()).includes('RELEASE-QA-TEXT'));
  await v.goto(url+'apply/',{waitUntil:'domcontentloaded'});await ready(v,'apply',false);
  assert.equal(await v.locator('#naxx-tally-live-application').evaluate(x=>x.hidden),false);
  await v.goto(url+'change-notes/#historical-1.0.6.8.4',{waitUntil:'domcontentloaded'});await ready(v,'patch-notes',false);
  await v.locator('#unified-patch-preview').waitFor({state:'attached'});
  assert.equal(new URL(v.url()).hash,'#historical-1.0.6.8.4');
  for(const record of fixtures){
   const raw=await v.evaluate(async p=>(await fetch(p,{cache:'no-store'})).json(),url+record.path);
   assert.deepEqual(raw,record.original);
   assert.ok(!(await v.locator('#unified-patch-preview').textContent()).includes(record.suffix.trim()));
  }
  await visitor.close();
  remoteHead='f'.repeat(40);await page.getByRole('button',{name:'Save Website Changes'}).click();
  await page.getByText(/GitHub main has changed since this draft began/).waitFor();
  assert.deepEqual(await page.evaluate(()=>NaxxEasySaveSession.load()),previous,'Stale revision rejection changed saved draft');
  remoteHead=head;
  await page.evaluate(()=>leaveVisualAdminMode());await ready(page,'new-players',false);
  assert.ok(!(await page.locator('[data-naxx-guide-content]').innerText()).includes('RELEASE-QA-TEXT'));
  await page.goto(url+'patches/',{waitUntil:'domcontentloaded'});await ready(page,'patch-notes',false);
  await page.locator('#unified-patch-preview').waitFor({state:'attached'});
  await page.evaluate(()=>openAdmin());
  await page.evaluate(()=>{document.getElementById('adminPasswordInput').value=DATA.adminPassword;unlockAdmin();});
  await ready(page,'patches',true);
  assert.deepEqual(await page.evaluate(()=>NaxxEasySaveSession.load()),previous,'Reentry did not recover saved draft');
  // Exercise native recovery when a previously untouched allowlisted source
  // has the same size but a different cryptographic fingerprint.
  corruptRulesOnce=true;
  await page.goto(url+'rules/',{waitUntil:'domcontentloaded'});
  await ready(page,'rules',false);
  assert.equal(corruptionCount,1);
  assert.equal(corruptRulesOnce,false);
  assert.ok(dialogs.some(m=>m.includes('Source fingerprint changed: rules/content.html')&&m.includes('Your saved draft is preserved.')),'Native fingerprint recovery dialog not observed');
  assert.equal(await page.evaluate(()=>NaxxEasySavePublicMode.load(window)),null,'Failed source verification left editor activated');
  await page.evaluate(()=>openAdmin());
  await page.evaluate(()=>{document.getElementById('adminPasswordInput').value=DATA.adminPassword;unlockAdmin();});
  await ready(page,'rules',true);
  assert.deepEqual(await page.evaluate(()=>NaxxEasySaveSession.load()),previous,'Fingerprint recovery changed saved draft');
  // Original session rejects stale draft revision and unknown source path.
  const refusals=await page.evaluate(async rev=>{
   const result={};
   try{await NaxxEasySaveSession.commit(rev-1,[],{});result.stale=false;}catch(e){result.stale=e.message.includes('draft changed');}
   try{await NaxxEasySaveSession.original(NaxxEasySaveSource.root,'patch-notes/content.html');result.unknown=false;}catch(e){result.unknown=e.message.includes('Unknown website source');}
   return result;
  },previous.revision);
  assert.deepEqual(refusals,{stale:true,unknown:true});
  assert.deepEqual(await page.evaluate(()=>NaxxEasySaveSession.load()),previous,'Rejected operations changed saved draft');
  assert.equal(deniedWrites,0,'Unexpected non-read request');
  console.log('PASS: candidate canonical login, both native historical record round-trips, exact source ownership and full record equality, saved draft recovery, clean visitor, ZIP integrity, stale revision rejection, public exit, editor reentry, same-size fingerprint failure recovery and rejected stale/unknown-source operations.');
 }finally{await browser.close();fs.rmSync(temp,{recursive:true,force:true});if(candidate)fs.rmSync(candidate.parent,{recursive:true,force:true});}
}
run().catch(e=>{console.error('Controlled Easy Save browser test failed:',String(e.message).split('\n')[0]);console.error(String(e.stack||'').split('\n').find(l=>l.includes('easy-save-integration-browser.cjs:'))||'No test location reported');process.exitCode=1;});

'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {startLocalManager}=require('./local-server.cjs'),h=require('./historical-adapter.cjs'),{openWorkspace}=require('./workspace.cjs');
const archive=h.loadArchive();
async function fixture(t,options={}){
 const parent=fs.mkdtempSync(path.join(os.tmpdir(),'naxx-local-test-'));
 const store=openWorkspace(path.join(fs.realpathSync(parent),'private'),{reservedVersions:h.listHistorical(archive).map(v=>v.version)});
 const app=await startLocalManager({store,archive,...options});
 t.after(async()=>{await app.close();fs.rmSync(parent,{recursive:true,force:true});});
 let cookie='';
 async function request(url,body,headers={}){
  const res=await fetch(app.origin+url,{method:body===undefined?'GET':'POST',headers:{...(cookie?{Cookie:cookie}:{}),...(body===undefined?{}:{Origin:app.origin,'Content-Type':'application/json','X-NAXX-Local':'1'}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=['application/zip','image/png'].includes(res.headers.get('content-type'))?Buffer.from(await res.arrayBuffer()):await res.json();return {res,data};
 }
 async function login(){const {res}=await request('/api/login',{code:app.accessCode});assert.equal(res.status,200);cookie=res.headers.get('set-cookie').split(';')[0];return res;}
 return {app,store,request,login};
}
test('private API locked, local static shell allowed, strict login and origin',async t=>{
 const {app,request,login}=await fixture(t);
 assert.equal((await request('/api/dashboard')).res.status,401);
 assert.equal((await request('/api/login',{code:'wrong'})).res.status,401);
 assert.equal((await request('/api/login',{code:app.accessCode},{Origin:'https://example.invalid'})).res.status,403);
 const page=await fetch(app.origin+'/');assert.equal(page.status,200);assert.ok((await page.text()).includes('NAXX Patch Manager'));
 assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
 const res=await login();assert.match(res.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);
 assert.equal((await request('/api/dashboard')).data.historical.length,7);
 assert.equal((await request('/api/login',{code:app.accessCode})).res.status,403);
 assert.equal((await request('/api/create',{version:'1.0.7.0.0',title:'Synthetic',entryDate:'2026-12-26'},{'X-NAXX-Local':'0'})).res.status,403);
 const hostileHost=await new Promise((resolve,reject)=>{
  require('node:http').get(app.origin+'/api/dashboard',{headers:{Host:'example.invalid'}},res=>{res.resume();resolve(res.statusCode);}).on('error',reject);
 });
 assert.equal(hostileHost,403);
 assert.equal((await request('/api/logout',{})).res.status,200);
 assert.equal((await request('/api/dashboard')).res.status,401);
});
test('create/edit/reopen through server, reject stale edits and publication',async t=>{
 const {request,login,store}=await fixture(t);await login();
 const {res,data:a}=await request('/api/create',{version:'1.0.7.0.0',title:'Synthetic',entryDate:'2026-12-26'});assert.equal(res.status,201);
 const {data:b}=await request('/api/draft/'+a.id+'/add',{revision:0,patch:{title:'One',description:'Fixture'}});
 const {data:c}=await request('/api/draft/'+a.id+'/edit',{revision:1,changeId:b.changes[0].id,patch:{title:'Edited',description:'<script>fixture</script>'}});
 assert.equal(c.draftRevision,2);assert.equal(c.changes[0].description,'<script>fixture</script>');
 assert.equal((await request('/api/draft/'+a.id+'/edit',{revision:1,changeId:b.changes[0].id,patch:{title:'Stale'}})).res.status,409);
 assert.equal((await request('/api/draft/'+a.id)).data.changes[0].title,'Edited');
 assert.equal(store.load(a.id).canPublish,false);
 assert.equal((await request('/api/publish',{})).res.status,404);
 assert.equal((await request('/api/create',{version:'1.0.6.8.4',title:'Duplicate',entryDate:'2026-12-26'})).res.status,409);
});
test('historical open is stable and source snapshot never returned to dashboard',async t=>{
 const {request,login,store}=await fixture(t);await login();
 const {data:a}=await request('/api/open-history',{releaseId:'historical-1.0.6.8.4',entryDate:'2026-10-09'});
 assert.equal(a.version,'1.0.6.8.4');assert.equal(a.changes.length,154);assert.equal(a.historicalOrigin,undefined);
 const {data:b}=await request('/api/open-history',{releaseId:'historical-1.0.6.8.4',entryDate:'2026-10-09'});
 assert.equal(a.id,b.id);assert.equal(store.list().length,1);
 assert.equal(store.load(a.id).historicalOrigin.announcement,'suppressed-historical');
});

test('concurrent login consumes code only once',async t=>{
 const {app,request}=await fixture(t);
 const results=await Promise.all([request('/api/login',{code:app.accessCode}),request('/api/login',{code:app.accessCode})]);
 assert.deepEqual(results.map(x=>x.res.status).sort(),[200,403]);
});
test('import requires a revision-bound server-side review and preserves original source',async t=>{
 const {request,login,store}=await fixture(t);await login();
 const {data:a}=await request('/api/create',{version:'1.0.7.0.0',title:'Fixture',entryDate:'2026-12-26'});
 const base='/api/draft/'+a.id,source='# A\nFixture\n# B\n<script>fixture</script>';
 assert.equal((await request(base+'/import-accept',{revision:0,reviewId:'invalid'})).res.status,400);
 const {data:p}=await request(base+'/import-preview',{revision:0,source});
 assert.equal(p.sections.length,2);assert.equal(store.load(a.id).changes.length,0);
 const {res,data:b}=await request(base+'/import-accept',{revision:0,reviewId:p.reviewId});
 assert.equal(res.status,200);assert.equal(b.changes.length,2);
 assert.equal(store.load(a.id).imports[0].source,source);
 assert.equal((await request(base+'/import-accept',{revision:0,reviewId:p.reviewId})).res.status,400);
 const {data:q}=await request(base+'/import-preview',{revision:1,source:'# C\nFixture'});
 await request(base+'/edit',{revision:1,changeId:b.changes[0].id,patch:{title:'Edited'}});
 assert.equal((await request(base+'/import-accept',{revision:1,reviewId:q.reviewId})).res.status,409);
});
test('expired session refuses reads and mutations',async t=>{
 const {request,login}=await fixture(t,{sessionMs:100});await login();
 await new Promise(resolve=>setTimeout(resolve,180));
 assert.equal((await request('/api/session')).res.status,401);
 assert.equal((await request('/api/create',{version:'1.0.7.0.0',title:'Fixture',entryDate:'2026-12-26'})).res.status,401);
});

test('session status reports time remaining without extending idle expiry',async t=>{
 const {request,login}=await fixture(t,{sessionMs:3000});await login();
 const a=(await request('/api/session')).data.remainingMs;
 await new Promise(r=>setTimeout(r,60));
 const b=(await request('/api/session')).data.remainingMs;
 assert.ok(a>0&&a<=3000);assert.ok(b<a);
});

test('revision history, read-only review and restore append without losing newer work',async t=>{
 const {request,login,store}=await fixture(t);await login();
 const {data:a}=await request('/api/create',{version:'1.0.7.0.0',title:'Fixture',entryDate:'2026-12-26'});
 const base='/api/draft/'+a.id;
 const {data:b}=await request(base+'/add',{revision:0,patch:{title:'Original',description:'One'}});
 const {data:c}=await request(base+'/edit',{revision:1,changeId:b.changes[0].id,patch:{title:'Edited'}});
 const history=(await request(base+'/history')).data;
 assert.deepEqual(history,{currentRevision:2,revisions:[0,1,2].map(revision=>({revision,valid:true}))});
 const snapshot=(await request(base+'/snapshot',{revision:1})).data;
 assert.equal(snapshot.changes[0].title,'Original');assert.equal(store.load(a.id).draftRevision,2);
 assert.equal((await request(base+'/restore',{revision:1,sourceRevision:0})).res.status,409);
 const {res,data:d}=await request(base+'/restore',{revision:2,sourceRevision:1});
 assert.equal(res.status,200);assert.equal(d.draftRevision,3);assert.equal(d.changes[0].title,'Original');
 const {data:e}=await request(base+'/restore',{revision:3,sourceRevision:2});
 assert.equal(e.draftRevision,4);assert.deepEqual(e.changes,c.changes);
 assert.equal(store.readRevision(a.id,2).changes[0].title,'Edited');
 assert.equal(store.history(a.id).length,5);
 assert.equal((await request(base+'/restore',{revision:4,sourceRevision:4})).res.status,400);
 assert.equal(store.load(a.id).canPublish,false);
});

test('authenticated unfinished recovery is private, revision-bound and separate from saved notes',async t=>{
 const {request,login,store}=await fixture(t);await login();
 const {data:a}=await request('/api/create',{version:'1.0.7.0.0',title:'Fixture',entryDate:'2026-12-26'});
 const base='/api/draft/'+a.id;
 assert.equal((await request(base+'/scratch')).data.scratch,null);
 const {res,data}=await request(base+'/scratch',{generation:0,baseRevision:0,source:'Unreviewed fixture'});
 assert.equal(res.status,200);assert.equal(data.scratch.source,'Unreviewed fixture');
 assert.equal(store.load(a.id).changes.length,0);
 assert.equal((await request(base+'/scratch',{generation:0,baseRevision:0,source:'Stale'})).res.status,409);
 const discard=await request(base+'/scratch-discard',{generation:1});
 assert.equal(discard.data.scratch.discarded,true);
 await request('/api/logout',{});
 assert.equal((await request(base+'/scratch')).res.status,401);
});

test('patch-level metadata is revision checked and cannot alter original version or date',async t=>{
 const {request,login,store}=await fixture(t);await login();
 const {data:a}=await request('/api/open-history',{releaseId:'historical-1.0.6.8.4',entryDate:'2026-10-09'});
 const original=store.load(a.id),base='/api/draft/'+a.id;
 const {res,data:b}=await request(base+'/release',{revision:0,patch:{title:'Synthetic metadata title',updateType:'server-client',classifications:['Gameplay','Maintenance']}});
 assert.equal(res.status,200);assert.equal(b.draftRevision,1);assert.equal(b.title,'Synthetic metadata title');
 assert.deepEqual(b.classifications,['Gameplay','Maintenance']);assert.equal(b.version,a.version);assert.equal(b.entryDate,a.entryDate);
 assert.deepEqual(store.load(a.id).historicalOrigin,original.historicalOrigin);
 assert.equal((await request(base+'/release',{revision:0,patch:{title:'Stale'}})).res.status,409);
 for(const patch of [{version:'1.0.7.0.0'},{entryDate:'2026-12-26'},{classifications:['Invented']},{canPublish:true}]){
  assert.equal((await request(base+'/release',{revision:1,patch})).res.status,400);
 }
 assert.equal(store.load(a.id).draftRevision,1);
});

test('structured import requires authenticated exact review, preserves supplied fields',async t=>{
 const {request,login,store}=await fixture(t);await login();
 const {data:a}=await request('/api/create',{version:'1.0.7.0.0',title:'Fixture',entryDate:'2026-12-26'});
 const base='/api/draft/'+a.id,source=JSON.stringify([{title:'JSON fixture',description:'Fixture',primaryCategoryId:'general',updateType:'server',changeType:'Fixed'}]);
 const {res,data:p}=await request(base+'/import-preview',{revision:0,source,format:'json'});
 assert.equal(res.status,200);assert.equal(p.format,'json');assert.equal(store.load(a.id).changes.length,0);
 const {data:b}=await request(base+'/import-accept',{revision:0,reviewId:p.reviewId});
 assert.equal(b.changes[0].primaryCategoryId,'general');assert.equal(b.changes[0].changeType,'Fixed');
 assert.equal(store.load(a.id).imports[0].source,source);
 assert.equal((await request(base+'/import-preview',{revision:1,source:'title,description\nA,"unclosed',format:'csv'})).res.status,400);
 assert.equal(store.load(a.id).draftRevision,1);
});

test('scratch API retains approved format and refuses unsupported format',async t=>{
 const {request,login,store}=await fixture(t);await login();
 const {data:a}=await request('/api/create',{version:'1.0.7.0.0',title:'Fixture',entryDate:'2026-12-26'});
 const base='/api/draft/'+a.id;
 const {res,data}=await request(base+'/scratch',{generation:0,baseRevision:0,source:'[]',format:'json'});
 assert.equal(res.status,200);assert.equal(data.scratch.format,'json');
 assert.equal((await request(base+'/scratch',{generation:1,baseRevision:0,source:'fixture',format:'zip'})).res.status,400);
 assert.equal(store.getScratch(a.id).generation,1);
});

test('private preview uses native rendering without writes or executable imported text',async t=>{
 const {request,login,store}=await fixture(t);
 const {res:unauth}=await request('/api/draft/00000000-0000-4000-8000-000000000000/preview',{revision:0});
 assert.equal(unauth.status,401);await login();
 const {data:a}=await request('/api/create',{version:'1.0.7.0.0',title:'Fixture',entryDate:'2026-12-26'});
 const base='/api/draft/'+a.id;
 const {data:b}=await request(base+'/add',{revision:0,patch:{title:'<img src=x onerror=fixture>',description:'## Subheading\n- Bullet\n<script>fixture</script>'}});
 const before=store.load(a.id);
 const {res,data:p}=await request(base+'/preview',{revision:1});
 assert.equal(res.status,200);assert.equal(p.canPublish,false);assert.equal(p.revision,1);
 assert.ok(p.html.includes('unified-release-card'));assert.ok(p.html.includes('&lt;script&gt;fixture&lt;/script&gt;'));
 assert.ok(!p.html.includes('<script>'));assert.ok(!p.html.includes('<img'));
 assert.ok(p.html.includes('<h3>Subheading</h3>'));assert.ok(p.html.includes('• Bullet'));
 assert.equal(p.readyForPreview,false);
 const match=require('../website-revamp/change-search.cjs').matchChanges;
 const hit=match(p.search,{query:'Subheading Bullet'});
 assert.equal(hit.length,1);assert.equal(hit[0].target,'draft-change-'+b.changes[0].id);
 assert.equal(hit[0].title,'<img src=x onerror=fixture>');
 assert.equal(match(p.search,{query:'nonexistent'}).length,0);
 assert.deepEqual(store.load(a.id),before);
 assert.equal((await request(base+'/preview',{revision:0})).res.status,409);
 const {data:h}=await request('/api/open-history',{releaseId:'historical-1.0.6.8.4',entryDate:'2026-10-09'});
 const original=store.load(h.id);
 const {res:hr,data:hp}=await request('/api/draft/'+h.id+'/preview',{revision:0});
 assert.equal(hr.status,200);assert.ok(hp.html.includes('id="warlock-wrack"'));assert.ok(hp.html.includes('id="shaman-rockbiter"'));
 assert.ok(hp.limitations.length);assert.deepEqual(store.load(h.id),original);
 assert.equal(hp.historicalOrigin,undefined);
});

test('archive preview preserves historical navigation and refuses unsafe offset overlays',async t=>{
 const {request,login,store}=await fixture(t);await login();
 const h=require('./historical-adapter.cjs'),archive=h.loadArchive(),render=require('../website-revamp/native-render.cjs').render;
 const {data:a}=await request('/api/open-history',{releaseId:'historical-1.0.6.8.4',entryDate:'2026-10-09'});
 const base='/api/draft/'+a.id,original=store.load(a.id);
 const {res,data:p}=await request(base+'/preview',{revision:0,scope:'archive'});
 assert.equal(res.status,200);assert.equal(p.releaseCount,7);
 assert.equal(p.html,render(archive.approved));
 assert.ok(p.html.includes('Original historical text'));
 assert.deepEqual(store.load(a.id),original);
 const record=original.historicalOrigin.snapshot.approved.records.find(r=>r.reviewDestinations.length);
 const repair=record.reviewDestinations[0];
 const mapping=original.historicalOrigin.mappings.find(m=>m.publicTarget===repair.sectionId);
 assert.ok(mapping,'Expected independently editable repaired section');
 const edited=await request(base+'/edit',{revision:0,changeId:mapping.changeId,patch:{description:'Synthetic unsafe offset replacement'}});
 assert.equal(edited.res.status,200);
 const {data:q}=await request(base+'/preview',{revision:1,scope:'archive'});
 assert.ok(q.limitations.some(x=>x.includes('offset review')));
 assert.ok(q.html.includes('id="'+repair.id+'"'));
 assert.ok(!q.html.includes('Synthetic unsafe offset replacement'));
 assert.equal(require('../website-revamp/change-search.cjs').matchChanges(q.search,{query:'Synthetic unsafe offset replacement'}).length,0);
 const {data:single}=await request(base+'/preview',{revision:1,scope:'patch'});
 assert.ok(single.html.includes('Synthetic unsafe offset replacement'));
 assert.equal(require('../website-revamp/change-search.cjs').matchChanges(single.search,{query:'Synthetic unsafe offset replacement'}).length,1);
 const wrack=original.historicalOrigin.mappings.find(m=>m.publicTarget==='warlock-wrack');
 assert.equal((await request(base+'/edit',{revision:1,changeId:wrack.changeId,patch:{description:'Synthetic consolidated description'}})).res.status,200);
 const before=store.load(a.id);
 const {data:overlay}=await request(base+'/preview',{revision:2,scope:'archive'});
 assert.ok(overlay.html.includes('Synthetic consolidated description'));
 assert.equal(require('../website-revamp/change-search.cjs').matchChanges(overlay.search,{query:'Synthetic consolidated description'})[0].target,'warlock-wrack');
 assert.ok(overlay.html.includes('Original historical text'));
 assert.deepEqual(store.load(a.id),before);
 assert.equal((await request(base+'/preview',{revision:1,scope:'archive'})).res.status,409);
 assert.equal((await request(base+'/preview',{revision:2,scope:'unknown'})).res.status,400);
});
test('new draft archive preview adds one release without mutating original archive',async t=>{
 const {request,login,store}=await fixture(t);await login();
 const {data:a}=await request('/api/create',{version:'1.0.7.0.0',title:'Fixture',entryDate:'2026-12-26'});
 const base='/api/draft/'+a.id;
 await request(base+'/add',{revision:0,patch:{title:'Synthetic new archive entry',description:'Fixture'}});
 const before=store.load(a.id);
 const {res,data:p}=await request(base+'/preview',{revision:1,scope:'archive'});
 assert.equal(res.status,200);assert.equal(p.releaseCount,8);
 assert.ok(p.html.includes('Synthetic new archive entry'));assert.ok(p.html.includes('id="historical-1.0.6.7"'));
 assert.equal(p.canPublish,false);assert.deepEqual(store.load(a.id),before);
});

test('private saved revision export requires authentication and exact revision',async t=>{
 const {request,login,store}=await fixture(t);
 assert.equal((await request('/api/draft/00000000-0000-4000-8000-000000000000/export',{revision:0})).res.status,401);
 await login();
 const {data:a}=await request('/api/create',{version:'99.0.0.0.1',title:'Synthetic export fixture',entryDate:'2026-12-26'});
 const base='/api/draft/'+a.id;
 await request(base+'/add',{revision:0,patch:{title:'Private fixture',description:'Example'}});
 const before=store.load(a.id);
 assert.equal((await request(base+'/export',{revision:0})).res.status,409);
 assert.equal((await request(base+'/export',{revision:1,public:true})).res.status,400);
 assert.equal((await request(base+'/export',{revision:1},{Origin:'https://example.invalid'})).res.status,403);
 const {res,data}=await request(base+'/export',{revision:1});
 assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');
 assert.equal(res.headers.get('content-disposition'),'attachment; filename="NAXX-private-99.0.0.0.1-r1.zip"');
 const p=require('./private-export.cjs').inspectSavedRevision(data);
 assert.equal(p.archiveSha256,res.headers.get('x-naxx-package-sha256'));
 assert.deepEqual(p.draft,before);assert.deepEqual(store.load(a.id),before);
 assert.equal((await request('/api/publish',{})).res.status,404);
});

test('private package review is authenticated and never overwrites a local draft',async t=>{
 const {app,request,login,store}=await fixture(t);
 const m=require('./draft-model.cjs'),e=require('./private-export.cjs');
 let source=m.createDraft({version:'99.0.0.0.1',title:'Synthetic transfer',entryDate:'2026-12-26'});
 source=m.acceptTextImport(source,0,m.previewTextImport('# Fixture\nOriginal note'));
 const p=e.exportSavedRevision(source);
 async function review(cookie,bytes=p.zip){
  const res=await fetch(app.origin+'/api/package-review',{method:'POST',headers:{Origin:app.origin,'Content-Type':'application/zip','X-NAXX-Local':'1',...(cookie?{Cookie:cookie}:{})},body:bytes});
  return {res,data:await res.json()};
 }
 assert.equal((await review('')).res.status,401);
 const loginResult=await login(),cookie=loginResult.headers.get('set-cookie').split(';')[0];
 const bad=Buffer.from(p.zip);bad[42]^=1;
 assert.equal((await review(cookie,bad)).res.status,400);
 assert.equal((await request('/api/package-accept',{reviewId:'invalid'})).res.status,400);
 const {res,data:a}=await review(cookie);
 assert.equal(res.status,200);assert.equal(a.sourceRevision,1);assert.equal(a.archiveSha256,p.sha256);
 assert.equal(store.list().length,0);assert.deepEqual(a.draft.changes,source.changes);
 const {res:accepted,data:b}=await request('/api/package-accept',{reviewId:a.reviewId});
 assert.equal(accepted.status,201);assert.equal(b.id,source.id);assert.equal(b.draftRevision,0);
 const saved=store.load(b.id);
 assert.deepEqual(saved,{...source,draftRevision:0,packageOrigins:[{sourceRevision:1,archiveSha256:p.sha256}]});
 assert.equal((await request('/api/package-accept',{reviewId:a.reviewId})).res.status,400);
 assert.equal((await review(cookie)).res.status,409);
 assert.deepEqual(store.load(b.id),saved);
 const next=m.createDraft({version:'99.0.0.0.2',title:'Synthetic conflict',entryDate:'2026-12-26'});
 const {data:c}=await review(cookie,e.exportSavedRevision(next).zip);
 store.create(m.createDraft({version:next.version,title:'Existing',entryDate:next.entryDate}));
 assert.equal((await request('/api/package-accept',{reviewId:c.reviewId})).res.status,409);
 assert.equal(store.list().length,2);
});

test('authenticated client metadata editing is revision checked and exports exact records',async t=>{
 const {request,login,store}=await fixture(t);await login();
 const {data:a}=await request('/api/create',{version:'99.0.0.0.1',title:'Synthetic client record',entryDate:'2026-12-26'});
 const base='/api/draft/'+a.id,patch={filename:'patch-V.mpq',packageVersion:'fixture',sizeBytes:100,sha256:'a'.repeat(64),compatibility:'fixture',requirement:'optional',downloadUrl:'https://example.invalid/patch-V.mpq',instructions:'fixture'};
 const {res,data:b}=await request(base+'/client-add',{revision:0,patch});
 assert.equal(res.status,200);assert.equal(b.clientFiles[0].verification,'unverified');
 assert.equal((await request(base+'/client-edit',{revision:0,changeId:b.clientFiles[0].id,patch:{requirement:'required'}})).res.status,409);
 assert.equal((await request(base+'/client-edit',{revision:1,changeId:b.clientFiles[0].id,patch:{verification:'verified'}})).res.status,400);
 const {data:c}=await request(base+'/client-edit',{revision:1,changeId:b.clientFiles[0].id,patch:{requirement:'required'}});
 assert.equal(c.clientFiles[0].requirement,'required');
 const {data:zip}=await request(base+'/export',{revision:2});
 assert.deepEqual(require('./private-export.cjs').inspectSavedRevision(zip).draft,store.load(a.id));
});

test('private screenshot save is revision checked and excludes image bytes from normal API views',async t=>{
 const {request,login,store}=await fixture(t);await login();
 const {data:a}=await request('/api/create',{version:'99.0.0.0.1',title:'Synthetic media',entryDate:'2026-12-26'});
 const base='/api/draft/'+a.id,{data:b}=await request(base+'/add',{revision:0,patch:{title:'Fixture'}});
 const patch={changeId:b.changes[0].id,filename:'fixture.png',caption:'Synthetic',altText:'Test image',data:require('./media-fixture.cjs').png().toString('base64')};
 const {res,data:c}=await request(base+'/media-add',{revision:1,patch});
 assert.equal(res.status,200);assert.equal(c.media.length,1);assert.equal(c.media[0].data,undefined);
 assert.equal(store.load(a.id).media[0].data,patch.data);
 assert.equal((await request(base+'/media-add',{revision:1,patch})).res.status,409);
 assert.equal((await request(base+'/media-add',{revision:2,patch:{...patch,data:'AAAA'}})).res.status,400);
 const {data:zip}=await request(base+'/export',{revision:2});
 assert.deepEqual(require('./private-export.cjs').inspectSavedRevision(zip).draft,store.load(a.id));
 const {data:restored}=await request(base+'/restore',{revision:2,sourceRevision:1});
 assert.deepEqual(restored.media,[]);assert.equal(store.readRevision(a.id,2).media[0].data,patch.data);
});

test('private screenshot retrieval requires authentication, exact revision and saved media ID',async t=>{
 const {request,login,store}=await fixture(t);
 assert.equal((await request('/api/draft/00000000-0000-4000-8000-000000000000/media-view',{revision:0,mediaId:'00000000-0000-4000-8000-000000000001'})).res.status,401);
 await login();
 const {data:a}=await request('/api/create',{version:'99.0.0.0.1',title:'Synthetic image view',entryDate:'2026-12-26'});
 const base='/api/draft/'+a.id,{data:b}=await request(base+'/add',{revision:0,patch:{title:'Fixture'}});
 const bytes=require('./media-fixture.cjs').png({metadata:true}),patch={changeId:b.changes[0].id,filename:'fixture.png',caption:'Synthetic',altText:'Test image',data:bytes.toString('base64')};
 const {data:c}=await request(base+'/media-add',{revision:1,patch});
 const before=store.load(a.id),mediaId=c.media[0].id;
 assert.equal((await request(base+'/media-view',{revision:1,mediaId})).res.status,409);
 assert.equal((await request(base+'/media-view',{revision:2,mediaId:'../fixture.png'})).res.status,400);
 assert.equal((await request(base+'/media-view',{revision:2,mediaId},{Origin:'https://example.invalid'})).res.status,403);
 assert.equal((await request(base+'/media-view',{revision:2,mediaId},{'X-NAXX-Local':'0'})).res.status,403);
 const {res,data}=await request(base+'/media-view',{revision:2,mediaId});
 assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'no-store');
 assert.equal(res.headers.get('content-type'),'image/png');assert.equal(res.headers.get('x-naxx-media-sha256'),c.media[0].sha256);
 assert.deepEqual(data,bytes);assert.deepEqual(store.load(a.id),before);
 await request('/api/logout',{});
 assert.equal((await request(base+'/media-view',{revision:2,mediaId})).res.status,401);
});

test('contribution review is authenticated and revision bound, with explicit single-use acceptance',async t=>{
 const {request,login,store}=await fixture(t);
 assert.equal((await request('/api/draft/00000000-0000-4000-8000-000000000000/contribution-review',{revision:0,source:'{}'})).res.status,401);
 await login();
 const {data:a}=await request('/api/create',{version:'99.0.0.0.1',title:'Fixture',entryDate:'2026-12-27'});
 const base='/api/draft/'+a.id,source=JSON.stringify(require('./contribution-fixture.cjs').contribution());
 assert.equal((await request(base+'/contribution-accept',{revision:0,reviewId:'invalid'})).res.status,400);
 const {res,data:p}=await request(base+'/contribution-review',{revision:0,source});
 assert.equal(res.status,200);assert.equal(p.canPublish,false);assert.equal(store.load(a.id).contributions,undefined);
 await request(base+'/add',{revision:0,patch:{title:'Local fixture'}});
 assert.equal((await request(base+'/contribution-accept',{revision:0,reviewId:p.reviewId})).res.status,409);
 const before=store.load(a.id),{data:q}=await request(base+'/contribution-review',{revision:1,source});
 const {res:accepted,data:b}=await request(base+'/contribution-accept',{revision:1,reviewId:q.reviewId});
 assert.equal(accepted.status,200);assert.equal(b.contributions[0].status,'pending-review');
 assert.deepEqual(b.changes,before.changes);assert.equal(store.load(a.id).contributions[0].source,source);
 assert.equal((await request(base+'/contribution-accept',{revision:1,reviewId:q.reviewId})).res.status,400);
 assert.equal((await request(base+'/contribution-review',{revision:2,source})).res.status,409);
 const {data:zip}=await request(base+'/export',{revision:2});
 assert.deepEqual(require('./private-export.cjs').inspectSavedRevision(zip).draft,store.load(a.id));
});

test('unassigned inbox requires private review, rejects replay and rechecks duplicates',async t=>{
 const {request,login,store}=await fixture(t);
 assert.equal((await request('/api/inbox')).res.status,401);
 assert.equal((await request('/api/inbox-review',{source:'{}'})).res.status,401);
 await login();
 const c=require('./contribution-fixture.cjs').contribution(),source=JSON.stringify(c);
 const {res,data:p}=await request('/api/inbox-review',{source});
 assert.equal(res.status,200);assert.equal(p.canPublish,false);assert.deepEqual(store.listInbox(),[]);
 await request('/api/inbox-cancel',{});
 assert.equal((await request('/api/inbox-accept',{reviewId:p.reviewId})).res.status,400);
 const {data:q}=await request('/api/inbox-review',{source});
 assert.equal((await request('/api/inbox-accept',{reviewId:q.reviewId})).res.status,201);
 assert.equal((await request('/api/inbox-accept',{reviewId:q.reviewId})).res.status,400);
 assert.equal((await request('/api/inbox-review',{source})).res.status,409);
 assert.equal((await request('/api/inbox')).data.entries[0].status,'pending-review');
 assert.equal(store.list().length,0);
 const other=JSON.stringify({...c,contributionId:'00000000-0000-4000-8000-000000000022'});
 const {data:r}=await request('/api/inbox-review',{source:other});
 store.saveInbox(other);
 assert.equal((await request('/api/inbox-accept',{reviewId:r.reviewId})).res.status,409);
 assert.equal(store.listInbox().length,2);
});

test('inbox assignment is authenticated and exact revision bound without adding changes',async t=>{
 const {request,login,store}=await fixture(t);
 assert.equal((await request('/api/inbox-assign',{})).res.status,401);
 await login();
 const row=store.saveInbox(JSON.stringify(require('./contribution-fixture.cjs').contribution()));
 const {data:a}=await request('/api/create',{version:'99.0.0.0.1',title:'Synthetic assignment',entryDate:'2026-12-28'});
 const {data:b}=await request('/api/create',{version:'99.0.0.0.2',title:'Synthetic second draft',entryDate:'2026-12-28'});
 const input={contributionId:row.contributionId,sourceSha256:row.sourceSha256,draftId:a.id,revision:0};
 assert.equal((await request('/api/inbox-assign',{...input,revision:1})).res.status,409);
 assert.equal((await request('/api/inbox-assign',{...input,approved:true})).res.status,400);
 assert.equal((await request('/api/inbox-assign',input,{'Origin':'https://example.invalid'})).res.status,403);
 const {res,data:saved}=await request('/api/inbox-assign',input);
 assert.equal(res.status,200);assert.equal(saved.draftRevision,1);assert.deepEqual(saved.changes,[]);
 assert.equal(saved.contributions[0].status,'pending-review');assert.equal(saved.review.canPublish,false);
 assert.equal((await request('/api/inbox-assign',{...input,draftId:b.id})).res.status,409);
 assert.deepEqual((await request('/api/inbox')).data.entries[0].assignment,{draftId:a.id,version:a.version,draftRevision:1});
 assert.deepEqual(store.listInbox(),[row]);
});

test('contribution decision records require exact revision and never approve or integrate',async t=>{
 const {request,login,store}=await fixture(t);
 assert.equal((await request('/api/draft/00000000-0000-4000-8000-000000000000/contribution-decision',{})).res.status,401);
 await login();
 const {data:a}=await request('/api/create',{version:'99.0.0.0.1',title:'Review fixture',entryDate:'2026-12-28'});
 const source=JSON.stringify(require('./contribution-fixture.cjs').contribution()),row=store.saveInbox(source);
 const before=store.assignInbox(row.contributionId,row.sourceSha256,a.id,0),base='/api/draft/'+a.id;
 const decision={contributionId:row.contributionId,sourceSha256:row.sourceSha256,outcome:'technical-reviewed',note:'Synthetic findings',evidenceReferences:['Synthetic evidence']};
 assert.equal((await request(base+'/contribution-decision',{revision:0,decision})).res.status,409);
 assert.equal((await request(base+'/contribution-decision',{revision:1,decision:{...decision,outcome:'owner-approved'}})).res.status,400);
 const {res,data:saved}=await request(base+'/contribution-decision',{revision:1,decision});
 assert.equal(res.status,200);assert.deepEqual(saved.contributionReviews,[decision]);
 assert.deepEqual(saved.changes,before.changes);assert.deepEqual(store.load(a.id).contributions,before.contributions);
 assert.equal(saved.review.canPublish,false);
 assert.equal((await request(base+'/contribution-decision',{revision:2,decision})).res.status,400);
 assert.deepEqual(store.listInbox(),[row]);
});

test('owner authorization and integration require local authentication, exact revision and separate confirmation',async t=>{
 const {request,login,store}=await fixture(t);
 assert.equal((await request('/api/draft/00000000-0000-4000-8000-000000000000/contribution-authorize',{})).res.status,401);
 await login();
 const {data:a}=await request('/api/create',{version:'99.0.0.0.1',title:'Synthetic authorization fixture',entryDate:'2026-12-28'});
 const base='/api/draft/'+a.id,c=require('./contribution-fixture.cjs').contribution();c.dependencies=[];
 const row=store.saveInbox(JSON.stringify(c)),identity={contributionId:row.contributionId,sourceSha256:row.sourceSha256};
 store.assignInbox(row.contributionId,row.sourceSha256,a.id,0);
 const authorization={...identity,ownerReference:'Synthetic owner authorization',verificationNote:'Synthetic evidence independently reviewed',evidenceReferences:['Synthetic reference'],confirmed:true};
 assert.equal((await request(base+'/contribution-authorize',{revision:1,authorization})).res.status,400);
 await request(base+'/contribution-decision',{revision:1,decision:{...identity,outcome:'technical-reviewed',note:'Synthetic findings',evidenceReferences:['Synthetic reference']}});
 assert.equal((await request(base+'/contribution-authorize',{revision:1,authorization})).res.status,409);
 const {res,data:approved}=await request(base+'/contribution-authorize',{revision:2,authorization});
 assert.equal(res.status,200);assert.deepEqual(approved.changes,[]);assert.equal(approved.contributionApprovals.length,1);
 const integration={...identity,approvalIndex:0,confirmed:true};
 assert.equal((await request(base+'/contribution-integrate',{revision:3,integration:{...integration,confirmed:false}})).res.status,400);
 assert.equal((await request(base+'/contribution-integrate',{revision:3,integration},{Origin:'https://example.invalid'})).res.status,403);
 const {res:done,data:saved}=await request(base+'/contribution-integrate',{revision:3,integration});
 assert.equal(done.status,200);assert.equal(saved.draftRevision,4);assert.equal(saved.changes.length,1);
 assert.equal(saved.contributionIntegrations[0].changeIds[0],saved.changes[0].id);
 assert.deepEqual(store.listInbox(),[row]);assert.equal(saved.review.canPublish,false);
 assert.equal((await request(base+'/contribution-integrate',{revision:4,integration})).res.status,409);
 assert.equal((await request('/api/publish',{})).res.status,404);
});

test('standalone contribution ZIP uses the authenticated inbox review and acceptance boundary',async t=>{
 const {app,request,login,store}=await fixture(t);
 const source=JSON.stringify(require('./contribution-fixture.cjs').contribution(),null,2)+'\n';
 const bytes=require('./contribution-package.cjs').exportContributionPackage(source);
 const post=async(cookie,body=bytes,origin=app.origin)=>{
  const res=await fetch(app.origin+'/api/inbox-package-review',{method:'POST',headers:{Origin:origin,'Content-Type':'application/zip','X-NAXX-Local':'1',...(cookie?{Cookie:cookie}:{})},body});
  return {res,data:await res.json()};
 };
 assert.equal((await post('')).res.status,401);
 const cookie=(await login()).headers.get('set-cookie').split(';')[0];
 assert.equal((await post(cookie,bytes,'https://example.invalid')).res.status,403);
 const {res,data:p}=await post(cookie);
 assert.equal(res.status,200);assert.equal(p.canPublish,false);assert.equal(store.listInbox().length,0);
 assert.equal(p.archiveSha256,require('node:crypto').createHash('sha256').update(bytes).digest('hex'));
 await request('/api/inbox-cancel',{});
 assert.equal((await request('/api/inbox-accept',{reviewId:p.reviewId})).res.status,400);
 const {data:q}=await post(cookie);
 assert.equal((await request('/api/inbox-accept',{reviewId:q.reviewId})).res.status,201);
 assert.equal(store.listInbox()[0].source,source);assert.deepEqual(store.list(),[]);
 assert.equal((await post(cookie)).res.status,409);
 const bad=Buffer.from(bytes);bad[60]^=1;assert.equal((await post(cookie,bad)).res.status,400);
 assert.equal(store.listInbox().length,1);
});


test('authenticated metadata recovery allows incomplete fields but never publishes or changes the draft',async t=>{
 const {request,login,store}=await fixture(t);await login();
 const {data:a}=await request('/api/create',{version:'1.0.7.0.0',title:'Fixture',entryDate:'2026-12-26'});
 const before=store.load(a.id),base='/api/draft/'+a.id+'/scratch';
 const metadata={title:'',updateType:'server',classifications:['Gameplay']};
 const {res,data}=await request(base,{generation:0,baseRevision:0,metadata});
 assert.equal(res.status,200);assert.deepEqual(data.scratch.metadata,metadata);
 assert.equal((await request(base,{generation:1,baseRevision:0,metadata:{...metadata,version:'9.0.0.0.0'}})).res.status,400);
 assert.deepEqual(store.load(a.id),before);
 await request('/api/logout',{});
 assert.equal((await request(base)).res.status,401);
});

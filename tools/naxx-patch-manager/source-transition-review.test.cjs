'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {projectionDigest,prepareSourceTransition,checkTransitionAttestation}=require('./source-transition-review.cjs');
const archive={releases:[{releaseId:'historical-1.0.6.7',version:'1.0.6.7',dates:['2026-09-01','2026-09-10'],records:[{id:'r1',sections:[{id:'s1',text:'Synthetic body'}],aliases:[{id:'old-s1',target:'s1'}],downloads:[{url:'https://example.invalid/old',enabled:false}]}]}]};
const prior={journalHead:'a'.repeat(64),sourceCommit:'b'.repeat(40),archiveSha256:projectionDigest(archive)};
const engine={version:2,commit:'c'.repeat(40)};
const files=[{path:'patch-notes/data/releases.json',beforeSha256:null,afterSha256:'d'.repeat(64)},{path:'patch-notes/index.html',beforeSha256:'e'.repeat(64),afterSha256:'f'.repeat(64)}];
const prepare=(after=archive,changes=files,base=prior,target=engine)=>prepareSourceTransition(base,archive,after,changes,target);
const approval=r=>({manifestSha256:r.manifestSha256,ownerReference:'Synthetic exact review only',confirmed:true});
const evidence=r=>({deploymentCommit:'1'.repeat(40),parents:[prior.sourceCommit],changedFiles:structuredClone(r.manifest.files),observedFiles:r.manifest.files.map(f=>({path:f.path,sha256:f.afterSha256})),archiveSha256:prior.archiveSha256});
test('deterministic transition review is bound to prior journal, source, archive and proposed engine',()=>{
 const r=prepare(),reordered={releases:archive.releases.map(({records,dates,version,releaseId})=>({records,dates,version,releaseId}))};
 assert.deepEqual(prepare(reordered,[...files].reverse()),r);
 assert.notEqual(prepare(archive,files,{...prior,journalHead:'2'.repeat(64)}).manifestSha256,r.manifestSha256);
 assert.notEqual(prepare(archive,files,{...prior,sourceCommit:'2'.repeat(40)}).manifestSha256,r.manifestSha256);
 assert.notEqual(prepare(archive,files,prior,{...engine,commit:'2'.repeat(40)}).manifestSha256,r.manifestSha256);
 assert.equal(r.canPublish,false);assert.equal(r.canAnnounce,false);
 assert.equal(r.manifest.announcement,'suppressed-infrastructure');
});
test('archive content, dates, identities, old anchors and download status cannot change',()=>{
 for(const mutate of [r=>r.version='1.0.6.7.0',r=>r.dates.pop(),r=>r.records[0].id='other',r=>r.records[0].sections[0].text='Altered',r=>r.records[0].aliases.pop(),r=>r.records[0].downloads[0].enabled=true]){
  const changed=structuredClone(archive);mutate(changed.releases[0]);
  assert.throws(()=>prepare(changed),/alters archived/);
 }
 assert.throws(()=>prepare(archive,files,{...prior,archiveSha256:'0'.repeat(64)}),/Prior archive/);
 assert.throws(()=>prepare(archive,files,prior,{...engine,version:3}),/explicit proposed/);
});
test('out-of-scope paths, traversal, duplicates, deletions and no-op files are refused',()=>{
 const first=files[0];
 for(const path of ['.github/workflows/ci.yml','index.html','patch-notes/../secret.json','patch-notes/data/%2e%2e/x.json','patch-notes/private.zip','patch-notes\\index.html','patch-notes/.hidden.json'])assert.throws(()=>prepare(archive,[{...first,path}]),/outside bounded/);
 assert.throws(()=>prepare(archive,[first,{...first,path:first.path.toUpperCase().replace('PATCH-NOTES','patch-notes').replace('.JSON','.json')}]),/Duplicate/);
 assert.throws(()=>prepare(archive,[first,first]),/Duplicate/);
 assert.throws(()=>prepare(archive,[{...first,afterSha256:null}]),/digests/);
 assert.throws(()=>prepare(archive,[{...first,beforeSha256:first.afterSha256}]),/digests/);
});
test('exact approval and structural evidence required but never authorize append or sending',()=>{
 const r=prepare(),a=approval(r),e=evidence(r);
 assert.deepEqual(checkTransitionAttestation(r,a,e),{structuralMatch:true,canPublish:false,canAnnounce:false,canAppend:false});
 for(const bad of [{...a,confirmed:false},{...a,manifestSha256:'0'.repeat(64)}])assert.throws(()=>checkTransitionAttestation(r,bad,e),/approval/);
 const altered=structuredClone(r);altered.manifest.files[0].afterSha256='0'.repeat(64);
 assert.throws(()=>checkTransitionAttestation(altered,a,e),/manifest changed/);
 for(const bad of [{...e,parents:[]},{...e,parents:[prior.sourceCommit,'2'.repeat(40)]},{...e,changedFiles:e.changedFiles.slice(1)},{...e,observedFiles:[]},{...e,archiveSha256:'0'.repeat(64)},{...e,deploymentCommit:prior.sourceCommit}])assert.throws(()=>checkTransitionAttestation(r,a,bad));
});

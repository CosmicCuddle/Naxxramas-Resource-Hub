'use strict';
// Bounded v2 compatibility rehearsal: legacy generator stays pinned;
// one additive public archive transition, then synchronized three-asset edits
// and releases. No remote writes or announcement transport.
const assert=require('node:assert/strict'),path=require('node:path'),{createHash}=require('node:crypto');
const {replayLegacyState,verifyLegacyCheckout,LEGACY}=require('./replay-engine-registry.cjs');
const {prepareFromState,ARCHIVE}=require('./canonical-transition-verifier.cjs');
const {checkTransitionAttestation}=require('./source-transition-review.cjs');
const {ENGINE}=require('./versioned-engine-pin.cjs');
const sha=s=>createHash('sha256').update(s,'utf8').digest('hex');
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const note=s=>typeof s==='string'&&s.trim().length>0&&s.length<=1000;
const archiveText=html=>JSON.stringify({format:1,html},null,2)+'\n';
const paths=['patch-notes/preview.js','patch-notes/presentation.js'];
function modules(root){
 const load=n=>require(path.join(root,'tools/naxx-patch-manager',n));
 return {...load('archive-publication-review.cjs'),...load('current-edit-review.cjs'),...load('release-history.cjs')};
}
function parsed(m,original,originals,sourceCommit,searchRepaired){
 return {original,originals,sourceCommit,searchRepaired,preview:m.splitPayload(originals[0],'const inputs=','; if(typeof __naxxPatchSearchData'),presentation:m.splitPayload(originals[1],'}),archive=',';const injectGlobalSearch=')};
}
function baseline(s){return {sourceCommit:s.sourceCommit,publishedVersions:s.original.releases.map(r=>r.version)};}
function build(m,s,operation,draft,review){
 assert.ok(s.transitioned,'Source transition required');
 let built;
 if(operation==='edit'){
  assert.equal(review,null,'Quiet edit requires exact asset review');
  assert.ok(!s.editIds.has(draft.editId),'Duplicate edit identity');
  built=m.buildCurrentEdit(draft,s);
 }else{
  assert.equal(operation,'first-publication','Unsupported v2 operation');
  built=m.buildArchiveReview(draft,review,s);
 }
 const {result,projection}=built;
 const originals=result.files.map(f=>f.text);
 const next=parsed(m,projection,originals,s.sourceCommit,true);
 const text=archiveText(next.preview.value.html);
 const files=[...result.files,{path:ARCHIVE,baselineSha256:sha(s.archiveText),candidateSha256:sha(text),text}];
 const manifest={...result.manifest,engine:ENGINE,files:files.map(({text,...f})=>f)};
 return {result:{manifest,manifestSha256:sha(JSON.stringify(manifest)),files,canPublish:false,canAnnounce:false},next:{...next,archiveText:text,transitioned:true}};
}
function replay(history,legacyRoot){
 assert.ok(Array.isArray(history)&&history.length<=100,'Invalid versioned publication history');
 const root=verifyLegacyCheckout(legacyRoot),m=modules(root);
 const first=history.findIndex(e=>e?.operation==='source-transition'||Object.hasOwn(e||{},'engine'));
 const prefix=first<0?history:history.slice(0,first);
 const legacy=replayLegacyState(prefix,root);
 let s={...parsed(m,legacy.projection,legacy.publicAssets,legacy.baseline.sourceCommit,legacy.searchRepaired),transitioned:false,editIds:new Set(prefix.filter(e=>e.operation==='edit').map(e=>e.draft.editId))};
 const commits=new Set([LEGACY.sourceBaseline,...prefix.map(e=>e.receipt.deploymentCommit)]);
 if(first<0)return {m,s};
 for(const e of history.slice(first)){
  assert.deepEqual(e.engine,ENGINE,'Unknown v2 generation revision');
  if(e.operation==='source-transition'){
   assert.ok(!s.transitioned&&exact(e,['operation','engine','review','assetApproval','receipt']),'Invalid or repeated source transition');
   const p=prepareFromState({...legacy,journalHead:e.review.manifest.journalHead},ENGINE);
   assert.deepEqual(e.review,p.review,'Transition candidate differs from pinned archive');
   checkTransitionAttestation(e.review,e.assetApproval,e.receipt);
   assert.ok(!commits.has(e.receipt.deploymentCommit),'Duplicate deployment commit');
   commits.add(e.receipt.deploymentCommit);
   s={...s,sourceCommit:e.receipt.deploymentCommit,archiveText:p.archive.toString('utf8'),transitioned:true};
  }else{
   assert.ok(exact(e,['operation','engine','draft','review','assetApproval','receipt']),'Invalid versioned publication record');
   const built=build(m,s,e.operation,e.draft,e.review),r=e.receipt;
   m.verifyAssetApproval(built.result,e.assetApproval);
   assert.ok(exact(r,['status','baselineCommit','deploymentCommit','manifestSha256','observedFiles','reference'])&&r.status==='verified-live'&&r.baselineCommit===s.sourceCommit&&hex(r.deploymentCommit,40)&&!commits.has(r.deploymentCommit)&&r.manifestSha256===built.result.manifestSha256&&note(r.reference),'Matching versioned publication receipt required');
   assert.deepEqual(r.observedFiles,m.fileDigests(built.result),'Versioned observed asset digests differ');
   for(const f of built.result.files)assert.equal(sha(f.text),f.candidateSha256);
   commits.add(r.deploymentCommit);
   const editIds=new Set(s.editIds);
   if(e.operation==='edit')editIds.add(e.draft.editId);
   s={...built.next,sourceCommit:r.deploymentCommit,editIds};
  }
 }
 return {m,s};
}
function publicationBaseline(history,legacyRoot){return baseline(replay(history,legacyRoot).s);}
function preparePublication(operation,draft,review,history,legacyRoot){
 const {m,s}=replay(history,legacyRoot);
 return build(m,s,operation,draft,review).result;
}
function listTargets(releaseId,history,legacyRoot){
 const {m,s}=replay(history,legacyRoot);
 assert.ok(s.transitioned,'Source transition required');
 return m.editableTargets(s,releaseId);
}
module.exports={publicationBaseline,preparePublication,listTargets};

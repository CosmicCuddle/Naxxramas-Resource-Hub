'use strict';
// Reconstruct the legacy archive in parallel with the modular public assets.
// This keeps historical receipts and old renderers intact. Development only:
// this module is not yet a journal writer or live publication verifier.
const assert=require('node:assert/strict'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{createHash}=require('node:crypto');
const {MODULAR,verifyModularCheckout,cleanEnv}=require('./modular-engine-registry.cjs');
const {LEGACY,verifyLegacyCheckout,replayLegacyState}=require('./replay-engine-registry.cjs');
const {NATIVE,prepareNativeReview,replayNativeReview}=require('./native-sync-replay.cjs');
const sha=b=>createHash('sha256').update(b).digest('hex');
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
const deps=['patches/content.html','patches/update-1.0.6.8.4.json','assets/naxx-easy-save-public-mode.js','assets/naxx-easy-save-session.js','assets/naxx-easy-save-public-bootstrap.js','assets/naxx-easy-save-public-entry.js','assets/naxx-easy-save-headings.js','assets/naxx-resource-navigation.js','assets/naxx-handbook-progression-fix.js'];
function roots(legacyRoot,modularRoot){
 const l=verifyLegacyCheckout(legacyRoot),v=verifyModularCheckout(modularRoot);
 const requireAt=(root,file)=>require(path.join(root,'tools/naxx-patch-manager',file));
 return {root:v,legacyRoot:l,legacy:{...requireAt(l,'archive-publication-review.cjs'),...requireAt(l,'current-edit-review.cjs'),...requireAt(l,'release-history.cjs')},modular:{...requireAt(v,'modular-publication-review.cjs'),...requireAt(v,'source-transition-review.cjs'),...require(path.join(v,'tools/website-revamp/public-performance-candidate.cjs'))}};
}
function nativeContext(state,root){
 const commit=state.baseline.sourceCommit;
 assert.ok(hex(commit,40),'Invalid original public revision');
 function git(args){
  try{return execFileSync('git',args,{cwd:root,env:cleanEnv(),timeout:30000,maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']});}
  catch{throw Error('Required original public Git objects unavailable');}
 }
 const read=p=>git(['show',commit+':'+p]);
 assert.equal(git(['ls-tree','-r','--name-only',commit,'--','patch-notes/data/']).toString('utf8'),'','Initial transition already contains modular files');
 for(const a of state.assets)assert.equal(sha(read(a.path)),a.sha256,'Original committed archive bytes differ from replay');
 const source=read('patches/content.html'),loader=read('patch-notes/index.html'),css=read('patch-notes/preview.css');
 const asText=b=>{const s=b.toString('utf8');assert.ok(Buffer.from(s,'utf8').equals(b),'Invalid UTF-8 native input');return s;};
 const native={nativeSource:asText(source),nativeSourceSha256:sha(source),loader:asText(loader),loaderSha256:sha(loader),stylesheet:asText(css),stylesheetSha256:sha(css)};
 const prior=[...state.assets,{path:'patch-notes/index.html',sha256:native.loaderSha256},{path:'patch-notes/preview.css',sha256:native.stylesheetSha256}];
 const dependencyInventory=deps.map(p=>({path:p,sha256:sha(read(p))}));
 return {native,prior,dependencyInventory};
}
function parseLegacy(m,original,originals,sourceCommit,searchRepaired){
 return {original,originals,sourceCommit,searchRepaired,preview:m.splitPayload(originals[0],'const inputs=','; if(typeof __naxxPatchSearchData'),presentation:m.splitPayload(originals[1],'}),archive=',';const injectGlobalSearch=')};
}
function transitionFor(prefix,journalHead,ctx){
 assert.ok(hex(journalHead,64),'Invalid transition journal head');
 const state=replayLegacyState(prefix,ctx.legacyRoot),native=nativeContext(state,ctx.root);
 const candidate=ctx.modular.prepareModularReview({state:{...state,journalHead},...native,engine:MODULAR});
 return {candidate,state,native};
}
function prepareTransition(prefix,journalHead,legacyRoot,modularRoot){
 const ctx=roots(legacyRoot,modularRoot);
 return transitionFor(prefix,journalHead,ctx).candidate;
}
function reviewOnly(manifest,files){
 return {manifest,manifestSha256:sha(JSON.stringify(manifest)),files,canPublish:false,canAnnounce:false,canAppend:false};
}
function verifyReceipt(candidate,approval,receipt,commits){
 const m=candidate.manifest;
 assert.ok(exact(approval,['manifestSha256','ownerReference','confirmed'])&&approval.confirmed===true&&typeof approval.ownerReference==='string'&&approval.ownerReference.trim().length>0&&approval.ownerReference.length<=1000&&approval.manifestSha256===candidate.manifestSha256,'Exact modular asset approval required');
 assert.ok(exact(receipt,['deploymentCommit','parents','manifestSha256','changedFiles','observedFiles','checkedDependencies'])&&hex(receipt.deploymentCommit,40)&&!commits.has(receipt.deploymentCommit)&&receipt.manifestSha256===candidate.manifestSha256,'Invalid modular publication receipt');
 assert.deepEqual(receipt.parents,[m.sourceCommit],'Modular receipt parent differs');
 assert.deepEqual(receipt.changedFiles,m.changes,'Modular receipt diff differs');
 assert.deepEqual(receipt.observedFiles,m.inventory,'Modular receipt inventory differs');
 assert.deepEqual(receipt.checkedDependencies,m.nativeDependencies,'Modular receipt dependencies differ');
}
function build(ctx,s,operation,draft,review){
 assert.ok(s.transitioned,'Modular transition required');
 let built;
 if(operation==='edit'){
  assert.equal(review,null,'Quiet edit requires asset approval');
  assert.ok(!s.editIds.has(draft.editId),'Duplicate edit identity');
  built=ctx.legacy.buildCurrentEdit(draft,s.legacy);
 }else{
  assert.equal(operation,'first-publication','Unsupported modular operation');
  built=ctx.legacy.buildArchiveReview(draft,review,s.legacy);
 }
 const {result,projection}=built,originals=result.files.map(f=>f.text);
 const archiveState={publicAssets:originals,assets:result.files.map(f=>({path:f.path,sha256:f.candidateSha256}))};
 // The native source stays pinned to the transition input. A later native
 // edit requires an explicit source synchronization event, not silent drift.
 const candidate=ctx.modular.buildPublicPerformanceCandidate({...s.native.native,archiveState});
 const plan=ctx.modular.planAssets(candidate,s.inventory);
 const beforeArchiveSha256=ctx.modular.projectionDigest(s.legacy.original),afterArchiveSha256=ctx.modular.projectionDigest(projection);
 assert.notEqual(afterArchiveSha256,beforeArchiveSha256,'No archive content change');
 assert.ok(plan.changes.length>0,'No modular asset changes');
 const manifest={format:1,operation,announcement:operation==='edit'?'suppressed-edit':'requires-separate-approval',sourceCommit:s.legacy.sourceCommit,engine:{...MODULAR},beforeArchiveSha256,afterArchiveSha256,legacyManifestSha256:result.manifestSha256,nativeDependencies:s.dependencies,...plan};
 return {candidate:reviewOnly(manifest,candidate.files),next:parseLegacy(ctx.legacy,projection,originals,s.legacy.sourceCommit,true)};
}
function replay(history,legacyRoot,modularRoot,nativeRoot){
 assert.ok(Array.isArray(history)&&history.length<=100,'Invalid modular publication history');
 const ctx=roots(legacyRoot,modularRoot);
 const first=history.findIndex(e=>e?.operation==='source-transition'||Object.hasOwn(e||{},'engine'));
 assert.ok(first>=0,'Modular transition required');
 const prefix=history.slice(0,first),transition=history[first];
 assert.ok(exact(transition,['operation','engine','review','assetApproval','receipt'])&&transition.operation==='source-transition','Invalid modular transition record');
 assert.deepEqual(transition.engine,MODULAR,'Unknown modular generation revision');
 const {candidate,state,native}=transitionFor(prefix,transition.review?.manifest?.journalHead,ctx);
 assert.deepEqual(transition.review,{manifest:candidate.manifest,manifestSha256:candidate.manifestSha256},'Modular transition review differs from pinned replay');
 const commits=new Set([LEGACY.sourceBaseline,...prefix.map(e=>e.receipt.deploymentCommit)]);
 verifyReceipt(candidate,transition.assetApproval,transition.receipt,commits);
 commits.add(transition.receipt.deploymentCommit);
 let s={legacy:parseLegacy(ctx.legacy,state.projection,state.publicAssets,transition.receipt.deploymentCommit,state.searchRepaired),native,inventory:candidate.manifest.inventory,dependencies:candidate.manifest.nativeDependencies,transitioned:true,editIds:new Set(prefix.filter(e=>e.operation==='edit').map(e=>e.draft.editId))};
 for(const e of history.slice(first+1)){
  if(e?.operation==='native-source-sync'){
   assert.ok(exact(e,['operation','engine','review','assetApproval','receipt']),'Invalid native sync record');
   assert.deepEqual(e.engine,NATIVE,'Unknown native synchronization engine');
   const next=replayNativeReview(ctx,s,e,nativeRoot);
   verifyReceipt(next.review,e.assetApproval,e.receipt,commits);
   commits.add(e.receipt.deploymentCommit);
   s={...s,native:next.native,inventory:next.inventory,dependencies:next.dependencies,legacy:{...s.legacy,sourceCommit:e.receipt.deploymentCommit}};
   continue;
  }
  assert.ok(exact(e,['operation','engine','draft','review','assetApproval','receipt']),'Invalid modular publication record');
  assert.deepEqual(e.engine,MODULAR,'Unknown modular generation revision');
  const built=build(ctx,s,e.operation,e.draft,e.review);
  verifyReceipt(built.candidate,e.assetApproval,e.receipt,commits);
  commits.add(e.receipt.deploymentCommit);
  const editIds=new Set(s.editIds);if(e.operation==='edit')editIds.add(e.draft.editId);
  s={...s,legacy:{...built.next,sourceCommit:e.receipt.deploymentCommit},inventory:built.candidate.manifest.inventory,editIds};
 }
 return {ctx,s};
}
function publicationBaseline(history,legacyRoot,modularRoot,nativeRoot){
 const {s}=replay(history,legacyRoot,modularRoot,nativeRoot);
 return {sourceCommit:s.legacy.sourceCommit,publishedVersions:s.legacy.original.releases.map(r=>r.version)};
}
function preparePublication(operation,draft,review,history,legacyRoot,modularRoot,nativeRoot){
 const {ctx,s}=replay(history,legacyRoot,modularRoot,nativeRoot);
 return build(ctx,s,operation,draft,review).candidate;
}
function listTargets(releaseId,history,legacyRoot,modularRoot,nativeRoot){
 const {ctx,s}=replay(history,legacyRoot,modularRoot,nativeRoot);
 return ctx.legacy.editableTargets(s.legacy,releaseId);
}
function prepareNativeSync(input,history,legacyRoot,modularRoot,nativeRoot){
 const {ctx,s}=replay(history,legacyRoot,modularRoot,nativeRoot);
 return prepareNativeReview(ctx,s,input,nativeRoot);
}
module.exports={prepareTransition,publicationBaseline,preparePublication,listTargets,prepareNativeSync};

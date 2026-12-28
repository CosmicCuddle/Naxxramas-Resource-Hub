'use strict';
// Replay private, reviewed release history from the pinned accepted archive.
// Supplied receipts are attestations, not independent live verification.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {acceptedArchive,buildArchiveReview,splitPayload,LIVE}=require('./archive-publication-review.cjs');
const {buildQuietEdit}=require('./quiet-edit-review.cjs');
const {buildCurrentEdit,editableTargets}=require('./current-edit-review.cjs');
const {render}=require('../website-revamp/native-render.cjs');
const sha=t=>createHash('sha256').update(t,'utf8').digest('hex');
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
const note=s=>typeof s==='string'&&s.trim().length>0&&s.length<=1000;
function fileDigests(result){return result.files.map(f=>({path:f.path,sha256:f.candidateSha256}));}
function verifyAssetApproval(result,approval){
 assert.ok(exact(approval,['manifestSha256','ownerReference','confirmed'])&&approval.confirmed===true&&note(approval.ownerReference)&&approval.manifestSha256===result.manifestSha256,'Exact asset-level owner review required');
}
function replay(history){
 assert.ok(Array.isArray(history)&&history.length<=100,'Invalid or oversized private publication history');
 let state={...acceptedArchive(),sourceCommit:LIVE,searchRepaired:false};
 const commits=new Set([LIVE]),editIds=new Set();
 for(let i=0;i<history.length;i++){
  const e=history[i];
  assert.ok(exact(e,['operation','draft','review','assetApproval','receipt']),'Invalid publication record');
  let built;
  if(e.operation==='historical-edit'){
   // This limited historical overlay is safe only against genesis. Never
   // silently replace a later published archive with the original baseline.
   assert.equal(i,0,'Later quiet edits require a current-baseline edit review');
   assert.equal(e.review,null,'Historical edit uses exact asset review');
   built=buildQuietEdit(e.draft);
  }else if(e.operation==='edit'){
   assert.equal(e.review,null,'Current edit uses exact asset review');
   assert.ok(!editIds.has(e.draft.editId),'Duplicate edit identity');
   built=buildCurrentEdit(e.draft,state);editIds.add(e.draft.editId);
  }else{
   assert.equal(e.operation,'first-publication','Unsupported publication operation');
   built=buildArchiveReview(e.draft,e.review,state);
  }
  const {result,projection}=built;
  verifyAssetApproval(result,e.assetApproval);
  const r=e.receipt;
  assert.ok(exact(r,['status','baselineCommit','deploymentCommit','manifestSha256','observedFiles','reference'])&&r.status==='verified-live'&&r.baselineCommit===state.sourceCommit&&hex(r.deploymentCommit,40)&&!commits.has(r.deploymentCommit)&&r.manifestSha256===result.manifestSha256&&note(r.reference),'Matching publication receipt required');
  assert.deepEqual(r.observedFiles,fileDigests(result),'Observed public asset digests differ');
  for(const f of result.files)assert.equal(sha(f.text),f.candidateSha256,'Candidate asset digest mismatch');
  commits.add(r.deploymentCommit);
  const originals=result.files.map(f=>f.text);
  const preview=splitPayload(originals[0],'const inputs=','; if(typeof __naxxPatchSearchData');
  const presentation=splitPayload(originals[1],'}),archive=',';const injectGlobalSearch=');
  assert.deepEqual(preview.value,{html:render(projection)},'Replayed archive projection mismatch');
  state={original:projection,originals,preview,presentation,sourceCommit:r.deploymentCommit,searchRepaired:true};
 }
 return state;
}
function publicationBaseline(history){
 const s=replay(history);
 return {sourceCommit:s.sourceCommit,publishedVersions:s.original.releases.map(r=>r.version)};
}
function prepareNextRelease(d,review,history){
 return buildArchiveReview(d,review,replay(history)).result;
}
function listCurrentTargets(releaseId,history){return editableTargets(replay(history),releaseId);}
function prepareCurrentEdit(edit,history){
 assert.ok(!history.some(e=>e.operation==='edit'&&e.draft.editId===edit.editId),'Duplicate edit identity');
 return buildCurrentEdit(edit,replay(history)).result;
}
module.exports={publicationBaseline,prepareNextRelease,verifyAssetApproval,fileDigests,listCurrentTargets,prepareCurrentEdit};

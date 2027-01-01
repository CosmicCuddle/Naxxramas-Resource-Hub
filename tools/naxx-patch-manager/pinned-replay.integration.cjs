'use strict';
// Explicit consolidated test entrypoint; requires the actual immutable v1
// checkout and its historical objects. No real journal or publication.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {LEGACY,replayLegacyState,replayLegacyJournal}=require('./replay-engine-registry.cjs');
const {prepareTransitionFromLegacyJournal}=require('./source-transition-review.cjs');
const root=process.env.NAXX_PINNED_REPLAY_ROOT;
test('original engine, synthetic journal, edit and source review agree without altering original history',()=>{
 assert.ok(root,'NAXX_PINNED_REPLAY_ROOT must identify an exact detached v1 checkout');
 const load=name=>require(path.join(root,'tools/naxx-patch-manager',name));
 const {createJournal,openJournal,genesis}=load('publication-journal.cjs');
 const {prepareCurrentEdit,listCurrentTargets,fileDigests}=load('release-history.cjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'naxx-pinned-replay-'));
 const journalRoot=path.join(dir,'journal');
 try{
  createJournal(journalRoot);
  const journal=openJournal(journalRoot);
  const baseline=replayLegacyJournal(journalRoot,genesis,root);
  assert.equal(baseline.sequence,0);
  assert.equal(baseline.baseline.sourceCommit,LEGACY.sourceBaseline);
  assert.equal(baseline.baseline.publishedVersions.length,7);
  assert.deepEqual(replayLegacyState([],root).projection,baseline.projection);
  const list=listCurrentTargets('historical-1.0.6.8.4',[]);
  const target=list.targets.find(t=>t.editable);
  assert.ok(target);
  const edit={sourceCommit:list.sourceCommit,releaseId:list.releaseId,editId:'12345678-1234-4234-8234-123456789abc',corrections:[{target:target.target,previousSha256:target.descriptionSha256,description:'Synthetic pinned replay correction'}],additions:[]};
  const candidate=prepareCurrentEdit(edit,[]);
  const record={operation:'edit',draft:edit,review:null,assetApproval:{manifestSha256:candidate.manifestSha256,ownerReference:'Synthetic test',confirmed:true},receipt:{status:'verified-live',baselineCommit:LEGACY.sourceBaseline,deploymentCommit:'d'.repeat(40),manifestSha256:candidate.manifestSha256,observedFiles:fileDigests(candidate),reference:'Synthetic test only'}};
  const saved=journal.appendPublication(genesis,record);
  const restored=replayLegacyJournal(journalRoot,saved.head,root);
  assert.equal(restored.sequence,1);
  assert.equal(restored.baseline.sourceCommit,record.receipt.deploymentCommit);
  assert.deepEqual(restored.assets,record.receipt.observedFiles);
  assert.deepEqual(replayLegacyState([record],root).projection,restored.projection);
  const tampered=structuredClone(record);tampered.receipt.observedFiles[0].sha256='0'.repeat(64);
  assert.throws(()=>replayLegacyState([tampered],root),/reconstruction failed/);
  assert.throws(()=>replayLegacyJournal(journalRoot,genesis,root),/reconstruction failed/);
  const request={journalRoot,expectedHead:saved.head,legacyRoot:root,afterProjection:restored.projection,changes:[{path:restored.assets[0].path,beforeSha256:restored.assets[0].sha256,afterSha256:'e'.repeat(64)}],targetEngine:{version:2,commit:'f'.repeat(40)}};
  const reviewed=prepareTransitionFromLegacyJournal(request);
  assert.equal(reviewed.manifest.journalHead,saved.head);
  assert.equal(reviewed.manifest.sourceCommit,record.receipt.deploymentCommit);
  assert.equal(reviewed.canPublish,false);
  assert.equal(reviewed.canAnnounce,false);
  assert.throws(()=>prepareTransitionFromLegacyJournal({...request,changes:[{...request.changes[0],beforeSha256:'0'.repeat(64)}]}),/prior asset differs/);
  assert.throws(()=>prepareTransitionFromLegacyJournal({...request,afterProjection:baseline.projection}),/alters archived/);
  assert.equal(journal.read(saved.head).sequence,1);
  assert.deepEqual(journal.read(saved.head).history,[record]);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

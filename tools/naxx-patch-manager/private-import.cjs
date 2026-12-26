'use strict';
// Accept only exact canonical exports from the current private saved-revision
// writer. Hashes detect corruption, not authorship or approval.
const assert=require('node:assert/strict'),m=require('./draft-model.cjs'),h=require('./historical-adapter.cjs');
const {exportSavedRevision,inspectSavedRevision}=require('./private-export.cjs');
function assertAvailable(d,store){
 assert.ok(!store.list().some(x=>x.id===d.id||m.compareVersions(x.version,d.version)===0),'Duplicate local draft ID or version');
}
function preparePackage(input,archive,store){
 const p=inspectSavedRevision(input),d=p.draft;
 // Byte-for-byte canonical reconstruction rejects duplicate JSON keys,
 // alternative ZIP layouts, extra fields and misleading companion documents.
 assert.ok(exportSavedRevision(d).zip.equals(input),'Noncanonical private package');
 assertAvailable(d,store);
 if(d.historicalOrigin){
  const original=h.openHistoricalDraft(archive,d.historicalOrigin.releaseId,{entryDate:d.entryDate});
  assert.equal(d.id,original.id,'Historical draft identity mismatch');
  assert.deepEqual(d.historicalOrigin,original.historicalOrigin,'Historical source or mapping mismatch');
 }else{
  // Enforce new-release five-part syntax and historical version reservations.
  h.newDraftAgainstArchive(archive,{version:d.version,title:d.title,entryDate:d.entryDate});
 }
 const next=structuredClone(d);
 next.packageOrigins=[...(next.packageOrigins||[]),{archiveSha256:p.archiveSha256,sourceRevision:d.draftRevision}];
 next.draftRevision=0;
 m.validateDraft(next);
 return {draft:next,sourceRevision:d.draftRevision,archiveSha256:p.archiveSha256};
}
function acceptPackage(prepared,store){
 // create() acquires the workspace lock and repeats the collision check.
 assertAvailable(prepared.draft,store);
 return store.create(prepared.draft);
}
module.exports={preparePackage,acceptPackage};

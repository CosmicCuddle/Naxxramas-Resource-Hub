'use strict';
// Read-only bridge to the reviewed historical archive. No source or public writes.
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const {generate}=require('../website-revamp/unified-archive.cjs');
const {project}=require('../website-revamp/preview-projection.cjs');
const {display}=require('../website-revamp/approved-display.cjs');
const taxonomy=require('../website-revamp/historical-search-taxonomy.json');
const {createDraft,validateDraft,compareVersions}=require('./draft-model.cjs');
const hash=s=>createHash('sha256').update(s,'utf8').digest('hex');
const stableId=s=>{
 const h=hash('naxx-historical-editor-v1:'+s);
 return h.slice(0,8)+'-'+h.slice(8,12)+'-5'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20,32);
};
function loadArchive(){
 const a=generate(),raw=project(a),approved=display(raw);
 return {baseline:a.baseline,raw,approved,sourceReferences:a.releases.map(v=>({
  version:v.version,records:v.records.map(r=>({id:r.id,occurrences:r.occurrences.map(o=>({
   path:o.path,entryDate:o.row.entryDate,contentSha256:hash(o.row.content)
  }))}))
 }))};
}
function listHistorical(archive){
 assert.equal(archive.approved.canPublish,false);
 return archive.approved.releases.map(v=>({releaseId:v.releaseId,version:v.version,dates:[...v.dates],recordCount:v.records.length,requiresDateSelection:v.dates.length>1}));
}
function newDraftAgainstArchive(archive,input){
 return createDraft({...input,existingVersions:[...listHistorical(archive).map(v=>v.version),...(input.existingVersions||[])]});
}
function openHistoricalDraft(archive,releaseId,{entryDate}={}){
 const v=archive.approved.releases.find(x=>x.releaseId===releaseId);
 assert.ok(v,'Historical release not found');
 assert.equal(archive.approved.canPublish,false);
 const raw=archive.raw.releases.find(x=>x.releaseId===releaseId);
 const refs=archive.sourceReferences.find(x=>x.version===v.version);
 assert.ok(raw&&refs,'Historical source inventory missing');
 const dates=[...v.dates];
 if(dates.length!==1&&!entryDate)throw Error('Choose an existing source date for this local draft; all historical dates will remain preserved');
 const chosen=entryDate??dates[0];
 assert.ok(dates.includes(chosen),'Date must match a historical source');
 const id=stableId(v.releaseId),changes=[],mappings=[],emitted=new Set();
 for(const record of v.records){
  // Shared content is edited only under its approved canonical release.
  // The old reference, index, aliases and original body remain in the snapshot.
  if(record.displayReference)continue;
  for(const section of record.sections){
   const group=(v.editorialGroups||[]).find(g=>g.sourceIds.includes(section.id));
   const target=group?.id??section.id;
   if(emitted.has(target))continue;
   emitted.add(target);
   const metadata=group?taxonomy.editorial[group.id]:null;
   const changeId=stableId(v.releaseId+':'+target);
   const sourceIds=group?[...group.sourceIds]:[section.id];
   changes.push({id:changeId,releaseId:id,title:group?(group.id==='warlock-wrack'?'Warlock — Wrack':'Shaman — Rockbiter Weapon'):(section.heading||'Introduction and context'),
    description:group?.text??section.text,primaryCategoryId:metadata?.category??'unknown',updateType:metadata?.updateType??'unknown',changeType:'unknown'});
   mappings.push({changeId,publicTarget:target,sourceIds});
  }
 }
 // Exact local snapshot of audited projection and approved display (including
 // original duplicate text, legacy targets, repaired offsets, disabled downloads,
 // source dates and editorial decisions). Not a public export.
 const snapshot={baseline:archive.baseline,raw:structuredClone(raw),approved:structuredClone(v),sourceReferences:structuredClone(refs)};
 const historicalOrigin={releaseId:v.releaseId,version:v.version,dates,selectedDraftDate:chosen,announcement:'suppressed-historical',
  snapshot,snapshotSha256:hash(JSON.stringify(snapshot)),mappings};
 const draft={schemaVersion:1,id,version:v.version,title:'Patch '+v.version,entryDate:chosen,status:'In Development',
  updateType:'unknown',classifications:[],changeIds:changes.map(c=>c.id),changes,imports:[],publicationRevision:0,draftRevision:0,
  visibility:'private',canPublish:false,historicalOrigin};
 validateDraft(draft);return draft;
}
module.exports={loadArchive,listHistorical,newDraftAgainstArchive,openHistoricalDraft,stableId};

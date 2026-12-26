'use strict';
// Local rendering projection, deliberately not a public archive export.
const assert=require('node:assert/strict');
const {validateDraft,reviewDraft}=require('./draft-model.cjs');
const {render}=require('../website-revamp/native-render.cjs');
function previewDraft(d){
 validateDraft(d);
 const origin=d.historicalOrigin;
 const releaseId=origin?.releaseId??'draft-release-'+d.id;
 const recordId='draft-record-'+d.id,indexId='draft-index-'+d.id;
 const used=new Set([releaseId,recordId,indexId,'unified-patch-preview']);
 function claim(id){
  assert.ok(typeof id==='string'&&/^[A-Za-z0-9_-]+$/.test(id)&&!used.has(id),'Invalid or duplicate preview target');
  used.add(id);return id;
 }
 const sections=d.changes.map(c=>{
  const mapping=origin?.mappings.find(m=>m.changeId===c.id);
  return {id:claim(mapping?.publicTarget??'draft-change-'+c.id),heading:c.title,text:c.description};
 });
 const record={id:recordId,indexId,title:d.title,sections,
  index:sections.map(s=>({label:s.heading,displayTarget:s.id})),aliases:[],reviewDestinations:[],downloads:[]};
 const release={releaseId,version:d.version,dates:origin?[...origin.dates]:[d.entryDate],records:[record]};
 const projection={status:'private-draft-preview',canPublish:false,releases:[release]};
 const review=reviewDraft(d);
 return {id:d.id,revision:d.draftRevision,title:d.title,version:d.version,html:render(projection),
  readyForPreview:review.readyForPreview,errors:review.errors,
  limitations:origin?['Single-release preview: canonical change targets and original dates retained. Legacy aliases, cross-release references, repaired offsets, and original-text panels are not reconstructed here. Historical source snapshot is unchanged.']:[],
  canPublish:false};
}
module.exports={previewDraft};

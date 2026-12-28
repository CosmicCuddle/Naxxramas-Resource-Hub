'use strict';
// Local rendering projection, deliberately not a public archive export.
const assert=require('node:assert/strict');
const {validateDraft,reviewDraft}=require('./draft-model.cjs');
const {render}=require('../website-revamp/native-render.cjs');
const {indexChanges}=require('../website-revamp/change-search.cjs');
// Index exactly the rendered projection, not withheld edits or private technical evidence.
function previewSearch(projection,d,releaseId){
 const data=indexChanges(projection);
 const targets=new Map(d.changes.map(c=>[d.historicalOrigin?.mappings.find(m=>m.changeId===c.id)?.publicTarget??'draft-change-'+c.id,c]));
 for(const row of data.changes){
  if(row.releaseId!==releaseId)continue;
  const c=targets.get(row.target);
  if(c){row.category=c.primaryCategoryId;row.updateType=c.updateType;}
 }
 return {...data,releases:projection.releases.map(v=>({id:v.releaseId,version:v.version}))};
}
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
 return {id:d.id,revision:d.draftRevision,title:d.title,version:d.version,html:render(projection),search:previewSearch(projection,d,releaseId),
  readyForPreview:review.readyForPreview,errors:review.errors,
  limitations:origin?['Single-release preview: canonical change targets and original dates retained. Legacy aliases, cross-release references, repaired offsets, and original-text panels are not reconstructed here. Historical source snapshot is unchanged.']:[],
  canPublish:false};
}
// Preserve the approved archive structure; apply only explicitly safe overlays.
// This is a private review projection, never a publishing payload.
function previewArchive(d,archive){
 validateDraft(d);
 assert.equal(archive.approved.canPublish,false);
 const releases=structuredClone(archive.approved.releases),limitations=[];
 const origin=d.historicalOrigin;
 if(!origin){
  assert.ok(!releases.some(v=>require('./draft-model.cjs').compareVersions(v.version,d.version)===0),'Duplicate archive version');
  const sections=d.changes.map(c=>({id:'draft-change-'+c.id,heading:c.title,text:c.description}));
  releases.push({releaseId:'draft-release-'+d.id,version:d.version,dates:[d.entryDate],records:[
   {id:'draft-record-'+d.id,indexId:'draft-index-'+d.id,title:d.title,sections,index:sections.map(s=>({label:s.heading,displayTarget:s.id})),aliases:[],reviewDestinations:[],downloads:[]}
  ]});
 }else{
  const expected=require('./historical-adapter.cjs').openHistoricalDraft(archive,origin.releaseId,{entryDate:d.entryDate});
  assert.deepEqual(origin,expected.historicalOrigin,'Historical baseline or mapping changed; review required');
  const v=releases.find(v=>v.releaseId===origin.releaseId);
  const byId=new Map(d.changes.map(c=>[c.id,c]));
  const originals=new Map(expected.changes.map(c=>[c.id,c]));
  for(const mapping of origin.mappings){
   const c=byId.get(mapping.changeId),prior=originals.get(mapping.changeId);
   assert.ok(c&&prior,'Missing historical change');
   const group=(v.editorialGroups||[]).find(g=>g.id===mapping.publicTarget);
   if(group){
    group.text=c.description;
    if(c.title!==prior.title)limitations.push('Consolidated heading rename requires review: '+mapping.publicTarget);
    continue;
   }
   const record=v.records.find(r=>r.sections.some(s=>s.id===mapping.publicTarget));
   assert.ok(record,'Missing historical section');
   const section=record.sections.find(s=>s.id===mapping.publicTarget);
   section.heading=c.title===prior.title?section.heading:c.title;
   if(c.description!==prior.description&&record.reviewDestinations.some(x=>x.sectionId===section.id)){
    limitations.push('Edited text withheld in archive preview: repaired anchor requires offset review ('+section.id+'). See single-patch preview.');
   }else section.text=c.description;
   // Preserve explicit historical index labels and aliases, even after renames.
  }
  const mapped=new Set(origin.mappings.map(m=>m.changeId));
  if(d.changeIds.filter(id=>mapped.has(id)).some((id,i)=>id!==expected.changeIds[i]))
   limitations.push('Historical reordering is not applied in archive preview; original source order is retained.');
  const additions=d.changes.filter(c=>!mapped.has(c.id)).map(c=>({id:'draft-change-'+c.id,heading:c.title,text:c.description}));
  if(additions.length)v.records.push({id:'draft-record-'+d.id,indexId:'draft-index-'+d.id,title:d.title,sections:additions,index:additions.map(s=>({label:s.heading,displayTarget:s.id})),aliases:[],reviewDestinations:[],downloads:[]});
  limitations.push('Historical index labels, source order and original-text panels retained. New changes appear in a separate draft record.');
 }
 releases.sort((a,b)=>require('./draft-model.cjs').compareVersions(b.version,a.version));
 const projection={canPublish:false,releases};
 const html=render(projection);
 // Enforce unique generated IDs and internal link closure server-side as well.
 const ids=[...html.matchAll(/ id="([^"]+)"/g)].map(m=>m[1]),set=new Set(ids);
 assert.equal(set.size,ids.length,'Duplicate archive target');
 for(const m of html.matchAll(/ href="#([^"]+)"/g))assert.ok(set.has(m[1]),'Missing archive target: '+m[1]);
 const review=reviewDraft(d);
 return {id:d.id,revision:d.draftRevision,title:d.title,version:d.version,scope:'archive',html,releaseCount:releases.length,search:previewSearch(projection,d,origin?.releaseId??'draft-release-'+d.id),
  readyForPreview:review.readyForPreview,errors:review.errors,limitations,canPublish:false};
}
module.exports={previewDraft,previewArchive};

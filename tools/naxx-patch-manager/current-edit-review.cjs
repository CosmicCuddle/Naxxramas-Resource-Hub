'use strict';
// Explicit current-baseline edit request. No writes, deployment or announcement.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {validateDraft,unresolvedTemplatePrompts}=require('./draft-model.cjs');
const {replacePayload,repairSearchHandlers,anchors}=require('./archive-publication-review.cjs');
const {render}=require('../website-revamp/native-render.cjs');
const {indexDisplay}=require('../website-revamp/display-search.cjs');
const sha=t=>createHash('sha256').update(t,'utf8').digest('hex'),hash=x=>sha(JSON.stringify(x)),normal=x=>JSON.parse(JSON.stringify(x));
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function targets(release){
 const groups=release.editorialGroups||[],map=new Map();
 for(const g of groups)map.set(g.id,{object:g,editable:true});
 for(const r of release.records){
  if(r.displayReference)continue;
  for(const s of r.sections){
   if(groups.some(g=>g.sourceIds.includes(s.id)))continue;
   assert.ok(!map.has(s.id),'Duplicate edit target');
   map.set(s.id,{object:s,editable:!r.reviewDestinations.some(x=>x.sectionId===s.id)});
  }
 }
 return map;
}
function findRelease(state,id){
 const release=state.original.releases.find(r=>r.releaseId===id);
 assert.ok(release,'Published release not found');return release;
}
function editableTargets(state,id){
 const r=findRelease(state,id);
 return {sourceCommit:state.sourceCommit,releaseId:id,version:r.version,dates:[...r.dates],targets:[...targets(r)].map(([target,x])=>({target,description:x.object.text,descriptionSha256:sha(x.object.text),editable:x.editable}))};
}
function buildCurrentEdit(edit,state){
 assert.ok(exact(edit,['sourceCommit','releaseId','editId','corrections','additions'])&&uuid.test(edit.editId)&&Array.isArray(edit.corrections)&&Array.isArray(edit.additions)&&edit.corrections.length+edit.additions.length>0&&edit.corrections.length+edit.additions.length<=1000,'Invalid current edit request');
 assert.equal(edit.sourceCommit,state.sourceCommit,'Current edit baseline changed');
 const {original,originals,preview,presentation,sourceCommit,searchRepaired}=state;
 assert.deepEqual(preview.value,{html:render(original)},'Baseline preview mismatch');
 const projection={canPublish:false,releases:structuredClone(original.releases)},release=findRelease({original:projection},edit.releaseId);
 const map=targets(release),changed=new Set(),newRows=new Map(),recordId='draft-edit-record-'+edit.editId;
 const oldIds=anchors(preview.value.html);
 assert.ok(!oldIds.has(recordId)&&!oldIds.has('draft-edit-index-'+edit.editId),'Edit identity already used');
 for(const c of edit.corrections){
  assert.ok(exact(c,['target','previousSha256','description'])&&typeof c.description==='string'&&c.description.length<=1000000&&c.description.trim()&&!unresolvedTemplatePrompts(c.description).length,'Invalid correction');
  const t=map.get(c.target);
  assert.ok(t&&t.editable&&!changed.has(c.target),'Unknown, repeated or repaired-offset edit target');
  assert.equal(c.previousSha256,sha(t.object.text),'Original text changed; review again');
  assert.notEqual(c.description,t.object.text,'No player-facing correction');
  t.object.text=c.description;changed.add(c.target);
 }
 // Reuse the draft validator for the classified additions; no private fields.
 for(const c of edit.additions){
  assert.ok(exact(c,['id','title','description','primaryCategoryId','updateType','changeType'])&&uuid.test(c.id),'Invalid addition fields');
  const id='draft-change-'+c.id;
  assert.ok(!oldIds.has(id)&&!newRows.has(id),'Duplicate appended change');
  assert.ok(typeof c.description==='string'&&c.description.trim()&&!unresolvedTemplatePrompts(c.title+'\n'+c.description).length&&!['unknown'].some(x=>[c.primaryCategoryId,c.updateType,c.changeType].includes(x)),'Incomplete appended change');
  newRows.set(id,c);
 }
 if(edit.additions.length){
  validateDraft({schemaVersion:1,id:edit.editId,version:release.version,title:'Additional changes',entryDate:release.dates[0],status:'In Development',updateType:'server',classifications:['Gameplay'],changeIds:edit.additions.map(c=>c.id),changes:edit.additions.map(c=>({...c,releaseId:edit.editId})),imports:[],publicationRevision:0,draftRevision:0,visibility:'private',canPublish:false});
  const sections=edit.additions.map(c=>({id:'draft-change-'+c.id,heading:c.title,text:c.description}));
  release.records.push({id:recordId,indexId:'draft-edit-index-'+edit.editId,title:'Additional changes — Patch '+release.version,section:null,sections,index:sections.map(s=>({label:s.heading,displayTarget:s.id})),aliases:[],reviewDestinations:[],downloads:[]});
 }
 assert.deepEqual(projection.releases.filter(r=>r.releaseId!==release.releaseId),original.releases.filter(r=>r.releaseId!==release.releaseId));
 const html=render(projection),ids=anchors(html);
 for(const id of oldIds)assert.ok(ids.has(id),'Existing anchor lost');
 const before=normal(indexDisplay(original)),search=normal(indexDisplay(projection)),prior=presentation.value;
 assert.deepEqual(search.releases,prior.releases);
 for(const group of ['changes','records']){
  const key=r=>group==='changes'?r.releaseId+':'+r.target:r.recordId;
  const old=new Map(before[group].map(r=>[key(r),r])),published=new Map(prior[group].map(r=>[key(r),r]));
  assert.deepEqual([...old.keys()],[...published.keys()],'Baseline search identity mismatch');
  search[group]=search[group].map(row=>{
   const k=key(row),p=published.get(k),raw=old.get(k);
   if(!p){
    if(group==='changes'){
     const c=newRows.get(row.target);assert.ok(c,'Unexpected new search row');
     return {...row,category:c.primaryCategoryId,updateType:c.updateType};
    }
    assert.equal(row.recordId,recordId);
    return {...row,haystack:[row.haystack,...edit.additions.map(c=>c.title)].join(' ').toLowerCase()};
   }
   assert.deepEqual({...row,haystack:raw.haystack},raw,'Existing search identity or metadata changed');
   if(row.haystack===raw.haystack)return structuredClone(p);
   // Prior generated global rows have additional reviewed heading terms.
   // Keep those exact terms, replacing only the regenerated body haystack.
   assert.ok(p.haystack.startsWith(raw.haystack),'Prior search content diverged');
   return {...p,haystack:row.haystack+p.haystack.slice(raw.haystack.length)};
  });
  const surviving=search[group].filter(r=>published.has(key(r)));
  assert.deepEqual(surviving.map(key),[...published.keys()],'Existing search row removed or reordered');
 }
 for(const r of [...search.changes,...search.records])assert.ok(ids.has(r.target),'Search target missing');
 const outputs=[searchRepaired?replacePayload(preview,{html}):repairSearchHandlers(replacePayload(preview,{html})),replacePayload(presentation,search)];
 const files=['patch-notes/preview.js','patch-notes/presentation.js'].map((file,i)=>({path:file,baselineSha256:sha(originals[i]),candidateSha256:sha(outputs[i]),text:outputs[i]}));
 const manifest={operation:'edit',announcement:'suppressed-edit',sourceCommit,releaseId:release.releaseId,version:release.version,dates:[...release.dates],editId:edit.editId,editSha256:hash(edit),changedTargets:[...changed],addedTargets:[...newRows.keys()],files:files.map(({text,...entry})=>entry)};
 return {result:{manifest,manifestSha256:hash(manifest),files,canPublish:false,canAnnounce:false},projection};
}
module.exports={buildCurrentEdit,editableTargets};

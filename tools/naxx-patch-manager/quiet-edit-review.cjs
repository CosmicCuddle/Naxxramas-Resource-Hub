'use strict';
// Quiet historical review. A constrained offline edit, not a publisher.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {validateDraft,unresolvedTemplatePrompts}=require('./draft-model.cjs');
const {openHistoricalDraft}=require('./historical-adapter.cjs');
const {acceptedArchive,replacePayload,repairSearchHandlers,anchors,LIVE}=require('./archive-publication-review.cjs');
const {render}=require('../website-revamp/native-render.cjs');
const {indexDisplay}=require('../website-revamp/display-search.cjs');
const sha=t=>createHash('sha256').update(t,'utf8').digest('hex');
const hash=x=>sha(JSON.stringify(x));
const normalized=x=>JSON.parse(JSON.stringify(x));
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function buildQuietEdit(d){
 validateDraft(d);
 assert.ok(d.historicalOrigin&&d.publicationRevision===0,'Historical baseline edit required');
 const {archive,original,originals,preview,presentation}=acceptedArchive();
 const origin=d.historicalOrigin,expected=openHistoricalDraft(archive,origin.releaseId,{entryDate:d.entryDate});
 // No hidden metadata changes, private attachments, contributions, imports,
 // classification changes to historical rows, reorder or deletion in this slice.
 const metadata=x=>{const {changes,changeIds,draftRevision,...rest}=x;return rest;};
 assert.deepEqual(metadata(d),metadata(expected),'Historical metadata or unsupported private fields changed');
 assert.deepEqual(d.changeIds.slice(0,expected.changeIds.length),expected.changeIds,'Historical order or membership changed');
 assert.ok(d.draftRevision>0,'No saved edit');
 const projection={canPublish:false,releases:structuredClone(original.releases)};
 const release=projection.releases.find(r=>r.releaseId===origin.releaseId);
 const changed=[],added=[];
 for(let i=0;i<expected.changes.length;i++){
  const prior=expected.changes[i],current=d.changes[i],mapping=origin.mappings.find(m=>m.changeId===prior.id);
  assert.deepEqual({...current,description:prior.description},prior,'Only historical body corrections supported; headings and classifications preserved');
  if(current.description===prior.description)continue;
  assert.ok(current.description.trim()&&!unresolvedTemplatePrompts(current.description).length,'Incomplete historical correction');
  const group=(release.editorialGroups||[]).find(g=>g.id===mapping.publicTarget);
  if(group)group.text=current.description;
  else{
   const record=release.records.find(r=>r.sections.some(s=>s.id===mapping.publicTarget));
   assert.ok(record,'Historical mapping missing');
   assert.ok(!record.reviewDestinations.some(x=>x.sectionId===mapping.publicTarget),'Repaired anchor requires separate offset review');
   record.sections.find(s=>s.id===mapping.publicTarget).text=current.description;
  }
  changed.push(mapping.publicTarget);
 }
 const additions=d.changes.slice(expected.changes.length);
 for(const c of additions){
  assert.ok(uuid.test(c.id)&&Object.keys(c).length===7&&['id','releaseId','title','description','primaryCategoryId','updateType','changeType'].every(k=>Object.hasOwn(c,k)),'Unexpected new change fields');
  assert.ok(c.description.trim()&&!unresolvedTemplatePrompts(c.title+'\n'+c.description).length,'Incomplete appended change');
  assert.ok(![c.primaryCategoryId,c.updateType,c.changeType].includes('unknown'),'Appended change needs complete classification');
  added.push('draft-change-'+c.id);
 }
 if(additions.length){
  const sections=additions.map(c=>({id:'draft-change-'+c.id,heading:c.title,text:c.description}));
  release.records.push({id:'draft-record-'+d.id,indexId:'draft-index-'+d.id,title:'Additional changes — Patch '+d.version,section:null,sections,index:sections.map(c=>({label:c.heading,displayTarget:c.id})),aliases:[],reviewDestinations:[],downloads:[]});
 }
 assert.ok(changed.length+added.length>0,'No player-facing edit');
 // Other release records are byte-equivalent as data. Shared reference search
 // rows may legitimately follow a corrected canonical body.
 assert.deepEqual(projection.releases.filter(r=>r.releaseId!==origin.releaseId),original.releases.filter(r=>r.releaseId!==origin.releaseId));
 const html=render(projection),oldIds=anchors(preview.value.html),newIds=anchors(html);
 for(const id of oldIds)assert.ok(newIds.has(id),'Historical anchor lost: '+id);
 const search=normalized(indexDisplay(projection)),newRows=new Map(additions.map(c=>['draft-change-'+c.id,c]));
 for(const row of search.changes){
  const c=newRows.get(row.target);
  if(c){row.category=c.primaryCategoryId;row.updateType=c.updateType;}
 }
 if(additions.length){
  const row=search.records.find(r=>r.recordId==='draft-record-'+d.id);
  assert.ok(row);row.haystack=[row.haystack,...additions.map(c=>c.title)].join(' ').toLowerCase();
 }
 assert.deepEqual(search.releases,presentation.value.releases);
 for(const row of [...search.changes,...search.records])assert.ok(newIds.has(row.target),'Search target missing');
 // Existing search metadata and identity cannot drift. Only text haystacks may
 // change, including pre-existing shared-content references.
 for(const group of ['changes','records']){
  const key=r=>group==='changes'?r.releaseId+':'+r.target:r.recordId;
  const next=new Map(search[group].map(r=>[key(r),r]));
  for(const prior of presentation.value[group]){
   const row=next.get(key(prior));assert.ok(row,'Historical search row removed');
   assert.deepEqual({...row,haystack:prior.haystack},prior,'Historical search metadata changed');
  }
 }
 const outputs=[repairSearchHandlers(replacePayload(preview,{html})),replacePayload(presentation,search)];
 const files=['patch-notes/preview.js','patch-notes/presentation.js'].map((file,i)=>({path:file,baselineSha256:sha(originals[i]),candidateSha256:sha(outputs[i]),text:outputs[i]}));
 const manifest={operation:'historical-edit',announcement:'suppressed-historical',sourceCommit:LIVE,releaseId:origin.releaseId,version:d.version,dates:[...origin.dates],draftRevision:d.draftRevision,privateDraftSha256:hash(d),changedTargets:changed,addedTargets:added,files:files.map(({text,...entry})=>entry)};
 return {result:{manifest,manifestSha256:hash(manifest),files,canPublish:false,canAnnounce:false},projection};
}
function prepareQuietEdit(d){return buildQuietEdit(d).result;}
function verifyQuietEdit(d,approval){
 assert.ok(approval&&Object.keys(approval).length===3&&approval.confirmed===true&&typeof approval.ownerReference==='string'&&approval.ownerReference.trim()&&approval.ownerReference.length<=1000,'Explicit quiet edit review reference required');
 const candidate=prepareQuietEdit(d);
 assert.equal(approval.manifestSha256,candidate.manifestSha256,'Quiet edit changed; obtain fresh review');
 return candidate;
}
module.exports={prepareQuietEdit,verifyQuietEdit,buildQuietEdit};

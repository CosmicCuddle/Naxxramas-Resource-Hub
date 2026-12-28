'use strict';
// Local draft kernel only. No network, storage, publishing or editor-side effects.
const {randomUUID,createHash}=require('node:crypto');
const taxonomy=require('../website-revamp/historical-search-taxonomy.json');
const categories=new Set(taxonomy.categories.map(([id])=>id));
const updates=new Set(taxonomy.updateTypes.map(([id])=>id));
const classifications=new Set(['Major','Content','Gameplay','Balance','Maintenance','Security','Client']);
const actions=new Set(['Added','Buffed','Nerfed','Adjusted','Fixed','Restored','Disabled','Removed','Reverted','Optimised','Documentation','unknown']);
const id=()=>randomUUID();
const assert=(condition,message)=>{if(!condition)throw new Error(message);};
const copy=value=>structuredClone(value);
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const hash=text=>createHash('sha256').update(text,'utf8').digest('hex');
function nonempty(value,label,max=200){
 assert(typeof value==='string'&&value.trim().length&&value.length<=max,'Invalid '+label);
 return value.trim();
}
function versionParts(v,{historical=false}={}){
 assert(typeof v==='string'&&(historical?/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){1,4}$/:/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){4}$/).test(v),'Invalid patch version');
 const parts=v.split('.').map(Number);
 assert(parts.every(Number.isSafeInteger),'Version component out of range');
 return parts;
}
function compareVersions(a,b){
 const aa=versionParts(a,{historical:true}),bb=versionParts(b,{historical:true});
 for(let i=0;i<Math.max(aa.length,bb.length);i++){
  if((aa[i]??0)!==(bb[i]??0))return (aa[i]??0)<(bb[i]??0)?-1:1;
 }
 return 0;
}
function incrementVersion(v,component){
 const parts=versionParts(v);
 assert(Number.isInteger(component)&&component>=0&&component<5,'Invalid version component');
 assert(Number.isSafeInteger(parts[component]+1),'Version overflow');
 parts[component]++;
 for(let i=component+1;i<5;i++)parts[i]=0;
 return parts.join('.');
}
function dateOnly(v){
 assert(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v),'Invalid entry date');
 const d=new Date(v+'T00:00:00Z');
 assert(Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v,'Invalid entry date');
 return v;
}
function createDraft({version,title,entryDate,existingVersions=[],updateType='unknown'}){
 versionParts(version);
 assert(Array.isArray(existingVersions)&&!existingVersions.some(v=>compareVersions(v,version)===0),'Duplicate patch version');
 assert(updates.has(updateType),'Invalid update type');
 return {schemaVersion:1,id:id(),version,title:nonempty(title,'title'),entryDate:dateOnly(entryDate),
  status:'In Development',updateType,classifications:[],changeIds:[],changes:[],imports:[],
  publicationRevision:0,draftRevision:0,visibility:'private',canPublish:false};
}
function validateDraft(d){
 assert(d&&d.schemaVersion===1&&d.visibility==='private'&&d.canPublish===false,'Invalid private draft boundary');
 assert(typeof d.id==='string'&&d.id.length>0,'Missing release ID');
 versionParts(d.version,{historical:true});dateOnly(d.entryDate);nonempty(d.title,'title');
 assert(d.status==='In Development','Unsupported draft status');
 assert(updates.has(d.updateType),'Invalid release update type');
 assert(Array.isArray(d.classifications)&&d.classifications.every(x=>classifications.has(x))&&new Set(d.classifications).size===d.classifications.length,'Invalid classifications');
 assert(Number.isSafeInteger(d.draftRevision)&&d.draftRevision>=0,'Invalid draft revision');
 assert(Number.isSafeInteger(d.publicationRevision)&&d.publicationRevision>=0,'Invalid publication revision');
 assert(Array.isArray(d.changes)&&Array.isArray(d.changeIds)&&Array.isArray(d.imports),'Missing records');
 assert(d.changeIds.length===d.changes.length&&new Set(d.changeIds).size===d.changeIds.length,'Duplicate or missing change IDs');
 for(let i=0;i<d.changes.length;i++){
  const c=d.changes[i];
  assert(c.id===d.changeIds[i]&&c.releaseId===d.id,'Invalid change ownership/order');
  nonempty(c.title,'change title');
  assert(typeof c.description==='string'&&c.description.length<=1000000,'Invalid description');
  assert(categories.has(c.primaryCategoryId)&&updates.has(c.updateType)&&actions.has(c.changeType),'Invalid change classification');
 }
 if(own(d,'contributions'))require('./contributions.cjs').validateContributions(d.contributions);
 if(own(d,'contributionReviews'))require('./contributions.cjs').validateReviews(d.contributionReviews,d.contributions);
 if(own(d,'contributionApprovals')||own(d,'contributionIntegrations'))require('./contribution-integration.cjs').validateApprovals(d);
 if(own(d,'media'))require('./media.cjs').validateMedia(d.media,d.changeIds);
 if(own(d,'clientFiles'))require('./client-files.cjs').validateClientFiles(d.clientFiles);
 if(own(d,'packageOrigins')){
  assert(Array.isArray(d.packageOrigins)&&d.packageOrigins.length>=1&&d.packageOrigins.length<=32,'Invalid package provenance');
  const seen=new Set();
  for(const p of d.packageOrigins){
   assert(p&&Object.keys(p).length===2&&own(p,'archiveSha256')&&own(p,'sourceRevision'),'Invalid package provenance fields');
   assert(typeof p.archiveSha256==='string'&&/^[a-f0-9]{64}$/.test(p.archiveSha256)&&!seen.has(p.archiveSha256),'Invalid or duplicate package digest');
   assert(Number.isSafeInteger(p.sourceRevision)&&p.sourceRevision>=0,'Invalid package source revision');
   seen.add(p.archiveSha256);
  }
 }
 if(own(d,'historicalOrigin')){
  const o=d.historicalOrigin;
  assert(o&&o.releaseId==='historical-'+d.version&&o.version===d.version,'Historical release identity mismatch');
  assert(Array.isArray(o.dates)&&o.dates.includes(d.entryDate)&&o.selectedDraftDate===d.entryDate,'Historical date mismatch');
  assert(o.announcement==='suppressed-historical','Historical announcement must remain suppressed');
  assert(o.snapshot&&o.snapshotSha256===hash(JSON.stringify(o.snapshot)),'Historical snapshot integrity failed');
  assert(o.snapshot.raw.releaseId===o.releaseId&&o.snapshot.approved.releaseId===o.releaseId,'Historical snapshot identity mismatch');
  assert(JSON.stringify(o.dates)===JSON.stringify(o.snapshot.raw.dates),'Historical source dates changed');
  assert(Array.isArray(o.mappings)&&new Set(o.mappings.map(m=>m.changeId)).size===o.mappings.length,'Duplicate historical mappings');
  assert(new Set(o.mappings.map(m=>m.publicTarget)).size===o.mappings.length,'Duplicate historical targets');
  for(const m of o.mappings)assert(d.changeIds.includes(m.changeId)&&typeof m.publicTarget==='string'&&Array.isArray(m.sourceIds)&&m.sourceIds.length>0,'Historical mapping missing');
 }
 return true;
}
function mutate(d,expectedRevision,fn){
 validateDraft(d);
 assert(d.draftRevision===expectedRevision,'Draft revision conflict');
 assert(Number.isSafeInteger(d.draftRevision+1),'Draft revision overflow');
 const next=copy(d);fn(next);next.draftRevision++;validateDraft(next);return next;
}
function editRelease(d,expectedRevision,patch){
 const allowed=['title','updateType','classifications'];
 assert(patch&&Object.keys(patch).every(k=>allowed.includes(k)),'Immutable or unsupported release field');
 return mutate(d,expectedRevision,next=>{for(const k of allowed)if(own(patch,k))next[k]=copy(patch[k]);});
}
function addChange(d,expectedRevision,input){
 const allowed=['title','description','primaryCategoryId','updateType','changeType'];
 assert(input&&Object.keys(input).every(k=>allowed.includes(k)),'Unsupported change field');
 return mutate(d,expectedRevision,next=>{
  const c={id:id(),releaseId:next.id,title:nonempty(input.title,'change title'),description:input.description??'',
   primaryCategoryId:input.primaryCategoryId??'unknown',updateType:input.updateType??'unknown',changeType:input.changeType??'unknown'};
  next.changes.push(c);next.changeIds.push(c.id);
 });
}
function editChange(d,expectedRevision,changeId,patch){
 const allowed=['title','description','primaryCategoryId','updateType','changeType'];
 assert(patch&&Object.keys(patch).every(k=>allowed.includes(k)),'Immutable or unsupported change field');
 return mutate(d,expectedRevision,next=>{
  const c=next.changes.find(c=>c.id===changeId);assert(c,'Change not found');
  for(const k of allowed)if(own(patch,k))c[k]=copy(patch[k]);
 });
}
function stageContribution(d,expectedRevision,source){
 return mutate(d,expectedRevision,next=>{next.contributions=require('./contributions.cjs').stageContribution(next.contributions||[],source);});
}
function recordContributionReview(d,expectedRevision,input){
 return mutate(d,expectedRevision,next=>{next.contributionReviews=require('./contributions.cjs').recordReview(next.contributionReviews,next.contributions,input);});
}
function authorizeContribution(d,expectedRevision,input){
 return mutate(d,expectedRevision,next=>require('./contribution-integration.cjs').recordAuthorization(next,input));
}
function integrateContribution(d,expectedRevision,input){
 return mutate(d,expectedRevision,next=>{
  const proposed=require('./contribution-integration.cjs').planIntegration(next,input),changeIds=[];
  for(const p of proposed){
   const c={id:id(),releaseId:next.id,...p};next.changes.push(c);next.changeIds.push(c.id);changeIds.push(c.id);
  }
  next.contributionIntegrations=[...(next.contributionIntegrations||[]),{contributionId:input.contributionId,sourceSha256:input.sourceSha256,approvalIndex:input.approvalIndex,changeIds}];
 });
}
function addMedia(d,expectedRevision,input){
 return mutate(d,expectedRevision,next=>{next.media=require('./media.cjs').addMedia(next.media||[],next.changeIds,input);});
}
function addClientFile(d,expectedRevision,input){
 return mutate(d,expectedRevision,next=>{next.clientFiles=require('./client-files.cjs').addClientFile(next.clientFiles||[],input);});
}
function editClientFile(d,expectedRevision,id,patch){
 return mutate(d,expectedRevision,next=>{next.clientFiles=require('./client-files.cjs').editClientFile(next.clientFiles||[],id,patch);});
}
function moveChange(d,expectedRevision,changeId,offset){
 assert(offset===-1||offset===1,'Invalid move direction');
 return mutate(d,expectedRevision,next=>{
  const i=next.changeIds.indexOf(changeId),j=i+offset;
  assert(i>=0&&j>=0&&j<next.changeIds.length,'Change cannot move further');
  [next.changes[i],next.changes[j]]=[next.changes[j],next.changes[i]];
  next.changeIds=next.changes.map(c=>c.id);
 });
}
// Keep original text byte-for-byte in private import evidence; only exact "# " headings split.
// Template prompts are deliberately recognizable. They must be completed
// before a draft can be considered ready for a public-content preview.
const templatePrompts=new Set(require('./templates.cjs').flatMap(t=>[...t.source.matchAll(/\[[^\]\r\n]+\]/g)].map(m=>m[0])));
function unresolvedTemplatePrompts(text){
 return [...templatePrompts].filter(prompt=>String(text).includes(prompt));
}
function previewTextImport(source){
 assert(typeof source==='string'&&source.trim().length&&source.length<=2000000,'Invalid import text');
 const headings=[...source.matchAll(/^# ([^\r\n]+)(?:\r?\n|$)/gm)];
 const sections=[];
 if(!headings.length)sections.push({title:'Introduction and context',description:source});
 else {
  if(headings[0].index>0&&source.slice(0,headings[0].index).trim())sections.push({title:'Introduction and context',description:source.slice(0,headings[0].index)});
  for(let i=0;i<headings.length;i++){
   const m=headings[i];
   sections.push({title:nonempty(m[1],'import heading'),description:source.slice(m.index+m[0].length,headings[i+1]?.index??source.length)});
  }
 }
 return {format:'plain-text-markdown',source,sourceSha256:hash(source),sections};
}
function previewImport(source,format='plain-text-markdown'){
 if(format==='plain-text-markdown')return previewTextImport(source);
 const sections=require('./structured-import.cjs').parseStructured(source,format).map(row=>{
  const title=nonempty(row.title,'import heading');
  assert(row.description.length<=1000000,'Invalid description');
  const primaryCategoryId=row.primaryCategoryId||'unknown',updateType=row.updateType||'unknown',changeType=row.changeType||'unknown';
  assert(categories.has(primaryCategoryId)&&updates.has(updateType)&&actions.has(changeType),'Invalid change classification');
  return {title,description:row.description,primaryCategoryId,updateType,changeType};
 });
 return {format,source,sourceSha256:hash(source),sections};
}
function acceptTextImport(d,expectedRevision,preview){
 assert(preview&&typeof preview.source==='string','Missing import source');
 const checked=previewImport(preview.source,preview.format);
 assert(preview.sourceSha256===checked.sourceSha256,'Import source changed');
 // The reviewed preview must match the exact parser output; never trust edited headings.
 assert(JSON.stringify(preview.sections)===JSON.stringify(checked.sections),'Import preview changed');
 return mutate(d,expectedRevision,next=>{
  assert(!next.imports.some(x=>x.sourceSha256===checked.sourceSha256),'Duplicate import; review existing draft');
  const ids=[];
  for(const s of checked.sections){
   const c={id:id(),releaseId:next.id,title:s.title,description:s.description,primaryCategoryId:s.primaryCategoryId??'unknown',updateType:s.updateType??'unknown',changeType:s.changeType??'unknown'};
   next.changes.push(c);next.changeIds.push(c.id);ids.push(c.id);
  }
  next.imports.push({id:id(),source:checked.source,sourceSha256:checked.sourceSha256,format:checked.format,changeIds:ids});
 });
}
function reviewDraft(d){
 validateDraft(d);
 const errors=[];
 if(d.updateType==='unknown')errors.push('Release update type is not classified');
 if(!d.classifications.length)errors.push('Release classifications are missing');
 if(!d.changes.length)errors.push('No changes');
 if(d.contributions?.length)errors.push('Pending developer contributions require technical and owner review');
 if(d.media?.length)errors.push('Private media requires separate publication review');
 for(const c of d.clientFiles||[])errors.push(c.filename+': client file is unverified; publication review required');
 if(unresolvedTemplatePrompts(d.title).length)errors.push('Patch title contains unfinished template prompts');
 for(const c of d.changes){
  if(!c.description.trim())errors.push(c.id+': description is empty');
  if(unresolvedTemplatePrompts(c.title+'\n'+c.description).length)errors.push(c.id+': unfinished template prompts');
  if([c.primaryCategoryId,c.updateType,c.changeType].includes('unknown'))errors.push(c.id+': classification is incomplete');
 }
 return {errors,canPublish:false,readyForPreview:errors.length===0};
}
module.exports={releaseClassifications:Object.freeze([...classifications]),createDraft,validateDraft,editRelease,addChange,editChange,stageContribution,recordContributionReview,authorizeContribution,integrateContribution,addMedia,addClientFile,editClientFile,moveChange,previewTextImport,previewImport,acceptTextImport,reviewDraft,unresolvedTemplatePrompts,compareVersions,incrementVersion};

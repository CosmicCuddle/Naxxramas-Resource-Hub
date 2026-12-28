'use strict';
// Small-task contribution JSON, private only. Submitted evidence is not verified.
const {createHash}=require('node:crypto');
const taxonomy=require('../website-revamp/historical-search-taxonomy.json');
const categories=new Set(taxonomy.categories.map(x=>x[0])),updates=new Set(taxonomy.updateTypes.map(x=>x[0]));
const actions=new Set(['Added','Buffed','Nerfed','Adjusted','Fixed','Restored','Disabled','Removed','Reverted','Optimised','Documentation','unknown']);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const str=(s,max,required=true)=>typeof s==='string'&&s.length<=max&&(!required||s.trim().length>0)&&!s.includes('\0');
function list(rows,max=50,required=false){
 return Array.isArray(rows)&&rows.length<=max&&(!required||rows.length>0)&&rows.every(x=>str(x,1000))&&new Set(rows).size===rows.length;
}
function parseContribution(source){
 check(str(source,256000),'Invalid contribution source');
 const input=source.trim(),c=JSON.parse(input);
 // Accept ordinary compact or two-space formatted JSON. Exact reconstruction
 // also rejects duplicate keys, alternative numeric encodings and hidden fields.
 check(input===JSON.stringify(c)||input===JSON.stringify(c,null,2),'Use compact or two-space formatted canonical JSON');
 check(exact(c,['schemaVersion','contributionId','contributorId','taskReferences','decisionReferences','noPlayerFacingChanges','changes','technicalSummary','affectedFiles','dependencies','testing']),'Unsupported contribution fields');
 check(c.schemaVersion===1&&typeof c.contributionId==='string'&&uuid.test(c.contributionId),'Invalid contribution identity');
 check(typeof c.contributorId==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(c.contributorId),'Invalid contributor label');
 check(list(c.taskReferences,50,true)&&list(c.decisionReferences,50,true)&&list(c.affectedFiles,100),'Invalid task, decision or file references');
 check(str(c.technicalSummary,20000),'Missing technical summary');
 check(typeof c.noPlayerFacingChanges==='boolean'&&Array.isArray(c.changes)&&c.changes.length<=100&&(c.noPlayerFacingChanges?c.changes.length===0:c.changes.length>0),'Invalid player-facing change declaration');
 for(const x of c.changes){
  check(exact(x,['title','description','primaryCategoryId','updateType','changeType','before','after']),'Unsupported contribution change field');
  check(str(x.title,200)&&str(x.description,20000)&&str(x.before,10000,false)&&str(x.after,10000,false),'Invalid contribution change text');
  check(categories.has(x.primaryCategoryId)&&updates.has(x.updateType)&&actions.has(x.changeType),'Invalid contribution classification');
 }
 check(Array.isArray(c.dependencies)&&c.dependencies.length<=50,'Invalid dependencies');
 const deps=new Set();
 for(const x of c.dependencies){
  check(exact(x,['reference','status'])&&str(x.reference,1000)&&['unverified','blocked','reported-complete'].includes(x.status)&&!deps.has(x.reference),'Invalid or duplicate dependency');
  deps.add(x.reference);
 }
 check(exact(c.testing,['status','evidence'])&&['not-tested','failed','reported-passed'].includes(c.testing.status)&&list(c.testing.evidence,50,c.testing.status==='reported-passed'),'Invalid testing declaration');
 return {contribution:c,sourceSha256:createHash('sha256').update(source,'utf8').digest('hex')};
}
function validateContributions(rows){
 check(Array.isArray(rows)&&rows.length>0&&rows.length<=20,'Invalid contribution inventory');
 const ids=new Set(),digests=new Set();let total=0;
 for(const row of rows){
  check(exact(row,['contributionId','source','sourceSha256','status'])&&row.status==='pending-review','Invalid contribution record');
  const p=parseContribution(row.source);
  check(p.contribution.contributionId===row.contributionId&&p.sourceSha256===row.sourceSha256,'Contribution source integrity failed');
  check(!ids.has(row.contributionId)&&!digests.has(row.sourceSha256),'Duplicate contribution');
  ids.add(row.contributionId);digests.add(row.sourceSha256);total+=Buffer.byteLength(row.source,'utf8');
  check(total<=1024*1024,'Contribution inventory size limit');
 }
 return true;
}
function stageContribution(rows,source){
 const p=parseContribution(source),next=[...rows,{contributionId:p.contribution.contributionId,source,sourceSha256:p.sourceSha256,status:'pending-review'}];
 validateContributions(next);return next;
}
// Review records are local operator attestations, not authenticated developer
// signatures or technical clearance. Source rows remain byte-for-byte unchanged.
function reviewState(events,id){
 const last=(events||[]).filter(e=>e.contributionId===id).at(-1);
 return !last||last.outcome==='reopened'?'pending-review':last.outcome;
}
function validateReviews(events,rows){
 check(Array.isArray(events)&&events.length>0&&events.length<=100,'Invalid contribution review history');
 const previous=[];
 for(const e of events){
  check(exact(e,['contributionId','sourceSha256','outcome','note','evidenceReferences']),'Invalid review record');
  const row=rows?.find(r=>r.contributionId===e.contributionId);
  check(row&&row.sourceSha256===e.sourceSha256,'Review source mismatch');
  check(str(e.note,4000)&&list(e.evidenceReferences,20,e.outcome==='technical-reviewed'),'Review note and evidence required');
  const state=reviewState(previous,e.contributionId);
  check(state==='pending-review'?['technical-reviewed','deferred','rejected'].includes(e.outcome):e.outcome==='reopened','Invalid review transition');
  previous.push(e);
 }
 return true;
}
function recordReview(events,rows,input){
 const next=[...(events||[]),structuredClone(input)];
 validateReviews(next,rows);return next;
}
module.exports={parseContribution,validateContributions,stageContribution,reviewState,validateReviews,recordReview};

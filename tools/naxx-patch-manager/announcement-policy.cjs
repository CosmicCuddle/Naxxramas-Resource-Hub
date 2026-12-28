'use strict';
// Pure offline announcement policy. No webhook, I/O, durable lock or send authority.
const {prepareCandidate,verifyReview}=require('./publication-review.cjs');
const {compareVersions}=require('./draft-model.cjs');
const {createHash}=require('node:crypto');
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
const note=s=>typeof s==='string'&&s.trim().length>0&&s.length<=1000;
const digest=o=>createHash('sha256').update(JSON.stringify(o),'utf8').digest('hex');
const kinds=['first-publication','edit','hotfix','historical-edit','restore','redeploy'];
function announcementPolicy(kind,version,publishedVersions){
 check(kinds.includes(kind),'Unknown publication operation');
 check(Array.isArray(publishedVersions)&&publishedVersions.length>0,'Publication inventory required');
 // Validate all version strings, even for suppressed operations.
 const matches=publishedVersions.map(v=>compareVersions(v,version));
 if(kind!=='first-publication')return {eligible:false,reason:'silent-'+kind,canAnnounce:false};
 if(matches.includes(0))return {eligible:false,reason:'already-published',canAnnounce:false};
 if(matches.some(n=>n>0))return {eligible:false,reason:'not-newer',canAnnounce:false};
 return {eligible:true,reason:'first-publication-candidate',canAnnounce:false};
}
function validateLedger(ledger){
 check(Array.isArray(ledger)&&ledger.length<=20000,'Invalid announcement ledger');
 const entries=new Map(),versions=[],releases=new Set();
 for(const e of ledger){
  check(e&&typeof e==='object','Invalid announcement event');
  if(e.kind==='claimed'){
   check(exact(e,['kind','key','version','releaseId','candidateSha256','contentSha256','deploymentCommit','deploymentReference','approvalReference'])&&hex(e.key,64)&&hex(e.candidateSha256,64)&&hex(e.contentSha256,64)&&hex(e.deploymentCommit,40)&&note(e.deploymentReference)&&note(e.approvalReference),'Invalid announcement claim');
   check(typeof e.version==='string'&&/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){4}$/.test(e.version)&&compareVersions(e.version,e.version)===0,'Invalid claimed version');
   check(typeof e.releaseId==='string'&&/^draft-release-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(e.releaseId),'Invalid claimed release');
   check(e.key===digest({version:e.version,releaseId:e.releaseId}),'Invalid announcement identity');
   check(!entries.has(e.key)&&!releases.has(e.releaseId)&&!versions.some(v=>compareVersions(v,e.version)===0),'Duplicate announcement claim');
   entries.set(e.key,e);releases.add(e.releaseId);versions.push(e.version);
  }else{
   check(exact(e,['kind','key','reference'])&&['sent','uncertain','not-sent'].includes(e.kind)&&hex(e.key,64)&&note(e.reference),'Invalid announcement outcome');
   check(entries.get(e.key)?.kind==='claimed','Missing claim or terminal outcome already recorded');
   entries.set(e.key,e);
  }
 }
 return entries;
}
function claimFirstPublication({draft,baseline,approval,receipt,ledger}){
 validateLedger(ledger);
 const reviewed=verifyReview(draft,baseline,approval),candidate=prepareCandidate(draft,baseline);
 check(announcementPolicy('first-publication',draft.version,baseline.publishedVersions).eligible,'Announcement not eligible');
 check(exact(receipt,['status','baselineCommit','deploymentCommit','candidateSha256','observedContentSha256','reference'])&&receipt.status==='verified-live'&&receipt.baselineCommit===reviewed.sourceCommit&&hex(receipt.deploymentCommit,40)&&receipt.deploymentCommit!==receipt.baselineCommit&&receipt.candidateSha256===reviewed.candidateSha256&&receipt.observedContentSha256===reviewed.contentSha256&&note(receipt.reference),'Matching successful live deployment receipt required');
 // Receipt is supplied evidence, not independently checked here.
 const releaseId=candidate.publicContent.releaseId,version=candidate.publicContent.version;
 const event={kind:'claimed',key:digest({version,releaseId}),version,releaseId,candidateSha256:reviewed.candidateSha256,contentSha256:reviewed.contentSha256,deploymentCommit:receipt.deploymentCommit,deploymentReference:receipt.reference,approvalReference:approval.ownerReference};
 const next=[...structuredClone(ledger),event];validateLedger(next);
 return {ledger:next,key:event.key,canAnnounce:false};
}
function recordOutcome(ledger,key,kind,reference){
 validateLedger(ledger);
 const next=[...structuredClone(ledger),{kind,key,reference}];
 check(['sent','uncertain','not-sent'].includes(kind),'Invalid announcement outcome');
 validateLedger(next);return next;
}
// All claims, including pending/uncertain/failed ones, reserve a release forever
// in this model. No automatic retry after a timeout or interruption.
module.exports={announcementPolicy,validateLedger,claimFirstPublication,recordOutcome};

'use strict';
// Offline release review boundary. Never writes, deploys, announces or grants authority.
const {createHash}=require('node:crypto');
const {validateDraft,reviewDraft,compareVersions}=require('./draft-model.cjs');
const {render}=require('../website-revamp/native-render.cjs');
const sha=x=>createHash('sha256').update(JSON.stringify(x),'utf8').digest('hex');
const check=(ok,message)=>{if(!ok)throw Error(message);};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const commit=/^[a-f0-9]{40}$/;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
function prepareCandidate(d,baseline){
 validateDraft(d);
 check(exact(baseline,['sourceCommit','publishedVersions'])&&commit.test(baseline.sourceCommit)&&Array.isArray(baseline.publishedVersions)&&baseline.publishedVersions.length>0&&baseline.publishedVersions.length<=10000,'Verified publication baseline required');
 check(!d.historicalOrigin&&d.publicationRevision===0,'Existing or historical release needs separate edit review');
 check(uuid.test(d.id)&&d.changes.every(c=>uuid.test(c.id))&&/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){4}$/.test(d.version),'Invalid new release identity');
 check(baseline.publishedVersions.every(v=>compareVersions(d.version,v)>0),'New release must be newer than all published versions');
 const inventory=[...baseline.publishedVersions].sort((a,b)=>compareVersions(a,b));
 check(inventory.every((v,i)=>i===0||compareVersions(v,inventory[i-1])>0),'Duplicate published baseline version');
 const review=reviewDraft(d);
 check(review.errors.length===0,'Draft has unresolved publication review requirements');
 // An explicit allowlist: no imported source, private evidence, client links,
 // attachments or contributor records. Text itself still needs owner review.
 const publicContent={schemaVersion:1,releaseId:'draft-release-'+d.id,version:d.version,title:d.title,entryDate:d.entryDate,updateType:d.updateType,classifications:[...d.classifications],
  changes:d.changes.map(c=>({id:'draft-change-'+c.id,title:c.title,description:c.description,primaryCategoryId:c.primaryCategoryId,updateType:c.updateType,changeType:c.changeType}))};
 const sections=publicContent.changes.map(c=>({id:c.id,heading:c.title,text:c.description}));
 const projection={canPublish:false,releases:[{releaseId:publicContent.releaseId,version:publicContent.version,dates:[publicContent.entryDate],records:[{id:'draft-record-'+d.id,indexId:'draft-index-'+d.id,title:publicContent.title,sections,index:sections.map(c=>({label:c.heading,displayTarget:c.id})),aliases:[],reviewDestinations:[],downloads:[]}]}]};
 const html=render(projection),contentSha256=sha(publicContent);
 const binding={kind:'first-release-review',sourceCommit:baseline.sourceCommit,inventorySha256:sha(inventory),draftId:d.id,draftRevision:d.draftRevision,privateDraftSha256:sha(d),contentSha256,previewSha256:sha(html)};
 return {publicContent,html,binding,candidateSha256:sha(binding),canPublish:false};
}
function verifyReview(d,baseline,approval){
 check(exact(approval,['candidateSha256','ownerReference','confirmed'])&&approval.confirmed===true&&typeof approval.ownerReference==='string'&&approval.ownerReference.trim().length>0&&approval.ownerReference.length<=1000,'Explicit owner review reference required');
 const candidate=prepareCandidate(d,baseline);
 check(candidate.candidateSha256===approval.candidateSha256,'Candidate changed; obtain fresh review');
 // This only checks a supplied attestation, not identity or evidence.
 return {candidateSha256:candidate.candidateSha256,contentSha256:candidate.binding.contentSha256,sourceCommit:candidate.binding.sourceCommit,reviewMatched:true,canPublish:false,canAnnounce:false};
}
module.exports={prepareCandidate,verifyReview};

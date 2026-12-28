'use strict';
// Operational composition: public read verification + private journal append.
// Announcement preview only. No webhook, channel configuration or send.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {verifyLivePublication,verifyUsing,SITE}=require('./live-publication-verifier.cjs');
const {openJournal}=require('./publication-journal.cjs');
const {prepareCandidate}=require('./publication-review.cjs');
const {publicationBaseline}=require('./release-history.cjs');
const {validateLedger}=require('./announcement-policy.cjs');
const hash=x=>createHash('sha256').update(JSON.stringify(x),'utf8').digest('hex');
const {destinationPlan,validateDeliveryApproval}=require('./announcement-delivery-plan.cjs');
async function appendUsing(journal,expectedHead,input,verify){
 const snapshot=journal.read(expectedHead);
 const verified=await verify(structuredClone(input),snapshot.history);
 // CAS prevents a concurrent writer from invalidating the verified baseline.
 const saved=journal.appendPublication(expectedHead,verified.record);
 return {head:saved.head,sequence:saved.sequence,receipt:structuredClone(verified.record.receipt),canPublish:false,canAnnounce:false};
}
function appendVerifiedPublication(root,expectedHead,input){
 return appendUsing(openJournal(root),expectedHead,input,verifyLivePublication);
}
function previewFromSnapshot(snapshot){
 const record=snapshot.history.at(-1);
 assert.ok(record?.operation==='first-publication','Only latest first publication may be announced');
 const candidate=prepareCandidate(record.draft,publicationBaseline(snapshot.history.slice(0,-1)));
 const {version,releaseId}=candidate.publicContent;
 const key=hash({version,releaseId});
 assert.ok(!validateLedger(snapshot.ledger).has(key),'Announcement already reserved or completed');
 // Conservative default: only canonical version and exact public release link.
 // Do not include imported notes, metadata, source references or arbitrary mentions.
 const payload={content:'Naxxramas — Patch '+version+' is now available.\n'+SITE+'patch-notes/#'+releaseId,allowed_mentions:{parse:[]}};
 const binding={kind:'announcement-preview',journalHead:snapshot.head,manifestSha256:record.receipt.manifestSha256,deploymentCommit:record.receipt.deploymentCommit,releaseId,version,key,payloadSha256:hash(payload)};
 return {payload,binding,previewSha256:hash(binding),canAnnounce:false};
}
async function previewUsing(journal,expectedHead,verify){
 const snapshot=journal.read(expectedHead);
 const preview=previewFromSnapshot(snapshot),record=snapshot.history.at(-1);
 const input={operation:record.operation,draft:record.draft,review:record.review,assetApproval:record.assetApproval,deploymentCommit:record.receipt.deploymentCommit,reference:record.receipt.reference};
 const observed=await verify(input,snapshot.history.slice(0,-1));
 assert.deepEqual(observed.record,record,'Live verification no longer matches publication record');
 journal.read(expectedHead);
 return preview;
}
function previewAnnouncement(root,expectedHead){
 return previewUsing(openJournal(root),expectedHead,verifyLivePublication);
}
// Offline seams used solely by synthetic tests. Production entrypoints fix
// transport and open the actual journal; no caller-supplied receipt accepted.
function appendSynthetic(journal,head,input,fetcher){
 return appendUsing(journal,head,input,(i,h)=>verifyUsing(i,h,fetcher));
}
function previewSynthetic(journal,head,fetcher){
 return previewUsing(journal,head,(i,h)=>verifyUsing(i,h,fetcher));
}
async function planUsing(journal,head,destination,verify){
 const preview=await previewUsing(journal,head,verify);
 return destinationPlan(preview,destination);
}
function planAnnouncement(root,head,destination){
 return planUsing(openJournal(root),head,destination,verifyLivePublication);
}
function planSynthetic(journal,head,destination,fetcher){
 return planUsing(journal,head,destination,(i,h)=>verifyUsing(i,h,fetcher));
}
// Explicit reservation only. This never invokes a Discord transport.
async function reserveUsing(journal,head,destination,approval,verify){
 const plan=await planUsing(journal,head,destination,verify);
 validateDeliveryApproval(plan,approval);
 const saved=journal.reservePlannedAnnouncement(head,plan,approval);
 return {head:saved.head,sequence:saved.sequence,key:plan.binding.key,planSha256:plan.planSha256,canAnnounce:false};
}
// Deliberately keep reservation in synthetic tests until transport and destination
// are approved, operational storage is accepted and real delivery is implemented.
function reserveSynthetic(journal,head,destination,approval,fetcher){
 return reserveUsing(journal,head,destination,approval,(i,h)=>verifyUsing(i,h,fetcher));
}
module.exports={appendVerifiedPublication,previewAnnouncement,appendSynthetic,previewSynthetic,planAnnouncement,planSynthetic,reserveSynthetic};

'use strict';
// Bind the proposed message to a reviewed non-secret destination identity.
// This is not a transport or evidence of destination ownership.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {SITE}=require('./live-publication-verifier.cjs');
const hash=x=>createHash('sha256').update(JSON.stringify(x),'utf8').digest('hex');
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const id=s=>typeof s==='string'&&/^[1-9]\d{16,19}$/.test(s);
const hex=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const note=s=>typeof s==='string'&&s.trim().length>0&&s.length<=1000;
function destinationPlan(preview,destination){
 assert.ok(exact(destination,['guildId','channelId'])&&id(destination.guildId)&&id(destination.channelId)&&destination.guildId!==destination.channelId,'Explicit Discord guild/channel identity required');
 assert.ok(exact(preview,['payload','binding','previewSha256','canAnnounce'])&&preview.canAnnounce===false&&hex(preview.previewSha256),'Invalid announcement preview');
 const b=preview.binding;
 assert.ok(exact(b,['kind','journalHead','manifestSha256','deploymentCommit','releaseId','version','key','payloadSha256'])&&b.kind==='announcement-preview'&&hex(b.journalHead)&&hex(b.manifestSha256)&&hex(b.key)&&typeof b.deploymentCommit==='string'&&/^[a-f0-9]{40}$/.test(b.deploymentCommit)&&typeof b.version==='string'&&/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){4}$/.test(b.version)&&typeof b.releaseId==='string'&&/^draft-release-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(b.releaseId),'Invalid preview binding');
 assert.equal(b.key,hash({version:b.version,releaseId:b.releaseId}));
 assert.equal(preview.previewSha256,hash(b));
 assert.deepEqual(preview.payload,{content:'Naxxramas — Patch '+b.version+' is now available.\n'+SITE+'patch-notes/#'+b.releaseId,allowed_mentions:{parse:[]}});
 assert.equal(b.payloadSha256,hash(preview.payload));
 const binding={kind:'announcement-delivery-plan',journalHead:b.journalHead,manifestSha256:b.manifestSha256,deploymentCommit:b.deploymentCommit,key:b.key,previewSha256:preview.previewSha256,destination:structuredClone(destination),payloadSha256:b.payloadSha256};
 return {preview:structuredClone(preview),binding,planSha256:hash(binding),canAnnounce:false};
}
function validateDeliveryApproval(plan,approval){
 assert.deepEqual(plan,destinationPlan(plan.preview,plan.binding.destination),'Delivery plan changed');
 assert.ok(exact(approval,['planSha256','ownerReference','confirmed'])&&approval.confirmed===true&&note(approval.ownerReference)&&approval.planSha256===plan.planSha256,'Exact destination and message approval required');
}
module.exports={destinationPlan,validateDeliveryApproval};

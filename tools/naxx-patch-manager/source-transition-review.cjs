'use strict';
// Review-only source transition contract. Not an authorization, live verifier,
// journal event writer or supported v2 engine. A trusted future adapter must
// derive projections and file digests from the exact committed/public bytes.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const hex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v);
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(n=>Object.hasOwn(o,n));
const sha=t=>createHash('sha256').update(t,'utf8').digest('hex');
function canonical(v,depth=0){
 assert.ok(depth<=64,'Projection nesting limit');
 if(v===null||typeof v==='string'||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v)))return JSON.stringify(v);
 if(Array.isArray(v)){
  assert.equal(Object.keys(v).length,v.length,'Invalid projection array');
  return '['+Array.from(v,x=>canonical(x,depth+1)).join(',')+']';
 }
 assert.ok(v&&Object.getPrototypeOf(v)===Object.prototype,'Expected JSON projection value');
 return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k],depth+1)).join(',')+'}';
}
function projectionDigest(projection){
 assert.ok(projection&&Array.isArray(projection.releases)&&projection.releases.length>0,'Missing archive projection');
 return sha(canonical(projection));
}
function checkChanges(changes){
 assert.ok(Array.isArray(changes)&&changes.length>0&&changes.length<=1000,'Invalid transition file list');
 const seen=new Set();
 return changes.map(f=>{
  assert.ok(exact(f,['path','beforeSha256','afterSha256']),'Invalid transition file');
  // Bounded first slice: patch-notes public HTML/CSS/JS/JSON only.
  // Wider shell, media, deletions and external assets need separate review.
  assert.ok(typeof f.path==='string'&&f.path.length<=240&&/^patch-notes\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(html|css|js|json)$/.test(f.path)&&!f.path.split('/').some(s=>s.includes('..')),'Path outside bounded transition scope');
  assert.ok(!seen.has(f.path)&&!seen.has(f.path.toLowerCase()),'Duplicate transition path');
  seen.add(f.path.toLowerCase());
  assert.ok((f.beforeSha256===null||hex(f.beforeSha256,64))&&hex(f.afterSha256,64)&&f.beforeSha256!==f.afterSha256,'Invalid transition digests or unsupported removal');
  return {path:f.path,beforeSha256:f.beforeSha256,afterSha256:f.afterSha256};
 }).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
}
function prepareSourceTransition(prior,before,after,changes,targetEngine){
 assert.ok(exact(prior,['journalHead','sourceCommit','archiveSha256'])&&hex(prior.journalHead,64)&&hex(prior.sourceCommit,40)&&hex(prior.archiveSha256,64),'Invalid trusted transition baseline');
 assert.ok(exact(targetEngine,['version','commit'])&&targetEngine.version===2&&hex(targetEngine.commit,40),'Expected explicit proposed v2 engine revision');
 const archiveSha256=projectionDigest(before);
 assert.equal(archiveSha256,prior.archiveSha256,'Prior archive digest mismatch');
 assert.equal(projectionDigest(after),archiveSha256,'Transition alters archived content or identities');
 const manifest={format:1,operation:'source-transition',announcement:'suppressed-infrastructure',journalHead:prior.journalHead,sourceCommit:prior.sourceCommit,archiveSha256,targetEngine:{version:2,commit:targetEngine.commit},files:checkChanges(changes)};
 return {manifest,manifestSha256:sha(canonical(manifest)),canPublish:false,canAnnounce:false};
}
function checkTransitionApproval(review,approval){
 assert.ok(exact(approval,['manifestSha256','ownerReference','confirmed'])&&approval.confirmed===true&&typeof approval.ownerReference==='string'&&approval.ownerReference.trim().length>0&&approval.ownerReference.length<=1000&&approval.manifestSha256===review.manifestSha256,'Exact transition approval required');
 assert.equal(sha(canonical(review.manifest)),review.manifestSha256,'Transition manifest changed');
}
// Structural check only. The future live verifier must obtain this evidence
// directly from the repository/site and verify the full dependency graph.
function checkTransitionAttestation(review,approval,evidence){
 checkTransitionApproval(review,approval);
 const m=review.manifest;
 assert.ok(exact(evidence,['deploymentCommit','parents','changedFiles','observedFiles','archiveSha256'])&&hex(evidence.deploymentCommit,40)&&evidence.deploymentCommit!==m.sourceCommit,'Invalid transition evidence');
 assert.deepEqual(evidence.parents,[m.sourceCommit],'Transition must be a direct successor');
 assert.deepEqual(checkChanges(evidence.changedFiles),m.files,'Unexpected source changes');
 assert.deepEqual(evidence.observedFiles,m.files.map(f=>({path:f.path,sha256:f.afterSha256})),'Live asset digests differ');
 assert.equal(evidence.archiveSha256,m.archiveSha256,'Live archive projection differs');
 return {structuralMatch:true,canPublish:false,canAnnounce:false,canAppend:false};
}
// Operational review entry point: the prior projection and head come from
// the original journal verifier, not a supplied baseline or receipt.
// The proposed after-projection and file list are still candidate inputs;
// a separate independently derived live verification is mandatory.
function prepareTransitionFromLegacyJournal({journalRoot,expectedHead,legacyRoot,afterProjection,changes,targetEngine}){
 const {replayLegacyJournal}=require('./replay-engine-registry.cjs');
 const state=replayLegacyJournal(journalRoot,expectedHead,legacyRoot);
 const review=prepareSourceTransition({journalHead:state.journalHead,sourceCommit:state.baseline.sourceCommit,archiveSha256:projectionDigest(state.projection)},state.projection,afterProjection,changes,targetEngine);
 for(const asset of state.assets){
  const change=review.manifest.files.find(f=>f.path===asset.path);
  if(change)assert.equal(change.beforeSha256,asset.sha256,'Candidate prior asset differs from verified replay');
 }
 return review;
}
module.exports={projectionDigest,prepareSourceTransition,prepareTransitionFromLegacyJournal,checkTransitionApproval,checkTransitionAttestation};

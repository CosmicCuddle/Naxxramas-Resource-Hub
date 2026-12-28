'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const m=require('./draft-model.cjs'),{prepareCandidate}=require('./publication-review.cjs'),{announcementPolicy,validateLedger,claimFirstPublication,recordOutcome}=require('./announcement-policy.cjs');
function fixture(){
 let draft=m.createDraft({version:'1.0.7.0.0',title:'Synthetic announcement',entryDate:'2026-12-28'});
 draft=m.editRelease(draft,0,{updateType:'server',classifications:['Gameplay']});
 draft=m.addChange(draft,1,{title:'Fixture',description:'Synthetic player text',primaryCategoryId:'general',updateType:'server',changeType:'Fixed'});
 const baseline={sourceCommit:'a'.repeat(40),publishedVersions:['1.0.6.8.4','1.0.6.7']};
 const candidate=prepareCandidate(draft,baseline);
 return {draft,baseline,approval:{candidateSha256:candidate.candidateSha256,ownerReference:'Synthetic owner reference',confirmed:true},receipt:{status:'verified-live',baselineCommit:baseline.sourceCommit,deploymentCommit:'b'.repeat(40),candidateSha256:candidate.candidateSha256,observedContentSha256:candidate.binding.contentSha256,reference:'Synthetic deployment evidence'},ledger:[]};
}
test('ordinary edits, hotfixes, historical changes, rollback and redeploy stay silent',()=>{
 for(const kind of ['edit','hotfix','historical-edit','restore','redeploy'])assert.deepEqual(announcementPolicy(kind,'1.0.7.0.0',['1.0.6.7']),{eligible:false,reason:'silent-'+kind,canAnnounce:false});
 assert.equal(announcementPolicy('first-publication','1.0.6.7.0',['1.0.6.7']).reason,'already-published');
 assert.equal(announcementPolicy('first-publication','1.0.5.0.0',['1.0.6.7']).reason,'not-newer');
 assert.equal(announcementPolicy('first-publication','1.0.7.0.0',['1.0.6.7']).eligible,true);
 assert.throws(()=>announcementPolicy('unknown','1.0.7.0.0',['1.0.6.7']),/Unknown/);
});
test('claim requires exact review and matching successful live deployment evidence',()=>{
 const input=fixture(),prior=structuredClone(input),result=claimFirstPublication(input);
 assert.deepEqual(input,prior);assert.equal(result.ledger.length,1);assert.equal(result.canAnnounce,false);
 assert.equal(validateLedger(result.ledger).get(result.key).kind,'claimed');
 for(const patch of [{status:'failed'},{status:'pending'},{baselineCommit:'c'.repeat(40)},{deploymentCommit:input.baseline.sourceCommit},{observedContentSha256:'0'.repeat(64)},{candidateSha256:'0'.repeat(64)},{reference:''}]){
  assert.throws(()=>claimFirstPublication({...input,receipt:{...input.receipt,...patch}}),/receipt/);
 }
 assert.throws(()=>claimFirstPublication({...input,approval:{...input.approval,confirmed:false}}),/Explicit/);
});
test('duplicate version and release claims are refused even after rollback or new draft identity',()=>{
 const input=fixture(),result=claimFirstPublication(input);
 assert.throws(()=>claimFirstPublication({...input,ledger:result.ledger}),/Duplicate/);
 assert.throws(()=>claimFirstPublication({...fixture(),ledger:result.ledger}),/Duplicate/);
 const tampered=structuredClone(result.ledger);tampered[0].key='0'.repeat(64);
 assert.throws(()=>validateLedger(tampered),/identity/);
});
test('sent, uncertain and not-sent outcomes are terminal and never automatically retried',()=>{
 const input=fixture(),result=claimFirstPublication(input);
 for(const kind of ['sent','uncertain','not-sent']){
  const next=recordOutcome(result.ledger,result.key,kind,'Synthetic outcome');
  assert.equal(next.length,2);assert.equal(result.ledger.length,1);
  assert.equal(validateLedger(next).get(result.key).kind,kind);
  assert.throws(()=>recordOutcome(next,result.key,'sent','Second outcome'),/terminal/);
  assert.throws(()=>claimFirstPublication({...input,ledger:next}),/Duplicate/);
 }
 assert.throws(()=>recordOutcome([],result.key,'sent','No claim'),/Missing claim/);
 assert.throws(()=>recordOutcome(result.ledger,result.key,'retry','Retry'),/Invalid/);
});

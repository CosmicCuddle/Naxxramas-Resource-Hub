'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),m=require('./draft-model.cjs');
const {parseContribution}=require('./contributions.cjs'),{contribution}=require('./contribution-fixture.cjs');
const {exportSavedRevision,inspectSavedRevision}=require('./private-export.cjs');
const draft=()=>m.createDraft({version:'99.0.0.0.1',title:'Synthetic release',entryDate:'2026-12-27'});
test('contribution source remains private, pending and separate from player-facing changes',()=>{
 const a=draft(),source=JSON.stringify(contribution(),null,2)+'\n',p=parseContribution(source);
 const b=m.stageContribution(a,0,source);
 assert.equal(a.contributions,undefined);assert.deepEqual(b.changes,a.changes);assert.deepEqual(b.changeIds,a.changeIds);
 assert.equal(b.contributions[0].status,'pending-review');assert.equal(b.contributions[0].source,source);
 assert.equal(b.contributions[0].sourceSha256,p.sourceSha256);assert.equal(b.draftRevision,1);
 assert.ok(m.reviewDraft(b).errors.includes('Pending developer contributions require technical and owner review'));
 assert.equal(m.reviewDraft(b).canPublish,false);
 assert.deepEqual(inspectSavedRevision(exportSavedRevision(b).zip).draft,b);
 assert.deepEqual(inspectSavedRevision(exportSavedRevision(a).zip).draft,a);
 assert.throws(()=>m.stageContribution(b,1,source),/Duplicate/);
 assert.throws(()=>m.stageContribution(b,0,source),/conflict/);
 const changed=contribution();changed.technicalSummary='Another claim';
 assert.throws(()=>m.stageContribution(b,1,JSON.stringify(changed)),/Duplicate/);
});
test('submission schema rejects approval claims, invented version fields, duplicate keys and missing evidence',()=>{
 const c=contribution();
 for(const bad of [{...c,version:'1.0.7.0.0'},{...c,approved:true},{...c,decisionReferences:[]},{...c,testing:{status:'reported-passed',evidence:[]}},{...c,noPlayerFacingChanges:true},{...c,changes:[{...c.changes[0],primaryCategoryId:'invented'}]}])assert.throws(()=>parseContribution(JSON.stringify(bad)));
 assert.throws(()=>parseContribution(JSON.stringify(c).replace('"schemaVersion":1','"schemaVersion":1,"schemaVersion":1')),/canonical/);
 const noPlayer={...c,noPlayerFacingChanges:true,changes:[]};
 assert.equal(parseContribution(JSON.stringify(noPlayer)).contribution.noPlayerFacingChanges,true);
 const d=m.stageContribution(draft(),0,JSON.stringify(c));d.contributions[0].sourceSha256='a'.repeat(64);
 assert.throws(()=>exportSavedRevision(d),/integrity/);
});

test('technical review records findings separately, requires evidence, and supports defer reject reopen',()=>{
 const d=m.stageContribution(draft(),0,JSON.stringify(contribution())),row=d.contributions[0],base={contributionId:row.contributionId,sourceSha256:row.sourceSha256,note:'Synthetic review findings',evidenceReferences:['Synthetic test reference']};
 const apply=(d,outcome)=>m.recordContributionReview(d,d.draftRevision,{...base,outcome});
 assert.throws(()=>m.recordContributionReview(d,1,{...base,outcome:'technical-reviewed',evidenceReferences:[]}),/evidence/);
 assert.throws(()=>m.recordContributionReview(d,1,{...base,outcome:'technical-reviewed',sourceSha256:'a'.repeat(64)}),/source mismatch/);
 assert.throws(()=>apply(d,'approved'),/transition/);
 const a=apply(d,'technical-reviewed');
 assert.throws(()=>apply(a,'deferred'),/transition/);
 const b=apply(apply(a,'reopened'),'deferred'),c=apply(apply(b,'reopened'),'rejected');
 assert.deepEqual(c.contributions,d.contributions);assert.deepEqual(c.changes,d.changes);
 assert.equal(c.contributionReviews.length,5);
 assert.equal(require('./contributions.cjs').reviewState(c.contributionReviews,row.contributionId),'rejected');
 assert.equal(m.reviewDraft(c).canPublish,false);
 assert.deepEqual(inspectSavedRevision(exportSavedRevision(c).zip).draft,c);
 assert.throws(()=>m.recordContributionReview(c,1,{...base,outcome:'reopened'}),/conflict/);
});

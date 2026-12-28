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

function authorizationFixture({blocked=false,noPlayer=false}={}){
 const c=contribution();
 if(!blocked)c.dependencies=c.dependencies.map(x=>({...x,status:'reported-complete'}));
 if(noPlayer){c.noPlayerFacingChanges=true;c.changes=[];}
 let d=m.stageContribution(draft(),0,JSON.stringify(c));
 const row=d.contributions[0],identity={contributionId:row.contributionId,sourceSha256:row.sourceSha256};
 const decision={...identity,outcome:'technical-reviewed',note:'Synthetic findings',evidenceReferences:['Synthetic review reference']};
 d=m.recordContributionReview(d,1,decision);
 const authorization={...identity,ownerReference:'Synthetic owner decision reference',verificationNote:'Synthetic independent findings',evidenceReferences:['Synthetic verification reference'],confirmed:true};
 return {d,c,identity,decision,authorization};
}
test('owner authorization and private integration are separate exact-revision actions with retained mappings',()=>{
 const {d,c,identity,authorization}=authorizationFixture();
 assert.throws(()=>m.integrateContribution(d,2,{...identity,approvalIndex:0,confirmed:true}),/authorization/);
 assert.throws(()=>m.authorizeContribution(d,2,{...authorization,confirmed:false}),/Explicit/);
 const a=m.authorizeContribution(d,2,authorization);
 assert.equal(a.draftRevision,3);assert.deepEqual(a.changes,d.changes);assert.equal(a.contributionApprovals[0].transferCount,0);
 assert.throws(()=>m.authorizeContribution(a,3,authorization),/Duplicate/);
 assert.throws(()=>m.integrateContribution(a,3,{...identity,approvalIndex:0,confirmed:false}),/confirmation/);
 const i=m.integrateContribution(a,3,{...identity,approvalIndex:0,confirmed:true});
 assert.equal(i.draftRevision,4);assert.deepEqual(i.contributions,d.contributions);
 const {id,releaseId,...fields}=i.changes[0],{before,after,...expected}=c.changes[0];
 assert.equal(releaseId,i.id);assert.deepEqual(fields,expected);
 assert.deepEqual(i.contributionIntegrations[0].changeIds,[id]);
 assert.equal(i.canPublish,false);assert.equal(m.reviewDraft(i).canPublish,false);
 assert.throws(()=>m.integrateContribution(i,4,{...identity,approvalIndex:0,confirmed:true}),/Duplicate/);
 assert.throws(()=>m.recordContributionReview(i,4,{...identity,outcome:'reopened',note:'Cannot silently reopen integrated record',evidenceReferences:[]}),/Integrated contribution/);
 assert.deepEqual(inspectSavedRevision(exportSavedRevision(i).zip).draft,i);
 const edited=m.editChange(i,4,id,{description:'Synthetic editorial revision'});
 assert.deepEqual(edited.contributionIntegrations,i.contributionIntegrations);
});
test('blocked dependencies and stale technical decisions refuse authorization or integration',()=>{
 const {d,authorization}=authorizationFixture({blocked:true});
 assert.throws(()=>m.authorizeContribution(d,2,authorization),/Unresolved/);
 const ready=authorizationFixture(),a=m.authorizeContribution(ready.d,2,ready.authorization);
 const reopened=m.recordContributionReview(a,3,{...ready.decision,outcome:'reopened'});
 assert.throws(()=>m.integrateContribution(reopened,4,{...ready.identity,approvalIndex:0,confirmed:true}),/Fresh local/);
 const reviewed=m.recordContributionReview(reopened,4,ready.decision);
 assert.throws(()=>m.integrateContribution(reviewed,5,{...ready.identity,approvalIndex:0,confirmed:true}),/Fresh local/);
});
test('a no-player-facing contribution integrates evidence without inventing a change',()=>{
 const {d,identity,authorization}=authorizationFixture({noPlayer:true});
 const a=m.authorizeContribution(d,2,authorization),i=m.integrateContribution(a,3,{...identity,approvalIndex:0,confirmed:true});
 assert.deepEqual(i.changes,[]);assert.deepEqual(i.contributionIntegrations[0].changeIds,[]);
 assert.deepEqual(i.contributions,d.contributions);assert.equal(i.canPublish,false);
});

test('standalone contribution ZIP round-trips exact source, separates public and technical notes, refuses alterations',()=>{
 const {exportContributionPackage,inspectContributionPackage}=require('./contribution-package.cjs');
 const {readZip}=require('./private-package.cjs'),{zipStored}=require('./zip-writer.cjs');
 const names=['contribution.json','changes.json','PLAYER-PATCH-NOTES.md','TECHNICAL-SUMMARY.md','dependencies.json','testing-evidence.json','decision-references.json','manifest.json'];
 const source=JSON.stringify(contribution(),null,2)+'\n',bytes=exportContributionPackage(source),p=inspectContributionPackage(bytes);
 assert.deepEqual(bytes,exportContributionPackage(source));assert.equal(p.source,source);assert.equal(p.canPublish,false);
 assert.equal(p.sourceSha256,parseContribution(source).sourceSha256);
 const files=readZip(bytes,names,()=>false,0);
 assert.ok(files.get('PLAYER-PATCH-NOTES.md').toString().includes('# Synthetic proposal'));
 assert.ok(!files.get('PLAYER-PATCH-NOTES.md').toString().includes('Synthetic technical notes'));
 assert.equal(files.get('TECHNICAL-SUMMARY.md').toString(),'Synthetic technical notes\n');
 files.set('PLAYER-PATCH-NOTES.md',Buffer.from('Different public notes'));
 assert.throws(()=>inspectContributionPackage(zipStored(files,names)),/companion or manifest mismatch/);
 files.set('media/test.png',Buffer.from('fixture'));
 assert.throws(()=>inspectContributionPackage(zipStored(files,names)),/directory/);
 assert.throws(()=>inspectContributionPackage(exportSavedRevision(draft()).zip),/path/);
 const bad=Buffer.from(bytes);bad[60]^=1;assert.throws(()=>inspectContributionPackage(bad));
});
test('standalone packer preserves source and refuses existing output',t=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
 const parent=fs.mkdtempSync(path.join(os.tmpdir(),'naxx-contribution-pack-'));
 t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
 const src=path.join(parent,'source.json'),dest=path.join(parent,'review.zip'),source=JSON.stringify(contribution(),null,2)+'\n';
 fs.writeFileSync(src,source);
 const run=()=>spawnSync(process.execPath,[path.join(__dirname,'pack-contribution.cjs'),src,dest],{encoding:'utf8'});
 assert.equal(run().status,0);
 const before=fs.readFileSync(dest);
 assert.equal(require('./contribution-package.cjs').inspectContributionPackage(before).source,source);
 assert.equal(run().status,1);assert.deepEqual(fs.readFileSync(dest),before);assert.equal(fs.readFileSync(src,'utf8'),source);
});

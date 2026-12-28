'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const m=require('./draft-model.cjs'),h=require('./historical-adapter.cjs'),{openWorkspace}=require('./workspace.cjs');
const {exportSavedRevision,inspectSavedRevision}=require('./private-export.cjs'),{preparePackage,acceptPackage}=require('./private-import.cjs');
const archive=h.loadArchive();
function fixture(t){
 const parent=fs.mkdtempSync(path.join(os.tmpdir(),'naxx-transfer-'));
 t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
 return openWorkspace(path.join(fs.realpathSync(parent),'private'),{reservedVersions:h.listHistorical(archive).map(v=>v.version)});
}
test('historical transfer preserves source identity, immutable provenance and canonical export',t=>{
 const store=fixture(t);
 const d=h.openHistoricalDraft(archive,'historical-1.0.6.8.4');
 const edited=m.editChange(d,0,d.changeIds[0],{title:'Synthetic renamed heading'});
 const exported=exportSavedRevision(edited),p=preparePackage(exported.zip,archive,store);
 assert.equal(store.list().length,0);
 const next=acceptPackage(p,store);
 assert.deepEqual(next.historicalOrigin,d.historicalOrigin);
 assert.deepEqual(next.changes,edited.changes);assert.equal(next.id,d.id);
 assert.equal(next.draftRevision,0);
 assert.deepEqual(next.packageOrigins,[{archiveSha256:exported.sha256,sourceRevision:1}]);
 assert.deepEqual(inspectSavedRevision(exportSavedRevision(next).zip).draft,next);
 assert.throws(()=>preparePackage(exported.zip,archive,store),/Duplicate/);
 const saved=m.editRelease(next,0,{title:'Synthetic metadata'});
 assert.throws(()=>store.save(next.id,0,{...saved,packageOrigins:undefined}),/provenance/);
 store.save(next.id,0,saved);assert.deepEqual(store.restore(next.id,1,0).packageOrigins,next.packageOrigins);
});
test('historical snapshot and identity must match audited archive; reserved version refused',t=>{
 const store=fixture(t),d=h.openHistoricalDraft(archive,'historical-1.0.6.8.4');
 const fake=structuredClone(d);
 fake.id='00000000-0000-4000-8000-000000000000';for(const c of fake.changes)c.releaseId=fake.id;
 assert.throws(()=>preparePackage(exportSavedRevision(fake).zip,archive,store),/identity mismatch/);
 const altered=structuredClone(d);altered.historicalOrigin.snapshot.baseline='invented';
 altered.historicalOrigin.snapshotSha256=require('node:crypto').createHash('sha256').update(JSON.stringify(altered.historicalOrigin.snapshot)).digest('hex');
 assert.throws(()=>preparePackage(exportSavedRevision(altered).zip,archive,store),/mapping mismatch/);
 const reserved=m.createDraft({version:'1.0.6.7.0',title:'Synthetic collision',entryDate:'2026-12-26'});
 assert.throws(()=>preparePackage(exportSavedRevision(reserved).zip,archive,store),/Duplicate/);
 assert.equal(store.list().length,0);
});

test('client metadata survives canonical ZIP transfer and retains unverified status',t=>{
 const store=fixture(t);
 const d=m.createDraft({version:'99.0.0.0.1',title:'Synthetic client transfer',entryDate:'2026-12-26'});
 const next=m.addClientFile(d,0,{filename:'patch-V.mpq',packageVersion:'fixture',sizeBytes:42,sha256:'a'.repeat(64),compatibility:'fixture',requirement:'optional',downloadUrl:'https://example.invalid/file',instructions:'fixture'});
 const zip=exportSavedRevision(next),p=preparePackage(zip.zip,archive,store);
 assert.equal(store.list().length,0);
 assert.deepEqual(p.draft.clientFiles,next.clientFiles);
 const saved=acceptPackage(p,store);
 assert.equal(saved.clientFiles[0].verification,'unverified');
 assert.deepEqual(inspectSavedRevision(exportSavedRevision(saved).zip).draft,saved);
 assert.ok(m.reviewDraft(saved).errors.some(x=>x.includes('client file is unverified')));
});

test('canonical package transfers private PNG media and unchanged change identity',t=>{
 const store=fixture(t);
 let d=m.createDraft({version:'99.0.0.0.1',title:'Synthetic image transfer',entryDate:'2026-12-26'});
 d=m.addChange(d,0,{title:'Fixture'});
 d=m.addMedia(d,1,{changeId:d.changeIds[0],filename:'fixture.png',caption:'Test',altText:'Synthetic image',data:require('./media-fixture.cjs').png().toString('base64')});
 const e=exportSavedRevision(d),p=preparePackage(e.zip,archive,store);
 assert.equal(store.list().length,0);
 const saved=acceptPackage(p,store);
 assert.deepEqual(saved.media,d.media);
 assert.deepEqual(inspectSavedRevision(exportSavedRevision(saved).zip).draft,saved);
});

test('canonical package transfer retains pending contributor source and does not integrate proposals',t=>{
 const store=fixture(t);
 const d=m.stageContribution(m.createDraft({version:'99.0.0.0.1',title:'Synthetic transfer',entryDate:'2026-12-27'}),0,JSON.stringify(require('./contribution-fixture.cjs').contribution(),null,2));
 const e=exportSavedRevision(d),p=preparePackage(e.zip,archive,store);
 assert.equal(store.list().length,0);
 const saved=acceptPackage(p,store);assert.deepEqual(saved.contributions,d.contributions);assert.deepEqual(saved.changes,[]);
 assert.deepEqual(inspectSavedRevision(exportSavedRevision(saved).zip).draft,saved);
 assert.ok(m.reviewDraft(saved).errors.includes('Pending developer contributions require technical and owner review'));
});

test('transferred authorization history never authorizes integration in receiving workspace',t=>{
 const store=fixture(t),c=require('./contribution-fixture.cjs').contribution();
 c.dependencies=[];let d=m.stageContribution(m.createDraft({version:'99.0.0.0.1',title:'Synthetic authorization transfer',entryDate:'2026-12-28'}),0,JSON.stringify(c));
 const row=d.contributions[0],identity={contributionId:row.contributionId,sourceSha256:row.sourceSha256};
 d=m.recordContributionReview(d,1,{...identity,outcome:'technical-reviewed',note:'Synthetic findings',evidenceReferences:['Synthetic evidence']});
 const authorization={...identity,ownerReference:'Synthetic original decision',verificationNote:'Synthetic original verification',evidenceReferences:['Synthetic evidence'],confirmed:true};
 d=m.authorizeContribution(d,2,authorization);
 const p=preparePackage(exportSavedRevision(d).zip,archive,store),saved=acceptPackage(p,store);
 assert.deepEqual(saved.contributionApprovals,d.contributionApprovals);assert.equal(saved.draftRevision,0);
 assert.throws(()=>m.integrateContribution(saved,0,{...identity,approvalIndex:0,confirmed:true}),/Fresh local/);
 const fresh=m.authorizeContribution(saved,0,{...authorization,ownerReference:'Synthetic new local decision'});
 assert.equal(fresh.contributionApprovals[1].transferCount,1);
 const integrated=m.integrateContribution(fresh,1,{...identity,approvalIndex:1,confirmed:true});
 assert.equal(integrated.changes.length,1);assert.equal(integrated.canPublish,false);
 assert.deepEqual(inspectSavedRevision(exportSavedRevision(integrated).zip).draft,integrated);
});

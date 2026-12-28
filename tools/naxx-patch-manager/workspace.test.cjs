'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {openWorkspace}=require('./workspace.cjs'),m=require('./draft-model.cjs');
function fixture(t){
 const parent=fs.mkdtempSync(path.join(os.tmpdir(),'naxx-draft-test-'));
 t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
 const root=path.join(fs.realpathSync(parent),'private');
 return {parent,root,store:openWorkspace(root)};
}
const draft=(version='1.0.7.0.0')=>m.createDraft({version,title:'Synthetic fixture',entryDate:'2026-12-26'});
test('save, reopen and preserve immutable snapshots',t=>{
 const {root,store}=fixture(t),a=store.create(draft()),b=store.save(a.id,0,m.addChange(a,0,{title:'One',description:'Fixture'}));
 const reopened=openWorkspace(root);
 assert.deepEqual(reopened.load(a.id),b);
 assert.deepEqual(reopened.readRevision(a.id,0),a);
 assert.deepEqual(reopened.history(a.id),[{revision:0,valid:true},{revision:1,valid:true}]);
 assert.equal(reopened.list()[0].draftRevision,1);
});
test('stale writers and duplicate versions rejected without replacing data',t=>{
 const {root,store}=fixture(t),a=store.create(draft()),second=openWorkspace(root);
 const b=store.save(a.id,0,m.editRelease(a,0,{title:'First writer'}));
 assert.throws(()=>second.save(a.id,0,m.editRelease(a,0,{title:'Second writer'})),/conflict/);
 assert.throws(()=>store.create(draft()),/Duplicate/);
 assert.deepEqual(store.load(a.id),b);
 assert.throws(()=>store.save(a.id,1,{...b,draftRevision:2,entryDate:'2026-12-27'}),/Immutable/);
});
test('multiple drafts and explicit restore append history',t=>{
 const {store}=fixture(t),a=store.create(draft()),other=store.create(draft('1.0.7.0.1'));
 const b=store.save(a.id,0,m.editRelease(a,0,{title:'New title'}));
 const c=store.restore(a.id,1,0);
 assert.equal(c.title,a.title);assert.equal(c.draftRevision,2);
 assert.deepEqual(store.readRevision(a.id,1),b);
 assert.deepEqual(store.load(other.id),other);
 assert.equal(store.list().length,2);
});
test('unfinished temporary file ignored; interrupted lock blocks writers',t=>{
 const {root,store}=fixture(t),a=store.create(draft());
 fs.writeFileSync(path.join(root,'.pending-interrupted'),'partial',{mode:0o600});
 assert.deepEqual(store.load(a.id),a);
 fs.mkdirSync(path.join(root,'.write-lock'));
 assert.throws(()=>store.save(a.id,0,m.editRelease(a,0,{title:'No'})),/locked/);
 assert.deepEqual(store.load(a.id),a);
});
test('corruption detected, older snapshot recoverable without silent rollback',t=>{
 const {root,store}=fixture(t),a=store.create(draft());
 store.save(a.id,0,m.editRelease(a,0,{title:'Changed'}));
 const p=path.join(root,a.id+'.1.json'),e=JSON.parse(fs.readFileSync(p,'utf8'));
 e.payload=e.payload.replace('Changed','Tampered');fs.writeFileSync(p,JSON.stringify(e));
 assert.throws(()=>store.load(a.id),/integrity/);
 assert.deepEqual(store.history(a.id),[{revision:0,valid:true},{revision:1,valid:false}]);
 assert.deepEqual(store.readRevision(a.id,0),a);
 assert.throws(()=>store.restore(a.id,1,0),/integrity/);
});
test('Git workspace, path traversal and malformed imports refused',t=>{
 const {parent,store}=fixture(t),repo=path.join(parent,'repo');
 fs.mkdirSync(repo);fs.mkdirSync(path.join(repo,'.git'));
 assert.throws(()=>openWorkspace(path.join(repo,'private')),/Git checkout/);
 assert.throws(()=>store.readRevision('../escape',0),/Invalid draft ID/);
 const a=m.acceptTextImport(draft(),0,m.previewTextImport('# One\nFixture'));
 a.draftRevision=0;a.imports[0].source='Tampered';
 assert.throws(()=>store.create(a),/integrity/);
});

test('verified independent backup retains all drafts and revisions',t=>{
 const {parent,store}=fixture(t),a=store.create(draft()),b=store.save(a.id,0,m.editRelease(a,0,{title:'New title'}));
 const other=store.create(draft('1.0.7.0.1')),dest=path.join(parent,'backup');
 assert.deepEqual(store.backupTo(dest),{drafts:2,revisions:3,verified:true});
 const backup=openWorkspace(dest);
 assert.deepEqual(backup.readRevision(a.id,0),a);
 assert.deepEqual(backup.load(a.id),b);
 assert.deepEqual(backup.load(other.id),other);
 assert.equal(JSON.parse(fs.readFileSync(path.join(dest,'backup-manifest.json'),'utf8')).files.length,3);
 assert.throws(()=>store.backupTo(dest),/already exists/);
 store.save(a.id,1,m.editRelease(b,1,{title:'Later edit'}));
 assert.deepEqual(backup.load(a.id),b);
});
test('backup refuses unsafe destinations and corrupt history',t=>{
 const {parent,root,store}=fixture(t),a=store.create(draft());
 assert.throws(()=>store.backupTo(path.join(root,'nested')),/separate/);
 const repo=path.join(parent,'git');fs.mkdirSync(repo);fs.mkdirSync(path.join(repo,'.git'));
 assert.throws(()=>store.backupTo(path.join(repo,'private')),/Git checkout/);
 const b=store.save(a.id,0,m.editRelease(a,0,{title:'Later'}));
 fs.writeFileSync(path.join(root,a.id+'.0.json'),'damaged');
 const dest=path.join(parent,'failed');
 assert.throws(()=>store.backupTo(dest),/unreadable/);
 assert.equal(fs.existsSync(dest),false);
 assert.deepEqual(store.load(a.id),b);
});
test('incomplete backups are not opened and recovery reports interruptions',t=>{
 const {parent,root,store}=fixture(t);
 assert.deepEqual(store.recoveryStatus(),{writeLocked:false,pendingFiles:0});
 fs.writeFileSync(path.join(root,'.pending-test'),'partial');
 fs.mkdirSync(path.join(root,'.write-lock'));
 assert.deepEqual(store.recoveryStatus(),{writeLocked:true,pendingFiles:1});
 const dest=path.join(parent,'partial-backup');
 fs.mkdirSync(dest,{mode:0o700});fs.writeFileSync(path.join(dest,'.backup-incomplete'),'Incomplete');
 assert.throws(()=>openWorkspace(dest),/Incomplete backup/);
});

test('unfinished recovery remains separate from valid revisions, survives restart and backup',t=>{
 const {parent,root,store}=fixture(t),a=store.create(draft());
 const b=store.save(a.id,0,m.addChange(a,0,{title:'Original'}));
 const patch={title:'',description:'Incomplete fixture',primaryCategoryId:'unknown',updateType:'unknown',changeType:'unknown'};
 const s=store.saveScratch(a.id,0,{baseRevision:1,changeId:b.changeIds[0],patch,source:'# Pasted fixture'});
 assert.deepEqual(store.load(a.id),b);
 assert.deepEqual(openWorkspace(root).getScratch(a.id),s);
 assert.throws(()=>store.saveScratch(a.id,0,{baseRevision:1,source:'Stale'}),/conflict/);
 assert.throws(()=>store.saveScratch(a.id,1,{baseRevision:0,source:'Stale'}),/conflict/);
 const dest=path.join(parent,'recovery-backup');store.backupTo(dest);
 assert.deepEqual(openWorkspace(dest).getScratch(a.id),s);
 const discarded=store.discardScratch(a.id,1);
 assert.equal(discarded.discarded,true);assert.equal(discarded.generation,2);
 assert.deepEqual(store.load(a.id),b);
 assert.deepEqual(openWorkspace(dest).getScratch(a.id),s);
});

test('recovery preserves selected structured format, including after backup',t=>{
 const {parent,root,store}=fixture(t),a=store.create(draft());
 const s=store.saveScratch(a.id,0,{baseRevision:0,source:'title,description\nA,B',format:'csv'});
 assert.equal(s.format,'csv');
 assert.deepEqual(openWorkspace(root).getScratch(a.id),s);
 assert.throws(()=>store.saveScratch(a.id,1,{baseRevision:0,source:'fixture',format:'zip'}),/Invalid recovery format/);
 const dest=path.join(parent,'format-backup');store.backupTo(dest);
 assert.deepEqual(openWorkspace(dest).getScratch(a.id),s);
 const next=store.saveScratch(a.id,1,{baseRevision:0,source:'[]',format:'json'});
 assert.equal(next.format,'json');
 assert.equal(store.load(a.id).draftRevision,0);
});

test('unassigned inbox persists independently, backs up and refuses cross-draft duplicates',t=>{
 const {root,parent,store}=fixture(t),source=JSON.stringify(require('./contribution-fixture.cjs').contribution(),null,2);
 const reviewed=store.reviewInbox(source);
 assert.equal(store.listInbox().length,0);assert.equal(store.list().length,0);
 const second=openWorkspace(root),saved=second.saveInbox(source);
 assert.deepEqual(saved,reviewed);assert.deepEqual(store.listInbox(),[saved]);
 assert.throws(()=>store.saveInbox(source),/Duplicate/);
 const a=store.create(draft());
 assert.throws(()=>store.save(a.id,0,m.stageContribution(a,0,source)),/Duplicate/);
 assert.deepEqual(store.load(a.id),a);
 const dest=path.join(parent,'inbox-backup');store.backupTo(dest);
 assert.deepEqual(openWorkspace(dest).listInbox(),[saved]);
 assert.deepEqual(openWorkspace(dest).load(a.id),a);
 assert.ok(JSON.parse(fs.readFileSync(path.join(dest,'backup-manifest.json'),'utf8')).files.some(f=>f.name==='inbox-'+saved.contributionId+'.json'));
});
test('inbox refuses existing staged contributions, interrupted writes and corrupt source',t=>{
 const {root,parent,store}=fixture(t),c=require('./contribution-fixture.cjs').contribution(),source=JSON.stringify(c);
 const a=store.create(draft()),b=store.create(draft('1.0.7.0.1'));
 store.save(a.id,0,m.stageContribution(a,0,source));
 assert.throws(()=>store.reviewInbox(source),/Duplicate/);
 assert.throws(()=>store.save(b.id,0,m.stageContribution(b,0,source)),/Duplicate/);
 const other=JSON.stringify({...c,contributionId:'00000000-0000-4000-8000-000000000022'});
 fs.mkdirSync(path.join(root,'.write-lock'));
 assert.throws(()=>store.saveInbox(other),/locked/);
 fs.rmdirSync(path.join(root,'.write-lock'));
 const row=store.saveInbox(other),file=path.join(root,'inbox-'+row.contributionId+'.json');
 fs.appendFileSync(file,'corrupt');
 assert.throws(()=>store.listInbox());
 const dest=path.join(parent,'corrupt-backup');assert.throws(()=>store.backupTo(dest));assert.equal(fs.existsSync(dest),false);
});

test('inbox assignment uses one draft revision and preserves original submission across restart and backup',t=>{
 const {root,parent,store}=fixture(t),source=JSON.stringify(require('./contribution-fixture.cjs').contribution());
 const row=store.saveInbox(source),a=store.create(draft()),b=store.create(draft('1.0.7.0.1'));
 assert.deepEqual(store.inboxAssignments(),[{row,assignment:null}]);
 assert.throws(()=>store.assignInbox(row.contributionId,'a'.repeat(64),a.id,0),/conflict/);
 assert.throws(()=>store.assignInbox(row.contributionId,row.sourceSha256,a.id,1),/conflict/);
 assert.throws(()=>store.save(a.id,0,m.stageContribution(a,0,source)),/Duplicate/);
 const assigned=store.assignInbox(row.contributionId,row.sourceSha256,a.id,0);
 assert.equal(assigned.draftRevision,1);assert.deepEqual(assigned.contributions,[row]);assert.deepEqual(assigned.changes,a.changes);
 assert.deepEqual(store.listInbox(),[row]);
 assert.throws(()=>store.assignInbox(row.contributionId,row.sourceSha256,b.id,0),/Duplicate/);
 assert.throws(()=>store.assignInbox(row.contributionId,row.sourceSha256,a.id,1),/Duplicate/);
 const saved=store.save(a.id,1,m.editRelease(assigned,1,{title:'Edited after assignment'}));
 assert.deepEqual(saved.contributions,[row]);
 const expected=[{row,assignment:{draftId:a.id,version:a.version,draftRevision:2}}];
 assert.deepEqual(openWorkspace(root).inboxAssignments(),expected);
 const dest=path.join(parent,'assignment-backup');store.backupTo(dest);
 assert.deepEqual(openWorkspace(dest).inboxAssignments(),expected);
});
test('restoring earlier revision unassigns without deleting source and conflicting restore is refused',t=>{
 const {store}=fixture(t),row=store.saveInbox(JSON.stringify(require('./contribution-fixture.cjs').contribution())),a=store.create(draft()),b=store.create(draft('1.0.7.0.1'));
 store.assignInbox(row.contributionId,row.sourceSha256,a.id,0);
 store.restore(a.id,1,0);
 assert.deepEqual(store.inboxAssignments(),[{row,assignment:null}]);
 assert.deepEqual(store.readRevision(a.id,1).contributions,[row]);
 store.restore(a.id,2,1);
 assert.equal(store.inboxAssignments()[0].assignment.draftId,a.id);
 store.restore(a.id,3,0);
 store.assignInbox(row.contributionId,row.sourceSha256,b.id,0);
 assert.throws(()=>store.restore(a.id,4,1),/Duplicate/);
 assert.equal(store.load(a.id).draftRevision,4);assert.deepEqual(store.listInbox(),[row]);
 assert.equal(store.inboxAssignments()[0].assignment.draftId,b.id);
});


test('unfinished release metadata remains separate, survives restart and backup, and refuses mixed input',t=>{
 const {parent,root,store}=fixture(t),a=store.create(draft());
 const metadata={title:'',updateType:'server',classifications:['Gameplay','Maintenance']};
 const s=store.saveScratch(a.id,0,{baseRevision:0,metadata});
 assert.deepEqual(s.metadata,metadata);assert.deepEqual(store.load(a.id),a);
 assert.deepEqual(openWorkspace(root).getScratch(a.id),s);
 assert.throws(()=>store.saveScratch(a.id,0,{baseRevision:0,metadata}),/conflict/);
 assert.throws(()=>store.saveScratch(a.id,1,{baseRevision:1,metadata}),/conflict/);
 for(const invalid of [{...metadata,version:'1.2.3.4.5'},{...metadata,canPublish:true},{...metadata,classifications:['Gameplay','Gameplay']},null]){
  assert.throws(()=>store.saveScratch(a.id,1,{baseRevision:0,metadata:invalid}),/recovery metadata/i);
 }
 assert.throws(()=>store.saveScratch(a.id,1,{baseRevision:0,metadata,source:'Other unfinished text'}),/separate/);
 const dest=path.join(parent,'metadata-backup');store.backupTo(dest);
 assert.deepEqual(openWorkspace(dest).getScratch(a.id),s);
 assert.equal(store.discardScratch(a.id,1).discarded,true);
 assert.deepEqual(store.load(a.id),a);
});

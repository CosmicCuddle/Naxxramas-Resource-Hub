'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const m=require('./draft-model.cjs'),{prepareCandidate}=require('./publication-review.cjs'),{publicationBaseline,prepareNextRelease,fileDigests}=require('./release-history.cjs'),{createJournal,openJournal,genesis}=require('./publication-journal.cjs');
function fixture(history=[]){
 let d=m.createDraft({version:history.length?'1.0.7.0.1':'1.0.7.0.0',title:'Synthetic journal',entryDate:'2026-12-28'});
 d=m.editRelease(d,0,{updateType:'server',classifications:['Gameplay']});
 d=m.addChange(d,1,{title:'Synthetic heading',description:'Synthetic body',primaryCategoryId:'general',updateType:'server',changeType:'Fixed'});
 const base=publicationBaseline(history),review={candidateSha256:prepareCandidate(d,base).candidateSha256,confirmed:true,ownerReference:'Synthetic review'};
 const result=prepareNextRelease(d,review,history),commit=(history.length?'b':'a').repeat(40);
 const record={operation:'first-publication',draft:d,review,assetApproval:{manifestSha256:result.manifestSha256,confirmed:true,ownerReference:'Synthetic asset approval'},receipt:{status:'verified-live',baselineCommit:base.sourceCommit,deploymentCommit:commit,manifestSha256:result.manifestSha256,observedFiles:fileDigests(result),reference:'Synthetic receipt only'}};
 return {record,approval:{manifestSha256:result.manifestSha256,deploymentCommit:commit,confirmed:true,ownerReference:'Synthetic announcement permission'}};
}
function root(t){
 const parent=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'naxx-journal-'));t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));return path.join(parent,'journal');
}
test('private journal retains publication and single reservation across reopen and uncertain outcome',t=>{
 const p=root(t),j=createJournal(p),f=fixture(),initial=j.read(genesis);
 assert.equal(initial.sequence,0);assert.equal(j.canAnnounce,false);
 const published=j.appendPublication(initial.head,f.record);
 assert.equal(published.history.length,1);assert.equal(published.ledger.length,0);
 assert.throws(()=>j.reserveAnnouncement(published.head,{...f.approval,confirmed:false}),/approval/);
 const reserved=j.reserveAnnouncement(published.head,f.approval),key=reserved.ledger[0].key;
 const reopened=openJournal(p);assert.deepEqual(reopened.read(reserved.head),reserved);
 assert.throws(()=>reopened.reserveAnnouncement(reserved.head,f.approval),/Duplicate/);
 const finished=reopened.finishAnnouncement(reserved.head,key,'uncertain','Synthetic interruption');
 assert.equal(finished.ledger.at(-1).kind,'uncertain');
 assert.throws(()=>reopened.finishAnnouncement(finished.head,key,'sent','Retry'),/terminal/);
 assert.throws(()=>reopened.reserveAnnouncement(finished.head,f.approval),/Duplicate/);
 assert.throws(()=>reopened.read(published.head),/head conflict/);
 const next=fixture(finished.history),advanced=reopened.appendPublication(finished.head,next.record);
 assert.equal(advanced.history.length,2);assert.equal(advanced.ledger.length,2);
 assert.throws(()=>reopened.reserveAnnouncement(advanced.head,f.approval),/approval/);
});
test('journal refuses invalid receipt, stale writer and interrupted lock without mutation',t=>{
 const p=root(t),j=createJournal(p),f=fixture();
 assert.throws(()=>j.appendPublication(genesis,{...f.record,receipt:{...f.record.receipt,status:'failed'}}),/receipt/);
 assert.equal(j.inspect().head,genesis);
 const saved=j.appendPublication(genesis,f.record);
 assert.throws(()=>j.appendPublication(genesis,f.record),/head conflict/);
 fs.mkdirSync(path.join(p,'.write-lock'));
 assert.throws(()=>j.inspect(),/locked/);assert.throws(()=>j.reserveAnnouncement(saved.head,f.approval),/locked/);
 fs.rmdirSync(path.join(p,'.write-lock'));
 assert.equal(openJournal(p).read(saved.head).sequence,1);
 assert.throws(()=>createJournal(p),/EEXIST/);
});
test('journal refuses corrupted, missing or interrupted records and Git workspace',t=>{
 const p=root(t),j=createJournal(p),f=fixture(),saved=j.appendPublication(genesis,f.record),file=path.join(p,'000001.json');
 const bytes=fs.readFileSync(file);const e=JSON.parse(bytes);e.event.record.receipt.reference='Changed';fs.writeFileSync(file,JSON.stringify(e));
 assert.throws(()=>j.inspect(),/chain integrity/);
 fs.writeFileSync(file,bytes);fs.unlinkSync(file);assert.throws(()=>j.read(saved.head),/head conflict/);
 fs.writeFileSync(file,bytes,{mode:0o600});fs.writeFileSync(path.join(p,'.pending-interrupted'),'incomplete',{mode:0o600});
 assert.throws(()=>j.inspect(),/Unexpected journal file/);
 fs.mkdirSync(path.join(path.dirname(p),'.git'));
 assert.throws(()=>openJournal(p),/Git checkout/);
});


test('journal backup preserves exact bytes, publication and uncertain reservation on fresh recovery',t=>{
 const p=root(t),j=createJournal(p),f=fixture();
 const published=j.appendPublication(genesis,f.record),reserved=j.reserveAnnouncement(published.head,f.approval);
 const finished=j.finishAnnouncement(reserved.head,reserved.ledger[0].key,'uncertain','Synthetic delivery interruption');
 const backup=path.join(path.dirname(p),'backup'),recovery=path.join(path.dirname(p),'recovery');
 const copied=j.backup(finished.head,backup);
 assert.equal(copied.head,finished.head);assert.equal(copied.sequence,3);assert.equal(copied.canAnnounce,false);
 assert.deepEqual(openJournal(backup).read(finished.head),finished);
 for(const name of fs.readdirSync(p))assert.ok(fs.readFileSync(path.join(p,name)).equals(fs.readFileSync(path.join(backup,name))));
 assert.throws(()=>j.backup(finished.head,backup),/already exists/);
 const restored=openJournal(backup).backup(finished.head,recovery);
 assert.equal(restored.head,finished.head);
 const recovered=openJournal(recovery);
 assert.deepEqual(recovered.read(finished.head),finished);
 assert.throws(()=>recovered.reserveAnnouncement(finished.head,f.approval),/Duplicate/);
 assert.throws(()=>recovered.finishAnnouncement(finished.head,reserved.ledger[0].key,'sent','Retry'),/terminal/);
 assert.deepEqual(j.read(finished.head),finished);
});
test('backup refuses stale heads, nested destinations, incomplete files and interrupted source locks',t=>{
 const p=root(t),j=createJournal(p),f=fixture(),published=j.appendPublication(genesis,f.record);
 const old=path.join(path.dirname(p),'old'),dest=path.join(path.dirname(p),'new');
 assert.throws(()=>j.backup(genesis,old),/head conflict/);assert.equal(fs.existsSync(old),false);
 assert.throws(()=>j.backup(published.head,path.join(p,'nested')),/outside source/);
 j.backup(published.head,old);
 const reserved=j.reserveAnnouncement(published.head,f.approval);
 assert.throws(()=>openJournal(old).backup(reserved.head,dest),/head conflict/);
 assert.equal(fs.existsSync(dest),false);
 fs.mkdirSync(path.join(p,'.write-lock'));
 assert.throws(()=>j.backup(reserved.head,dest),/locked/);
 fs.rmdirSync(path.join(p,'.write-lock'));
 fs.writeFileSync(path.join(old,'.backup-incomplete'),'Synthetic interrupted copy',{mode:0o600});
 assert.throws(()=>openJournal(old).backup(published.head,dest),/Unexpected journal file/);
 assert.equal(fs.existsSync(dest),false);
 assert.deepEqual(j.read(reserved.head),reserved);
});


const {validateSnapshot,materializeSnapshot}=require('./publication-journal.cjs');
test('portable journal snapshot round trip preserves exact records and blocks duplicate announcements',t=>{
 const p=root(t),j=createJournal(p),f=fixture(),published=j.appendPublication(genesis,f.record),reserved=j.reserveAnnouncement(published.head,f.approval),finished=j.finishAnnouncement(reserved.head,reserved.ledger[0].key,'uncertain','Synthetic interruption');
 const exported=j.exportSnapshot(finished.head);
 assert.equal(exported.manifest.sequence,3);assert.equal(exported.files.length,4);
 const restored=path.join(path.dirname(p),'materialized');
 // Simulate independent Git blob reads, not a shared local object.
 const transferred=JSON.parse(JSON.stringify(exported));
 const result=materializeSnapshot(transferred,finished.head,exported.manifestSha256,restored);
 assert.equal(result.canAnnounce,false);assert.equal(result.head,finished.head);
 const reopened=openJournal(restored);assert.deepEqual(reopened.read(finished.head),finished);
 assert.deepEqual(reopened.exportSnapshot(finished.head),exported);
 assert.throws(()=>reopened.reserveAnnouncement(finished.head,f.approval),/Duplicate/);
 assert.throws(()=>materializeSnapshot(transferred,finished.head,exported.manifestSha256,restored),/already exists/);
 assert.deepEqual(j.read(finished.head),finished);
});
test('portable snapshot rejects stale trusted head, tampering and unsafe paths before materialization',t=>{
 const p=root(t),j=createJournal(p),f=fixture(),published=j.appendPublication(genesis,f.record);
 const snapshot=j.exportSnapshot(published.head),dest=path.join(path.dirname(p),'refused');
 assert.throws(()=>j.exportSnapshot(genesis),/head conflict/);
 assert.throws(()=>materializeSnapshot(snapshot,genesis,snapshot.manifestSha256,dest),/head or format/);
 assert.throws(()=>materializeSnapshot(snapshot,published.head,'a'.repeat(64),dest),/External manifest/);
 const corrupt=structuredClone(snapshot);corrupt.files[1].text+=' ';
 assert.throws(()=>materializeSnapshot(corrupt,published.head,snapshot.manifestSha256,dest),/manifest or bytes/);
 const traversal=structuredClone(snapshot);traversal.files[1].name='../escape.json';
 assert.throws(()=>validateSnapshot(traversal,published.head,snapshot.manifestSha256),/Unexpected snapshot file/);
 assert.equal(fs.existsSync(dest),false);
 fs.mkdirSync(path.join(path.dirname(p),'.git'));
 assert.throws(()=>materializeSnapshot(snapshot,published.head,snapshot.manifestSha256,dest),/Git checkout/);
 assert.equal(fs.existsSync(dest),false);
});

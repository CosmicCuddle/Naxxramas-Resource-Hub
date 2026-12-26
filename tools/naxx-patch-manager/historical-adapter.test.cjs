'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const h=require('./historical-adapter.cjs'),m=require('./draft-model.cjs'),{openWorkspace}=require('./workspace.cjs');
const archive=h.loadArchive(),inventory=h.listHistorical(archive),versions=inventory.map(v=>v.version);
test('all seven reviewed versions and twelve source records retained',()=>{
 assert.equal(inventory.length,7);assert.equal(inventory.reduce((n,v)=>n+v.recordCount,0),12);
 assert.equal(archive.sourceReferences.flatMap(v=>v.records).flatMap(r=>r.occurrences).length,28);
 assert.throws(()=>h.newDraftAgainstArchive(archive,{version:'1.0.6.8.4',title:'Synthetic',entryDate:'2026-12-26'}),/Duplicate/);
 assert.throws(()=>h.newDraftAgainstArchive(archive,{version:'1.0.6.7.0',title:'Synthetic',entryDate:'2026-12-26'}),/Duplicate/);
 assert.equal(h.newDraftAgainstArchive(archive,{version:'1.0.7.0.0',title:'Synthetic',entryDate:'2026-12-26'}).canPublish,false);
});
test('pilot retains original sources and stable public targets after editing',()=>{
 const a=h.openHistoricalDraft(archive,'historical-1.0.6.8.4'),o=a.historicalOrigin;
 assert.equal(a.entryDate,'2026-10-09');assert.equal(a.version,'1.0.6.8.4');
 assert.equal(o.announcement,'suppressed-historical');
 assert.equal(o.snapshot.raw.records.flatMap(r=>r.sections).length,163);
 assert.equal(a.changes.length,154);
 assert.equal(o.mappings.filter(x=>x.publicTarget==='warlock-wrack').length,1);
 assert.equal(o.mappings.find(x=>x.publicTarget==='shaman-rockbiter').sourceIds.length,7);
 const same=h.openHistoricalDraft(archive,o.releaseId);
 assert.deepEqual(same,a);
 const target=o.mappings.find(x=>x.publicTarget==='warlock-wrack');
 const b=m.editChange(a,0,target.changeId,{title:'Synthetic renamed heading'});
 assert.deepEqual(b.historicalOrigin,o);assert.deepEqual(b.changeIds,a.changeIds);
 assert.equal(b.canPublish,false);
 assert.throws(()=>m.validateDraft({...b,historicalOrigin:{...o,announcement:'new-release'}}),/suppressed/);
});
test('every original source section is retained and mapped or explicitly referenced',()=>{
 for(const v of inventory){
  const a=h.openHistoricalDraft(archive,v.releaseId,{entryDate:v.dates[0]});
  const o=a.historicalOrigin;
  const original=o.snapshot.raw.records.flatMap(r=>r.sections);
  const mapped=o.mappings.flatMap(x=>x.sourceIds);
  const referenceIds=new Set(o.snapshot.approved.records.filter(r=>r.displayReference).map(r=>r.id));
  for(const s of original){
   const owner=o.snapshot.raw.records.find(r=>r.sections.some(p=>p.id===s.id));
   assert.ok(mapped.includes(s.id)||referenceIds.has(owner.id),s.id);
  }
  assert.deepEqual(o.snapshot.raw,archive.raw.releases.find(x=>x.releaseId===v.releaseId));
  assert.deepEqual(o.dates,v.dates);
 }
});
test('four-part versions and multiple historical dates are not silently normalized',()=>{
 const v=inventory.find(x=>x.version==='1.0.6.7');
 assert.equal(v.requiresDateSelection,true);
 assert.throws(()=>h.openHistoricalDraft(archive,v.releaseId),/Choose/);
 assert.throws(()=>h.openHistoricalDraft(archive,v.releaseId,{entryDate:'2026-12-26'}),/Date/);
 const a=h.openHistoricalDraft(archive,v.releaseId,{entryDate:v.dates[1]});
 assert.equal(a.version,'1.0.6.7');assert.deepEqual(a.historicalOrigin.dates,v.dates);
 assert.ok(a.historicalOrigin.snapshot.approved.records.some(r=>r.displayReference));
 assert.ok(a.historicalOrigin.snapshot.raw.records.find(r=>r.id==='rmtvuqejea1a5').sections.length>0);
});
test('private workspace protects original history and public identities',t=>{
 const parent=fs.mkdtempSync(path.join(os.tmpdir(),'naxx-history-test-'));t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
 const root=path.join(fs.realpathSync(parent),'private'),store=openWorkspace(root,{reservedVersions:versions});
 const a=h.openHistoricalDraft(archive,'historical-1.0.6.8.4');
 store.create(a);assert.throws(()=>store.create(a),/Duplicate/);
 const b=m.editRelease(a,0,{title:'Synthetic renamed patch'});
 store.save(a.id,0,b);assert.deepEqual(store.load(a.id),b);
 assert.throws(()=>store.save(a.id,1,{...b,draftRevision:2,historicalOrigin:undefined}),/Historical|historical/);
 assert.deepEqual(store.readRevision(a.id,0),a);
 assert.throws(()=>store.create(m.createDraft({version:'1.0.6.7.0',title:'Synthetic',entryDate:'2026-12-26'})),/historical archive/);
 const backup=path.join(fs.realpathSync(parent),'backup');store.backupTo(backup);
 assert.deepEqual(openWorkspace(backup,{reservedVersions:versions}).load(a.id),b);
});

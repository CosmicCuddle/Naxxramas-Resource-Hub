'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),m=require('./draft-model.cjs'),h=require('./historical-adapter.cjs');
const {exportSavedRevision,inspectSavedRevision}=require('./private-export.cjs');
const {validatePrivatePackage}=require('./private-package.cjs');
function draft(){
 let d=m.createDraft({version:'99.0.0.0.1',title:'Synthetic review',entryDate:'2026-12-26'});
 return m.acceptTextImport(d,0,m.previewTextImport('# Fixture\nOriginal fixture'));
}
test('private saved revision export round-trips exact data and source evidence without mutation',()=>{
 const d=draft(),before=structuredClone(d),a=exportSavedRevision(d),b=exportSavedRevision(d);
 assert.deepEqual(a.zip,b.zip);assert.equal(a.sha256,b.sha256);
 const p=inspectSavedRevision(a.zip);
 assert.deepEqual(p.draft,d);assert.equal(p.canPublish,false);assert.equal(p.canImport,false);
 assert.deepEqual(d,before);assert.match(a.filename,/99\.0\.0\.0\.1-r1\.zip$/);
 const envelope=validatePrivatePackage(a.zip);
 assert.deepEqual(envelope.clientFiles,[]);assert.deepEqual(envelope.contributions,[]);
 assert.equal(envelope.validation.readyForPreview,false);
 assert.ok(envelope.files.get('README.md').toString().includes('not a workspace backup'));
});
test('historical package retains exact provenance, dates and permanent mappings',()=>{
 const a=h.loadArchive(),d=h.openHistoricalDraft(a,'historical-1.0.6.8.4');
 const next=m.editChange(d,0,d.changeIds[0],{title:'Synthetic revised heading'});
 const p=inspectSavedRevision(exportSavedRevision(next).zip);
 assert.deepEqual(p.draft,next);assert.deepEqual(p.draft.historicalOrigin,d.historicalOrigin);
 assert.equal(p.draft.historicalOrigin.announcement,'suppressed-historical');
});
test('export refuses tampered source evidence, unsupported data and invalid boundary',()=>{
 const d=draft(),bad=structuredClone(d);bad.imports[0].source+='tamper';
 assert.throws(()=>exportSavedRevision(bad),/integrity/);
 assert.throws(()=>exportSavedRevision({...d,canPublish:true}),/private draft/);
 assert.throws(()=>exportSavedRevision({...d,unsupportedField:[]}),/Unexpected private draft field/);
 assert.throws(()=>exportSavedRevision({...d,clientFiles:[]}),/Empty explicit client inventory/);
 const damaged=exportSavedRevision(d).zip;damaged[42]^=1;
 assert.throws(()=>inspectSavedRevision(damaged));
});

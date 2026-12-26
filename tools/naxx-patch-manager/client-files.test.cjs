'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),m=require('./draft-model.cjs');
const {exportSavedRevision,inspectSavedRevision}=require('./private-export.cjs');
const input={filename:'patch-V.mpq',packageVersion:'synthetic-1',sizeBytes:1234,sha256:'a'.repeat(64),compatibility:'Synthetic 3.3.5a fixture',requirement:'required',downloadUrl:'https://example.invalid/patch-V.mpq',instructions:'Synthetic notes'};
const draft=()=>m.createDraft({version:'99.0.0.0.1',title:'Fixture',entryDate:'2026-12-26'});
test('client metadata uses separate version and immutable record identity; unverified gate',()=>{
 const a=draft(),b=m.addClientFile(a,0,input),c=m.editClientFile(b,1,b.clientFiles[0].id,{requirement:'optional'});
 assert.equal(a.clientFiles,undefined);assert.equal(c.version,a.version);assert.equal(c.clientFiles[0].id,b.clientFiles[0].id);
 assert.equal(c.clientFiles[0].verification,'unverified');assert.ok(m.reviewDraft(c).errors.some(x=>x.includes('client file is unverified')));
 assert.equal(m.reviewDraft(c).canPublish,false);assert.equal(c.draftRevision,2);
 assert.deepEqual(inspectSavedRevision(exportSavedRevision(c).zip).draft,c);
 assert.deepEqual(inspectSavedRevision(exportSavedRevision(a).zip).draft,a);
});
test('client metadata rejects unsafe filenames, invalid metadata, duplicate case and verification bypass',()=>{
 const a=draft(),b=m.addClientFile(a,0,input);
 for(const patch of [{filename:'../patch-V.mpq'},{filename:'patch.exe'},{sizeBytes:-1},{sha256:'wrong'},{downloadUrl:'http://example.invalid/test'},{downloadUrl:'https://user:pass@example.invalid/test'},{downloadUrl:'https://example.invalid/test?token=secret'},{downloadUrl:'javascript:alert(1)'},{verification:'verified'},{requirement:'mandatory'}]){
  assert.throws(()=>m.editClientFile(b,1,b.clientFiles[0].id,patch));
 }
 assert.throws(()=>m.addClientFile(b,1,{...input,filename:'PATCH-v.MPQ'}),/Duplicate/);
 assert.throws(()=>m.editClientFile(b,0,b.clientFiles[0].id,{instructions:'stale'}),/conflict/);
 assert.equal(m.addClientFile(a,0,{...input,sizeBytes:null,sha256:null,requirement:'unknown',downloadUrl:''}).clientFiles[0].sha256,null);
});

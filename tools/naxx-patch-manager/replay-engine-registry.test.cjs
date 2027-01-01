'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {LEGACY,engineForRecord,verifyLegacyCheckout,replayLegacy,validateLegacyBaseline}=require('./replay-engine-registry.cjs');
const legacy=operation=>({operation,draft:{},review:null,assetApproval:{},receipt:{}});
test('all existing exact record envelopes select the immutable original engine',()=>{
 for(const op of ['edit','historical-edit','first-publication'])assert.equal(engineForRecord(legacy(op)),LEGACY);
 assert.equal(LEGACY.version,1);
 assert.equal(LEGACY.commit,'3bf068aecd0cc3f2cede467697abd62ab0ef975a');
 assert.ok(Object.isFrozen(LEGACY));
});
test('unknown formats and operations fail closed without a current-engine fallback',()=>{
 for(const record of [null,[],{}, {...legacy('edit'),engine:2}, {...legacy('edit'),engine:1},legacy('source-transition'),legacy('unknown')])assert.throws(()=>engineForRecord(record),/Unknown/);
 assert.throws(()=>replayLegacy([legacy('unknown')],'unused'),/Unknown/);
 assert.throws(()=>replayLegacy(Array(101).fill(legacy('edit')),'unused'),/Invalid legacy history/);
});
test('a clean unrelated detached checkout cannot impersonate the original engine',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'naxx-replay-pin-'));
 try{
  const git=(...args)=>execFileSync('git',['-C',dir,...args],{stdio:'pipe'});
  git('init','-q');git('config','user.name','Synthetic');git('config','user.email','synthetic@example.invalid');
  fs.writeFileSync(path.join(dir,'fixture.txt'),'synthetic');
  git('add','fixture.txt');git('commit','-qm','fixture');git('checkout','--detach','-q');
  assert.throws(()=>verifyLegacyCheckout(dir),/exact clean detached/);
  assert.throws(()=>replayLegacy([],dir),/exact clean detached/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('the seven verified historical labels replay without renumbering',()=>{
 const publishedVersions=['1.0.6.8.4','1.0.6.8.3','1.0.6.8.2','1.0.6.8.1','1.0.6.8','1.0.6.7.3','1.0.6.7'];
 const result={sourceCommit:LEGACY.sourceBaseline,publishedVersions};
 assert.deepEqual(validateLegacyBaseline(result),result);
 assert.deepEqual(validateLegacyBaseline({...result,publishedVersions:['1.0.7.0.0',...publishedVersions]}).publishedVersions,['1.0.7.0.0',...publishedVersions]);
 for(const versions of [[...publishedVersions,'1.0.7.0'],[...publishedVersions,'1.0.6.7'],['malformed']])assert.throws(()=>validateLegacyBaseline({...result,publishedVersions:versions}),/Unexpected/);
});

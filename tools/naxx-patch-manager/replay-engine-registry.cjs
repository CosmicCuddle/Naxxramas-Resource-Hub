'use strict';
// Compatibility foundation: run legacy publication replay only from the
// exact reviewed engine revision. No journal writes, publication or sends.
// A clean trusted checkout is required; this is not a hostile-code sandbox.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const LEGACY=Object.freeze({
 version:1,
 commit:'3bf068aecd0cc3f2cede467697abd62ab0ef975a',
 sourceBaseline:'98c34f38a51a7dea37bd082fc4a95e457870e4f4',
 historicalBaseline:'c898f0f9a057f492608ad6d2d0b24cb2e8c6497b'
});
const keys=['operation','draft','review','assetApproval','receipt'];
// Four-component labels are immutable historical exceptions, not new-version syntax.
const historicalFourPart=new Set(['1.0.6.7','1.0.6.8']);
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(n=>Object.hasOwn(o,n));
function engineForRecord(record){
 assert.ok(exact(record,keys),'Unknown publication record format; no engine fallback');
 assert.ok(['edit','historical-edit','first-publication'].includes(record.operation),'Unknown legacy operation');
 return LEGACY;
}
function cleanEnvironment(){
 const env={...process.env};
 for(const key of Object.keys(env))if(/^GIT_/i.test(key)||/^NODE_(OPTIONS|PATH)$/i.test(key))delete env[key];
 // Ignore local Git replace refs in the guard and in the pinned worker.
 env.GIT_NO_REPLACE_OBJECTS='1';
 return env;
}
function verifyLegacyCheckout(root){
 const cwd=fs.realpathSync(root),env=cleanEnvironment();
 const git=(...args)=>execFileSync('git',['-C',cwd,...args],{env,encoding:'utf8',timeout:30000,maxBuffer:32*1024*1024,stdio:['ignore','pipe','pipe']});
 try{
  assert.equal(fs.realpathSync(git('rev-parse','--show-toplevel').trim()),cwd);
  assert.equal(git('rev-parse','HEAD').trim(),LEGACY.commit);
  assert.equal(git('rev-parse','--abbrev-ref','HEAD').trim(),'HEAD');
  assert.equal(git('status','--porcelain=v1','--untracked-files=all','--ignored=matching'),'');
  for(const entry of git('ls-files','-v','-z').split('\0').filter(Boolean))assert.equal(entry[0],'H');
  for(const ref of [LEGACY.sourceBaseline,LEGACY.historicalBaseline])git('cat-file','-e',ref+'^{commit}');
 }catch{
  throw Error('Legacy replay requires the exact clean detached engine checkout and historical objects');
 }
 return cwd;
}
function validateLegacyBaseline(result){
 assert.ok(exact(result,['sourceCommit','publishedVersions'])&&/^[a-f0-9]{40}$/.test(result.sourceCommit)&&Array.isArray(result.publishedVersions)&&result.publishedVersions.every(v=>typeof v==='string'&&(/^\d+(\.\d+){4}$/.test(v)||historicalFourPart.has(v)))&&new Set(result.publishedVersions).size===result.publishedVersions.length,'Unexpected legacy replay response');
 return result;
}
function replayLegacy(history,root){
 assert.ok(Array.isArray(history)&&history.length<=100,'Invalid legacy history');
 for(const record of history)engineForRecord(record);
 const cwd=verifyLegacyCheckout(root);
 // Use the original full dependency tree, not current renderer modules.
 // Private draft content is sent only over stdin, never command arguments.
 const worker="const fs=require('node:fs');const h=JSON.parse(fs.readFileSync(0,'utf8'));const r=require('./tools/naxx-patch-manager/release-history.cjs').publicationBaseline(h);process.stdout.write(JSON.stringify(r));";
 let result;
 try{
  result=JSON.parse(execFileSync(process.execPath,['-e',worker],{cwd,env:cleanEnvironment(),input:JSON.stringify(history),encoding:'utf8',timeout:120000,maxBuffer:1024*1024,stdio:['pipe','pipe','pipe']}));
 }catch{
  // Do not echo worker errors; those could contain private draft text.
  throw Error('Pinned legacy replay failed; review privately');
 }
 return validateLegacyBaseline(result);
}
function replayLegacyState(history,root){
 assert.ok(Array.isArray(history)&&history.length<=100,'Invalid legacy history');
 for(const record of history)engineForRecord(record);
 const result=runStateWorker(history,root);
 validateState(result);
 if(history.length)assert.deepEqual(result.assets,history.at(-1).receipt.observedFiles);
 return result;
}
function runStateWorker(request,root){
 const cwd=verifyLegacyCheckout(root);
 let result;
 try{
  result=JSON.parse(execFileSync(process.execPath,[path.join(__dirname,'legacy-replay-state-worker.cjs')],{cwd,env:cleanEnvironment(),input:JSON.stringify(request),encoding:'utf8',timeout:180000,maxBuffer:32*1024*1024,stdio:['pipe','pipe','pipe']}));
 }catch{
  throw Error('Pinned archive reconstruction failed; review privately');
 }
 return result;
}
function validateState(result){
 assert.ok(exact(result,['baseline','projection','publicHtml','publicAssets','searchRepaired','assets']),'Invalid replay state');
 validateLegacyBaseline(result.baseline);
 assert.ok(result.projection&&Array.isArray(result.projection.releases),'Missing replay projection');
 assert.deepEqual(result.projection.releases.map(r=>r.version),result.baseline.publishedVersions);
 assert.ok(typeof result.publicHtml==='string'&&result.publicHtml.length>0&&result.publicHtml.length<=16*1024*1024,'Invalid replay public HTML');
 assert.ok(Array.isArray(result.assets)&&result.assets.length===2&&result.assets.every(a=>exact(a,['path','sha256'])&&/^[a-f0-9]{64}$/.test(a.sha256)),'Invalid replay asset digests');
 assert.deepEqual(result.assets.map(a=>a.path),['patch-notes/preview.js','patch-notes/presentation.js']);
 assert.ok(typeof result.searchRepaired==='boolean'&&Array.isArray(result.publicAssets)&&result.publicAssets.length===2&&result.publicAssets.every(t=>typeof t==='string'),'Invalid replay asset state');
 const {createHash}=require('node:crypto');
 for(let i=0;i<2;i++)assert.equal(createHash('sha256').update(result.publicAssets[i],'utf8').digest('hex'),result.assets[i].sha256,'Reconstructed public asset bytes differ');
 return result;
}
function replayLegacyJournal(journalRoot,expectedHead,root){
 assert.ok(typeof journalRoot==='string'&&path.isAbsolute(journalRoot)&&typeof expectedHead==='string'&&/^[a-f0-9]{64}$/.test(expectedHead),'Invalid private journal request');
 const result=runStateWorker({journalRoot,expectedHead},root);
 assert.ok(exact(result,['journalHead','sequence','baseline','projection','publicHtml','publicAssets','searchRepaired','assets'])&&result.journalHead===expectedHead&&Number.isSafeInteger(result.sequence)&&result.sequence>=0,'Invalid reconstructed journal state');
 validateState({baseline:result.baseline,projection:result.projection,publicHtml:result.publicHtml,publicAssets:result.publicAssets,searchRepaired:result.searchRepaired,assets:result.assets});
 return result;
}
module.exports={LEGACY,engineForRecord,verifyLegacyCheckout,replayLegacy,replayLegacyState,replayLegacyJournal,validateLegacyBaseline};

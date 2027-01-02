'use strict';
// Owner-controlled read-only intake. No extraction, Git writes, journal
// mutation, network or publishing. Only a digest-bound review is returned.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const {bindNativeZip}=require('../website-revamp/native-zip-intake.cjs');
const {verifyModularCheckout,cleanEnv}=require('./modular-engine-registry.cjs');
const {openJournal}=require('./publication-journal.cjs');
const {prepareNativeSync}=require('./modular-publication-replay.cjs');
const {validateLedger}=require('./announcement-policy.cjs');
const PATHS=['site-content.html','patches/content.html','change-notes/content.html'];
function reviewZip({zipBytes,journalRoot,expectedHead,expectedManifest,expectedSourceCommit,legacyRoot,modularRoot,nativeRoot}){
 const journal=openJournal(journalRoot,{legacyRoot,modularRoot,nativeRoot}),state=journal.read(expectedHead);
 assert.ok(/^[a-f0-9]{64}$/.test(expectedManifest)&&/^[a-f0-9]{40}$/.test(expectedSourceCommit),'Externally retained source and manifest required');
 assert.equal(state.baseline.sourceCommit,expectedSourceCommit,'Native ZIP source no longer current');
 assert.equal(journal.exportSnapshot(expectedHead).manifestSha256,expectedManifest,'Private journal snapshot differs from trusted manifest');
 assert.ok(![...validateLedger(state.ledger).values()].some(e=>['claimed','uncertain'].includes(e.kind)),'Unresolved announcement requires review');
 const root=verifyModularCheckout(modularRoot);
 const baseFiles=PATHS.map(p=>{
  let bytes;try{bytes=execFileSync('git',['show',expectedSourceCommit+':'+p],{cwd:root,env:cleanEnv(),timeout:30000,maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']});}
  catch{throw Error('Required original native source unavailable');}
  return {path:p,bytes};
 });
 const intake=bindNativeZip(zipBytes,{sourceCommit:expectedSourceCommit,baseFiles});
 const review=prepareNativeSync({journalHead:expectedHead,sourceCommit:expectedSourceCommit,updates:intake.updates},state.history,legacyRoot,modularRoot,nativeRoot);
 assert.deepEqual(journal.read(expectedHead),state,'Journal changed during native ZIP review');
 return {zipSha256:intake.zipSha256,review,canPublish:false,canAppend:false,canAnnounce:false};
}
// Output only the digest/field summary; never print raw native HTML,
// editor credentials, or raw Git/ZIP errors. Retention is a separate step.
function readZipFile(file){
 assert.ok(typeof file==='string'&&path.isAbsolute(file),'Use absolute ZIP path');
 const stat=fs.lstatSync(file);assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=128*1024*1024,'Unsafe ZIP file');
 const fd=fs.openSync(file,'r');try{
  const actual=fs.fstatSync(fd);assert.ok(actual.isFile()&&actual.dev===stat.dev&&actual.ino===stat.ino&&actual.size===stat.size,'ZIP changed during open');
  const bytes=Buffer.alloc(actual.size);let offset=0;
  while(offset<bytes.length){const n=fs.readSync(fd,bytes,offset,bytes.length-offset,offset);assert.ok(n>0,'ZIP changed during read');offset+=n;}
  assert.equal(fs.fstatSync(fd).size,actual.size,'ZIP changed during read');
  return bytes;
 }finally{fs.closeSync(fd);}
}
module.exports={reviewZip,readZipFile};
if(require.main===module){
 try{
  const args=process.argv.slice(2);
  assert.equal(args.length,8,'Expected eight positional arguments');
  const [zip,journalRoot,expectedHead,expectedManifest,expectedSourceCommit,legacyRoot,modularRoot,nativeRoot]=args;
  const result=reviewZip({zipBytes:readZipFile(zip),journalRoot,expectedHead,expectedManifest,expectedSourceCommit,legacyRoot,modularRoot,nativeRoot});
  const m=result.review.manifest;
  process.stdout.write(JSON.stringify({operation:m.operation,sourceCommit:m.sourceCommit,journalHead:m.journalHead,zipSha256:result.zipSha256,manifestSha256:result.review.manifestSha256,nativeChanges:m.nativeChanges,derivedChanges:m.derivedChanges,archiveUnchanged:m.beforeArchiveSha256===m.afterArchiveSha256,canPublish:false,canAppend:false,canAnnounce:false},null,2)+'\n');
 }catch{console.error('Native ZIP review refused. Keep the original ZIP and journal; do not copy files into main.');process.exitCode=1;}
}

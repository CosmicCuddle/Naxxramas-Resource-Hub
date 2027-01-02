'use strict';
// Native-sync engine pin and exact Git evidence reader. The previous v1/v3
// generators are unchanged. No public writes, credentials or journal authority.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process'),{createHash}=require('node:crypto');
const {cleanEnv}=require('./modular-engine-registry.cjs');
const NATIVE=Object.freeze({version:4,commit:'7fca641cf250d2274d7e095f292925ee224d7426'});
const sha=b=>createHash('sha256').update(b).digest('hex');
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
const safe=(v,msg)=>assert.ok(v,msg);
const sourcePaths=['site-content.html','patches/content.html','change-notes/content.html','patches/update-1.0.6.8.4.json','change-notes/update-1.0.6.8.4.json'];
const writable=sourcePaths.slice(0,3);
const extraPaths=[...sourcePaths,'new-players/content.html','rules/content.html','apply/content.html','assets/naxx-easy-save-routes.js','assets/naxx-easy-save-multifile-bridge.js','assets/naxx-easy-save-zip.js','assets/naxx-easy-save-guide-editor.js','assets/naxx-easy-save-guides.js'];
const loaderPath='patch-notes/index.html';
const byPath=(a,b)=>a.path<b.path?-1:a.path>b.path?1:0;
const utf8=b=>{const s=b.toString('utf8');safe(Buffer.from(s,'utf8').equals(b),'Invalid UTF-8 native source');return s;};
function git(root,args){
 try{return execFileSync('git',args,{cwd:root,env:cleanEnv(),timeout:30000,maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']});}
 catch{throw Error('Required native synchronization Git objects unavailable');}
}
function verifyNativeCheckout(root){
 safe(typeof root==='string'&&path.isAbsolute(root),'Native synchronization requires a pinned v4 checkout');
 const cwd=fs.realpathSync(root);
 try{
  safe(fs.realpathSync(git(cwd,['rev-parse','--show-toplevel']).toString().trim())===cwd,'Incorrect checkout');
  safe(git(cwd,['rev-parse','HEAD']).toString().trim()===NATIVE.commit,'Incorrect engine');
  safe(git(cwd,['rev-parse','--abbrev-ref','HEAD']).toString().trim()==='HEAD','Engine must be detached');
  safe(git(cwd,['status','--porcelain=v1','--untracked-files=all','--ignored=matching']).length===0,'Engine changed');
  for(const entry of git(cwd,['ls-files','-v','-z']).toString().split('\0').filter(Boolean))safe(entry[0]==='H','Engine index changed');
 }catch{throw Error('Native sync requires the exact clean detached v4 engine checkout');}
 return cwd;
}
function sourceTree(root,commit){
 safe(hex(commit,40),'Invalid native synchronization commit');
 const rows=git(root,['ls-tree','-r','-z',commit]).toString('utf8').split('\0').filter(Boolean);
 const entries=new Map();
 for(const row of rows){
  const m=/^([0-7]{6}) (blob|commit) ([a-f0-9]{40})\t([\s\S]+)$/.exec(row);
  safe(m&&!entries.has(m[4]),'Unexpected Git tree entry');
  entries.set(m[4],{mode:m[1],type:m[2],oid:m[3]});
 }
 return {entries,read(p){
  const e=entries.get(p);safe(e?.mode==='100644'&&e.type==='blob','Missing or unsafe native source asset');
  return git(root,['show',commit+':'+p]);
 }};
}
function dependencySet(deps){
 safe(Array.isArray(deps)&&deps.length<=100,'Invalid native dependency inventory');
 const map=new Map();for(const d of deps){safe(typeof d?.path==='string'&&hex(d.sha256,64)&&!map.has(d.path),'Invalid native dependency');map.set(d.path,d.sha256);}
 return [...new Set([...map.keys(),...extraPaths])].sort().map(p=>({path:p,expected:map.get(p)}));
}
function prepareNativeReview(ctx,s,{journalHead,sourceCommit,updates},nativeRoot){
 safe(hex(journalHead,64)&&sourceCommit===s.legacy.sourceCommit,'Native synchronization source or journal head differs');
 const root=verifyNativeCheckout(nativeRoot),plan=require(path.join(root,'tools/website-revamp/native-source-sync.cjs')).planNativeSourceSync;
 const before=sourceTree(ctx.root,sourceCommit);
 const dependencies=dependencySet(s.dependencies).map(d=>{
  const digest=sha(before.read(d.path));safe(d.expected===undefined||digest===d.expected,'Native dependency differs from journal');return {path:d.path,sha256:digest};
 });
 const known=new Map(s.inventory.map(f=>[f.path,f.sha256]));
 for(const f of s.inventory)safe(sha(before.read(f.path))===f.sha256,'Committed modular asset differs from journal');
 for(const p of before.entries.keys())if(p.startsWith('patch-notes/data/'))safe(known.has(p),'Untracked modular asset');
 const baseFiles=sourcePaths.map(p=>{const b=before.read(p);return {path:p,text:utf8(b),sha256:sha(b)};});
 const planned=plan({sourceCommit,expectedSourceCommit:s.legacy.sourceCommit,baseFiles,updates,priorAssets:s.inventory,loader:utf8(before.read(loaderPath))});
 safe(planned.canPublish===false&&planned.canAppend===false&&planned.canAnnounce===false,'Review-only native plan required');
 const changed=new Map(planned.manifest.nativeChanges.map(f=>[f.path,f.afterSha256]));
 const nativeDependencies=dependencies.map(f=>({path:f.path,sha256:changed.get(f.path)??f.sha256}));
 const changes=[...planned.manifest.nativeChanges.map(({path,beforeSha256,afterSha256})=>({path,beforeSha256,afterSha256})),...planned.manifest.derivedChanges].sort(byPath);
 const archive=ctx.modular.projectionDigest(s.legacy.original);
 const manifest={...planned.manifest,journalHead,engine:{...NATIVE},beforeArchiveSha256:archive,afterArchiveSha256:archive,priorNativeDependencies:dependencies,nativeDependencies,changes};
 return {manifest,manifestSha256:sha(JSON.stringify(manifest)),files:planned.files,canPublish:false,canAppend:false,canAnnounce:false};
}
// Reconstruct only from the exact committed native input. The event records
// digests and paths, never raw HTML or client-side editor credentials.
function replayNativeReview(ctx,s,record,nativeRoot){
 const m=record.review?.manifest,commit=record.receipt?.deploymentCommit;
 safe(hex(commit,40)&&m?.sourceCommit===s.legacy.sourceCommit,'Native synchronization deployment identity differs');
 safe(Array.isArray(m.nativeChanges)&&m.nativeChanges.length>0&&m.nativeChanges.length<=3,'Invalid native synchronization changes');
 const seen=new Set(),after=sourceTree(ctx.root,commit);
 const updates=m.nativeChanges.map(f=>{
  safe(writable.includes(f.path)&&!seen.has(f.path)&&hex(f.beforeSha256,64),'Unsupported native synchronization path');
  seen.add(f.path);return {path:f.path,beforeSha256:f.beforeSha256,text:utf8(after.read(f.path))};
 });
 const review=prepareNativeReview(ctx,s,{journalHead:m.journalHead,sourceCommit:m.sourceCommit,updates},nativeRoot);
 safe(sha(JSON.stringify(m))===review.manifestSha256&&record.review.manifestSha256===review.manifestSha256,'Native synchronization manifest differs from replay');
 verifyNativeCommit(ctx.root,review,commit);
 const nextSource=updates.find(f=>f.path==='patches/content.html');
 const native=nextSource?{...s.native,native:{...s.native.native,nativeSource:nextSource.text,nativeSourceSha256:sha(nextSource.text)}}:s.native;
 return {review,native,dependencies:review.manifest.nativeDependencies,inventory:review.manifest.inventory};
}
function verifyNativeCommit(root,review,commit){
 safe(hex(commit,40),'Invalid native deployment commit');
 const m=review.manifest,headers=git(root,['cat-file','commit',commit]).toString('utf8').split('\n\n',1)[0];
 const parents=headers.split('\n').filter(l=>l.startsWith('parent ')).map(l=>l.slice(7));
 safe(parents.length===1&&parents[0]===m.sourceCommit,'Native deployment must be direct successor');
 const before=sourceTree(root,m.sourceCommit),after=sourceTree(root,commit),expected=new Map(m.changes.map(f=>[f.path,f]));
 const changed=new Set([...before.entries.keys(),...after.entries.keys()].filter(p=>{
  const a=before.entries.get(p),b=after.entries.get(p);return a?.oid!==b?.oid||a?.mode!==b?.mode||a?.type!==b?.type;
 }));
 safe(changed.size===expected.size&&[...changed].every(p=>expected.has(p)),'Unexpected native deployment tree diff');
 for(const f of m.changes){
  if(f.beforeSha256===null)safe(!before.entries.has(f.path),'Native addition already existed');
  else safe(sha(before.read(f.path))===f.beforeSha256,'Native predecessor bytes differ');
  safe(sha(after.read(f.path))===f.afterSha256,'Native deployment bytes differ');
 }
 for(const f of [...m.inventory,...m.nativeDependencies])safe(sha(after.read(f.path))===f.sha256,'Native successor inventory differs');
 return {parents,changedFiles:m.changes,observedFiles:m.inventory,checkedDependencies:m.nativeDependencies};
}
module.exports={NATIVE,verifyNativeCheckout,prepareNativeReview,replayNativeReview,verifyNativeCommit};

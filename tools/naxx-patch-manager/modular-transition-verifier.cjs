'use strict';
// Read-only exact modular deployment verifier. No credentials, writes, journal
// append or announcement. The offline seam is not proof of live publication.
const assert=require('node:assert/strict'),{createHash,randomUUID}=require('node:crypto');
const {inventory}=require('./modular-publication-review.cjs');
const API='https://api.github.com/repos/CosmicCuddle/Naxxramas-Resource-Hub',RAW='https://raw.githubusercontent.com/CosmicCuddle/Naxxramas-Resource-Hub/',SITE='https://cosmiccuddle.github.io/Naxxramas-Resource-Hub/';
const sha=b=>createHash('sha256').update(b).digest('hex');
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
async function read(fetcher,url,{json=false,missing=false}={}){
 const r=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{'Cache-Control':'no-cache','Accept':json?'application/vnd.github+json':'*/*'},signal:AbortSignal.timeout(30000)});
 assert.ok(!r.redirected&&(!r.url||r.url===url)&&!r.headers.get('link'),'Unexpected response, redirect or pagination');
 if(missing&&r.status===404)return null;
 assert.ok(r.status===200&&r.body,'Required public asset unavailable');
 const cap=64*1024*1024,parts=[];let total=0;
 const length=r.headers.get('content-length');if(length!==null)assert.ok(/^\d+$/.test(length)&&Number(length)<=cap,'Response exceeds limit');
 for await(const part of r.body){total+=part.length;assert.ok(total<=cap,'Response exceeds limit');parts.push(Buffer.from(part));}
 const bytes=Buffer.concat(parts);
 return json?JSON.parse(bytes.toString('utf8')):bytes;
}
function approved(review,approval){
 assert.ok(review?.canPublish===false&&review.canAnnounce===false&&review.canAppend===false,'Review-only candidate required');
 assert.ok(exact(approval,['manifestSha256','ownerReference','confirmed'])&&approval.confirmed===true&&typeof approval.ownerReference==='string'&&approval.ownerReference.trim()&&approval.ownerReference.length<=1000&&approval.manifestSha256===review.manifestSha256,'Exact owner asset approval required');
 assert.equal(sha(JSON.stringify(review.manifest)),review.manifestSha256,'Manifest changed after review');
}
async function verifyUsing(review,input,fetcher){
 assert.ok(exact(input,['deploymentCommit','assetApproval'])&&hex(input.deploymentCommit,40),'Invalid deployment request');
 approved(review,input.assetApproval);
 const m=review.manifest,commit=input.deploymentCommit,baseline=m.sourceCommit;
 assert.ok(['source-transition','edit','first-publication'].includes(m.operation)&&m.engine.version===3&&hex(baseline,40)&&baseline!==commit&&hex(m.beforeArchiveSha256,64)&&hex(m.afterArchiveSha256,64),'Invalid modular publication');
 assert.equal(m.beforeArchiveSha256===m.afterArchiveSha256,m.operation==='source-transition','Unexpected archive projection change');
 const map=inventory(m.inventory),active=inventory(m.active);
 assert.ok(m.changes.length>0&&m.changes.length<=100,'Transition diff exceeds verification scope');
 assert.ok(Array.isArray(m.retained),'Invalid retained inventory');
 if(m.operation==='source-transition')assert.equal(m.retained.length,0,'Initial transition must not contain prior modular assets');
 const retained=new Map();
 for(const f of m.retained){assert.ok(f.path.startsWith('patch-notes/data/')&&!active.has(f.path)&&!retained.has(f.path)&&map.get(f.path)===f.sha256,'Invalid retained immutable asset');retained.set(f.path,f.sha256);}
 assert.equal(active.size+retained.size,map.size,'Incomplete active/retained inventory');
 for(const [p,digest] of active)assert.equal(map.get(p),digest,'Active asset differs');
 const changes=new Map(m.changes.map(f=>[f.path,f]));
 assert.equal(changes.size,m.changes.length);
 for(const f of m.changes){assert.ok(active.get(f.path)===f.afterSha256&&!retained.has(f.path)&&(f.beforeSha256===null||hex(f.beforeSha256,64))&&f.beforeSha256!==f.afterSha256,'Changed asset not bound to inventory');if(f.path.startsWith('patch-notes/data/'))assert.equal(f.beforeSha256,null,'Immutable asset cannot be replaced');}
 const checkMain=async()=>{
  const ref=await read(fetcher,API+'/git/ref/heads/main',{json:true});
  assert.ok(ref.ref==='refs/heads/main'&&ref.object?.type==='commit'&&ref.object.sha===commit,'Public main changed');
 };
 await checkMain();
 const info=await read(fetcher,API+'/commits/'+commit,{json:true});
 assert.equal(info.sha,commit,'Deployment commit mismatch');
 assert.deepEqual(info.parents?.map(p=>p.sha),[baseline],'Deployment must be direct successor');
 assert.ok(Array.isArray(info.files)&&info.files.length===changes.size,'Unexpected source diff');
 const seen=new Set();
 for(const f of info.files){
  const c=changes.get(f.filename);
  assert.ok(c&&!seen.has(f.filename)&&f.status===(c.beforeSha256===null?'added':'modified'),'Unexpected changed file');
  seen.add(f.filename);
 }
 // Verify unchanged dependencies at both Git revisions and at the live
 // origin. Original owner export is hashed only; never emit its contents.
 const nonce=randomUUID(),live=p=>SITE+p+'?naxx-verify='+nonce;
 const checkedDependencies=[];
 for(const d of m.nativeDependencies){
  for(const url of [RAW+baseline+'/'+d.path,RAW+commit+'/'+d.path,live(d.path)])assert.equal(sha(await read(fetcher,url)),d.sha256,'Native dependency differs: '+d.path);
  checkedDependencies.push({path:d.path,sha256:d.sha256});
 }
 const observedFiles=[];
 for(const f of m.inventory){
  const change=changes.get(f.path);
  const old=await read(fetcher,RAW+baseline+'/'+f.path,{missing:change?.beforeSha256===null});
  if(change?.beforeSha256===null)assert.equal(old,null,'Immutable addition already existed');
  else assert.equal(sha(old),change?.beforeSha256??f.sha256,'Baseline asset differs: '+f.path);
  const committed=await read(fetcher,RAW+commit+'/'+f.path);
  assert.equal(sha(committed),f.sha256,'Committed asset differs: '+f.path);
  const observed=await read(fetcher,live(f.path));
  assert.equal(sha(observed),f.sha256,'Live asset differs: '+f.path);
  observedFiles.push({path:f.path,sha256:f.sha256});
 }
 await checkMain();
 return {evidence:{deploymentCommit:commit,parents:[baseline],manifestSha256:review.manifestSha256,changedFiles:m.changes,observedFiles,checkedDependencies},canPublish:false,canAnnounce:false,canAppend:false};
}

function journalContext(journalRoot,expectedHead,legacyRoot,modularRoot,nativeRoot){
 const {openJournal}=require('./publication-journal.cjs');
 const {validateLedger}=require('./announcement-policy.cjs');
 const journal=openJournal(journalRoot,{legacyRoot,modularRoot,nativeRoot}),snapshot=journal.read(expectedHead);
 assert.ok(![...validateLedger(snapshot.ledger).values()].some(e=>['claimed','uncertain'].includes(e.kind)),'Unresolved announcement requires review before publication');
 return {journal,snapshot};
}
async function verifyModularTransition({journalRoot,expectedHead,legacyRoot,modularRoot,input}){
 const {prepareTransition}=require('./modular-publication-replay.cjs'),{MODULAR}=require('./modular-engine-registry.cjs');
 const {journal,snapshot}=journalContext(journalRoot,expectedHead,legacyRoot,modularRoot);
 const review=prepareTransition(snapshot.history,expectedHead,legacyRoot,modularRoot);
 const safeInput=structuredClone(input),result=await verifyUsing(review,safeInput,globalThis.fetch);
 const again=journal.read(expectedHead);
 assert.deepEqual(again,snapshot,'Journal changed during verification');
 const record={operation:'source-transition',engine:{...MODULAR},review:{manifest:review.manifest,manifestSha256:review.manifestSha256},assetApproval:safeInput.assetApproval,receipt:result.evidence};
 return {record,...result};
}
async function verifyModularPublication({journalRoot,expectedHead,legacyRoot,modularRoot,nativeRoot,operation,draft,review,input}){
 const {preparePublication}=require('./modular-publication-replay.cjs'),{MODULAR}=require('./modular-engine-registry.cjs');
 const {journal,snapshot}=journalContext(journalRoot,expectedHead,legacyRoot,modularRoot,nativeRoot);
 const request=structuredClone({operation,draft,review,input});
 const candidate=preparePublication(request.operation,request.draft,request.review,snapshot.history,legacyRoot,modularRoot,nativeRoot);
 const result=await verifyUsing(candidate,request.input,globalThis.fetch);
 assert.deepEqual(journal.read(expectedHead),snapshot,'Journal changed during verification');
 const record={operation:request.operation,engine:{...MODULAR},draft:request.draft,review:request.review,assetApproval:request.input.assetApproval,receipt:result.evidence};
 return {record,...result};
}
// Native changes are separate from archive edits. Verify the exact local
// Git tree as well as the actual public source and Pages deployment.
async function verifyNativeSync({journalRoot,expectedHead,legacyRoot,modularRoot,nativeRoot,updates,input}){
 const {prepareNativeSync}=require('./modular-publication-replay.cjs');
 const {NATIVE,verifyNativeCommit}=require('./native-sync-replay.cjs');
 const {verifyModularCheckout}=require('./modular-engine-registry.cjs');
 const {journal,snapshot}=journalContext(journalRoot,expectedHead,legacyRoot,modularRoot,nativeRoot);
 const request=structuredClone({updates,input});
 assert.ok(exact(request.input,['deploymentCommit','assetApproval'])&&hex(request.input.deploymentCommit,40),'Invalid native deployment request');
 const review=prepareNativeSync({journalHead:expectedHead,sourceCommit:snapshot.baseline.sourceCommit,updates:request.updates},snapshot.history,legacyRoot,modularRoot,nativeRoot);
 approved(review,request.input.assetApproval);
 const gitEvidence=verifyNativeCommit(verifyModularCheckout(modularRoot),review,request.input.deploymentCommit);
 const result=await verifyNativeUsing(review,request.input,gitEvidence,globalThis.fetch);
 assert.deepEqual(journal.read(expectedHead),snapshot,'Journal changed during verification');
 const record={operation:'native-source-sync',engine:{...NATIVE},review:{manifest:review.manifest,manifestSha256:review.manifestSha256},assetApproval:request.input.assetApproval,receipt:result.evidence};
 return {record,...result};
}
// Offline transport seam for tests. It never confers publication authority.
async function verifyNativeUsing(review,input,gitEvidence,fetcher){
 assert.ok(exact(input,['deploymentCommit','assetApproval'])&&hex(input.deploymentCommit,40),'Invalid native deployment request');
 approved(review,input.assetApproval);
 const m=review.manifest,commit=input.deploymentCommit,baseline=m.sourceCommit;
 assert.ok(m.operation==='native-source-sync'&&m.engine?.version===4&&hex(baseline,40)&&commit!==baseline&&m.beforeArchiveSha256===m.afterArchiveSha256&&hex(m.beforeArchiveSha256,64),'Invalid native synchronization review');
 const map=inventory(m.inventory);
 assert.ok(Array.isArray(m.changes)&&m.changes.length>0&&m.changes.length<=100,'Unexpected native change scope');
 assert.deepEqual(gitEvidence,{parents:[baseline],changedFiles:m.changes,observedFiles:m.inventory,checkedDependencies:m.nativeDependencies},'Native Git evidence differs from review');
 const checkMain=async()=>{
  const ref=await read(fetcher,API+'/git/ref/heads/main',{json:true});
  assert.ok(ref.ref==='refs/heads/main'&&ref.object?.type==='commit'&&ref.object.sha===commit,'Public main changed');
 };
 await checkMain();
 const info=await read(fetcher,API+'/commits/'+commit,{json:true});
 assert.equal(info.sha,commit);assert.deepEqual(info.parents?.map(p=>p.sha),[baseline]);
 assert.ok(Array.isArray(info.files)&&info.files.length===m.changes.length,'Unexpected native source diff');
 const changes=new Map(m.changes.map(f=>[f.path,f])),seen=new Set();
 for(const f of info.files){
  const c=changes.get(f.filename);
  assert.ok(c&&!seen.has(f.filename)&&f.status===(c.beforeSha256===null?'added':'modified'),'Unexpected native changed file');
  seen.add(f.filename);
 }
 const nonce=randomUUID(),live=p=>SITE+p+'?naxx-verify='+nonce;
 // No source contents or credential-bearing native data in receipts.
 for(const d of m.priorNativeDependencies)assert.equal(sha(await read(fetcher,RAW+baseline+'/'+d.path)),d.sha256,'Original native dependency differs');
 for(const f of m.changes){
  const old=await read(fetcher,RAW+baseline+'/'+f.path,{missing:f.beforeSha256===null});
  if(f.beforeSha256===null)assert.equal(old,null,'Native addition already existed');
  else assert.equal(sha(old),f.beforeSha256,'Original native asset differs');
 }
 for(const f of m.inventory){
  if(!changes.has(f.path))assert.equal(sha(await read(fetcher,RAW+baseline+'/'+f.path)),f.sha256,'Original retained native asset differs');
 }
 for(const f of [...m.inventory,...m.nativeDependencies]){
  assert.equal(sha(await read(fetcher,RAW+commit+'/'+f.path)),f.sha256,'Committed native synchronization asset differs');
  assert.equal(sha(await read(fetcher,live(f.path))),f.sha256,'Live native synchronization asset differs');
 }
 await checkMain();
 const evidence={deploymentCommit:commit,parents:gitEvidence.parents,manifestSha256:review.manifestSha256,changedFiles:gitEvidence.changedFiles,observedFiles:gitEvidence.observedFiles,checkedDependencies:gitEvidence.checkedDependencies};
 return {evidence,canPublish:false,canAnnounce:false,canAppend:false};
}
module.exports={API,RAW,SITE,verifyUsing,verifyModularTransition,verifyModularPublication,verifyNativeSync,verifyNativeUsing};

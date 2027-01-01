'use strict';
// Read-only exact modular deployment verifier. No credentials, writes, journal
// append or announcement. The offline seam is not proof of live publication.
const assert=require('node:assert/strict'),{createHash,randomUUID}=require('node:crypto');
const {prepareTransitionFromJournal,inventory}=require('./modular-publication-review.cjs');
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
 assert.ok(m.operation==='source-transition'&&m.engine.version===3&&hex(baseline,40)&&baseline!==commit&&m.beforeArchiveSha256===m.afterArchiveSha256,'Invalid modular transition');
 const map=inventory(m.inventory),active=inventory(m.active);
 assert.ok(m.changes.length>0&&m.changes.length<=100,'Transition diff exceeds verification scope');
 assert.equal(m.retained.length,0,'Initial transition must not contain prior modular assets');
 assert.equal(active.size,map.size);
 const changes=new Map(m.changes.map(f=>[f.path,f]));
 assert.equal(changes.size,m.changes.length);
 for(const f of m.changes)assert.equal(map.get(f.path),f.afterSha256,'Changed asset not bound to inventory');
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
async function verifyModularTransition({journalRoot,expectedHead,legacyRoot,engine,input}){
 const params={journalRoot,expectedHead,legacyRoot,engine};
 const review=prepareTransitionFromJournal(params);
 const result=await verifyUsing(review,structuredClone(input),globalThis.fetch);
 const again=prepareTransitionFromJournal(params);
 assert.equal(again.manifestSha256,review.manifestSha256,'Journal or source changed during verification');
 return {review:{manifest:review.manifest,manifestSha256:review.manifestSha256},...result};
}
module.exports={API,RAW,SITE,verifyUsing,verifyModularTransition};

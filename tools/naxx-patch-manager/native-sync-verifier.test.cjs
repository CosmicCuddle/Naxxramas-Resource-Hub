'use strict';
// Synthetic HTTP fixtures only; never contact public Pages or write Git.
const {test}=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {verifyNativeUsing,API,RAW,SITE}=require('./modular-transition-verifier.cjs');
const sha=b=>createHash('sha256').update(b).digest('hex');
const base='a'.repeat(40),commit='b'.repeat(40);
function fixture(){
 const oldNative='original native data',newNative='updated native data',oldLoader='old loader',newLoader='new loader',shell='new shell',oldShell='old shell';
 const oldPath='patch-notes/data/shell/'+sha(oldShell)+'.html',newPath='patch-notes/data/shell/'+sha(shell)+'.html';
 const old={'site-content.html':oldNative,'patch-notes/index.html':oldLoader,'patch-notes/preview.js':'preview','patch-notes/presentation.js':'presentation','patch-notes/preview.css':'css',[oldPath]:oldShell};
 const next={...old,'site-content.html':newNative,'patch-notes/index.html':newLoader,[newPath]:shell};
 const changes=['site-content.html','patch-notes/index.html',newPath].sort().map(path=>({path,beforeSha256:old[path]===undefined?null:sha(old[path]),afterSha256:sha(next[path])}));
 const rows=(files,paths)=>paths.sort().map(path=>({path,sha256:sha(files[path])}));
 const inventory=rows(next,Object.keys(next).filter(p=>p.startsWith('patch-notes/'))),nativeDependencies=rows(next,['site-content.html']);
 const manifest={operation:'native-source-sync',engine:{version:4,commit:'c'.repeat(40)},sourceCommit:base,beforeArchiveSha256:'d'.repeat(64),afterArchiveSha256:'d'.repeat(64),changes,inventory,nativeDependencies,priorNativeDependencies:rows(old,['site-content.html'])};
 const review={manifest,manifestSha256:sha(JSON.stringify(manifest)),canPublish:false,canAppend:false,canAnnounce:false};
 const input={deploymentCommit:commit,assetApproval:{manifestSha256:review.manifestSha256,ownerReference:'Synthetic only',confirmed:true}};
 const evidence={parents:[base],changedFiles:changes,observedFiles:inventory,checkedDependencies:nativeDependencies};
 const json=value=>new Response(JSON.stringify(value)),response=value=>value===undefined?new Response(null,{status:404}):new Response(value);
 let mainChecks=0;
 const fetcher=async(url,opts)=>{
  assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
  if(url===API+'/git/ref/heads/main'){mainChecks++;return json({ref:'refs/heads/main',object:{type:'commit',sha:commit}});}
  if(url===API+'/commits/'+commit)return json({sha:commit,parents:[{sha:base}],files:changes.map(f=>({filename:f.path,status:f.beforeSha256===null?'added':'modified'}))});
  if(url.startsWith(RAW+base+'/'))return response(old[url.slice((RAW+base+'/').length)]);
  if(url.startsWith(RAW+commit+'/'))return response(next[url.slice((RAW+commit+'/').length)]);
  if(url.startsWith(SITE))return response(next[url.slice(SITE.length).split('?')[0]]);
  throw Error('Unexpected fixture URL');
 };
 return {review,input,evidence,fetcher,mainChecks:()=>mainChecks,oldPath};
}
test('native HTTP verifier checks approved successor, unchanged archive, and live bytes',async()=>{
 const f=fixture(),r=await verifyNativeUsing(f.review,f.input,f.evidence,f.fetcher);
 assert.deepEqual(r.evidence,{deploymentCommit:commit,parents:[base],manifestSha256:f.review.manifestSha256,changedFiles:f.review.manifest.changes,observedFiles:f.review.manifest.inventory,checkedDependencies:f.review.manifest.nativeDependencies});
 assert.equal(f.mainChecks(),2);assert.equal(r.canPublish,false);assert.equal(r.canAppend,false);assert.equal(r.canAnnounce,false);
});
test('native HTTP verifier refuses wrong approval or local Git evidence before network',async()=>{
 const f=fixture(),no=()=>{throw Error('Unexpected network');};
 await assert.rejects(()=>verifyNativeUsing(f.review,{...f.input,assetApproval:{...f.input.assetApproval,confirmed:false}},f.evidence,no),/owner asset approval/);
 await assert.rejects(()=>verifyNativeUsing(f.review,f.input,{...f.evidence,parents:['f'.repeat(40)]},no),/Native Git evidence differs/);
});
test('native HTTP verifier refuses prior retained file drift or changed native live bytes',async()=>{
 const f=fixture();
 const stale=(url,opts)=>url===RAW+base+'/'+f.oldPath?new Response('altered old shell'):f.fetcher(url,opts);
 await assert.rejects(()=>verifyNativeUsing(f.review,f.input,f.evidence,stale),/Original retained native asset differs/);
 const live=(url,opts)=>url.startsWith(SITE+'site-content.html?')?new Response('stale native source'):f.fetcher(url,opts);
 await assert.rejects(()=>verifyNativeUsing(f.review,f.input,f.evidence,live),/Live native synchronization asset differs/);
});
test('native HTTP verifier refuses unexpected diff or moving main',async()=>{
 const f=fixture(),badDiff=(url,opts)=>url===API+'/commits/'+commit?new Response(JSON.stringify({sha:commit,parents:[{sha:base}],files:[{filename:'unexpected.txt',status:'added'}]})):f.fetcher(url,opts);
 await assert.rejects(()=>verifyNativeUsing(f.review,f.input,f.evidence,badDiff),/Unexpected native source diff/);
 let count=0;
 const moving=(url,opts)=>url===API+'/git/ref/heads/main'&&++count===2?new Response(JSON.stringify({ref:'refs/heads/main',object:{type:'commit',sha:'f'.repeat(40)}})):f.fetcher(url,opts);
 await assert.rejects(()=>verifyNativeUsing(f.review,f.input,f.evidence,moving),/Public main changed/);
});

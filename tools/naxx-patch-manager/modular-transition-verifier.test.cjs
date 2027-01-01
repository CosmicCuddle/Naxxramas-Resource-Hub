'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {API,RAW,SITE,verifyUsing}=require('./modular-transition-verifier.cjs');
const {planAssets}=require('./modular-publication-review.cjs');
const sha=b=>createHash('sha256').update(b).digest('hex');
const baseline='a'.repeat(40),commit='b'.repeat(40);
function fixture(){
 const originals=new Map(),successor=new Map(),paths=['patch-notes/index.html','patch-notes/presentation.js','patch-notes/preview.css','patch-notes/preview.js'];
 for(const p of paths){originals.set(p,Buffer.from(p));successor.set(p,Buffer.from(p+' updated'));}
 const media=Buffer.from([137,80,78,71,13,10,26,10,0,255,1]),mediaPath='patch-notes/data/media/'+sha(media)+'.png';
 successor.set(mediaPath,media);
 const plan=planAssets({canPublish:false,canAnnounce:false,files:[...successor].map(([path,bytes])=>({path,bytes,candidateSha256:sha(bytes)}))},[...originals].map(([path,bytes])=>({path,sha256:sha(bytes)})));
 const dependency='patches/content.html',dependencyBytes=Buffer.from('synthetic native source');
 originals.set(dependency,dependencyBytes);successor.set(dependency,dependencyBytes);
 const manifest={format:1,operation:'source-transition',announcement:'suppressed-infrastructure',sourceCommit:baseline,journalHead:'c'.repeat(64),engine:{version:3,commit:'d'.repeat(40)},beforeArchiveSha256:'e'.repeat(64),afterArchiveSha256:'e'.repeat(64),nativeDependencies:[{path:dependency,sha256:sha(dependencyBytes)}],...plan};
 const review={manifest,manifestSha256:sha(JSON.stringify(manifest)),canPublish:false,canAnnounce:false,canAppend:false};
 const input={deploymentCommit:commit,assetApproval:{manifestSha256:review.manifestSha256,ownerReference:'Synthetic only',confirmed:true}};
 const info={sha:commit,parents:[{sha:baseline}],files:plan.changes.map(f=>({filename:f.path,status:f.beforeSha256===null?'added':'modified'}))};
 const json=x=>new Response(JSON.stringify(x));
 const controls={info,mainCalls:0,drift:false,corruptLive:null,corruptCommit:null,corruptPrior:null,link:false};
 async function fetcher(url,options){
  assert.equal(options.method,'GET');assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
  if(url===API+'/git/ref/heads/main'){controls.mainCalls++;return json({ref:'refs/heads/main',object:{type:'commit',sha:controls.drift&&controls.mainCalls>1?'f'.repeat(40):commit}});}
  if(url===API+'/commits/'+commit)return new Response(JSON.stringify(controls.info),{headers:controls.link?{Link:'<next>; rel="next"'}:{}});
  let map,p,corrupt;
  if(url.startsWith(RAW+baseline+'/')){map=originals;p=url.slice((RAW+baseline+'/').length);corrupt=controls.corruptPrior;}
  else if(url.startsWith(RAW+commit+'/')){map=successor;p=url.slice((RAW+commit+'/').length);corrupt=controls.corruptCommit;}
  else if(url.startsWith(SITE)){map=successor;p=url.slice(SITE.length).split('?')[0];corrupt=controls.corruptLive;}
  else throw Error('Unexpected public URL');
  if(!map.has(p))return new Response(null,{status:404});
  return new Response(corrupt===p?Buffer.from('altered'):map.get(p));
 }
 return {review,input,fetcher,controls,mediaPath,dependency,originals,successor};
}
test('exact transition independently checks text, binary and native dependency bytes',async()=>{
 const f=fixture(),r=await verifyUsing(f.review,f.input,f.fetcher);
 assert.deepEqual(r.evidence.observedFiles,f.review.manifest.inventory);
 assert.deepEqual(r.evidence.checkedDependencies,f.review.manifest.nativeDependencies);
 assert.equal(f.controls.mainCalls,2);
 assert.equal(r.canAppend,false);assert.equal(r.canPublish,false);assert.equal(r.canAnnounce,false);
});
test('refuses incorrect approval, parent, diff, pagination or moving main',async()=>{
 for(const change of [
  f=>{f.input.assetApproval.confirmed=false;},
  f=>{f.controls.info.parents=[{sha:'f'.repeat(40)}];},
  f=>{f.controls.info.files[0].filename='unrelated.txt';},
  f=>{f.controls.link=true;},
  f=>{f.controls.drift=true;}
 ]){const f=fixture();change(f);await assert.rejects(verifyUsing(f.review,f.input,f.fetcher));}
});
test('refuses altered binaries, original native dependencies and existing immutable additions',async()=>{
 for(const change of [
  f=>{f.controls.corruptLive=f.mediaPath;},
  f=>{f.controls.corruptCommit=f.mediaPath;},
  f=>{f.controls.corruptPrior=f.dependency;},
  f=>{f.controls.corruptLive=f.dependency;},
  f=>{f.originals.set(f.mediaPath,Buffer.from('unexpected'));},
  f=>{f.controls.corruptPrior='patch-notes/preview.js';}
 ]){const f=fixture();change(f);await assert.rejects(verifyUsing(f.review,f.input,f.fetcher));}
});

test('subsequent publication verifies retained immutable files without permitting their replacement',async()=>{
 const f=fixture(),m=f.review.manifest,bytes=Buffer.from('older release payload'),digest=sha(bytes),path='patch-notes/data/releases/historical-1.0.6.7.'+digest+'.json';
 f.originals.set(path,bytes);f.successor.set(path,bytes);
 m.operation='edit';m.announcement='suppressed-edit';m.afterArchiveSha256='f'.repeat(64);
 m.retained=[{path,sha256:digest}];m.inventory=[...m.inventory,...m.retained].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 f.review.manifestSha256=sha(JSON.stringify(m));f.input.assetApproval.manifestSha256=f.review.manifestSha256;
 const accepted=await verifyUsing(f.review,f.input,f.fetcher);
 assert.ok(accepted.evidence.observedFiles.some(x=>x.path===path&&x.sha256===digest));
 f.controls.corruptLive=path;
 await assert.rejects(verifyUsing(f.review,f.input,f.fetcher),/Live asset differs/);
 f.controls.corruptLive=null;f.controls.info.files.push({filename:path,status:'modified'});
 await assert.rejects(verifyUsing(f.review,f.input,f.fetcher),/Unexpected source diff/);
});

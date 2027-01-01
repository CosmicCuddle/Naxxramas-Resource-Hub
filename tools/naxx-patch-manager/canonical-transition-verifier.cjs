'use strict';
// First infrastructure transition: introduce the canonical archive JSON,
// preserving both existing legacy assets byte-for-byte. No publication writes.
// Later renderer/index transitions need their own engine and verification.
const assert=require('node:assert/strict'),{createHash,randomUUID}=require('node:crypto');
const {projectionDigest,prepareSourceTransition,checkTransitionAttestation}=require('./source-transition-review.cjs');
const {replayLegacyJournal}=require('./replay-engine-registry.cjs');
const API='https://api.github.com/repos/CosmicCuddle/Naxxramas-Resource-Hub';
const RAW='https://raw.githubusercontent.com/CosmicCuddle/Naxxramas-Resource-Hub/';
const SITE='https://cosmiccuddle.github.io/Naxxramas-Resource-Hub/';
const ARCHIVE='patch-notes/data/archive.json';
const sha=b=>createHash('sha256').update(b).digest('hex');
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===k.length&&k.every(x=>Object.hasOwn(o,x));
// Only already-rendered public HTML is exported. Internal projection fields,
// including disabled download URLs and source metadata, remain private.
const bytes=html=>Buffer.from(JSON.stringify({format:1,html},null,2)+'\n','utf8');
async function read(fetcher,url,{json=false,missing=false}={}){
 const r=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{'Cache-Control':'no-cache','Accept':json?'application/vnd.github+json':'*/*'},signal:AbortSignal.timeout(30000)});
 assert.ok(!r.redirected&&(!r.url||r.url===url)&&!r.headers.get('link'),'Unexpected response, redirect or pagination');
 if(missing&&r.status===404)return null;
 assert.ok(r.status===200&&r.body,'Expected successful direct public response');
 const limit=16*1024*1024,parts=[];let size=0;
 for await(const part of r.body){size+=part.length;assert.ok(size<=limit,'Response exceeds verification bound');parts.push(Buffer.from(part));}
 const b=Buffer.concat(parts);
 return json?JSON.parse(b.toString('utf8')):b;
}
function validateState(state){
 assert.ok(hex(state.journalHead,64)&&hex(state.baseline.sourceCommit,40),'Invalid reconstructed baseline');
 assert.deepEqual(state.assets.map(a=>a.path),['patch-notes/preview.js','patch-notes/presentation.js']);
 assert.ok(state.assets.every(a=>hex(a.sha256,64)),'Invalid reconstructed legacy digests');
}
function prepareFromState(state,targetEngine){
 validateState(state);
 assert.ok(typeof state.publicHtml==='string'&&state.publicHtml.length>0,'Missing replayed public HTML');
 const archive=bytes(state.publicHtml);
 const review=prepareSourceTransition({journalHead:state.journalHead,sourceCommit:state.baseline.sourceCommit,archiveSha256:projectionDigest(state.projection)},state.projection,state.projection,[{path:ARCHIVE,beforeSha256:null,afterSha256:sha(archive)}],targetEngine);
 return {review,archive};
}
async function verifyUsing(state,input,fetcher){
 assert.ok(exact(input,['targetEngine','assetApproval','deploymentCommit'])&&hex(input.deploymentCommit,40),'Invalid transition request');
 const {review,archive}=prepareFromState(state,input.targetEngine),m=review.manifest,commit=input.deploymentCommit;
 const {checkTransitionApproval}=require('./source-transition-review.cjs');
 checkTransitionApproval(review,input.assetApproval);
 assert.notEqual(commit,m.sourceCommit,'Transition requires a successor');
 const checkMain=async()=>{
  const r=await read(fetcher,API+'/git/ref/heads/main',{json:true});
  assert.ok(r.ref==='refs/heads/main'&&r.object?.type==='commit'&&r.object.sha===commit,'Public main changed');
 };
 await checkMain();
 const info=await read(fetcher,API+'/commits/'+commit,{json:true});
 assert.equal(info.sha,commit,'Deployment commit mismatch');
 const parents=info.parents?.map(p=>p.sha);
 assert.deepEqual(parents,[m.sourceCommit],'Transition must be a direct successor');
 // No shell changes, no replaced legacy assets, no unrelated paths.
 assert.ok(Array.isArray(info.files)&&info.files.length===1&&info.files[0].filename===ARCHIVE&&info.files[0].status==='added','Unexpected transition diff');
 assert.equal(await read(fetcher,RAW+m.sourceCommit+'/'+ARCHIVE,{missing:true}),null,'Canonical archive already exists');
 const nonce=randomUUID(),liveUrl=p=>SITE+p+'?naxx-verify='+nonce;
 for(const a of state.assets){
  for(const url of [RAW+m.sourceCommit+'/'+a.path,RAW+commit+'/'+a.path,liveUrl(a.path)])assert.equal(sha(await read(fetcher,url)),a.sha256,'Legacy asset bytes differ');
 }
 const committed=await read(fetcher,RAW+commit+'/'+ARCHIVE),observed=await read(fetcher,liveUrl(ARCHIVE));
 assert.deepEqual(committed,archive,'Committed canonical archive differs');
 assert.deepEqual(observed,archive,'Live canonical archive differs');
 const exported=JSON.parse(observed.toString('utf8'));
 assert.deepEqual(exported,{format:1,html:state.publicHtml},'Public export shape or content differs');
 // The original asset hashes prove the entire approved v1 baseline is retained;
 // the exact independently observed export contains only that rendered HTML.
 const evidence={deploymentCommit:commit,parents,changedFiles:[{path:ARCHIVE,beforeSha256:null,afterSha256:sha(committed)}],observedFiles:[{path:ARCHIVE,sha256:sha(observed)}],archiveSha256:projectionDigest(state.projection)};
 checkTransitionAttestation(review,input.assetApproval,evidence);
 await checkMain();
 return {review,evidence,canPublish:false,canAnnounce:false,canAppend:false};
}
function prepareCanonicalTransition({journalRoot,expectedHead,legacyRoot,targetEngine}){
 return prepareFromState(replayLegacyJournal(journalRoot,expectedHead,legacyRoot),targetEngine);
}
async function verifyCanonicalTransition({journalRoot,expectedHead,legacyRoot,input}){
 const state=replayLegacyJournal(journalRoot,expectedHead,legacyRoot);
 const result=await verifyUsing(state,structuredClone(input),globalThis.fetch);
 const again=replayLegacyJournal(journalRoot,expectedHead,legacyRoot);
 assert.deepEqual(again,state,'Private journal changed during verification');
 return result;
}
// verifyUsing is an offline test seam, not an authorization or live receipt.
module.exports={ARCHIVE,API,RAW,SITE,prepareFromState,verifyUsing,prepareCanonicalTransition,verifyCanonicalTransition};

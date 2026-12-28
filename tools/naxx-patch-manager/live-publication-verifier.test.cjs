'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),cp=require('node:child_process');
const m=require('./draft-model.cjs'),{prepareCandidate}=require('./publication-review.cjs'),{publicationBaseline,prepareNextRelease,fileDigests}=require('./release-history.cjs'),{verifyUsing,API,RAW,SITE}=require('./live-publication-verifier.cjs');
function fixture(){
 let d=m.createDraft({version:'1.0.7.0.0',title:'Synthetic verification',entryDate:'2026-12-28'});
 d=m.editRelease(d,0,{updateType:'server',classifications:['Gameplay']});
 d=m.addChange(d,1,{title:'Synthetic heading',description:'Synthetic public body',primaryCategoryId:'general',updateType:'server',changeType:'Fixed'});
 const history=[],base=publicationBaseline(history),review={candidateSha256:prepareCandidate(d,base).candidateSha256,ownerReference:'Synthetic review',confirmed:true},result=prepareNextRelease(d,review,history);
 const input={operation:'first-publication',draft:d,review,assetApproval:{manifestSha256:result.manifestSha256,ownerReference:'Synthetic asset approval',confirmed:true},deploymentCommit:'a'.repeat(40),reference:'Synthetic verification evidence'};
 return {input,history,base,result};
}
function transport(f,{modify=x=>x,fail=null,changedMain=false}={}){
 const calls=[];let mainCount=0;
 const fetcher=async(url,options)=>{
  calls.push(url);assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');
  if(url===API+'/git/ref/heads/main'){
   mainCount++;
   return Response.json({ref:'refs/heads/main',object:{type:'commit',sha:changedMain&&mainCount===2?'b'.repeat(40):f.input.deploymentCommit}});
  }
  if(url===API+'/commits/'+f.input.deploymentCommit)return Response.json(modify({sha:f.input.deploymentCommit,parents:[{sha:f.base.sourceCommit}],files:f.result.files.map(x=>({filename:x.path,status:'modified'}))}));
  for(const file of f.result.files){
   if(url===RAW+f.base.sourceCommit+'/'+file.path)return new Response(cp.execFileSync('git',['show',f.base.sourceCommit+':'+file.path],{maxBuffer:32*1024*1024}));
   if(url===RAW+f.input.deploymentCommit+'/'+file.path)return new Response(fail==='committed'?'Wrong candidate':file.text);
   if(url.startsWith(SITE+file.path+'?naxx-verify=')){
    if(fail==='redirect')return new Response('Redirect',{status:302,headers:{location:'https://example.invalid/'}});
    if(fail==='oversize')return new Response('Small',{headers:{'content-length':String(9*1024*1024)}});
    return new Response(fail==='live'?'Stale public website':file.text);
   }
  }
  throw Error('Unexpected network destination');
 };
 return {fetcher,calls};
}
test('verification requires exact successor, committed bytes and live bytes, returns matching receipt only',async()=>{
 const f=fixture(),t=transport(f),result=await verifyUsing(f.input,f.history,t.fetcher);
 assert.equal(result.canAnnounce,false);assert.equal(result.canPublish,false);
 assert.equal(result.record.receipt.status,'verified-live');assert.deepEqual(result.record.receipt.observedFiles,fileDigests(f.result));
 assert.equal(publicationBaseline([result.record]).sourceCommit,f.input.deploymentCommit);
 assert.equal(t.calls.length,9);assert.equal(t.calls[0],t.calls.at(-1));
});
test('verification refuses altered commits, extra paths and changed main',async()=>{
 const f=fixture();
 for(const modify of [x=>({...x,parents:[{sha:'b'.repeat(40)}]}),x=>({...x,files:[...x.files,{filename:'index.html',status:'modified'}]})]){
  await assert.rejects(verifyUsing(f.input,f.history,transport(f,{modify}).fetcher),/successor|only the reviewed/);
 }
 await assert.rejects(verifyUsing(f.input,f.history,transport(f,{changedMain:true}).fetcher),/main does not match/);
});
test('verification fails closed for stale deployed content, redirect, oversized response and stale approval',async()=>{
 const f=fixture();
 for(const [fail,pattern] of [['live',/Live website asset mismatch/],['committed',/Committed candidate asset mismatch/],['redirect',/direct public response/],['oversize',/too large/]]){
  await assert.rejects(verifyUsing(f.input,f.history,transport(f,{fail}).fetcher),pattern);
 }
 const t=transport(f);
 await assert.rejects(verifyUsing({...f.input,assetApproval:{...f.input.assetApproval,confirmed:false}},f.history,t.fetcher),/asset-level/);
 assert.equal(t.calls.length,0);
});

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


const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createJournal,openJournal,genesis}=require('./publication-journal.cjs');
const {appendSynthetic,previewSynthetic}=require('./publication-operation.cjs');
function journalFixture(t){
 const parent=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'naxx-operation-'));
 t.after(()=>fs.rmSync(parent,{recursive:true,force:true}));
 const root=path.join(parent,'journal');return {root,journal:createJournal(root)};
}
test('operational composition records only verified publication and previews without reserving',async t=>{
 const f=fixture(),{root,journal}=journalFixture(t);
 const result=await appendSynthetic(journal,genesis,f.input,transport(f).fetcher);
 assert.equal(result.sequence,1);assert.equal(result.canAnnounce,false);
 const reopened=openJournal(root),before=reopened.read(result.head);
 const preview=await previewSynthetic(reopened,result.head,transport(f).fetcher);
 assert.equal(preview.binding.version,f.input.draft.version);
 assert.ok(preview.payload.content.includes(SITE+'patch-notes/#draft-release-'+f.input.draft.id));
 assert.deepEqual(preview.payload.allowed_mentions,{parse:[]});
 assert.ok(!preview.payload.content.includes('Synthetic public body'));
 assert.equal(preview.canAnnounce,false);
 assert.deepEqual(reopened.read(result.head),before);
 const reserved=reopened.reserveAnnouncement(result.head,{manifestSha256:result.receipt.manifestSha256,deploymentCommit:result.receipt.deploymentCommit,ownerReference:'Synthetic reservation',confirmed:true});
 await assert.rejects(previewSynthetic(reopened,reserved.head,transport(f).fetcher),/already reserved/);
});
test('operational composition refuses failed verification and stale journal head',async t=>{
 const f=fixture(),{journal}=journalFixture(t);
 await assert.rejects(appendSynthetic(journal,genesis,f.input,transport(f,{fail:'live'}).fetcher),/Live website asset mismatch/);
 assert.equal(journal.read(genesis).sequence,0);
 const result=await appendSynthetic(journal,genesis,f.input,transport(f).fetcher);
 const stale=transport(f);await assert.rejects(appendSynthetic(journal,genesis,f.input,stale.fetcher),/head conflict/);
 assert.equal(stale.calls.length,0);
 await assert.rejects(previewSynthetic(journal,result.head,transport(f,{fail:'live'}).fetcher),/Live website asset mismatch/);
 assert.equal(journal.read(result.head).ledger.length,0);
});


const {planSynthetic,reserveSynthetic}=require('./publication-operation.cjs');
test('delivery plan binds exact message and destination, persists reservation before simulated outcome',async t=>{
 const f=fixture(),{root,journal}=journalFixture(t),result=await appendSynthetic(journal,genesis,f.input,transport(f).fetcher);
 const destination={guildId:'123456789012345678',channelId:'123456789012345679'};
 const plan=await planSynthetic(journal,result.head,destination,transport(f).fetcher);
 assert.deepEqual(plan.binding.destination,destination);
 assert.equal(plan.canAnnounce,false);assert.equal(journal.read(result.head).ledger.length,0);
 const approval={planSha256:plan.planSha256,ownerReference:'Synthetic delivery plan approval',confirmed:true};
 const other={...destination,channelId:'123456789012345680'};
 await assert.rejects(reserveSynthetic(journal,result.head,other,approval,transport(f).fetcher),/Exact destination/);
 await assert.rejects(reserveSynthetic(journal,result.head,destination,{...approval,confirmed:false},transport(f).fetcher),/Exact destination/);
 assert.equal(journal.read(result.head).sequence,1);
 const reserved=await reserveSynthetic(journal,result.head,destination,approval,transport(f).fetcher);
 const reopened=openJournal(root),state=reopened.read(reserved.head);
 assert.equal(state.lastKind,'planned-claim');assert.equal(state.ledger[0].key,reserved.key);assert.equal(reserved.canAnnounce,false);
 const stored=JSON.parse(fs.readFileSync(path.join(root,'000002.json'),'utf8'));
 assert.deepEqual(stored.event.plan,plan);
 assert.deepEqual(stored.event.deliveryApproval,approval);
 const uncertain=reopened.finishAnnouncement(reserved.head,reserved.key,'uncertain','Synthetic transport interruption');
 await assert.rejects(planSynthetic(reopened,uncertain.head,destination,transport(f).fetcher),/already reserved/);
});
test('delivery plan refuses unsafe destination fields, stale live state and altered payload',async t=>{
 const f=fixture(),{journal}=journalFixture(t),result=await appendSynthetic(journal,genesis,f.input,transport(f).fetcher);
 const destination={guildId:'123456789012345678',channelId:'123456789012345679'};
 await assert.rejects(planSynthetic(journal,result.head,{...destination,token:'synthetic'},transport(f).fetcher),/guild\/channel/);
 const plan=await planSynthetic(journal,result.head,destination,transport(f).fetcher),approval={planSha256:plan.planSha256,ownerReference:'Synthetic approval',confirmed:true};
 await assert.rejects(reserveSynthetic(journal,result.head,destination,approval,transport(f,{fail:'live'}).fetcher),/Live website asset mismatch/);
 const altered=structuredClone(plan);altered.preview.payload.content+=' @everyone';
 assert.throws(()=>journal.reservePlannedAnnouncement(result.head,altered,approval));
 assert.equal(journal.read(result.head).ledger.length,0);
});

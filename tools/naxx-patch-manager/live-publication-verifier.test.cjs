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


const {materializeSnapshot}=require('./publication-journal.cjs');
const {run}=require('./release-runner.cjs');
const {prepareCurrentEdit}=require('./release-history.cjs');
test('complete synthetic release rehearsal: runner, verified receipt, Git persistence, recovery and quiet edit',async t=>{
 const f=fixture(),{root,journal}=journalFixture(t),parent=path.dirname(root);
 const req=path.join(parent,'request.json');
 const prepare=(j,head,request,name)=>{
  fs.writeFileSync(req,JSON.stringify({journalRoot:j,expectedHead:head,...request}),{mode:0o600});
  const dir=path.join(parent,name),summary=run(req,dir);
  return {summary,dir};
 };
 const review=prepare(root,genesis,{action:'review-new',draft:f.input.draft},'review');
 assert.equal(review.summary.candidateSha256,f.input.review.candidateSha256);
 const prepared=prepare(root,genesis,{action:'prepare',operation:'first-publication',draft:f.input.draft,review:f.input.review},'candidate');
 assert.equal(prepared.summary.manifestSha256,f.result.manifestSha256);
 for(const asset of f.result.files)assert.ok(fs.readFileSync(path.join(prepared.dir,path.basename(asset.path))).equals(Buffer.from(asset.text)));
 const publication=await appendSynthetic(journal,genesis,f.input,transport(f).fetcher);
 const destination={guildId:'123456789012345678',channelId:'123456789012345679'};
 const plan=await planSynthetic(journal,publication.head,destination,transport(f).fetcher);
 const approval={planSha256:plan.planSha256,ownerReference:'Synthetic rehearsal only',confirmed:true};
 const reservation=await reserveSynthetic(journal,publication.head,destination,approval,transport(f).fetcher);
 const finished=journal.finishAnnouncement(reservation.head,reservation.key,'uncertain','Synthetic interruption; no actual send');
 const snapshot=journal.exportSnapshot(finished.head);
 // Rehearse real Git object storage locally; no remote GitHub credentials or
 // network. Two writers share a disposable bare repo and an original ref.
 const bare=path.join(parent,'bare.git'),writer=path.join(parent,'writer'),stale=path.join(parent,'stale'),reader=path.join(parent,'reader');
 const git=(cwd,args)=>cp.execFileSync('git',['-C',cwd,...args],{encoding:'utf8',maxBuffer:32*1024*1024,stdio:['ignore','pipe','pipe']});
 git(parent,['init','--bare',bare]);git(parent,['init','-b','records',writer]);
 const config=w=>{git(w,['config','user.name','Synthetic rehearsal']);git(w,['config','user.email','synthetic@example.invalid']);git(w,['config','core.autocrlf','false']);git(w,['config','commit.gpgsign','false']);};
 config(writer);
 fs.writeFileSync(path.join(writer,'README.md'),'Synthetic private storage rehearsal\n');
 git(writer,['add','README.md']);git(writer,['commit','-m','Synthetic base']);
 git(writer,['remote','add','origin',bare]);git(writer,['push','origin','records']);
 const old=git(writer,['rev-parse','HEAD']).trim();
 git(parent,['clone','-b','records',bare,stale]);config(stale);
 const folder=path.join(writer,'journal');fs.mkdirSync(folder);
 fs.writeFileSync(path.join(folder,'manifest.json'),JSON.stringify({manifest:snapshot.manifest,manifestSha256:snapshot.manifestSha256})+'\n');
 for(const file of snapshot.files)fs.writeFileSync(path.join(folder,file.name),file.text,'utf8');
 git(writer,['add','journal']);git(writer,['commit','-m','Synthetic full journal snapshot']);
 assert.equal(git(writer,['rev-parse','HEAD^']).trim(),old);
 git(writer,['push','origin','records']);
 const accepted=git(writer,['rev-parse','HEAD']).trim();
 fs.writeFileSync(path.join(stale,'competing.txt'),'Synthetic competing writer\n');
 git(stale,['add','competing.txt']);git(stale,['commit','-m','Synthetic stale sibling']);
 assert.throws(()=>git(stale,['push','origin','records']));
 assert.equal(git(bare,['rev-parse','refs/heads/records']).trim(),accepted);
 git(parent,['clone','-b','records',bare,reader]);
 assert.equal(git(reader,['rev-parse','HEAD']).trim(),accepted);
 const meta=JSON.parse(git(reader,['show',accepted+':journal/manifest.json']));
 const downloaded={...meta,files:meta.manifest.files.map(x=>({name:x.name,text:git(reader,['show',accepted+':journal/'+x.name])}))};
 assert.deepEqual(downloaded,snapshot);
 const restored=path.join(parent,'restored');
 materializeSnapshot(downloaded,finished.head,snapshot.manifestSha256,restored);
 const recovered=openJournal(restored);
 assert.deepEqual(recovered.read(finished.head),finished);
 await assert.rejects(planSynthetic(recovered,finished.head,destination,transport(f).fetcher),/already reserved/);
 // Use restored history to prepare a later quiet correction of the NEW release.
 const releaseId='draft-release-'+f.input.draft.id;
 const targetOutput=prepare(restored,finished.head,{action:'list-targets',releaseId},'targets');
 const targetList=JSON.parse(fs.readFileSync(path.join(targetOutput.dir,'targets.json'),'utf8'));
 const target=targetList.targets.find(x=>x.editable&&x.description==='Synthetic public body');
 assert.ok(target,'Current published target must be editable');
 const edit={sourceCommit:f.input.deploymentCommit,releaseId,editId:'12345678-1234-4234-8234-123456789abc',corrections:[{target:target.target,previousSha256:target.descriptionSha256,description:'Synthetic corrected body'}],additions:[]};
 const quiet=prepare(restored,finished.head,{action:'prepare',operation:'edit',draft:edit,review:null},'quiet');
 const candidate=prepareCurrentEdit(edit,finished.history);
 assert.equal(quiet.summary.manifestSha256,candidate.manifestSha256);assert.equal(candidate.manifest.announcement,'suppressed-edit');
 const editInput={operation:'edit',draft:edit,review:null,assetApproval:{manifestSha256:candidate.manifestSha256,ownerReference:'Synthetic edit review',confirmed:true},deploymentCommit:'c'.repeat(40),reference:'Synthetic quiet verification'};
 const editFetch=async(url,options)=>{
  assert.equal(options.method,'GET');
  if(url===API+'/git/ref/heads/main')return Response.json({ref:'refs/heads/main',object:{type:'commit',sha:editInput.deploymentCommit}});
  if(url===API+'/commits/'+editInput.deploymentCommit)return Response.json({sha:editInput.deploymentCommit,parents:[{sha:f.input.deploymentCommit}],files:candidate.files.map(x=>({filename:x.path,status:'modified'}))});
  for(const asset of candidate.files){
   if(url===RAW+f.input.deploymentCommit+'/'+asset.path)return new Response(f.result.files.find(x=>x.path===asset.path).text);
   if(url===RAW+editInput.deploymentCommit+'/'+asset.path||url.startsWith(SITE+asset.path+'?naxx-verify='))return new Response(asset.text);
  }
  throw Error('Unexpected synthetic network destination');
 };
 const edited=await appendSynthetic(recovered,finished.head,editInput,editFetch);
 const final=recovered.read(edited.head);
 assert.equal(final.history.length,2);assert.deepEqual(final.ledger,finished.ledger);
 assert.deepEqual(final.baseline.publishedVersions,finished.baseline.publishedVersions);
 await assert.rejects(previewSynthetic(recovered,edited.head,editFetch),/Only latest first publication/);
 // This fixture is built entirely from hard-coded synthetic test data. Emit
 // a bounded synthetic-only exchange record for the separate private remote
 // storage rehearsal; never log input from production or an external draft.
 if(process.platform!=='win32'){
  const transfer=JSON.stringify({synthetic:true,snapshot:recovered.exportSnapshot(edited.head)});
  assert.ok(Buffer.byteLength(transfer)<65536);
  console.log('NAXX_SYNTHETIC_JOURNAL_EXCHANGE '+Buffer.from(transfer).toString('base64'));
 }
});

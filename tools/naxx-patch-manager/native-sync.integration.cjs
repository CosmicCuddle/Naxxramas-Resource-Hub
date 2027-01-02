'use strict';
// Isolated Git objects and synthetic approvals only. No actual private
// journal, remote refs, native credentials or source contents in output.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process'),{createHash}=require('node:crypto');
const {LEGACY,verifyLegacyCheckout}=require('./replay-engine-registry.cjs');
const {MODULAR,verifyModularCheckout,cleanEnv}=require('./modular-engine-registry.cjs');
const {NATIVE,verifyNativeCheckout,verifyNativeCommit}=require('./native-sync-replay.cjs');
const {prepareTransition,prepareNativeSync,preparePublication,listTargets,publicationBaseline}=require('./modular-publication-replay.cjs');
const {createJournal,openJournal,genesis,materializeSnapshot}=require('./publication-journal.cjs');
const {reviewZip}=require('./native-zip-review.cjs');
const {archive}=require('../../assets/naxx-easy-save-zip.js');
const approval=c=>({manifestSha256:c.manifestSha256,ownerReference:'Synthetic only',confirmed:true});
// A receipt crosses a JSON transport boundary: its arrays must not alias
// the approved review. structuredClone preserves alias relationships.
const receipt=(c,commit)=>JSON.parse(JSON.stringify({deploymentCommit:commit,parents:[c.manifest.sourceCommit],manifestSha256:c.manifestSha256,changedFiles:c.manifest.changes,observedFiles:c.manifest.inventory,checkedDependencies:c.manifest.nativeDependencies}));
const sha=b=>createHash('sha256').update(b).digest('hex');
test('Easy Save ZIP to native synchronization, later quiet edit and recovery',async()=>{
 const legacy=verifyLegacyCheckout(process.env.NAXX_PINNED_REPLAY_ROOT),modular=verifyModularCheckout(process.env.NAXX_PINNED_MODULAR_ROOT),native=verifyNativeCheckout(process.env.NAXX_PINNED_NATIVE_ROOT);
 const old=require(path.join(legacy,'tools/naxx-patch-manager/release-history.cjs')),routes=require(path.join(native,'assets/naxx-easy-save-routes.js'));
 const dir=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'naxx-native-sync-'));
 const env={...cleanEnv(),GIT_INDEX_FILE:path.join(dir,'index'),GIT_AUTHOR_NAME:'Synthetic Test',GIT_AUTHOR_EMAIL:'synthetic@example.invalid',GIT_COMMITTER_NAME:'Synthetic Test',GIT_COMMITTER_EMAIL:'synthetic@example.invalid',GIT_AUTHOR_DATE:'2027-01-02T00:00:00Z',GIT_COMMITTER_DATE:'2027-01-02T00:00:00Z'};
 const git=(args,input)=>execFileSync('git',args,{cwd:modular,env,input,timeout:60000,maxBuffer:64*1024*1024,stdio:['pipe','pipe','pipe']});
 const str=(args,input)=>git(args,input).toString('utf8').trim();
 const make=(base,files,label)=>{
  git(['read-tree',base]);
  for(const f of files){
   const blob=str(['hash-object','-w','--stdin'],Buffer.isBuffer(f.bytes)?f.bytes:Buffer.from(f.text,'utf8'));
   git(['update-index','--add','--cacheinfo','100644,'+blob+','+f.path]);
  }
  return str(['commit-tree',str(['write-tree']),'-p',base],label+'\n');
 };
 const read=(commit,p)=>git(['show',commit+':'+p]).toString('utf8');
 try{
  const list=old.listCurrentTargets('historical-1.0.6.8.4',[]),target=list.targets.find(t=>t.editable);assert.ok(target);
  const draft={sourceCommit:list.sourceCommit,releaseId:list.releaseId,editId:'12345678-1234-4234-8234-123456789ab0',corrections:[{target:target.target,previousSha256:target.descriptionSha256,description:'Synthetic legacy correction'}],additions:[]};
  const first=old.prepareCurrentEdit(draft,[]),predecessor=make(LEGACY.sourceBaseline,first.files,'Synthetic legacy edit');
  const originalRecord={operation:'edit',draft,review:null,assetApproval:approval(first),receipt:{status:'verified-live',baselineCommit:list.sourceCommit,deploymentCommit:predecessor,manifestSha256:first.manifestSha256,observedFiles:old.fileDigests(first),reference:'Synthetic only'}};
  const journalRoot=path.join(dir,'journal');createJournal(journalRoot);
  const options={legacyRoot:legacy,modularRoot:modular,nativeRoot:native},journal=openJournal(journalRoot,options);
  const initial=journal.appendPublication(genesis,originalRecord),transition=prepareTransition(initial.history,initial.head,legacy,modular);
  const migratedCommit=make(predecessor,transition.files,'Synthetic modular transition');
  const event={operation:'source-transition',engine:MODULAR,review:{manifest:transition.manifest,manifestSha256:transition.manifestSha256},assetApproval:approval(transition),receipt:receipt(transition,migratedCommit)};
  const migrated=journal.appendSourceTransition(initial.head,event),oldSnapshot=journal.exportSnapshot(migrated.head);
  // Exercise real accepted native export shapes without publishing the
  // synthetic title or logging native HTML/data.
  const files=Object.fromEntries([...Object.values(routes.ROUTES),...Object.values(routes.NOTES)].map(p=>[p,read(migratedCommit,p)]));
  let updates;
  try{
   const before=routes.parse(files['site-content.html']).data,after=structuredClone(before);
   assert.ok(typeof before.siteTitle==='string'&&before.siteTitle.length>0);
   after.siteTitle=before.siteTitle+' — synthetic sync';
   updates=routes.plan({route:'main',files,before,after}).files.map(f=>({...f,beforeSha256:sha(files[f.path])}));
  }catch{throw Error('Actual native baseline cannot produce a shared-title Easy Save fixture');}
  assert.equal(updates.length,3);
  const direct=prepareNativeSync({journalHead:migrated.head,sourceCommit:migratedCommit,updates},migrated.history,legacy,modular,native);
  const baseFiles=Object.fromEntries(updates.map(f=>[f.path,{gitBlob:str(['rev-parse',migratedCommit+':'+f.path])}]));
  const entries=routes.packageEntries({files:updates},{repository:'CosmicCuddle/Naxxramas-Resource-Hub',branch:'main',baseCommit:migratedCommit,baseFiles});
  const zipBytes=Buffer.from(await (await archive(entries)).arrayBuffer());
  const intake={zipBytes,journalRoot,expectedHead:migrated.head,expectedManifest:oldSnapshot.manifestSha256,expectedSourceCommit:migratedCommit,...options};
  assert.throws(()=>reviewZip({...intake,expectedManifest:'0'.repeat(64)}),/trusted manifest/);
  assert.throws(()=>reviewZip({...intake,expectedSourceCommit:predecessor}),/no longer current/);
  const prepared=reviewZip(intake),review=prepared.review;
  assert.equal(prepared.zipSha256,sha(zipBytes));assert.equal(prepared.canPublish,false);
  assert.equal(review.manifestSha256,direct.manifestSha256);
  assert.deepEqual(review.manifest,direct.manifest);
  assert.deepEqual(journal.exportSnapshot(migrated.head),oldSnapshot,'ZIP review must preserve journal bytes');
  assert.equal(review.manifest.nativeChanges.length,3);assert.equal(review.manifest.derivedChanges.length,2);
  assert.equal(review.manifest.beforeArchiveSha256,review.manifest.afterArchiveSha256);
  assert.equal(review.manifest.announcement,'suppressed-infrastructure');
  assert.equal(review.canPublish,false);assert.equal(review.canAppend,false);assert.equal(review.canAnnounce,false);
  const syncCommit=make(migratedCommit,review.files,'Synthetic native synchronization');
  const evidence=verifyNativeCommit(modular,review,syncCommit);
  assert.deepEqual(evidence.changedFiles,review.manifest.changes);
  const record={operation:'native-source-sync',engine:NATIVE,review:{manifest:review.manifest,manifestSha256:review.manifestSha256},assetApproval:approval(review),receipt:receipt(review,syncCommit)};
  assert.throws(()=>journal.appendNativeSync(initial.head,record),/head conflict/);
  assert.throws(()=>journal.appendPublication(migrated.head,record),/dedicated source transition event/);
  const unrelated=make(migratedCommit,[...review.files,{path:'unreviewed-test.txt',text:'unreviewed'}],'Synthetic unrelated change');
  assert.throws(()=>verifyNativeCommit(modular,review,unrelated),/tree diff/);
  const beforeRefusal=journal.exportSnapshot(migrated.head);
 const bad=structuredClone(record);bad.receipt.observedFiles[0].sha256='0'.repeat(64);
 // Prove this is a receipt-only mutation and reaches the intended guard.
 assert.equal(sha(JSON.stringify(bad.review.manifest)),review.manifestSha256);
 assert.throws(()=>journal.appendNativeSync(migrated.head,bad),/inventory differs/);
 const badReview=structuredClone(record);badReview.review.manifest.inventory[0].sha256='0'.repeat(64);
 assert.deepEqual(badReview.receipt,record.receipt);
 assert.throws(()=>journal.appendNativeSync(migrated.head,badReview),/Native synchronization manifest differs from replay/);
 assert.deepEqual(journal.exportSnapshot(migrated.head),beforeRefusal,'Rejected records must not change the journal');
  const synced=journal.appendNativeSync(migrated.head,record);
  assert.equal(synced.sequence,3);assert.equal(synced.ledger.length,0);
  assert.equal(synced.baseline.sourceCommit,syncCommit);assert.deepEqual(synced.baseline.publishedVersions,migrated.baseline.publishedVersions);
  assert.throws(()=>openJournal(journalRoot,{legacyRoot:legacy,modularRoot:modular}).read(synced.head),/pinned v4 checkout/);
  const current=listTargets(list.releaseId,synced.history,legacy,modular,native),now=current.targets.find(t=>t.target===target.target);
  const quiet={sourceCommit:syncCommit,releaseId:list.releaseId,editId:'12345678-1234-4234-8234-123456789ab1',corrections:[{target:target.target,previousSha256:now.descriptionSha256,description:'Synthetic post-sync correction'}],additions:[]};
  const edited=preparePublication('edit',quiet,null,synced.history,legacy,modular,native);
  assert.equal(edited.manifest.sourceCommit,syncCommit);
  assert.deepEqual(edited.manifest.nativeDependencies,review.manifest.nativeDependencies);
  assert.ok(!edited.manifest.changes.some(f=>f.path.startsWith('patch-notes/data/shell/')||f.path==='patch-notes/index.html'||f.path.startsWith('patch-notes/data/media/')));
  const loader=edited.files.find(f=>f.path==='patch-notes/index.html');assert.ok(loader&&sha(loader.text)===review.manifest.inventory.find(f=>f.path===loader.path).sha256);
  const editCommit=make(syncCommit,edited.files,'Synthetic later quiet edit');
  const editRecord={operation:'edit',engine:MODULAR,draft:quiet,review:null,assetApproval:approval(edited),receipt:receipt(edited,editCommit)};
  const saved=journal.appendPublication(synced.head,editRecord),snapshot=journal.exportSnapshot(saved.head);
  assert.equal(saved.sequence,4);assert.equal(saved.ledger.length,0);
  assert.deepEqual(snapshot.files.slice(0,oldSnapshot.files.length),oldSnapshot.files);
  const restore=path.join(dir,'restore');materializeSnapshot(snapshot,saved.head,snapshot.manifestSha256,restore,options);
  assert.deepEqual(openJournal(restore,options).read(saved.head),saved);
  assert.equal(publicationBaseline(saved.history,legacy,modular,native).sourceCommit,editCommit);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

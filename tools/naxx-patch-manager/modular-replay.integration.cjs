'use strict';
// Disposable synthetic history. Never use a real private journal or write
// refs. The test creates temporary Git objects with an isolated index.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const {LEGACY,verifyLegacyCheckout}=require('./replay-engine-registry.cjs');
const {MODULAR,verifyModularCheckout,cleanEnv}=require('./modular-engine-registry.cjs');
const {prepareTransition,publicationBaseline,preparePublication,listTargets}=require('./modular-publication-replay.cjs');
const {createJournal,openJournal,genesis,materializeSnapshot}=require('./publication-journal.cjs');
const approval=c=>({manifestSha256:c.manifestSha256,ownerReference:'Synthetic only',confirmed:true});
function receipt(c,commit){return {deploymentCommit:commit,parents:[c.manifest.sourceCommit],manifestSha256:c.manifestSha256,changedFiles:c.manifest.changes,observedFiles:c.manifest.inventory,checkedDependencies:c.manifest.nativeDependencies};}
function editFor(list,target,id,description){return {sourceCommit:list.sourceCommit,releaseId:list.releaseId,editId:id,corrections:[{target:target.target,previousSha256:target.descriptionSha256,description}],additions:[]};}
test('pinned modular replay preserves original receipts through transition, edit and first release',()=>{
 const legacy=verifyLegacyCheckout(process.env.NAXX_PINNED_REPLAY_ROOT),modular=verifyModularCheckout(process.env.NAXX_PINNED_MODULAR_ROOT);
 const load=n=>require(path.join(legacy,'tools/naxx-patch-manager',n));
 const old=load('release-history.cjs'),model=load('draft-model.cjs'),{prepareCandidate}=load('publication-review.cjs');
 const dir=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'naxx-modular-replay-'));
 const env={...cleanEnv(),GIT_INDEX_FILE:path.join(dir,'index'),GIT_AUTHOR_NAME:'Synthetic Test',GIT_AUTHOR_EMAIL:'synthetic@example.invalid',GIT_COMMITTER_NAME:'Synthetic Test',GIT_COMMITTER_EMAIL:'synthetic@example.invalid',GIT_AUTHOR_DATE:'2027-01-01T00:00:00Z',GIT_COMMITTER_DATE:'2027-01-01T00:00:00Z'};
 const git=(args,input)=>execFileSync('git',args,{cwd:modular,env,input,encoding:'utf8',timeout:30000,maxBuffer:64*1024*1024,stdio:['pipe','pipe','pipe']}).trim();
 try{
  const list=old.listCurrentTargets('historical-1.0.6.8.4',[]),target=list.targets.find(t=>t.editable);assert.ok(target);
  const edit=editFor(list,target,'12345678-1234-4234-8234-123456789abc','Synthetic old-engine correction');
  const first=old.prepareCurrentEdit(edit,[]);
  // Build an exact original-engine successor object. No branch or worktree
  // modification, and the isolated index is removed after this test.
  git(['read-tree',LEGACY.sourceBaseline]);
  for(const f of first.files){
   const blob=git(['hash-object','-w','--stdin'],f.text);
   git(['update-index','--cacheinfo','100644,'+blob+','+f.path]);
  }
  const tree=git(['write-tree']),predecessor=git(['commit-tree',tree,'-p',LEGACY.sourceBaseline], 'Synthetic predecessor\n');
  const originalRecord={operation:'edit',draft:edit,review:null,assetApproval:approval(first),receipt:{status:'verified-live',baselineCommit:list.sourceCommit,deploymentCommit:predecessor,manifestSha256:first.manifestSha256,observedFiles:old.fileDigests(first),reference:'Synthetic only'}};
  const journalRoot=path.join(dir,'journal');createJournal(journalRoot);
  const options={legacyRoot:legacy,modularRoot:modular},journal=openJournal(journalRoot,options);
  const initial=journal.appendPublication(genesis,originalRecord);
  const prefix=initial.history,originalBytes=JSON.stringify(prefix),prefixSnapshot=journal.exportSnapshot(initial.head);
  const transition=prepareTransition(prefix,initial.head,legacy,modular);
  assert.equal(transition.manifest.engine.commit,MODULAR.commit);
  assert.equal(transition.manifest.sourceCommit,predecessor);
  assert.equal(transition.manifest.beforeArchiveSha256,transition.manifest.afterArchiveSha256);
  assert.equal(transition.manifest.inventory.length,88);
  assert.equal(transition.manifest.nativeDependencies.length,9);
  const event={operation:'source-transition',engine:MODULAR,review:{manifest:transition.manifest,manifestSha256:transition.manifestSha256},assetApproval:approval(transition),receipt:receipt(transition,'b'.repeat(40))};
  assert.throws(()=>journal.appendSourceTransition(genesis,event),/head conflict/);
  const migrated=journal.appendSourceTransition(initial.head,event);
  assert.equal(migrated.sequence,2);assert.equal(migrated.ledger.length,0);
  assert.throws(()=>openJournal(journalRoot,{legacyRoot:legacy}).read(migrated.head),/pinned v3 checkout/);
  const history=[...migrated.history];
  const baseline=publicationBaseline(history,legacy,modular);
  assert.equal(baseline.sourceCommit,'b'.repeat(40));assert.equal(baseline.publishedVersions.length,7);
  const current=listTargets(list.releaseId,history,legacy,modular),now=current.targets.find(t=>t.target===target.target);
  assert.equal(now.description,edit.corrections[0].description);
  const quiet=editFor(current,now,'12345678-1234-4234-8234-123456789abd','Synthetic modular correction');
  const edited=preparePublication('edit',quiet,null,history,legacy,modular);
  assert.equal(edited.manifest.announcement,'suppressed-edit');
  assert.ok(edited.manifest.changes.length>0&&edited.manifest.changes.length<transition.manifest.changes.length);
  assert.ok(edited.manifest.retained.some(f=>f.path.startsWith('patch-notes/data/releases/')));
  assert.ok(edited.manifest.changes.every(f=>!f.path.startsWith('patch-notes/data/media/')));
  const editRecord={operation:'edit',engine:MODULAR,draft:quiet,review:null,assetApproval:approval(edited),receipt:receipt(edited,'d'.repeat(40))};
  const savedEdit=journal.appendPublication(migrated.head,editRecord);
  assert.equal(savedEdit.sequence,3);history.push(editRecord);
  assert.throws(()=>preparePublication('edit',quiet,null,history,legacy,modular),/Duplicate edit/);
  const updated=publicationBaseline(history,legacy,modular);
  let draft=model.createDraft({version:'1.0.7.0.0',title:'Synthetic release',entryDate:'2027-01-01'});
  draft=model.editRelease(draft,0,{updateType:'server',classifications:['Gameplay']});
  draft=model.addChange(draft,1,{title:'Synthetic heading',description:'Synthetic modular release content',primaryCategoryId:'general',updateType:'server',changeType:'Fixed'});
  const reviewed={candidateSha256:prepareCandidate(draft,updated).candidateSha256,ownerReference:'Synthetic only',confirmed:true};
  const published=preparePublication('first-publication',draft,reviewed,history,legacy,modular);
  assert.equal(published.manifest.announcement,'requires-separate-approval');
  assert.ok(published.files.some(f=>f.path.startsWith('patch-notes/data/releases/')&&f.text?.includes('Synthetic modular release content')));
  assert.ok(published.files.some(f=>f.path.startsWith('patch-notes/data/releases/')&&f.text?.includes(quiet.corrections[0].description)));
  assert.ok(edited.manifest.inventory.every(f=>published.manifest.inventory.some(x=>x.path===f.path&&(x.path.startsWith('patch-notes/data/')?x.sha256===f.sha256:true))));
  const releaseRecord={operation:'first-publication',engine:MODULAR,draft,review:reviewed,assetApproval:approval(published),receipt:receipt(published,'e'.repeat(40))};
  const saved=journal.appendPublication(savedEdit.head,releaseRecord);history.push(releaseRecord);
  assert.equal(saved.sequence,4);assert.equal(saved.ledger.length,0);
  assert.throws(()=>journal.reserveAnnouncement(saved.head,{manifestSha256:published.manifestSha256,deploymentCommit:'e'.repeat(40),ownerReference:'Synthetic only',confirmed:true}),/unapproved versioned/);
  const snapshot=journal.exportSnapshot(saved.head);
  assert.deepEqual(snapshot.files.slice(0,prefixSnapshot.files.length),prefixSnapshot.files);
  const restoredRoot=path.join(dir,'restored');materializeSnapshot(snapshot,saved.head,snapshot.manifestSha256,restoredRoot,options);
  assert.deepEqual(openJournal(restoredRoot,options).read(saved.head),saved);
  const final=publicationBaseline(history,legacy,modular);assert.equal(final.sourceCommit,'e'.repeat(40));assert.equal(final.publishedVersions.length,8);
  assert.equal(JSON.stringify(history.slice(0,1)),originalBytes);
  const bad=structuredClone(history);bad.at(-1).receipt.observedFiles[0].sha256='0'.repeat(64);
  assert.throws(()=>publicationBaseline(bad,legacy,modular),/inventory differs/);
  const wrongEngine=structuredClone(history);wrongEngine[1].engine.commit='0'.repeat(40);
  assert.throws(()=>publicationBaseline(wrongEngine,legacy,modular),/Unknown modular/);
  assert.throws(()=>publicationBaseline([...history,event],legacy,modular),/Invalid modular publication record/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

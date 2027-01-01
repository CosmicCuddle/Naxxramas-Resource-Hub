'use strict';
// Executed by the trusted registry in a clean detached v1 checkout.
// Run the original full history verifier before exposing its reconstructed
// archive/asset state. Never write private text to a log or accept an asserted
// projection from the caller. Output is private IPC only.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
function reconstruct(history,root){
 const load=name=>require(path.join(root,'tools/naxx-patch-manager',name));
 const {publicationBaseline,fileDigests}=load('release-history.cjs');
 const {acceptedArchive,buildArchiveReview,splitPayload,LIVE}=load('archive-publication-review.cjs');
 const {buildQuietEdit}=load('quiet-edit-review.cjs');
 const {buildCurrentEdit}=load('current-edit-review.cjs');
 const {render}=require(path.join(root,'tools/website-revamp/native-render.cjs'));
 const baseline=publicationBaseline(history);
 let state={...acceptedArchive(),sourceCommit:LIVE,searchRepaired:false};
 for(const e of history){
  const built=e.operation==='historical-edit'?buildQuietEdit(e.draft):e.operation==='edit'?buildCurrentEdit(e.draft,state):buildArchiveReview(e.draft,e.review,state);
  const {result,projection}=built;
  assert.equal(result.manifestSha256,e.receipt.manifestSha256);
  assert.deepEqual(fileDigests(result),e.receipt.observedFiles);
  const originals=result.files.map(f=>f.text);
  const preview=splitPayload(originals[0],'const inputs=','; if(typeof __naxxPatchSearchData');
  const presentation=splitPayload(originals[1],'}),archive=',';const injectGlobalSearch=');
  assert.deepEqual(preview.value,{html:render(projection)});
  state={original:projection,originals,preview,presentation,sourceCommit:e.receipt.deploymentCommit,searchRepaired:true};
 }
 assert.deepEqual(baseline,{sourceCommit:state.sourceCommit,publishedVersions:state.original.releases.map(r=>r.version)});
 return {baseline,projection:state.original,publicHtml:state.preview.value.html,publicAssets:[...state.originals],searchRepaired:state.searchRepaired,assets:['patch-notes/preview.js','patch-notes/presentation.js'].map((p,i)=>({path:p,sha256:createHash('sha256').update(state.originals[i],'utf8').digest('hex')}))};
}
if(require.main===module){
 try{
  const request=JSON.parse(fs.readFileSync(0,'utf8')),root=process.cwd();
  if(Array.isArray(request))process.stdout.write(JSON.stringify(reconstruct(request,root)));
  else{
   assert.ok(request&&Object.keys(request).sort().join(',')==='expectedHead,journalRoot');
   assert.ok(typeof request.journalRoot==='string'&&path.isAbsolute(request.journalRoot)&&typeof request.expectedHead==='string'&&/^[a-f0-9]{64}$/.test(request.expectedHead));
   const {openJournal}=require(path.join(root,'tools/naxx-patch-manager/publication-journal.cjs'));
   const journal=openJournal(request.journalRoot),snapshot=journal.read(request.expectedHead);
   const reconstructed=reconstruct(snapshot.history,root);
   assert.deepEqual(reconstructed.baseline,snapshot.baseline);
   const checked=journal.read(request.expectedHead);
   assert.equal(checked.sequence,snapshot.sequence);
   process.stdout.write(JSON.stringify({journalHead:snapshot.head,sequence:snapshot.sequence,...reconstructed}));
  }
 }catch{
  process.stderr.write('Pinned archive reconstruction refused.\n');
  process.exitCode=1;
 }
}
module.exports={reconstruct};

'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),cp=require('node:child_process');
const m=require('./draft-model.cjs'),{loadArchive}=require('./historical-adapter.cjs'),{prepareCandidate}=require('./publication-review.cjs'),{prepareArchiveReview,splitPayload,repairSearchHandlers,LIVE}=require('./archive-publication-review.cjs');
const {matchChanges}=require('../website-revamp/change-search.cjs');
const {matchRecords}=require('../website-revamp/display-search.cjs');
const {mergeIndex}=require('../website-revamp/global-search-adapter.cjs');
const baseline={sourceCommit:LIVE,publishedVersions:loadArchive().approved.releases.map(r=>r.version)};
function fixture(){
 let d=m.createDraft({version:'1.0.7.0.0',title:'Synthetic new release',entryDate:'2026-12-28'});
 d=m.editRelease(d,0,{updateType:'server',classifications:['Gameplay']});
 d=m.acceptTextImport(d,1,m.previewTextImport('# Fixture heading\nPRIVATE ORIGINAL MARKER'));
 return m.editChange(d,2,d.changeIds[0],{description:'Synthetic reviewed body <script>not executed</script>',primaryCategoryId:'general',updateType:'server',changeType:'Fixed'});
}
const approve=d=>({candidateSha256:prepareCandidate(d,baseline).candidateSha256,ownerReference:'Synthetic review',confirmed:true});
test('accepted live archive candidate preserves original code and historical targets',()=>{
 const d=fixture(),a=approve(d),before=structuredClone(d),result=prepareArchiveReview(d,a);
 assert.deepEqual(d,before);assert.equal(result.canPublish,false);assert.equal(result.canAnnounce,false);
 assert.equal(result.manifest.historicalReleaseCount,7);assert.ok(result.manifest.historicalAnchorCount>300);
 assert.deepEqual(result.files.map(f=>f.path),['patch-notes/preview.js','patch-notes/presentation.js']);
 assert.deepEqual(result,prepareArchiveReview(d,a));
 const boundaries=[['const inputs=','; if(typeof __naxxPatchSearchData'],['}),archive=',';const injectGlobalSearch=']];
 for(let i=0;i<2;i++){
  const f=result.files[i],old=cp.execFileSync('git',['show',LIVE+':'+f.path],{encoding:'utf8',maxBuffer:32*1024*1024});
  const prior=splitPayload(old,...boundaries[i]),next=splitPayload(f.text,...boundaries[i]);
  assert.equal(prior.before,next.before);assert.equal(i===0?repairSearchHandlers(prior.after):prior.after,next.after);assert.notEqual(f.baselineSha256,f.candidateSha256);
  assert.ok(!f.text.includes('PRIVATE ORIGINAL MARKER'));assert.ok(!f.text.includes('Synthetic review"'));new vm.Script(f.text);
 }
 const p=splitPayload(result.files[0].text,...boundaries[0]).value.html;
 assert.ok(p.includes('Synthetic reviewed body &lt;script&gt;not executed&lt;/script&gt;'));assert.ok(!p.includes('<script>not executed'));
 assert.ok(p.includes('id="warlock-wrack"'));assert.ok(p.includes('id="historical-1.0.6.8.4"'));
 const search=splitPayload(result.files[1].text,...boundaries[1]).value;
 assert.equal(search.releases.length,8);
 // Fixture heading does not occur in the reviewed description or release title.
 const hits=matchRecords(search,{query:'Fixture heading'});
 assert.ok(hits.some(r=>r.target==='draft-record-'+d.id));
 const global=mergeIndex([],search).filter(r=>r.target==='draft-record-'+d.id);
 assert.equal(global.length,1);
 assert.ok(global[0].haystack.includes('fixture heading'));
 assert.ok(!global[0].haystack.includes('private original marker'));
 assert.equal(matchChanges(search,{query:'Synthetic reviewed body',category:'general',updateType:'server'})[0].target,'draft-change-'+d.changeIds[0]);
 assert.ok(matchChanges(search,{query:'Wrack'}).some(c=>c.target==='warlock-wrack'));
});
test('archive review refuses stale approval or unreviewed release',()=>{
 const d=fixture(),a=approve(d);
 assert.throws(()=>prepareArchiveReview(m.editRelease(d,d.draftRevision,{title:'Changed'}),a),/changed/);
 assert.throws(()=>prepareArchiveReview(d,{...a,confirmed:false}),/Explicit/);
 assert.throws(()=>splitPayload('x','const inputs=',';'),/boundary/);
});

// The generated presentation contains other archive parameters in function defaults.
test('payload boundary distinguishes the top-level archive assignment from function parameters',()=>{
 const source='(function(){const helper=(function(){return 1;}),archive={"x":1};const injectGlobalSearch=(function f(html,archive=data()){return html;});})();';
 assert.throws(()=>splitPayload(source,',archive=',';const injectGlobalSearch='),/boundary/);
 const parsed=splitPayload(source,'}),archive=',';const injectGlobalSearch=');
 assert.deepEqual(parsed.value,{x:1});
 assert.equal(parsed.before+JSON.stringify(parsed.value)+parsed.after,source);
});

test('search handler correction is exact and refuses missing or repeated markers',()=>{
 const before="panel.addEventListener('input',()=>refresh());panel.addEventListener('change',()=>refresh());",after="panel.addEventListener('input',event=>{if(event.target===get('patch-query'))refresh();});panel.addEventListener('change',event=>{if(event.target.tagName==='SELECT')refresh();});";
 assert.equal(repairSearchHandlers('prefix'+before+'suffix'),'prefix'+after+'suffix');
 assert.throws(()=>repairSearchHandlers('unknown'),/Unexpected/);
 assert.throws(()=>repairSearchHandlers(before+before),/Unexpected/);
 assert.ok(require('node:fs').readFileSync(require('node:path').join(__dirname,'../website-revamp/search-controls.cjs'),'utf8').includes(after));
});

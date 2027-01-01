'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto'),{execFileSync}=require('node:child_process'),path=require('node:path');
const {buildEnhancedSearchPreview}=require('./enhanced-search-preview.cjs');
const {splitPayload}=require('../naxx-patch-manager/archive-publication-review.cjs');
const {searchChanges,mergeChangeLevelGlobal}=require('./enhanced-search.cjs');
const LIVE='b07a9e2405d2a8af7041db07164b9a3c1eb01ea4';
const paths=['patch-notes/preview.js','patch-notes/presentation.js'];
const sha=t=>createHash('sha256').update(t,'utf8').digest('hex');
function fixture(){
 const publicAssets=paths.map(p=>execFileSync('git',['show',LIVE+':'+p],{cwd:path.resolve(__dirname,'../..'),encoding:'utf8',maxBuffer:16*1024*1024}));
 return {publicAssets,assets:paths.map((p,i)=>({path:p,sha256:sha(publicAssets[i])}))};
}
test('exact accepted public archive produces enhanced candidate with unchanged payload and valid JavaScript',()=>{
 const state=fixture(),candidate=buildEnhancedSearchPreview(state);
 assert.equal(candidate.canPublish,false);
 assert.equal(candidate.canAnnounce,false);
 assert.deepEqual(candidate.files.map(f=>f.path),paths);
 for(const [i,f] of candidate.files.entries()){
  assert.equal(f.baselineSha256,state.assets[i].sha256);
  assert.equal(f.candidateSha256,sha(f.text));
  assert.notEqual(f.baselineSha256,f.candidateSha256);
  assert.doesNotThrow(()=>new Function(f.text));
 }
 const original=splitPayload(state.publicAssets[1],'}),archive=',';const injectGlobalSearch=').value;
 const next=splitPayload(candidate.files[1].text,'}),archive=',';const injectGlobalSearch=').value;
 assert.deepEqual(next,original);
 assert.equal(searchChanges(next).length,331);
 assert.ok(searchChanges(next,{query:'spell id 14251'}).some(r=>r.title.includes('Riposte')));
 assert.ok(searchChanges(next,{query:'ripotse'}).some(r=>r.title.includes('Riposte')));
 assert.ok(searchChanges(next,{query:'DM'}).some(r=>r.title.includes('Dire Maul')));
 const global=mergeChangeLevelGlobal([{section:'Optional Patches',title:'Optional retained'}],next);
 assert.equal(global.length,333);
 assert.equal(global[0].title,'Optional retained');
 const html=splitPayload(candidate.files[0].text,'const inputs=','; if(typeof __naxxPatchSearchData').value.html;
 assert.ok(next.changes.every(c=>html.includes('id="'+c.target+'"')));
});
test('changed original bytes or unknown wrapper are rejected before candidate generation',()=>{
 const state=fixture();
 assert.throws(()=>buildEnhancedSearchPreview({...state,publicAssets:[state.publicAssets[0]+';',state.publicAssets[1]]}),/hash differs/);
 const bad=structuredClone(state);bad.publicAssets[0]=bad.publicAssets[0].replace('function matchChanges(','function differentMatcher(');bad.assets[0].sha256=sha(bad.publicAssets[0]);
 assert.throws(()=>buildEnhancedSearchPreview(bad),/unique original/);
});

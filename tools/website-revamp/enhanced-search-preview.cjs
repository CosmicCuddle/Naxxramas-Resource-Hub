'use strict';
// Read-only candidate assembly. Reuse exact accepted public assets; preserve
// renderer, public payloads, navigation and original publication engine.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {matchChanges}=require('./change-search.cjs');
const {mergeIndex}=require('./global-search-adapter.cjs');
const {searchChanges,mergeChangeLevelGlobal}=require('./enhanced-search.cjs');
const {splitPayload}=require('../naxx-patch-manager/archive-publication-review.cjs');
const sha=t=>createHash('sha256').update(t,'utf8').digest('hex');
function replaceOnce(text,before,after){
 assert.equal(text.split(before).length,2,'Expected unique original search function');
 return text.replace(before,()=>after);
}
function buildEnhancedSearchPreview({publicAssets,assets}){
 assert.ok(Array.isArray(publicAssets)&&publicAssets.length===2&&Array.isArray(assets)&&assets.length===2,'Verified original assets required');
 const paths=['patch-notes/preview.js','patch-notes/presentation.js'];
 for(let i=0;i<paths.length;i++){
  assert.equal(assets[i].path,paths[i]);assert.equal(sha(publicAssets[i]),assets[i].sha256,'Original public asset hash differs');
 }
 const beforePreview=splitPayload(publicAssets[0],'const inputs=','; if(typeof __naxxPatchSearchData');
 const beforeSearch=splitPayload(publicAssets[1],'}),archive=',';const injectGlobalSearch=');
 // The existing controls remain single-select in this first browser candidate.
 // The enhanced engine already accepts multiple choices in each filter group.
 const matcher='function matchChanges(data,{query="",scope="archive",current=null,section=null,category="",updateType=""}={}){if(query.length>240||query.trim().split(/\\s+/).filter(Boolean).length>20)return [];return ('+searchChanges.toString()+')(data,{query,scope,current,sections:section?[section]:[],categories:category?[category]:[],updateTypes:updateType?[updateType]:[]});}';
 const outputs=[replaceOnce(publicAssets[0],matchChanges.toString(),matcher),replaceOnce(publicAssets[1],mergeIndex.toString(),mergeChangeLevelGlobal.toString())];
 assert.deepEqual(splitPayload(outputs[0],'const inputs=','; if(typeof __naxxPatchSearchData').value,beforePreview.value,'Rendered archive changed');
 assert.deepEqual(splitPayload(outputs[1],'}),archive=',';const injectGlobalSearch=').value,beforeSearch.value,'Accepted metadata changed');
 return {files:paths.map((p,i)=>({path:p,baselineSha256:assets[i].sha256,candidateSha256:sha(outputs[i]),text:outputs[i]})),canPublish:false,canAnnounce:false};
}
module.exports={buildEnhancedSearchPreview};

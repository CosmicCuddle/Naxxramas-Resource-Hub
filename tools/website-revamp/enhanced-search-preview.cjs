'use strict';
// Read-only candidate assembly. Reuse exact accepted public assets; preserve
// renderer, public payloads, navigation and original publication engine.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {matchChanges}=require('./change-search.cjs');
const {mergeIndex}=require('./global-search-adapter.cjs');
const {searchChanges,mergeChangeLevelGlobal}=require('./enhanced-search.cjs');
const {mount}=require('./search-controls.cjs');
const {injectGlobalSearch}=require('./global-search-hook.cjs');
const {rankGlobalResults,enhanceGlobalRanking}=require('./enhanced-global-ranking.cjs');
const {mountAdvanced}=require('./advanced-search-controls.cjs');
const {searchState}=require('./search-url-state.cjs');
const {bindLocalLinks}=require('./local-navigation.cjs');
const {mountPreview}=require('./preview-mount.cjs');
const {splitPayload}=require('../naxx-patch-manager/archive-publication-review.cjs');
const functionSource=fn=>Function.prototype.toString.call(fn).replace(/\r\n/g,'\n');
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
 // Preserve the actual accepted mount wrapper and repair only the lifecycle
 // and local URL handling needed for the new controls.
 const advanced='function mount(root,data,matchChanges){return ('+functionSource(mountAdvanced)+')(root,data,matchChanges,('+functionSource(searchState)+'));}';
 const disposeMount=functionSource(mountPreview).replace('let disconnect=()=>{},root;','let disconnect=()=>{},disposeSearch=()=>{},root;').replace('mountSearch(root,data,matcher);','disposeSearch=mountSearch(root,data,matcher)||(()=>{});').replace('}catch(e){disconnect();','}catch(e){disposeSearch();disconnect();').replace('disposed=true;disconnect();','disposed=true;disposeSearch();disconnect();');
 const links=functionSource(bindLocalLinks).replace('const page=new URL(doc.location.href),win=doc.defaultView,html=doc.documentElement;','const win=doc.defaultView,html=doc.documentElement;').replace('const url=new URL(link.href,page.href);','const page=new URL(win.location.href),url=new URL(link.href,page.href);').replace("for(const a of root.querySelectorAll('a[href^=\"#\"]')){","for(const a of root.querySelectorAll('a[href]')){").replace("const hash=a.getAttribute('href');\n   const url=new URL(page.href);\n   url.hash=hash;","const page=new URL(win.location.href),prior=new URL(a.getAttribute('href'),page.href);\n   if(prior.origin!==page.origin||prior.pathname!==page.pathname||!prior.hash)continue;\n   const url=new URL(page.href);url.hash=prior.hash;").replace("win.addEventListener('hashchange',revealHash);","win.addEventListener('hashchange',revealHash);\n win.addEventListener('naxx-patch-search-state',resolve);\n win.addEventListener('popstate',resolve);").replace("win.removeEventListener('hashchange',revealHash);","win.removeEventListener('hashchange',revealHash);win.removeEventListener('naxx-patch-search-state',resolve);win.removeEventListener('popstate',resolve);");
 let preview=replaceOnce(publicAssets[0],functionSource(mount),advanced);
 preview=replaceOnce(preview,functionSource(matchChanges),functionSource(searchChanges));
 preview=replaceOnce(preview,functionSource(mountPreview),disposeMount);
 preview=replaceOnce(preview,functionSource(bindLocalLinks),links);
 let presentation=replaceOnce(publicAssets[1],functionSource(mergeIndex),functionSource(mergeChangeLevelGlobal));
 const hook='function injectGlobalSearch(html,archive){return ('+functionSource(enhanceGlobalRanking)+')(('+functionSource(injectGlobalSearch)+')(html,archive),('+functionSource(rankGlobalResults)+'),('+functionSource(searchChanges)+'));}';
 presentation=replaceOnce(presentation,functionSource(injectGlobalSearch),hook);
 const outputs=[preview,presentation];
 assert.deepEqual(splitPayload(outputs[0],'const inputs=','; if(typeof __naxxPatchSearchData').value,beforePreview.value,'Rendered archive changed');
 assert.deepEqual(splitPayload(outputs[1],'}),archive=',';const injectGlobalSearch=').value,beforeSearch.value,'Accepted metadata changed');
 return {files:paths.map((p,i)=>({path:p,baselineSha256:assets[i].sha256,candidateSha256:sha(outputs[i]),text:outputs[i]})),canPublish:false,canAnnounce:false};
}
module.exports={buildEnhancedSearchPreview};

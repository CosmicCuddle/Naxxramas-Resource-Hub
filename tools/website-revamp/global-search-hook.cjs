'use strict';
const {mergeIndex,destination,data}=require('./global-search-adapter.cjs');
function injectGlobalSearch(html,archive=data()){
 const index='function buildGlobalSearchIndex(){';
 const open='function openGlobalSearchResult(index){';
 if(html.split(index).length!==2||html.split(open).length!==2)throw Error('Unexpected native global search functions');
 const json=JSON.stringify(archive).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
 // One shared, lazily initialized index for native global search and archive search.
 const hook='function __naxxPatchSearchData(){return __naxxPatchSearchData.cached||(__naxxPatchSearchData.cached='+json+');}\nfunction buildGlobalSearchIndex(){return ('+mergeIndex.toString()+')(__naxxOriginalGlobalIndex(),__naxxPatchSearchData());}\n';
 const selection='function openGlobalSearchResult(index){const result=globalSearchResultsCache[index];if(result&&result.kind==="unifiedPatch"){const url=('+destination.toString()+')(result,location.origin);closeGlobalSearch(true);location.assign(url);return;}return __naxxOriginalGlobalOpen(index);}\n';
 return html.replace(index,()=>hook+'function __naxxOriginalGlobalIndex(){').replace(open,()=>selection+'function __naxxOriginalGlobalOpen(index){');
}
module.exports={injectGlobalSearch};

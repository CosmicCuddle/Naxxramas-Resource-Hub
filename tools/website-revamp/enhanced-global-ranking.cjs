'use strict';
// Reuse the archive matcher for Patch Notes only. Native results retain
// their original matching and relative order. Exact patch matches outrank
// native substring matches; uncertain matches follow them.
function rankGlobalResults(rows,data,query,terms,nativeMatches,searchChanges){
 const q=String(query).trim();
 const patch=q.length<=240&&q.split(/\s+/).length<=20?searchChanges(data,{query:q}):[];
 const scores=new Map(patch.map(r=>[r.releaseId+'\0'+r.target,r]));
 const ranked=[];
 for(const [index,row] of rows.entries()){
  if(row.kind==='unifiedPatch'&&row.target){
   const hit=scores.get(row.releaseId+'\0'+row.target);
   if(hit)ranked.push({row,index,score:hit.score});
  }else if(nativeMatches(row.haystack,terms))ranked.push({row,index,score:70});
 }
 return ranked.sort((a,b)=>b.score-a.score||a.index-b.index).map(r=>r.row);
}
function enhanceGlobalRanking(html,ranker,matcher){
 const original='const matches =\n    buildGlobalSearchIndex()\n      .filter(result=>\n        globalSearchMatches(\n          result.haystack,\n          terms\n        )\n      )\n      .slice(0,50);';
 if(html.split(original).length!==2)throw Error('Unexpected native global ranking marker');
 const replacement='const matches = ('+ranker.toString()+')(buildGlobalSearchIndex(),__naxxPatchSearchData(),query,terms,globalSearchMatches,('+matcher.toString()+')).slice(0,50);';
 return html.replace(original,()=>replacement);
}
module.exports={rankGlobalResults,enhanceGlobalRanking};

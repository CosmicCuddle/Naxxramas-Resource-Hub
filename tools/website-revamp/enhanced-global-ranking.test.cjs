'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {searchChanges,mergeChangeLevelGlobal}=require('./enhanced-search.cjs');
const {rankGlobalResults,enhanceGlobalRanking}=require('./enhanced-global-ranking.cjs');
const changes=[
 {releaseId:'r1',version:'1.0.6.7',target:'spell',title:'Riposte',sections:['Patches'],category:'unknown',updateType:'unknown',haystack:'riposte spell id 14251'},
 {releaseId:'r2',version:'1.0.6.8',target:'item',title:'Item correction',sections:['Patches'],category:'unknown',updateType:'unknown',haystack:'item id 14251'},
 {releaseId:'r2',version:'1.0.6.8',target:'dm',title:'Dire Maul progression',sections:['Patches'],category:'unknown',updateType:'unknown',haystack:'dire maul'},
 {releaseId:'r1',version:'1.0.6.7',target:'vc',title:'Deadmines',sections:['Patches'],category:'unknown',updateType:'unknown',haystack:'deadmines'}];
const data={changes,categories:[['unknown','Unknown']],updateTypes:[['unknown','Unknown']],releases:[{id:'r2'},{id:'r1'}]};
const native=[{kind:'resource',section:'Optional Patches',title:'Optional',haystack:'riposte optional'},{kind:'resource',section:'Rules',title:'Rules',haystack:'riposte rules'}];
const rows=mergeChangeLevelGlobal(native,data);
const match=(haystack,terms)=>terms.every(t=>haystack.includes(t));
const run=q=>rankGlobalResults(rows,data,q,q.toLowerCase().split(/\s+/),match,searchChanges);
test('global exact, typed ID, typo and ambiguous alias results use archive ranking',()=>{
 assert.equal(run('riposte')[0].target,'spell');
 assert.deepEqual(run('spell id 14251').map(x=>x.target),['spell']);
 assert.deepEqual(run('ripotse').map(x=>x.target),['spell']);
 assert.deepEqual(new Set(run('DM').map(x=>x.target)),new Set(['dm','vc']));
 assert.deepEqual(run('VC').map(x=>x.target),['vc']);
});
test('unrelated native rows retain original order and original objects',()=>{
 assert.deepEqual(run('riposte').filter(x=>x.kind==='resource'),native);
 assert.deepEqual(run('rules'),[native[1]]);
 assert.deepEqual(run('x'.repeat(241)),[]);
});
test('global injection preserves native rendering limit and rejects unknown or repeated markers',()=>{
 const block='const matches =\n    buildGlobalSearchIndex()\n      .filter(result=>\n        globalSearchMatches(\n          result.haystack,\n          terms\n        )\n      )\n      .slice(0,50);';
 const out=enhanceGlobalRanking(block,rankGlobalResults,searchChanges);
 assert.ok(out.includes('rankGlobalResults')&&out.endsWith('.slice(0,50);'));
 assert.doesNotThrow(()=>new Function(out));
 assert.throws(()=>enhanceGlobalRanking('unrelated',rankGlobalResults,searchChanges),/marker/);
 assert.throws(()=>enhanceGlobalRanking(block+block,rankGlobalResults,searchChanges),/marker/);
});

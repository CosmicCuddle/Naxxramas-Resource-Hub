'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {searchChanges,mergeChangeLevelGlobal}=require('./enhanced-search.cjs');
const data={categories:[['dungeons','Dungeons'],['unknown','Unclassified'],['classes','Classes']],updateTypes:[['server','Server'],['unknown','Unknown']],releases:[{id:'r2',version:'1.0.6.8.4'},{id:'r1',version:'1.0.6.7'}],changes:[
 {releaseId:'r2',version:'1.0.6.8.4',target:'dire-maul',title:'Dire Maul progression',sections:['Patches'],category:'dungeons',updateType:'server',haystack:'dire maul progression'},
 {releaseId:'r1',version:'1.0.6.7',target:'deadmines',title:'Deadmines entrance',sections:['Change Notes'],category:'unknown',updateType:'unknown',haystack:'deadmines entrance'},
 {releaseId:'r2',version:'1.0.6.8.4',target:'spell-14251',title:'Riposte',sections:['Patches'],category:'classes',updateType:'server',haystack:'spell id 14251 riposte'},
 {releaseId:'r1',version:'1.0.6.7',target:'other',title:'Technical notes',sections:['Change Notes'],category:'unknown',updateType:'unknown',haystack:'spell id 142510 item id 14251'}]};
const targets=options=>searchChanges(data,options).map(r=>r.target);
test('DM remains ambiguous, VC narrows to Deadmines',()=>{
 assert.deepEqual(targets({query:'DM'}),['dire-maul','deadmines']);
 assert.deepEqual(targets({query:'VC'}),['deadmines']);
 assert.deepEqual(targets({query:'DM progression'}),['dire-maul']);
});
test('exact typed IDs cannot match different types or longer numbers',()=>{
 assert.deepEqual(targets({query:'spell ID 14251'}),['spell-14251']);
 assert.deepEqual(targets({query:'item ID 14251'}),['other']);
 assert.deepEqual(targets({query:'14251'}),['spell-14251','other']);
 assert.deepEqual(targets({query:'1425'}),[]);
 assert.deepEqual(targets({query:'spell-14251'}),['spell-14251']);
});
test('bounded typo tolerance ranks exact titles above similar ones',()=>{
 assert.deepEqual(targets({query:'ripotse'}),['spell-14251']);
 assert.equal(searchChanges(data,{query:'ripotse'})[0].matchKind,'similar-title');
 assert.equal(searchChanges(data,{query:'riposte'})[0].matchKind,'exact-title');
 assert.deepEqual(targets({query:'14252'}),[]);
});
test('OR within filters and AND across groups; unknown preserved',()=>{
 assert.deepEqual(targets({categories:['dungeons','classes'],sections:['Patches'],updateTypes:['server']}),['dire-maul','spell-14251']);
 assert.deepEqual(targets({categories:['unknown'],scope:'current',current:'r1'}),['deadmines','other']);
 assert.deepEqual(targets({versions:['r2'],scope:'current',current:'r1'}),[]);
 assert.throws(()=>targets({categories:['invented']}),/Invalid search filter/);
});
test('global search emits individual changes, retains unrelated rows, and preserves source data',()=>{
 const before=structuredClone(data),native=[{section:'Optional Patches',title:'Optional'},{section:'Rules',title:'Rules'},{section:'Patches',title:'Old duplicate'}];
 const merged=mergeChangeLevelGlobal(native,data);
 assert.deepEqual(merged.slice(0,2),native.slice(0,2));
 assert.deepEqual(merged.slice(3).map(r=>r.target),data.changes.map(r=>r.target));
 assert.deepEqual(data,before);
 assert.throws(()=>mergeChangeLevelGlobal([], {...data,changes:[...data.changes,data.changes[0]]}),/Duplicate/);
});

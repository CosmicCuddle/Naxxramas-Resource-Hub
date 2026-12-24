'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {mergeIndex,destination,data}=require('./global-search-adapter.cjs');
const archive=data();
test('preserves unrelated native results by identity and order',()=>{
 const native=[{section:'Optional Patches'},{section:'Patches'},{section:'Class Handbooks'},{section:'Change Notes'},{section:'Dungeon Handbooks'}];
 const merged=mergeIndex(native,archive);
 assert.deepEqual(merged.slice(0,3),[native[0],native[2],native[4]]);
 assert.equal(merged[0],native[0]);assert.equal(native.length,5);
});
test('replaces old patch results with one page and twelve historical records',()=>{
 const merged=mergeIndex([],archive);
 assert.equal(merged.length,13);
 assert.equal(merged.filter(r=>!r.target).length,1);
 assert.ok(merged.every(r=>r.kind==='unifiedPatch'));
});
test('indexes pilot text and canonical duplicate destination',()=>{
 const merged=mergeIndex([],archive);
 assert.ok(merged.some(r=>r.haystack.includes('wrack')&&r.haystack.includes('shadow mastery')));
 assert.equal(archive.records.find(r=>r.recordId==='rmtvuqejea1a5').target,'rmtvv1z9ifcoa');
});
test('canonical destination and unrelated fallback',()=>{
 assert.equal(destination({kind:'unifiedPatch',target:'rmv1303z7h8u6'},'https://offline.invalid'),'https://offline.invalid/Naxxramas-Resource-Hub/patch-notes/#rmv1303z7h8u6');
 assert.equal(destination({kind:'resource'},'https://offline.invalid'),null);
 assert.throws(()=>destination({kind:'unifiedPatch',target:'../bad'},'https://offline.invalid'));
});

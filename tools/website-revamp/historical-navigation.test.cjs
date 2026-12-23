'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {navigation}=require('./historical-navigation.cjs');
const n=navigation(),r=n.records;
test('all twelve records mapped without duplicate section IDs',()=>{
 assert.equal(r.length,12);
 const s=r.flatMap(x=>x.sections);
 assert.equal(s.length,330);assert.equal(new Set(s.map(x=>x.id)).size,s.length);
});
test('native heading inventory and index counts',()=>{
 assert.equal(r.flatMap(x=>x.headings).length,329);
 assert.equal(r.filter(x=>x.indexSource==='explicit').flatMap(x=>x.index).length,322);
 assert.equal(r.filter(x=>x.indexSource==='derived').flatMap(x=>x.index).length,9);
});
test('three known unmatched entries remain visible',()=>{
 assert.deepEqual(r.flatMap(x=>x.index.filter(i=>i.match==='unmatched').map(i=>i.label)),['MultiBot Bridge','PATCH 1.0.6.8.4 — PATCH NOTES','CHANGE 1.0.6.8.4 — SERVER UPDATE']);
});
test('malformed MultiBot heading is preserved verbatim',()=>{
 const row=r.find(x=>x.legacyId==='rmtsi6ey71kcx');
 assert.ok(row.sections.some(s=>s.text.includes('#MULTIBOT BRIDGE\n')));
 assert.equal(row.index.find(i=>i.label==='MultiBot Bridge').target,null);
});
test('all mapped index destinations exist',()=>{
 for(const row of r)for(const i of row.index)if(i.target)assert.ok(row.sections.some(s=>s.id===i.target));
 assert.equal(n.canPublish,false);
});

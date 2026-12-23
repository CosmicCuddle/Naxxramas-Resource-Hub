'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {build}=require('./pilot-candidate.cjs');
const {map}=require('./pilot-section-map.cjs');
const {inventory}=require('./pilot-anchors.cjs');
const candidate=build(), mapped=map(candidate), rows=inventory(candidate);
const titles={
 rmv1303z7h8u6:'PATCH 1.0.6.8.4 — PATCH NOTES',
 rmv12o4jgmo0k:'CHANGE 1.0.6.8.4 — SERVER UPDATE'
};
test('all native heading aliases resolve to unique preserved sections',()=>{
 const aliases=rows.flatMap(r=>r.headings);
 assert.equal(aliases.length,161);
 assert.equal(new Set(aliases.map(a=>a.legacyAnchor)).size,161);
 for(const a of aliases)assert.ok(mapped.sections.some(s=>s.id===a.target));
});
test('only the two known title labels lack native headings',()=>{
 for(const r of rows){
  assert.deepEqual(r.index.filter(i=>i.match==='unmatched').map(i=>i.label),[titles[r.legacyId]]);
  assert.ok(r.index.filter(i=>i.match!=='unmatched').every(i=>i.match==='exact'));
 }
});
test('title disposition preserves original introductory content',()=>{
 for(const r of rows){
  const intro=mapped.sections.find(s=>s.id===r.legacyId+'-part-0');
  assert.ok(intro);assert.equal(intro.heading,null);
  assert.ok(intro.text.includes(titles[r.legacyId]));
 }
});

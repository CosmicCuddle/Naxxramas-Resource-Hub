'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {build}=require('./pilot-candidate.cjs');
const {generate}=require('./unified-pilot.cjs');
const source=build(),release=generate(source);
test('unified release contains all original sections and records',()=>{
 assert.equal(release.groups.length,154);
 assert.equal(release.groups.flatMap(g=>g.sections).length,163);
 assert.deepEqual(release.originalRecords,source.records);
});
test('all 163 legacy aliases unique and resolvable',()=>{
 assert.equal(release.aliases.length,163);
 assert.equal(new Set(release.aliases.map(a=>a.legacyAnchor)).size,163);
 const targets=new Set(['release-index',...release.groups.flatMap(g=>g.sections.map(s=>s.id))]);
 for(const a of release.aliases)assert.ok(targets.has(a.target));
});
test('all original index labels preserved with explicit destinations',()=>{
 for(const r of release.indexes){
  const original=source.records.find(s=>s.original.id===r.legacyId).original;
  assert.deepEqual(r.items.map(i=>i.label),original.changeNoteIndex);
  assert.equal(r.items.filter(i=>i.match==='title-introduction').length,1);
  assert.equal(r.items[0].target,r.legacyId+'-part-0');
  assert.ok(r.items.every(i=>i.target));
 }
});
test('unexpected unmatched label fails closed',()=>{
 const changed=structuredClone(source);
 changed.records[0].original.changeNoteIndex.push('UNMATCHED FIXTURE ZZZ');
 assert.throws(()=>generate(changed));
});
test('historical release cannot publish or announce',()=>{
 assert.equal(release.canPublish,false);
 assert.equal(release.manifest.review.canPublish,false);
 assert.equal(release.manifest.announcement,'suppressed-historical');
 assert.equal(release.editorialReview,'pending');
});
test('deterministic generation',()=>assert.deepEqual(generate(source),release));

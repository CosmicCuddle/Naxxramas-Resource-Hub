'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {catalog}=require('./historical-catalog.cjs');
const c=catalog(),records=c.candidates.flatMap(r=>r.records);
const find=id=>records.find(r=>r.id===id);
test('seven labels and twelve distinct records with 28 occurrences',()=>{
 assert.equal(c.candidates.length,7);assert.equal(new Set(records.map(r=>r.id)).size,12);
 assert.equal(records.flatMap(r=>r.occurrences).length,28);
});
test('optional patches remain separate',()=>{
 assert.equal(c.optionalEvidence.length,6);
 assert.equal(new Set(c.optionalEvidence.map(o=>o.row.id)).size,2);
 assert.ok(c.optionalEvidence.every(o=>o.row.section==='Optional Patches'));
 assert.ok(records.every(r=>r.occurrences.every(o=>o.row.section!=='Optional Patches')));
});
test('cross-version duplicate remains two distinct source identities',()=>{
 const a=find('rmtvuqejea1a5'),b=find('rmtvv1z9ifcoa');
 assert.equal(a.occurrences[0].row.content,b.occurrences[0].row.content);
 assert.notEqual(a.occurrences[0].row.title,b.occurrences[0].row.title);
 assert.ok(c.candidates.filter(r=>r.flags.includes('cross-version-identical-content-review')).length===2);
});
test('old patch divergence remains explicit',()=>{
 const r=find('rmu1bziw3qjbe');
 for(const o of r.occurrences)assert.equal(o.row.isOldPatch,o.path==='patches/content.html');
 assert.ok(c.candidates.find(r=>r.version==='1.0.6.8.2').flags.includes('old-patch-flag-divergence'));
});
test('conflicting dates retained without canonical selection',()=>{
 assert.deepEqual(c.candidates.find(r=>r.version==='1.0.6.7').dates,['2026-09-01','2026-09-10']);
 assert.deepEqual(c.candidates.find(r=>r.version==='1.0.6.8.3').dates,['2026-09-18','2026-09-21']);
});
test('all original explicit index entries retained',()=>assert.equal(records.reduce((n,r)=>n+r.occurrences[0].row.changeNoteIndex.length,0),322));
test('all historical candidates remain nonpublishable',()=>{
 assert.equal(c.canPublish,false);
 assert.ok(c.candidates.every(r=>r.canPublish===false&&r.announcement==='suppressed-historical'));
});

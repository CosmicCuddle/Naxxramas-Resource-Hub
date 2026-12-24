'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {project}=require('./preview-projection.cjs');
const {display}=require('./approved-display.cjs');
const p=project(),before=structuredClone(p),d=display(p),rows=d.releases.flatMap(v=>v.records);
test('source projection unchanged',()=>assert.deepEqual(p,before));
test('duplicate body displayed only under approved version',()=>{
 const old=rows.find(r=>r.id==='rmtvuqejea1a5'),canonical=rows.find(r=>r.id==='rmtvv1z9ifcoa');
 assert.equal(old.sections.length,0);assert.equal(old.displayReference.recordId,canonical.id);
 assert.equal(canonical.provenance[0].recordId,old.id);assert.ok(canonical.sections.length);
 assert.equal(rows.length,12);
});
test('both historical dates retained',()=>{
 for(const v of ['1.0.6.7','1.0.6.8.3'])assert.equal(d.releases.find(r=>r.version===v).dates.length,2);
});
test('approved editorial groups retain eleven original source sections',()=>{
 const v=d.releases.find(r=>r.version==='1.0.6.8.4');
 assert.equal(v.editorialGroups.length,2);
 assert.equal(v.editorialGroups.flatMap(g=>g.sourceIds).length,11);
 assert.equal(v.records.flatMap(r=>r.sections).length,163);
});
test('three repaired navigation targets resolve',()=>{
 const repaired=rows.flatMap(r=>r.index.filter(i=>i.reviewTarget).map(i=>({r,i})));
 assert.equal(repaired.length,3);
 for(const {r,i} of repaired){assert.equal(i.displayTarget,i.reviewTarget);assert.ok(r.reviewDestinations.some(x=>x.id===i.displayTarget));}
});
test('historical downloads remain disabled and publication blocked',()=>{
 assert.equal(d.canPublish,false);assert.ok(rows.flatMap(r=>r.downloads).every(x=>x.enabled===false));
});

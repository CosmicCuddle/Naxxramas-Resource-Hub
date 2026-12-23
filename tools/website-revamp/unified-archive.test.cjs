'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {generate}=require('./unified-archive.cjs');
const {catalog}=require('./historical-catalog.cjs');
const c=catalog(),a=generate(c);
test('all seven versions and all original occurrences retained',()=>{
 assert.equal(a.releases.length,7);
 const records=a.releases.flatMap(v=>v.records);
 assert.equal(records.length,12);
 assert.equal(records.flatMap(r=>r.occurrences).length,28);
 assert.deepEqual(records.map(({navigation,...r})=>r),c.candidates.flatMap(v=>v.records));
});
test('all source sections reconstruct original text',()=>{
 const records=a.releases.flatMap(v=>v.records);
 assert.equal(records.flatMap(r=>r.navigation.sections).length,340);
 for(const r of records)for(const o of r.occurrences)assert.equal(r.navigation.sections.map(s=>s.text).join(''),o.row.content);
});
test('all navigation entries and review destinations retained',()=>{
 assert.equal(a.releases.flatMap(v=>v.records).flatMap(r=>r.navigation.index).length,331);
 assert.equal(a.releases.flatMap(v=>v.reviewDestinations).length,3);
});
test('editorial proposals only on pilot and source IDs resolve',()=>{
 const groups=a.releases.flatMap(v=>v.editorialGroups);
 assert.equal(groups.length,2);
 assert.equal(groups.flatMap(g=>g.sourceIds).length,11);
 assert.ok(a.releases.filter(v=>v.version!=='1.0.6.8.4').every(v=>!v.editorialGroups.length));
});
test('optional evidence unchanged and outside releases',()=>assert.deepEqual(a.optionalEvidence,c.optionalEvidence));
test('historical decisions remain pending and publication blocked',()=>{
 assert.equal(a.historicalDecisions.status,'pending-owner-review');
 assert.equal(a.historicalDecisions.decisions.length,4);
 assert.equal(a.canPublish,false);
 assert.ok(a.releases.every(v=>!v.canPublish&&v.announcement==='suppressed-historical'));
});
test('deterministic archive generation',()=>assert.deepEqual(generate(c),a));

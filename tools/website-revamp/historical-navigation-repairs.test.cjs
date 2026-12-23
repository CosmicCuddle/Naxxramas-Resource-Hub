'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {navigation}=require('./historical-navigation.cjs');
const {repair}=require('./historical-navigation-repairs.cjs');
const n=navigation(),r=repair(n);
test('three review destinations with valid source offsets',()=>{
 assert.equal(r.destinations.length,3);
 for(const d of r.destinations){
  const s=r.records.find(x=>x.legacyId===d.legacyId).sections.find(x=>x.id===d.sectionId);
  assert.ok(s.text.slice(d.offset).startsWith(d.kind==='display-heading'?'#MULTIBOT BRIDGE':d.label));
 }
});
test('original headings, sections and index mappings unchanged',()=>{
 assert.deepEqual(r.records.map(x=>({...x,index:x.index.map(({reviewTarget,reviewMatch,...i})=>i)})),n.records);
});
test('unexpected unmatched entries fail closed',()=>{
 const copy=structuredClone(n);copy.records[0].index.push({label:'unexpected',target:null,match:'unmatched'});
 assert.throws(()=>repair(copy));
});
test('publication remains disabled',()=>assert.equal(r.canPublish,false));

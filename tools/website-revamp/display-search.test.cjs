'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {display}=require('./approved-display.cjs');
const {searchDisplay}=require('./display-search.cjs');
const d=display();
test('all records discoverable',()=>assert.equal(searchDisplay(d).length,12));
test('old version resolves to canonical record',()=>{
 const r=searchDisplay(d,{scope:'current',current:'historical-1.0.6.7'}).find(r=>r.recordId==='rmtvuqejea1a5');
 assert.equal(r.target,'rmtvv1z9ifcoa');
});
test('canonical text searchable through old reference',()=>{
 const r=d.releases.flatMap(v=>v.records).find(r=>r.id==='rmtvv1z9ifcoa');
 const word=r.sections[0].text.match(/[a-zA-Z]{5,}/)[0];
 assert.ok(searchDisplay(d,{query:word,scope:'current',current:'historical-1.0.6.7'}).some(x=>x.recordId==='rmtvuqejea1a5'));
});
test('approved editorial text searchable',()=>assert.ok(searchDisplay(d,{query:'Wrack Shadow Mastery',scope:'current',current:'historical-1.0.6.8.4'}).length));
test('no matches returns empty results',()=>assert.deepEqual(searchDisplay(d,{query:'ZZZ_FIXTURE_NOT_PRESENT'}),[]));

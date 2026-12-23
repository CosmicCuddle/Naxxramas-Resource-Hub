'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {build}=require('./pilot-candidate.cjs');
const {map,split}=require('./pilot-section-map.cjs');
const candidate=build();
const result=map(candidate);
test('every source character survives in original order',()=>{
 for(const {original} of candidate.records){
  const parts=result.sections.filter(s=>s.legacyId===original.id);
  assert.equal(parts.map(s=>s.text).join(''),original.content);
  let end=0;for(const s of parts){assert.equal(s.start,end);end=s.end;}
  assert.equal(end,original.content.length);
 }
});
test('every section belongs to exactly one feature',()=>assert.deepEqual(Object.values(result.features).flat().sort(),result.sections.map(s=>s.id).sort()));
test('Wrack groups four original sections from both records',()=>{const ids=result.features['warlock-wrack'];assert.equal(ids.length,4);assert.equal(new Set(ids.map(x=>x.split('-part-')[0])).size,2);});
test('Rockbiter groups seven original sections from both records',()=>{const ids=result.features['shaman-rockbiter'];assert.equal(ids.length,7);assert.equal(new Set(ids.map(x=>x.split('-part-')[0])).size,2);});
test('preamble and CRLF preserved',()=>{const content='intro\r\n# Heading\r\nbody\r\n';assert.equal(split({id:'fixture',content}).map(s=>s.text).join(''),content);});
test('mapping remains nonpublishable',()=>{assert.equal(result.canPublish,false);assert.equal(result.anchorReview,'pending');});

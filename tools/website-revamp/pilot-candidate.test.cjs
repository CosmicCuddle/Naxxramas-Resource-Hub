'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {build}=require('./pilot-candidate.cjs');
const Ajv=require(process.env.NAXX_AJV||'ajv/dist/2020').default;
const schema=require('./historical-candidate.schema.json');
const ajv=new Ajv({strict:true,formats:{date:/^\d{4}-\d{2}-\d{2}$/}});
const validate=ajv.compile(schema);
const candidate=build();
test('actual manifest conforms to schema',()=>assert.equal(validate(candidate.manifest),true,JSON.stringify(validate.errors)));
test('both full original records preserved',()=>{
 assert.equal(candidate.records.length,2);
 assert.deepEqual(candidate.records.map(r=>Object.keys(r.original).length),[43,43]);
 assert.deepEqual(candidate.records.map(r=>r.original.content.length),[6981,82833]);
 assert.deepEqual(candidate.records.map(r=>r.original.changeNoteIndex.length),[19,144]);
});
for(const [name,mutate] of [
 ['publication enabled',m=>m.review.canPublish=true],
 ['historical announcement enabled',m=>m.announcement='send'],
 ['source missing',m=>m.sources.pop()],
 ['source hash invalid',m=>m.sources[0].contentSha256='invalid'],
 ['unexpected field',m=>m.secret='fixture'],
 ['review bypassed',m=>m.review.semanticPreservation='accepted']
]){
 test('reject '+name,()=>{const m=structuredClone(candidate.manifest);mutate(m);assert.equal(validate(m),false);});
}

'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const Ajv=require(process.env.NAXX_AJV||'ajv/dist/2020');
const validate=new Ajv({strict:true}).compile(require('./preview-projection.schema.json'));
const {generate}=require('./unified-archive.cjs');
const {project}=require('./preview-projection.cjs');
const a=generate(),p=project(a);
test('strict preview schema accepts generated archive',()=>assert.ok(validate(p),JSON.stringify(validate.errors)));
test('all twelve records and source text retained',()=>{
 const rows=p.releases.flatMap(v=>v.records);
 assert.equal(rows.length,12);
 for(const r of rows){
  const source=a.releases.flatMap(v=>v.records).find(x=>x.id===r.id);
  assert.equal(r.sections.map(s=>s.text).join(''),source.occurrences[0].row.content);
 }
});
test('internal evidence and editorial decisions excluded',()=>{
 for(const key of ['optionalEvidence','historicalDecisions','occurrences','editorialGroups','baseline'])assert.equal(JSON.stringify(p).includes('"'+key+'":'),false);
});
test('unknown fields rejected',()=>{
 const q=structuredClone(p);q.releases[0].records[0].privateDraft='fixture';assert.equal(validate(q),false);
});
test('publication bypass rejected',()=>{
 const q=structuredClone(p);q.canPublish=true;assert.equal(validate(q),false);
 assert.throws(()=>project({...a,canPublish:true}));
});
test('deterministic projection',()=>assert.deepEqual(project(a),p));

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

test('all historical download references retained but disabled',()=>{
 const rows=p.releases.flatMap(v=>v.records);
 assert.equal(rows.filter(r=>r.downloads.length).length,10);
 assert.equal(new Set(rows.flatMap(r=>r.downloads.map(d=>d.url))).size,5);
 for(const r of rows){
  const source=a.releases.flatMap(v=>v.records).find(x=>x.id===r.id);
  for(const o of source.occurrences)if(o.row.downloadUrl)assert.ok(r.downloads.some(d=>d.url===o.row.downloadUrl&&d.name===o.row.downloadName&&d.enabled===false));
 }
});
test('all 329 heading and nine real index aliases resolve',()=>{
 const rows=p.releases.flatMap(v=>v.records);
 const aliases=rows.flatMap(r=>r.aliases);
 assert.equal(aliases.length,338);
 assert.equal(new Set(aliases.map(x=>x.id)).size,338);
 for(const r of rows){
  assert.equal(!!r.indexId,!!r.index.length);
  for(const x of r.aliases)assert.ok(x.target===r.indexId||r.sections.some(s=>s.id===x.target));
 }
});
test('enabled download and unsafe URL rejected',()=>{
 const q=structuredClone(p),d=q.releases.flatMap(v=>v.records).flatMap(r=>r.downloads)[0];
 d.enabled=true;assert.equal(validate(q),false);
 d.enabled=false;d.url='javascript:fixture';assert.equal(validate(q),false);
 const bad=structuredClone(a);
 bad.releases[0].records[0].occurrences[0].row.downloadUrl='javascript:fixture';
 assert.throws(()=>project(bad));
});

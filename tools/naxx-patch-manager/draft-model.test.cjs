'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const m=require('./draft-model.cjs');
const newDraft=()=>m.createDraft({version:'1.0.7.0.0',title:'Synthetic test patch',entryDate:'2026-12-26'});
test('five-part version, numeric ordering, increment and lower reset',()=>{
 assert.equal(m.compareVersions('1.0.10.0.0','1.0.9.9.9'),1);
 assert.equal(m.incrementVersion('1.2.3.4.5',2),'1.2.4.0.0');
 assert.throws(()=>m.createDraft({version:'1.0.7',title:'Fixture',entryDate:'2026-12-26'}),/version/);
 assert.throws(()=>m.createDraft({version:'1.0.7.0.0',title:'Fixture',entryDate:'2026-02-30'}),/date/);
 assert.throws(()=>m.createDraft({version:'1.0.7.0.0',title:'Fixture',entryDate:'2026-12-26',existingVersions:['1.0.7.0']}),/Duplicate/);
});
test('draft is local and cannot publish, even after classification',()=>{
 let d=newDraft();assert.equal(d.visibility,'private');assert.equal(d.canPublish,false);
 d=m.editRelease(d,0,{updateType:'server',classifications:['Gameplay']});
 d=m.addChange(d,1,{title:'Fixture change',description:'Synthetic text',primaryCategoryId:'general',updateType:'server',changeType:'Fixed'});
 assert.deepEqual(m.reviewDraft(d),{errors:[],canPublish:false,readyForPreview:true});
 assert.throws(()=>m.editRelease(d,2,{canPublish:true}),/Immutable/);
});
test('stable ID, original version and date, conflict rejection',()=>{
 const a=newDraft(),b=m.editRelease(a,0,{title:'Renamed fixture'});
 assert.equal(a.id,b.id);assert.equal(a.version,b.version);assert.equal(a.entryDate,b.entryDate);
 assert.equal(a.title,'Synthetic test patch');
 assert.throws(()=>m.editRelease(b,0,{title:'Stale edit'}),/conflict/);
 assert.throws(()=>m.editRelease(b,1,{version:'1.0.7.0.1'}),/Immutable/);
 assert.throws(()=>m.editRelease(b,1,{entryDate:'2026-12-27'}),/Immutable/);
});
test('heading import preview is lossless, explicit and non-executable',()=>{
 const d=newDraft(),source='Preamble\r\n# FIRST\r\nBody\r\n## Subheading\r\n# SECOND\r\n<script>synthetic fixture</script>\r\n';
 const p=m.previewTextImport(source);assert.equal(p.source,source);
 assert.deepEqual(p.sections.map(s=>s.title),['Introduction and context','FIRST','SECOND']);
 assert.ok(p.sections[1].description.includes('## Subheading'));
 assert.equal(d.changes.length,0);
 const e=m.acceptTextImport(d,0,p);
 assert.equal(e.imports[0].source,source);assert.equal(e.changes.length,3);
 assert.ok(e.changes.every(c=>c.primaryCategoryId==='unknown'));
 assert.ok(m.reviewDraft(e).errors.length>0);
 assert.throws(()=>m.acceptTextImport(e,1,p),/Duplicate/);
 assert.throws(()=>m.acceptTextImport(d,0,{...p,sections:[]}),/preview changed/);
 assert.throws(()=>m.acceptTextImport(d,0,{...p,source:'Changed'}),/source changed/);
});
test('edit and move retain stable IDs and reject foreign records',()=>{
 let d=m.acceptTextImport(newDraft(),0,m.previewTextImport('# A\nOne\n# B\nTwo'));
 const [a,b]=d.changeIds;
 d=m.editChange(d,1,a,{title:'Renamed A',primaryCategoryId:'general'});
 d=m.moveChange(d,2,b,-1);
 assert.deepEqual(d.changeIds,[b,a]);assert.equal(d.changes[1].title,'Renamed A');
 assert.throws(()=>m.editChange(d,3,'foreign',{title:'No'}),/not found/);
 assert.throws(()=>m.editChange(d,3,a,{id:'different'}),/Immutable/);
 assert.throws(()=>m.editChange(d,3,a,{primaryCategoryId:'invented'}),/classification/);
 assert.throws(()=>m.moveChange(d,3,b,-1),/cannot move/);
});
test('plain text import retains source and unknown values',()=>{
 const d=m.acceptTextImport(newDraft(),0,m.previewTextImport('Unstructured fixture\n'));
 assert.equal(d.changes[0].description,'Unstructured fixture\n');
 assert.equal(d.changes[0].updateType,'unknown');
 assert.equal(d.changes[0].changeType,'unknown');
});
test('invalid ownership and duplicate IDs rejected',()=>{
 const d=m.addChange(newDraft(),0,{title:'A'});
 assert.throws(()=>m.validateDraft({...d,changeIds:[d.changeIds[0],d.changeIds[0]]}),/Duplicate/);
 const e=structuredClone(d);e.changes[0].releaseId='foreign';
 assert.throws(()=>m.validateDraft(e),/ownership/);
});

test('built-in templates remain prompts and block preview readiness until completed',()=>{
 const templates=require('./templates.cjs');
 assert.equal(new Set(templates.map(t=>t.id)).size,templates.length);
 for(const t of templates){
  const p=m.previewTextImport(t.source);
  assert.equal(p.sections.length,1);
  assert.equal(p.source,t.source);
 }
 let d=m.createDraft({version:'1.0.7.0.0',title:'Fixture',entryDate:'2026-12-26'});
 d=m.editRelease(d,0,{updateType:'server',classifications:['Gameplay']});
 d=m.acceptTextImport(d,1,m.previewTextImport(templates[0].source));
 const id=d.changeIds[0];
 d=m.editChange(d,2,id,{primaryCategoryId:'general',updateType:'server',changeType:'Fixed'});
 assert.ok(m.reviewDraft(d).errors.some(x=>x.includes('unfinished template prompts')));
 d=m.editChange(d,3,id,{title:'Synthetic heading',description:'Synthetic completed description'});
 assert.equal(m.reviewDraft(d).readyForPreview,true);
 assert.equal(d.canPublish,false);
});

test('structured JSON and CSV imports retain source and reviewed fields',()=>{
 const source='\uFEFFtitle,description,primaryCategoryId,updateType,changeType\r\n"Fixture, one","Line one\r\nLine ""two""",general,server,Fixed\r\n';
 const p=m.previewImport(source,'csv');
 assert.equal(p.sections[0].title,'Fixture, one');
 assert.equal(p.sections[0].description,'Line one\r\nLine "two"');
 let d=m.acceptTextImport(newDraft(),0,p);
 assert.equal(d.imports[0].source,source);
 assert.equal(d.imports[0].format,'csv');
 assert.equal(d.changes[0].changeType,'Fixed');
 assert.throws(()=>m.acceptTextImport(d,1,p),/Duplicate/);
 const json=JSON.stringify([{title:'JSON fixture',description:'=SUM(1,2) <script>fixture</script>'}]);
 const q=m.previewImport(json,'json');
 assert.equal(q.sections[0].primaryCategoryId,'unknown');
 d=m.acceptTextImport(d,1,q);
 assert.equal(d.changes[1].description,'=SUM(1,2) <script>fixture</script>');
 assert.equal(d.imports[1].source,json);
 assert.throws(()=>m.acceptTextImport(newDraft(),0,{...p,sections:[{...p.sections[0],changeType:'Added'}]}),/preview changed/);
});
test('structured imports refuse malformed rows, unsupported fields and invalid taxonomy',()=>{
 for(const source of ['title,description\n"unterminated,abc','title,description\nA,B,C','title,title\nA,B','title,description\n"A"x,B','title,description\nA']){
  assert.throws(()=>m.previewImport(source,'csv'));
 }
 for(const row of [{title:'A',description:'B',id:'foreign'},{title:'A',description:42},{title:'A',description:'B',updateType:'invented'},{title:'A',description:'B',primaryCategoryId:null}]){
  assert.throws(()=>m.previewImport(JSON.stringify([row]),'json'));
 }
 assert.throws(()=>m.previewImport('{"changes":[]}','json'));
 assert.throws(()=>m.previewImport('fixture','zip'));
});

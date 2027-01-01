'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {buildFixture,sha}=require('./performance-fixture.cjs');
const {splitPayload}=require('../naxx-patch-manager/archive-publication-review.cjs');
const {parseEmbedded}=require('./slim-public-shell.cjs');
test('complete performance candidate preserves accepted archive, native data and content-addressed files',()=>{
 const {candidate,nativeSource,archiveState,stylesheet}=buildFixture();
 const files=new Map(candidate.files.map(f=>[f.path,f]));
 const text=p=>files.get(p).text;
 assert.equal(candidate.canPublish,false);assert.equal(candidate.canAnnounce,false);
 assert.equal(files.size,candidate.files.length);
 for(const f of files.values()){
  assert.equal(sha(f.bytes??f.text),f.candidateSha256,'Candidate digest differs');
  if(f.baselineSha256===null)assert.ok(f.path.includes(f.candidateSha256),'New asset path not content addressed');
 }
 const inputs=splitPayload(text('patch-notes/preview.js'),'const inputs=','; if(typeof __naxxPatchSearchData').value;
 const original=splitPayload(archiveState.publicAssets[0],'const inputs=','; if(typeof __naxxPatchSearchData').value;
 const data=splitPayload(text('patch-notes/presentation.js'),'}),archive=',';const injectGlobalSearch=').value;
 assert.equal(inputs.manifest.releases.length,7);assert.equal(Object.keys(inputs.manifest.anchors).length,711);assert.equal(data.changes.length,331);
 assert.ok(inputs.manifest.prefix+inputs.manifest.releases.map(r=>JSON.parse(text(r.path)).html).join('')+inputs.manifest.suffix===original.html,'Historical archive differs');
 const shell=[...files.values()].find(f=>/^patch-notes\/data\/shell\//.test(f.path));
 const source=parseEmbedded(nativeSource).data,slim=parseEmbedded(shell.text).data;
 assert.ok(JSON.stringify(source.resources)===JSON.stringify(slim.resources),'Native resource inventory changed');
 assert.ok(slim.adminPassword===null&&!shell.text.includes(source.adminPassword),'Legacy credential duplicated');
 assert.equal(candidate.summary.mediaReferences,80);assert.equal(candidate.summary.uniqueImages,76);
 assert.ok(candidate.summary.shellBytes<candidate.summary.sourceBytes*0.2,'Native shell reduction insufficient');
 assert.ok(text('patch-notes/preview.css').startsWith(stylesheet+'\n'),'Native stylesheet altered');
 for(const p of ['patch-notes/preview.js','patch-notes/presentation.js'])assert.doesNotThrow(()=>new Function(text(p)));
 const loader=text('patch-notes/index.html');
 assert.ok(loader.includes(shell.path)&&loader.indexOf('if(editor?.editing)')<loader.indexOf('editor.source('),'Editor redirect lost');
 // Output aggregate metrics only, never the source, editor field or draft text.
 console.log(JSON.stringify({sourceBytes:candidate.summary.sourceBytes,shellBytes:candidate.summary.shellBytes,mediaReferences:candidate.summary.mediaReferences,uniqueImages:candidate.summary.uniqueImages,assets:files.size}));
});

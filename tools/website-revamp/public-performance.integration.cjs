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

test('LF and CRLF tool checkouts generate identical candidate bytes from unchanged accepted inputs',()=>{
 const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
 const {candidate,nativeSource,loader,stylesheet,archiveState}=buildFixture();
 const input={nativeSource,nativeSourceSha256:sha(nativeSource),loader,loaderSha256:sha(loader),stylesheet,stylesheetSha256:sha(stylesheet),archiveState};
 function generator(eol){
  const modules=new Map(),css=path.join(__dirname,'advanced-preview.css');
  const endings=s=>s.replace(/\r?\n/g,eol);
  function load(filename){
   if(modules.has(filename))return modules.get(filename).exports;
   const m={exports:{}},nativeRequire=createRequire(filename);modules.set(filename,m);
   function localRequire(name){
    if(name==='node:fs')return {...fs,readFileSync(file,...args){
     const value=fs.readFileSync(file,...args);
     return typeof file==='string'&&path.resolve(file)===css&&typeof value==='string'?endings(value):value;
    }};
    if(name.startsWith('./')&&name.endsWith('.cjs')){
     const resolved=nativeRequire.resolve(name);
     if(path.dirname(resolved)===__dirname)return load(resolved);
    }
    return nativeRequire(name);
   }
   const source=endings(fs.readFileSync(filename,'utf8'));
   new Function('require','module','exports','__dirname','__filename',source)(localRequire,m,m.exports,path.dirname(filename),filename);
   return m.exports;
  }
  return load(path.join(__dirname,'public-performance-candidate.cjs')).buildPublicPerformanceCandidate;
 }
 const expected=candidate.files.map(f=>({path:f.path,baselineSha256:f.baselineSha256,candidateSha256:f.candidateSha256}));
 for(const eol of ['\n','\r\n']){
  const rebuilt=generator(eol)(input);
  assert.deepEqual(rebuilt.files.map(f=>({path:f.path,baselineSha256:f.baselineSha256,candidateSha256:f.candidateSha256})),expected,'Generated file digests depend on checkout line endings');
  assert.deepEqual(rebuilt.summary,candidate.summary);
  assert.equal(rebuilt.canPublish,false);
 }
});

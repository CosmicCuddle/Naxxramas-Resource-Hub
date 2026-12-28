'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process'),{createHash}=require('node:crypto');
const m=require('./draft-model.cjs'),{createJournal,genesis}=require('./publication-journal.cjs'),{run}=require('./release-runner.cjs');
const sha=b=>createHash('sha256').update(b).digest('hex');
function fixture(t){
 const p=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'naxx-runner-'));t.after(()=>fs.rmSync(p,{recursive:true,force:true}));
 const journalRoot=path.join(p,'journal'),j=createJournal(journalRoot),file=path.join(p,'request.json');
 let d=m.createDraft({version:'1.0.7.0.0',title:'Synthetic runner release',entryDate:'2026-12-28'});
 d=m.editRelease(d,0,{updateType:'server',classifications:['Gameplay']});
 d=m.acceptTextImport(d,1,m.previewTextImport('# Synthetic public heading\nPRIVATE SOURCE MARKER'));
 d=m.editChange(d,2,d.changeIds[0],{description:'Synthetic public body',primaryCategoryId:'general',updateType:'server',changeType:'Fixed'});
 const write=request=>fs.writeFileSync(file,JSON.stringify({journalRoot,expectedHead:genesis,...request}),{mode:0o600});
 return {p,j,file,d,write};
}
test('file-driven release runner reviews then prepares exact sanitized assets without changing journal',t=>{
 const f=fixture(t),reviewDir=path.join(f.p,'review'),out=path.join(f.p,'candidate');
 f.write({action:'review-new',draft:f.d});
 const review=run(f.file,reviewDir);
 assert.equal(review.canPublish,false);assert.ok(!fs.readFileSync(path.join(reviewDir,'review.json'),'utf8').includes('PRIVATE SOURCE MARKER'));
 f.write({action:'prepare',operation:'first-publication',draft:f.d,review:{candidateSha256:review.candidateSha256,ownerReference:'Synthetic review',confirmed:true}});
 const cli=cp.spawnSync(process.execPath,[path.join(__dirname,'release-runner.cjs'),f.file,out],{encoding:'utf8'});
 assert.equal(cli.status,0,cli.stderr);const summary=JSON.parse(cli.stdout);
 assert.ok(!cli.stdout.includes('Synthetic public body'));assert.equal(summary.canAnnounce,false);
 const meta=JSON.parse(fs.readFileSync(path.join(out,'manifest.json'),'utf8'));
 assert.equal(summary.manifestSha256,meta.manifestSha256);
 for(const asset of meta.manifest.files){
  const bytes=fs.readFileSync(path.join(out,path.basename(asset.path)));
  assert.equal(sha(bytes),asset.candidateSha256);assert.ok(!bytes.includes('PRIVATE SOURCE MARKER'));
 }
 assert.equal(fs.existsSync(path.join(out,'.incomplete')),false);
 assert.equal(f.j.read(genesis).sequence,0);
 assert.throws(()=>run(f.file,out),/already exists/);
});
test('file-driven edit preparation refuses stale heads and unknown request fields',t=>{
 const f=fixture(t),dir=path.join(f.p,'targets');
 f.write({action:'list-targets',releaseId:'historical-1.0.6.8.4'});run(f.file,dir);
 const list=JSON.parse(fs.readFileSync(path.join(dir,'targets.json'),'utf8')),target=list.targets.find(x=>x.target==='warlock-wrack');
 f.write({action:'prepare',operation:'edit',draft:{sourceCommit:list.sourceCommit,releaseId:list.releaseId,editId:'12345678-1234-4234-8234-123456789abc',corrections:[{target:target.target,previousSha256:target.descriptionSha256,description:'Synthetic quiet correction'}],additions:[]},review:null});
 const result=run(f.file,path.join(f.p,'edit'));assert.equal(result.operation,'edit');assert.equal(result.canAnnounce,false);
 f.write({action:'review-new',draft:f.d,expectedHead:'0'.repeat(64)});
 const refused=path.join(f.p,'refused');assert.throws(()=>run(f.file,refused),/head conflict/);assert.equal(fs.existsSync(refused),false);
 f.write({action:'review-new',draft:f.d,send:true});
 assert.throws(()=>run(f.file,refused),/Unsupported runner request/);
 assert.equal(f.j.read(genesis).sequence,0);
});

test('runner rejects a request under a Git checkout without producing output',t=>{
 const f=fixture(t),repo=path.join(f.p,'checkout'),out=path.join(f.p,'blocked');
 fs.mkdirSync(repo,{mode:0o700});fs.mkdirSync(path.join(repo,'.git'));
 f.write({action:'review-new',draft:f.d});
 const request=path.join(repo,'request.json');fs.copyFileSync(f.file,request);fs.chmodSync(request,0o600);
 assert.throws(()=>run(request,out),/outside Git/);assert.equal(fs.existsSync(out),false);
});

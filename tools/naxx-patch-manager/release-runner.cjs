'use strict';
// File-driven offline runner for Maintenance. No Git ref updates, network,
// announcement, production journal append or private content on stdout.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {openJournal}=require('./publication-journal.cjs');
const {prepareCandidate}=require('./publication-review.cjs');
const {prepareNextRelease,prepareCurrentEdit,listCurrentTargets}=require('./release-history.cjs');
const {prepareQuietEdit}=require('./quiet-edit-review.cjs');
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const sha=b=>createHash('sha256').update(b).digest('hex');
function exists(p){try{return fs.lstatSync(p);}catch(e){if(e.code==='ENOENT')return null;throw e;}}
function privatePath(p,{file=false}={}){
 assert.ok(typeof p==='string'&&path.isAbsolute(p)&&path.resolve(p)===p,'Canonical absolute private path required');
 assert.equal(path.join(fs.realpathSync(path.dirname(p)),path.basename(p)),p,'Redirected parent refused');
 for(let cur=file?path.dirname(p):p;;cur=path.dirname(cur)){
  assert.ok(!exists(path.join(cur,'.git')),'Private runner paths must be outside Git checkouts');
  if(path.dirname(cur)===cur)break;
 }
}
function privateMode(s){
 if(process.platform!=='win32')assert.ok(s.uid===process.getuid()&&(s.mode&0o077)===0,'Owner-private permissions required');
 // Windows requires a separately verified private ACL before actual operation.
}
function readRequest(file){
 privatePath(file,{file:true});const st=fs.lstatSync(file);
 assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.size<=32*1024*1024,'Unsafe request file');privateMode(st);
 return JSON.parse(fs.readFileSync(file,'utf8'));
}
function prepareOutput(request){
 const common=['action','journalRoot','expectedHead'];
 assert.ok(request&&typeof request==='object','Invalid runner request');
 const keys=request.action==='review-new'?[...common,'draft']:request.action==='list-targets'?[...common,'releaseId']:request.action==='prepare'?[...common,'operation','draft','review']:null;
 assert.ok(keys&&exact(request,keys),'Unsupported runner request');
 const journal=openJournal(request.journalRoot),state=journal.read(request.expectedHead);
 if(request.action==='review-new'){
  const candidate=prepareCandidate(request.draft,state.baseline);
  return {summary:{action:request.action,journalHead:state.head,sourceCommit:state.baseline.sourceCommit,candidateSha256:candidate.candidateSha256,canPublish:false,canAnnounce:false},files:[{name:'review.json',text:JSON.stringify({publicContent:candidate.publicContent,binding:candidate.binding,candidateSha256:candidate.candidateSha256},null,2)+'\n'}]};
 }
 if(request.action==='list-targets'){
  const targets=listCurrentTargets(request.releaseId,state.history);
  return {summary:{action:request.action,journalHead:state.head,sourceCommit:state.baseline.sourceCommit,canPublish:false,canAnnounce:false},files:[{name:'targets.json',text:JSON.stringify(targets,null,2)+'\n'}]};
 }
 let candidate;
 if(request.operation==='first-publication')candidate=prepareNextRelease(request.draft,request.review,state.history);
 else if(request.operation==='edit'){
  assert.equal(request.review,null,'Quiet edit uses asset review');candidate=prepareCurrentEdit(request.draft,state.history);
 }else{
  assert.equal(request.operation,'historical-edit','Unsupported publication operation');
  assert.equal(request.review,null,'Quiet edit uses asset review');assert.equal(state.history.length,0,'Genesis historical edit only');
  candidate=prepareQuietEdit(request.draft);
 }
 assert.equal(candidate.manifest.sourceCommit,state.baseline.sourceCommit);
 assert.deepEqual(candidate.files.map(f=>f.path),['patch-notes/preview.js','patch-notes/presentation.js']);
 for(const f of candidate.files)assert.equal(sha(Buffer.from(f.text,'utf8')),f.candidateSha256,'Candidate bytes mismatch');
 const summary={action:'prepare',operation:request.operation,journalHead:state.head,sourceCommit:state.baseline.sourceCommit,manifestSha256:candidate.manifestSha256,canPublish:false,canAnnounce:false};
 return {summary,files:[...candidate.files.map(f=>({name:path.basename(f.path),text:f.text})),{name:'manifest.json',text:JSON.stringify({manifest:candidate.manifest,manifestSha256:candidate.manifestSha256},null,2)+'\n'}]};
}
function run(requestFile,destination){
 privatePath(destination);assert.ok(!exists(destination),'Output directory already exists');
 const request=readRequest(requestFile),result=prepareOutput(request);
 // No output on stale/invalid request; no overwrite and no partial success marker.
 fs.mkdirSync(destination,{mode:0o700});privateMode(fs.lstatSync(destination));
 function write(name,text){
  const fd=fs.openSync(path.join(destination,name),'wx',0o600);
  try{fs.writeFileSync(fd,text,'utf8');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
 }
 write('.incomplete','Output not yet verified\n');
 for(const f of result.files){
  write(f.name,f.text);
  assert.equal(sha(fs.readFileSync(path.join(destination,f.name))),sha(Buffer.from(f.text,'utf8')),'Output verification failed');
 }
 openJournal(request.journalRoot).read(request.expectedHead);
 write('summary.json',JSON.stringify(result.summary,null,2)+'\n');
 fs.unlinkSync(path.join(destination,'.incomplete'));
 return result.summary;
}
if(require.main===module){
 try{
  assert.equal(process.argv.length,4,'Expected request file and fresh output directory');
  process.stdout.write(JSON.stringify(run(process.argv[2],process.argv[3]))+'\n');
 }catch{
  // Do not print assertion values, private text or local paths into hosted logs.
  process.stderr.write('Release preparation refused; inspect private request, journal head and output directory.\n');
  process.exitCode=1;
 }
}
module.exports={run};

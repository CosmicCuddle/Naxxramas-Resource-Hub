'use strict';
// Exact asset planning for the final modular renderer. Review only: no journal
// append, publication, file writes or announcement authority.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {projectionDigest}=require('./source-transition-review.cjs');
const {buildPublicPerformanceCandidate}=require('../website-revamp/public-performance-candidate.cjs');
const sha=b=>createHash('sha256').update(b).digest('hex');
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
const dependencies=['patches/content.html','patches/update-1.0.6.8.4.json','assets/naxx-easy-save-public-mode.js','assets/naxx-easy-save-session.js','assets/naxx-easy-save-public-bootstrap.js','assets/naxx-easy-save-public-entry.js','assets/naxx-easy-save-headings.js','assets/naxx-resource-navigation.js','assets/naxx-handbook-progression-fix.js'];
const mutable=['patch-notes/index.html','patch-notes/presentation.js','patch-notes/preview.css','patch-notes/preview.js'];
const byPath=(a,b)=>a.path<b.path?-1:a.path>b.path?1:0;
const immutable=/^patch-notes\/data\/(?:releases\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\.([a-f0-9]{64})\.json|shell\/([a-f0-9]{64})\.html|media\/([a-f0-9]{64})\.(?:png|jpg|gif|webp|avif))$/;
function validatePath(p,digest){
 assert.ok(typeof p==='string'&&p.length<=240&&hex(digest,64),'Invalid asset identity');
 if(mutable.includes(p))return false;
 const m=immutable.exec(p);
 assert.ok(m&&(m[1]||m[2]||m[3])===digest,'Invalid content-addressed asset path');
 return true;
}
function inventory(rows){
 assert.ok(Array.isArray(rows)&&rows.length<=10000,'Invalid prior asset inventory');
 const map=new Map(),folded=new Set();
 for(const r of rows){
  assert.ok(r&&Object.keys(r).length===2&&Object.hasOwn(r,'path')&&Object.hasOwn(r,'sha256'),'Invalid prior asset entry');
  validatePath(r.path,r.sha256);
  assert.ok(!folded.has(r.path.toLowerCase()),'Duplicate asset identity');
  folded.add(r.path.toLowerCase());map.set(r.path,r.sha256);
 }
 assert.ok(mutable.every(p=>map.has(p)),'Incomplete prior mutable inventory');
 return map;
}
function planAssets(candidate,prior){
 const before=inventory(prior),next=new Map(before),active=new Set(),folded=new Set(),changes=[];
 assert.ok(candidate?.canPublish===false&&candidate.canAnnounce===false&&Array.isArray(candidate.files)&&candidate.files.length<=1000,'Invalid review-only candidate');
 for(const f of candidate.files){
  const binary=Buffer.isBuffer(f.bytes);
  assert.ok(binary?typeof f.text==='undefined':typeof f.text==='string'&&typeof f.bytes==='undefined','Expected exactly one asset payload');
  const bytes=binary?f.bytes:Buffer.from(f.text,'utf8'),digest=sha(bytes),fixed=validatePath(f.path,digest);
  assert.equal(digest,f.candidateSha256,'Generated asset digest differs');
  assert.ok(!folded.has(f.path.toLowerCase()),'Duplicate candidate asset');
  folded.add(f.path.toLowerCase());active.add(f.path);
  const old=before.get(f.path)??null;
  if(fixed)assert.ok(old===null||old===digest,'Immutable asset differs');
  if(old!==digest)changes.push({path:f.path,beforeSha256:old,afterSha256:digest});
  next.set(f.path,digest);
 }
 assert.ok(mutable.every(p=>active.has(p)),'Missing required candidate asset');
 const all=[...next].map(([path,sha256])=>({path,sha256})).sort(byPath);
 inventory(all);
 return {changes:changes.sort(byPath),inventory:all,active:all.filter(f=>active.has(f.path)),retained:all.filter(f=>!active.has(f.path))};
}
function prepareModularReview({state,native,prior,engine,dependencyInventory}){
 assert.ok(hex(state?.baseline?.sourceCommit,40)&&hex(state.journalHead,64),'Invalid replayed predecessor');
 assert.ok(engine?.version===3&&hex(engine.commit,40)&&Object.keys(engine).length===2,'Exact proposed modular engine revision required');
 assert.ok(Array.isArray(dependencyInventory)&&dependencyInventory.length===dependencies.length,'Missing native dependencies');
 const deps=dependencyInventory.map(r=>{assert.ok(r&&Object.keys(r).length===2&&dependencies.includes(r.path)&&hex(r.sha256,64),'Invalid dependency digest');return {path:r.path,sha256:r.sha256};}).sort(byPath);
 assert.equal(new Set(deps.map(r=>r.path)).size,dependencies.length,'Repeated native dependency');
 assert.equal(deps.find(r=>r.path==='patches/content.html').sha256,native.nativeSourceSha256,'Native source binding differs');
 const before=projectionDigest(state.projection);
 // State and native input are trusted only after pinned replay and independent
 // source verification. This function never promotes an asserted state to live.
 const candidate=buildPublicPerformanceCandidate({...native,archiveState:{publicAssets:state.publicAssets,assets:state.assets}});
 const baseline=inventory(prior);
 for(const a of state.assets)assert.equal(baseline.get(a.path),a.sha256,'Prior replayed archive digest differs');
 assert.equal(baseline.get('patch-notes/index.html'),native.loaderSha256,'Prior native loader differs');
 assert.equal(baseline.get('patch-notes/preview.css'),native.stylesheetSha256,'Prior native stylesheet differs');
 assert.equal(baseline.size,mutable.length,'Initial modular transition requires original asset inventory');
 const plan=planAssets(candidate,prior);
 assert.ok(plan.changes.length>0,'No asset changes');
 const manifest={format:1,operation:'source-transition',announcement:'suppressed-infrastructure',journalHead:state.journalHead,sourceCommit:state.baseline.sourceCommit,engine:{...engine},beforeArchiveSha256:before,afterArchiveSha256:before,nativeDependencies:deps,...plan};
 return {manifest,manifestSha256:sha(JSON.stringify(manifest)),files:candidate.files,canPublish:false,canAnnounce:false,canAppend:false};
}

// Resolve the first transition from exact Git blobs and the original journal.
// No caller-supplied projections or native resource inventory are accepted.
function prepareTransitionFromJournal({journalRoot,expectedHead,legacyRoot,engine}){
 const {replayLegacyJournal,verifyLegacyCheckout}=require('./replay-engine-registry.cjs');
 const {execFileSync}=require('node:child_process');
 const root=verifyLegacyCheckout(legacyRoot),state=replayLegacyJournal(journalRoot,expectedHead,root);
 const commit=state.baseline.sourceCommit;
 assert.ok(hex(commit,40),'Invalid original deployment revision');
 const env={...process.env};for(const key of Object.keys(env))if(/^GIT_/i.test(key)||/^NODE_(OPTIONS|PATH)$/i.test(key))delete env[key];env.GIT_NO_REPLACE_OBJECTS='1';
 function git(args){
  try{return execFileSync('git',args,{cwd:root,env,timeout:30000,maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']});}
  catch{throw Error('Required original public Git objects unavailable');}
 }
 const read=p=>git(['show',commit+':'+p]);
 const entries=git(['ls-tree','-r','--name-only',commit,'--','patch-notes/data/']).toString('utf8');
 assert.equal(entries,'','Unexpected existing modular assets; review required');
 for(const a of state.assets)assert.equal(sha(read(a.path)),a.sha256,'Original committed archive bytes differ from journal');
 const source=read('patches/content.html'),loader=read('patch-notes/index.html'),css=read('patch-notes/preview.css');
 const asText=b=>{const s=b.toString('utf8');assert.ok(Buffer.from(s,'utf8').equals(b),'Invalid UTF-8 native source');return s;};
 const native={nativeSource:asText(source),nativeSourceSha256:sha(source),loader:asText(loader),loaderSha256:sha(loader),stylesheet:asText(css),stylesheetSha256:sha(css)};
 const prior=[...state.assets,{path:'patch-notes/index.html',sha256:native.loaderSha256},{path:'patch-notes/preview.css',sha256:native.stylesheetSha256}];
 const dependencyInventory=dependencies.map(path=>({path,sha256:sha(read(path))}));
 const review=prepareModularReview({state,native,prior,engine,dependencyInventory});
 const again=replayLegacyJournal(journalRoot,expectedHead,root);
 assert.ok(again.sequence===state.sequence&&again.journalHead===state.journalHead&&again.baseline.sourceCommit===commit&&JSON.stringify(again.assets)===JSON.stringify(state.assets),'Original journal changed during candidate preparation');
 return review;
}
module.exports={planAssets,prepareModularReview,prepareTransitionFromJournal,inventory};

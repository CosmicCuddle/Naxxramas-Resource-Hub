'use strict';
// Local private append-only journal. No network, publish or send authority.
// Requires an owner-controlled local filesystem with atomic hard links.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash,randomUUID}=require('node:crypto');
const {publicationBaseline}=require('./release-history.cjs');
const {prepareCandidate}=require('./publication-review.cjs');
const {validateLedger,recordOutcome}=require('./announcement-policy.cjs');
const {LIVE}=require('./archive-publication-review.cjs');
const {destinationPlan,validateDeliveryApproval}=require('./announcement-delivery-plan.cjs');
const hash=x=>createHash('sha256').update(JSON.stringify(x),'utf8').digest('hex');
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
const note=s=>typeof s==='string'&&s.trim().length>0&&s.length<=1000;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const genesis=hash({format:1,sourceCommit:LIVE}),maxFile=32*1024*1024,maxTotal=128*1024*1024,maxEvents=300;
function exists(p){try{return fs.lstatSync(p);}catch(e){if(e.code==='ENOENT')return null;throw e;}}
function outsideGit(p){
 for(let cur=p;;cur=path.dirname(cur)){
  assert.ok(!exists(path.join(cur,'.git')),'Journal cannot be inside Git checkout');
  if(path.dirname(cur)===cur)break;
 }
}
function verifyPath(root){
 assert.ok(typeof root==='string'&&path.isAbsolute(root)&&path.resolve(root)===root,'Use absolute canonical journal path');
 assert.equal(path.join(fs.realpathSync(path.dirname(root)),path.basename(root)),root,'Redirected parent path');
 outsideGit(root);
}
function directory(root){
 verifyPath(root);const s=fs.lstatSync(root);
 assert.ok(s.isDirectory()&&!s.isSymbolicLink()&&fs.realpathSync(root)===root,'Unsafe journal directory');
 if(process.platform!=='win32')assert.ok(s.uid===process.getuid()&&(s.mode&0o077)===0,'Journal must be owner-private');
}
function readFile(file){
 const s=fs.lstatSync(file);
 assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.size<=maxFile,'Unsafe journal file');
 if(process.platform!=='win32')assert.ok(s.uid===process.getuid()&&(s.mode&0o077)===0,'Unsafe journal permissions');
 return {size:s.size,value:JSON.parse(fs.readFileSync(file,'utf8'))};
}
function syncDirectory(root){
 if(process.platform==='win32')return; // No directory fsync through this API on Windows.
 const fd=fs.openSync(root,'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
}
function writeNew(root,name,value){
 const bytes=Buffer.from(JSON.stringify(value)+'\n');
 assert.ok(bytes.length<=maxFile,'Journal record exceeds size limit');
 const temp=path.join(root,'.pending-'+randomUUID());let fd;
 try{
  fd=fs.openSync(temp,'wx',0o600);fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
  fs.linkSync(temp,path.join(root,name));syncDirectory(root);
 }finally{if(fd!==undefined)fs.closeSync(fd);if(exists(temp))fs.unlinkSync(temp);}
}
function createJournal(root){
 verifyPath(root);
 // Explicit creation only, never silently reset an absent or damaged journal.
 fs.mkdirSync(root,{mode:0o700});directory(root);
 writeNew(root,'genesis.json',{format:1,sourceCommit:LIVE,head:genesis});
 syncDirectory(path.dirname(root));
 return openJournal(root);
}
const bytesHash=bytes=>createHash('sha256').update(bytes).digest('hex');
const snapshotNames=sequence=>['genesis.json',...Array.from({length:sequence},(_,i)=>String(i+1).padStart(6,'0')+'.json')];
// Transport representation: one UTF-8 Git blob per journal file plus a
// manifest. No network, credentials, remote ref writes or implicit trust.
function makeSnapshot(head,sequence,files){
 const manifest={format:1,head,sequence,files:files.map(f=>({name:f.name,bytes:Buffer.byteLength(f.text,'utf8'),sha256:bytesHash(Buffer.from(f.text,'utf8'))}))};
 return {manifest,manifestSha256:hash(manifest),files};
}
function validateSnapshot(snapshot,expectedHead,expectedManifest){
 assert.ok(hex(expectedHead,64)&&hex(expectedManifest,64),'External head and manifest digest required');
 assert.ok(exact(snapshot,['manifest','manifestSha256','files']),'Invalid journal snapshot');
 const m=snapshot.manifest;
 assert.ok(exact(m,['format','head','sequence','files'])&&m.format===1&&m.head===expectedHead&&Number.isSafeInteger(m.sequence)&&m.sequence>=0&&m.sequence<=maxEvents,'Snapshot head or format mismatch');
 assert.ok(Array.isArray(snapshot.files)&&snapshot.files.length===m.sequence+1,'Snapshot file count mismatch');
 const names=snapshotNames(m.sequence);let size=0;
 for(let i=0;i<names.length;i++){
  const f=snapshot.files[i];
  assert.ok(exact(f,['name','text'])&&f.name===names[i]&&typeof f.text==='string','Unexpected snapshot file');
  const n=Buffer.byteLength(f.text,'utf8');size+=n;
  assert.ok(n<=maxFile&&size<=maxTotal+maxFile,'Snapshot exceeds journal bounds');
  JSON.parse(f.text);
 }
 const canonical=makeSnapshot(m.head,m.sequence,snapshot.files);
 assert.deepEqual(snapshot,canonical,'Snapshot manifest or bytes mismatch');
 assert.equal(canonical.manifestSha256,expectedManifest,'External manifest digest mismatch');
 return canonical;
}
function materializeSnapshot(snapshot,expectedHead,expectedManifest,destination,options){
 const verified=validateSnapshot(snapshot,expectedHead,expectedManifest);
 verifyPath(destination);assert.ok(!exists(destination),'Snapshot destination already exists');
 fs.mkdirSync(destination,{mode:0o700});directory(destination);
 const marker=path.join(destination,'.snapshot-incomplete');
 writeNew(destination,'.snapshot-incomplete',{expectedHead,expectedManifest});
 for(const f of verified.files){
  const target=path.join(destination,f.name),bytes=Buffer.from(f.text,'utf8'),fd=fs.openSync(target,'wx',0o600);
  try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  assert.ok(fs.readFileSync(target).equals(bytes),'Snapshot copy mismatch');
 }
 syncDirectory(destination);fs.unlinkSync(marker);syncDirectory(destination);syncDirectory(path.dirname(destination));
 try{
  const restored=openJournal(destination,options).read(expectedHead);
  assert.equal(restored.sequence,verified.manifest.sequence,'Snapshot sequence mismatch');
  return {head:restored.head,sequence:restored.sequence,manifestSha256:expectedManifest,canPublish:false,canAnnounce:false};
 }catch(e){
  writeNew(destination,'.snapshot-incomplete',{expectedHead,expectedManifest});throw e;
 }
}
function openJournal(root,options={}){
 directory(root);
 const {legacyRoot,modularRoot,nativeRoot}=options;
 function baselineFor(history){
  if(history.some(e=>e.operation==='source-transition'||Object.hasOwn(e,'engine'))){
   assert.ok(typeof legacyRoot==='string'&&path.isAbsolute(legacyRoot),'Versioned journal requires pinned original checkout');
   if(history.some(e=>e.engine?.version===3)){
    assert.ok(typeof modularRoot==='string'&&path.isAbsolute(modularRoot),'Modular journal requires pinned v3 checkout');
    return require('./modular-publication-replay.cjs').publicationBaseline(history,legacyRoot,modularRoot,nativeRoot);
   }
   return require('./versioned-publication.cjs').publicationBaseline(history,legacyRoot);
  }
  return publicationBaseline(history);
 }
 function validateTransition(record,previous,ledger){
  assert.ok(record?.operation==='source-transition'&&record.review?.manifest?.journalHead===previous,'Transition must bind exact prior journal head');
  assert.ok(![...validateLedger(ledger).values()].some(e=>['claimed','uncertain'].includes(e.kind)),'Unresolved announcement requires review before transition');
 }
 function validateNativeSync(record,previous,ledger){
  assert.ok(record?.operation==='native-source-sync'&&record.engine?.version===4&&record.review?.manifest?.journalHead===previous,'Native synchronization must bind exact prior journal head');
  assert.ok(![...validateLedger(ledger).values()].some(e=>['claimed','uncertain'].includes(e.kind)),'Unresolved announcement requires review before native synchronization');
 }
 const lock=path.join(root,'.write-lock');
 function scan({underLock=false}={}){
  directory(root);
  assert.ok(underLock||!exists(lock),'Journal locked; interrupted writer requires review');
  assert.deepEqual(readFile(path.join(root,'genesis.json')).value,{format:1,sourceCommit:LIVE,head:genesis},'Journal genesis mismatch');
  const names=fs.readdirSync(root).filter(n=>n!=='genesis.json'&&n!=='.write-lock').sort();
  assert.ok(names.length<=maxEvents&&names.every(n=>/^\d{6}\.json$/.test(n)),'Unexpected journal file; recovery review required');
  let head=genesis,total=0,ledger=[],history=[],lastKind=null;
  const baselineByCommit=new Map();
  for(let i=0;i<names.length;i++){
   assert.equal(names[i],String(i+1).padStart(6,'0')+'.json','Journal sequence gap');
   const {size,value:e}=readFile(path.join(root,names[i]));total+=size;assert.ok(total<=maxTotal,'Journal exceeds size limit');
   assert.ok(exact(e,['sequence','previous','event','sha256'])&&e.sequence===i+1&&e.previous===head&&e.sha256===hash({sequence:e.sequence,previous:e.previous,event:e.event}),'Journal chain integrity failed');
   head=e.sha256;const event=e.event;
   if(event.kind==='publication'){
    assert.ok(exact(event,['kind','record']),'Invalid publication event');
    assert.ok(history.length<100&&!['source-transition','native-source-sync'].includes(event.record.operation),'Invalid publication history or transition event kind');
    baselineByCommit.set(event.record.receipt.deploymentCommit,history.length);
    history.push(event.record);
   }else if(event.kind==='source-transition'){
    assert.ok(exact(event,['kind','record'])&&history.length<100,'Invalid source transition event');
    validateTransition(event.record,e.previous,ledger);
    history.push(event.record);
   }else if(event.kind==='native-source-sync'){
    assert.ok(exact(event,['kind','record'])&&history.length<100,'Invalid native synchronization event');
    validateNativeSync(event.record,e.previous,ledger);
    history.push(event.record);
   }else if(event.kind==='claim'||event.kind==='planned-claim'){
    const planned=event.kind==='planned-claim';
    assert.ok(exact(event,planned?['kind','approval','claim','plan','deliveryApproval']:['kind','approval','claim']),'Invalid claim event');
    const claim=event.claim,idx=baselineByCommit.get(claim.deploymentCommit),record=history[idx];
    assert.ok(idx===history.length-1&&record?.operation==='first-publication','Only latest first publication may be reserved');
    const expected=makeClaim(record,history.slice(0,idx),event.approval);
    assert.deepEqual(claim,expected,'Announcement claim does not match publication');
    if(planned){
     validateDeliveryApproval(event.plan,event.deliveryApproval);
     assertPlanClaim(event.plan,e.previous,claim,record);
     assert.equal(event.approval.ownerReference,event.deliveryApproval.ownerReference);
    }
    ledger.push(claim);validateLedger(ledger);
   }else{
    assert.ok(exact(event,['kind','key','outcome','reference'])&&event.kind==='outcome','Invalid journal event');
    ledger=recordOutcome(ledger,event.key,event.outcome,event.reference);
   }
   lastKind=event.kind;
  }
  const baseline=baselineFor(history);validateLedger(ledger);
  return {head,sequence:names.length,history,ledger,baseline,lastKind,total};
 }
 function makeClaim(record,prior,approval){
  assert.ok(record?.operation==='first-publication'&&!Object.hasOwn(record,'engine'),'Quiet edits, infrastructure and unapproved versioned releases cannot be announced');
  assert.ok(exact(approval,['manifestSha256','deploymentCommit','ownerReference','confirmed'])&&approval.confirmed===true&&note(approval.ownerReference)&&approval.manifestSha256===record.receipt.manifestSha256&&approval.deploymentCommit===record.receipt.deploymentCommit,'Explicit matching announcement approval required');
  const candidate=prepareCandidate(record.draft,baselineFor(prior));
  assert.equal(candidate.candidateSha256,record.review.candidateSha256,'Publication review changed');
  const {releaseId,version}=candidate.publicContent;
  return {kind:'claimed',key:hash({version,releaseId}),version,releaseId,candidateSha256:candidate.candidateSha256,contentSha256:candidate.binding.contentSha256,deploymentCommit:record.receipt.deploymentCommit,deploymentReference:record.receipt.reference,approvalReference:approval.ownerReference};
 }
 function assertPlanClaim(plan,head,claim,record){
  const b=plan.preview.binding;
  assert.equal(b.journalHead,head,'Plan head changed');
  assert.equal(b.manifestSha256,record.receipt.manifestSha256);
  assert.equal(b.deploymentCommit,claim.deploymentCommit);
  assert.equal(b.key,claim.key);
  assert.equal(b.version,claim.version);
  assert.equal(b.releaseId,claim.releaseId);
 }
 function append(expectedHead,makeEvent){
  directory(root);
  try{fs.mkdirSync(lock,{mode:0o700});}catch(e){if(e.code==='EEXIST')throw Error('Journal locked; interrupted writer requires review');throw e;}
  try{
   const prior=scan({underLock:true});
   assert.ok(hex(expectedHead,64)&&prior.head===expectedHead,'Journal head conflict; review current history');
   assert.ok(prior.sequence<maxEvents,'Journal event limit');
   const event=makeEvent(prior),core={sequence:prior.sequence+1,previous:prior.head,event},envelope={...core,sha256:hash(core)};
   assert.ok(prior.total+Buffer.byteLength(JSON.stringify(envelope)+'\n')<=maxTotal,'Journal exceeds size limit');
   writeNew(root,String(core.sequence).padStart(6,'0')+'.json',envelope);
   return scan({underLock:true});
  }finally{fs.rmdirSync(lock);}
 }
 function read(expectedHead){
  const s=scan();
  assert.ok(hex(expectedHead,64)&&s.head===expectedHead,'Journal head conflict; review recovery evidence');
  return s;
 }
 function appendPublication(expectedHead,record){
  return append(expectedHead,s=>{
   assert.ok(!['source-transition','native-source-sync'].includes(record.operation),'Use dedicated source transition event');
   baselineFor([...s.history,record]);return {kind:'publication',record};
  });
 }
 function appendSourceTransition(expectedHead,record){
  return append(expectedHead,s=>{
   validateTransition(record,s.head,s.ledger);
   baselineFor([...s.history,record]);
   return {kind:'source-transition',record};
  });
 }
 function appendNativeSync(expectedHead,record){
  return append(expectedHead,s=>{
   validateNativeSync(record,s.head,s.ledger);
   baselineFor([...s.history,record]);
   return {kind:'native-source-sync',record};
  });
 }
 function reserveAnnouncement(expectedHead,approval){
  return append(expectedHead,s=>{
   const record=s.history.at(-1),claim=makeClaim(record,s.history.slice(0,-1),approval);
   validateLedger([...s.ledger,claim]);return {kind:'claim',approval,claim};
  });
 }
 function reservePlannedAnnouncement(expectedHead,plan,deliveryApproval){
  return append(expectedHead,s=>{
   validateDeliveryApproval(plan,deliveryApproval);
   const record=s.history.at(-1),approval={manifestSha256:plan.binding.manifestSha256,deploymentCommit:plan.binding.deploymentCommit,ownerReference:deliveryApproval.ownerReference,confirmed:true};
   const claim=makeClaim(record,s.history.slice(0,-1),approval);
   assertPlanClaim(plan,expectedHead,claim,record);
   validateLedger([...s.ledger,claim]);
   return {kind:'planned-claim',approval,claim,plan,deliveryApproval};
  });
 }
 function finishAnnouncement(expectedHead,key,outcome,reference){
  return append(expectedHead,s=>{
   recordOutcome(s.ledger,key,outcome,reference);return {kind:'outcome',key,outcome,reference};
  });
 }
 // Exact-head copy, never an in-place restore. The source lock serializes
 // against append; the destination is new, private, and never overwritten.
 function backup(expectedHead,destination){
  directory(root);verifyPath(destination);
  const relative=path.relative(root,destination);
  assert.ok(relative.length>0&&(path.isAbsolute(relative)||relative==='..'||relative.startsWith('..'+path.sep)),'Backup must be outside source journal');
  assert.ok(!exists(destination),'Backup destination already exists');
  try{fs.mkdirSync(lock,{mode:0o700});}catch(e){if(e.code==='EEXIST')throw Error('Journal locked; interrupted writer requires review');throw e;}
  try{
   const prior=scan({underLock:true});
   assert.ok(hex(expectedHead,64)&&prior.head===expectedHead,'Journal head conflict; review recovery evidence');
   fs.mkdirSync(destination,{mode:0o700});directory(destination);
   const marker=path.join(destination,'.backup-incomplete');
   writeNew(destination,'.backup-incomplete',{expectedHead,sequence:prior.sequence});
   const names=['genesis.json',...Array.from({length:prior.sequence},(_,i)=>String(i+1).padStart(6,'0')+'.json')];
   for(const name of names){
    const from=path.join(root,name),to=path.join(destination,name);
    const original=readFile(from);
    const bytes=fs.readFileSync(from);
    assert.equal(bytes.length,original.size,'Source changed during copy');
    assert.deepEqual(JSON.parse(bytes.toString('utf8')),original.value,'Source changed during copy');
    const fd=fs.openSync(to,'wx',0o600);
    try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
    const copy=readFile(to);
    assert.deepEqual(copy.value,original.value,'Backup record mismatch');
    assert.ok(fs.readFileSync(to).equals(bytes),'Backup bytes mismatch');
   }
   assert.deepEqual(scan({underLock:true}),prior,'Source changed during backup');
   syncDirectory(destination);
   // Marker remains until every source byte and the locked chain are checked.
   fs.unlinkSync(marker);syncDirectory(destination);syncDirectory(path.dirname(destination));
   try{
    const verified=openJournal(destination,options).read(expectedHead);
    assert.deepEqual(verified,prior,'Backup replay mismatch');
    return {head:verified.head,sequence:verified.sequence,publicationCount:verified.history.length,announcementEventCount:verified.ledger.length,canPublish:false,canAnnounce:false};
   }catch(e){
    writeNew(destination,'.backup-incomplete',{expectedHead,sequence:prior.sequence});
    throw e;
   }
  }finally{fs.rmdirSync(lock);}
 }
 function exportSnapshot(expectedHead){
  directory(root);
  try{fs.mkdirSync(lock,{mode:0o700});}catch(e){if(e.code==='EEXIST')throw Error('Journal locked; interrupted writer requires review');throw e;}
  try{
   const state=scan({underLock:true});
   assert.ok(hex(expectedHead,64)&&state.head===expectedHead,'Journal head conflict; review recovery evidence');
   const files=snapshotNames(state.sequence).map(name=>{
    const p=path.join(root,name),original=readFile(p),bytes=fs.readFileSync(p),text=bytes.toString('utf8');
    assert.ok(Buffer.from(text,'utf8').equals(bytes),'Journal must contain valid UTF-8');
    assert.equal(bytes.length,original.size);assert.deepEqual(JSON.parse(text),original.value);
    return {name,text};
   });
   assert.deepEqual(scan({underLock:true}),state,'Source changed during snapshot');
   const snapshot=makeSnapshot(state.head,state.sequence,files);
   return validateSnapshot(snapshot,expectedHead,snapshot.manifestSha256);
  }finally{fs.rmdirSync(lock);}
 }
 // Inspection is read-only and explicitly not proof that a restored journal is
 // complete. Mutations require an externally retained expected head.
 return {inspect:()=>scan(),read,backup,exportSnapshot,appendPublication,appendSourceTransition,appendNativeSync,reserveAnnouncement,reservePlannedAnnouncement,finishAnnouncement,canPublish:false,canAnnounce:false};
}
module.exports={createJournal,openJournal,genesis,validateSnapshot,materializeSnapshot};

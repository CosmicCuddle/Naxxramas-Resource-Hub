'use strict';
// Private local revision store. No network calls, publishing or automatic deletion.
// Requires an owner-controlled local filesystem supporting atomic hard links.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {validateDraft,compareVersions}=require('./draft-model.cjs');
const check=(ok,message)=>{if(!ok)throw Error(message);};
const digest=s=>crypto.createHash('sha256').update(s,'utf8').digest('hex');
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const revisionName=/^([a-f0-9-]{36})\.(0|[1-9]\d*)\.json$/;
const maxBytes=32*1024*1024;
function exists(p){try{return fs.lstatSync(p);}catch(e){if(e.code==='ENOENT')return null;throw e;}}
function outsideGit(p){
 for(let cur=p;;cur=path.dirname(cur)){
  check(!exists(path.join(cur,'.git')),'Workspace cannot be inside a Git checkout');
  if(path.dirname(cur)===cur)break;
 }
}
function directory(p){
 const s=fs.lstatSync(p);check(s.isDirectory()&&!s.isSymbolicLink(),'Unsafe workspace directory');
 if(process.platform!=='win32'){
  check(s.uid===process.getuid(),'Workspace must be owned by current user');
  check((s.mode&0o077)===0,'Workspace permissions must be private (0700)');
 }
}
function openWorkspace(location,{reservedVersions=[]}={}){
 check(Array.isArray(reservedVersions),'Invalid historical version inventory');
 const reserved=Object.freeze([...reservedVersions]);
 for(const v of reserved)compareVersions(v,v);
 check(typeof location==='string'&&path.isAbsolute(location),'Use an absolute private workspace path');
 const root=path.resolve(location),parent=fs.realpathSync(path.dirname(root));
 check(path.join(parent,path.basename(root))===root,'Use a real path without redirected parents');
 check(root!==parent,'Unsafe workspace root');
 outsideGit(root);
 if(!exists(root)){try{fs.mkdirSync(root,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}}
 directory(root);
 check(!exists(path.join(root,'.backup-incomplete')),'Incomplete backup; recovery review required');
 const lock=path.join(root,'.write-lock');
 const verifyRoot=()=>{
  directory(root);check(fs.realpathSync(root)===root,'Workspace path changed');outsideGit(root);
  check(!exists(path.join(root,'.backup-incomplete')),'Incomplete backup; recovery review required');
 };
 function locked(fn){
  verifyRoot();
  try{fs.mkdirSync(lock,{mode:0o700});}catch(e){if(e.code==='EEXIST')throw Error('Workspace is locked; another save or interrupted writer needs review');throw e;}
  try{return fn();}finally{fs.rmdirSync(lock);}
 }
 function filename(id,rev){
  check(typeof id==='string'&&uuid.test(id),'Invalid draft ID');
  check(Number.isSafeInteger(rev)&&rev>=0,'Invalid revision');
  return path.join(root,id+'.'+rev+'.json');
 }
 function inventory(){
  verifyRoot();
  const found=new Map();
  for(const name of fs.readdirSync(root)){
   const m=revisionName.exec(name);
   if(!m)continue;
   check(uuid.test(m[1])&&Number.isSafeInteger(Number(m[2])),'Invalid stored revision name');
   const rev=Number(m[2]);
   if(!found.has(m[1]))found.set(m[1],[]);
   found.get(m[1]).push(rev);
  }
  for(const revs of found.values()){
   revs.sort((a,b)=>a-b);
   check(revs.every((r,i)=>r===i),'Revision history has a gap; recovery review required');
  }
  return found;
 }
 function validateStored(d){
  validateDraft(d);
  check(uuid.test(d.id),'Invalid draft ID');
  check(d.changeIds.every(x=>typeof x==='string'&&uuid.test(x)),'Invalid change ID');
  for(const i of d.imports){
   check(i&&typeof i.source==='string'&&digest(i.source)===i.sourceSha256,'Imported source integrity failed');
   check(Array.isArray(i.changeIds)&&i.changeIds.every(x=>d.changeIds.includes(x)),'Import references missing changes');
  }
 }
 function readRevision(id,rev){
  verifyRoot();
  const file=filename(id,rev),s=fs.lstatSync(file);
  check(s.isFile()&&!s.isSymbolicLink()&&s.size<=maxBytes,'Unsafe revision file');
  if(process.platform!=='win32')check(s.uid===process.getuid()&&(s.mode&0o077)===0,'Unsafe revision permissions');
  let envelope;
  try{envelope=JSON.parse(fs.readFileSync(file,'utf8'));}catch{throw Error('Revision unreadable; recovery review required');}
  check(envelope&&envelope.format===1&&typeof envelope.payload==='string'&&digest(envelope.payload)===envelope.sha256,'Revision integrity failed; recovery review required');
  const d=JSON.parse(envelope.payload);validateStored(d);
  check(d.id===id&&d.draftRevision===rev,'Revision identity mismatch');
  return d;
 }
 function list(){
  return [...inventory()].map(([id,revs])=>{const d=readRevision(id,revs.at(-1));return {id,version:d.version,title:d.title,draftRevision:d.draftRevision};});
 }
 function load(id){
  const revs=inventory().get(id);check(revs?.length,'Draft not found');return readRevision(id,revs.at(-1));
 }
 function syncDirectory(location=root){
  if(process.platform==='win32')return; // Windows directory fsync not available through this API.
  const fd=fs.openSync(location,'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
 }
 function scratchName(id,generation){
  check(uuid.test(id)&&Number.isSafeInteger(generation)&&generation>=1,'Invalid recovery identity');
  return 'scratch-'+id+'.'+generation+'.json';
 }
 function scratchNumbers(id){
  check(uuid.test(id),'Invalid draft ID');verifyRoot();
  const prefix='scratch-'+id+'.';
  const nums=fs.readdirSync(root).filter(n=>n.startsWith(prefix)&&n.endsWith('.json')).map(n=>{
   const text=n.slice(prefix.length,-5),v=Number(text);
   check(Number.isSafeInteger(v)&&v>=1&&String(v)===text,'Invalid recovery filename');return v;
  }).sort((a,b)=>a-b);
  check(nums.every((v,i)=>v===i+1),'Recovery history has a gap');
  return nums;
 }
 function validateScratch(s){
  check(s&&uuid.test(s.id)&&Number.isSafeInteger(s.generation)&&s.generation>=1,'Invalid recovery identity');
  check(Number.isSafeInteger(s.baseRevision)&&s.baseRevision>=0,'Invalid recovery base');
  check(s.format===undefined||['plain-text-markdown','json','csv'].includes(s.format),'Invalid recovery format');
  if(s.discarded===true){check(s.patch===null&&s.source===''&&s.changeId===null&&s.metadata===undefined,'Invalid discarded recovery');return;}
  if(s.metadata!==undefined){
   const m=s.metadata,keys=['title','updateType','classifications'];
   check(m&&typeof m==='object'&&!Array.isArray(m)&&Object.keys(m).length===keys.length&&keys.every(k=>Object.hasOwn(m,k)),'Invalid recovery metadata');
   check(typeof m.title==='string'&&m.title.length<=200&&typeof m.updateType==='string'&&m.updateType.length<=100&&Array.isArray(m.classifications)&&m.classifications.length<=7&&m.classifications.every(c=>typeof c==='string'&&c.length<=100)&&new Set(m.classifications).size===m.classifications.length,'Invalid recovery metadata fields');
   check(s.patch===null&&s.changeId===null&&s.source==='','Recovery metadata must be separate from other unfinished input');
  }
  check(s.discarded===false&&typeof s.source==='string'&&s.source.length<=2000000,'Invalid pasted recovery text');
  if(s.patch===null){check(s.changeId===null,'Invalid recovery change');}
  else{
   check(uuid.test(s.changeId)&&s.patch&&typeof s.patch==='object'&&!Array.isArray(s.patch),'Invalid recovery change');
   const keys=['title','description','primaryCategoryId','updateType','changeType'];
   check(Object.keys(s.patch).length===keys.length&&keys.every(k=>typeof s.patch[k]==='string'),'Invalid recovery fields');
   check(s.patch.title.length<=200&&s.patch.description.length<=1000000&&keys.slice(2).every(k=>s.patch[k].length<=100),'Recovery fields too large');
  }
 }
 function readScratch(id,generation){
  verifyRoot();const file=path.join(root,scratchName(id,generation)),st=fs.lstatSync(file);
  check(st.isFile()&&!st.isSymbolicLink()&&st.size<=maxBytes,'Unsafe recovery file');
  if(process.platform!=='win32')check(st.uid===process.getuid()&&(st.mode&0o077)===0,'Unsafe recovery permissions');
  const env=JSON.parse(fs.readFileSync(file,'utf8'));
  check(env&&env.format===1&&typeof env.payload==='string'&&digest(env.payload)===env.sha256,'Recovery integrity failed');
  const s=JSON.parse(env.payload);validateScratch(s);
  check(s.id===id&&s.generation===generation,'Recovery identity mismatch');return s;
 }
 function getScratch(id){
  load(id);const nums=scratchNumbers(id);
  return nums.length?readScratch(id,nums.at(-1)):null;
 }
 function appendScratch(s){
  validateScratch(s);
  const payload=JSON.stringify(s),bytes=Buffer.from(JSON.stringify({format:1,sha256:digest(payload),payload})+'\n');
  check(bytes.length<=maxBytes,'Recovery exceeds local storage limit');
  const dest=path.join(root,scratchName(s.id,s.generation)),temp=path.join(root,'.pending-'+crypto.randomUUID());
  let fd;
  try{
   fd=fs.openSync(temp,'wx',0o600);fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
   fs.linkSync(temp,dest);syncDirectory();
  }finally{if(fd!==undefined)fs.closeSync(fd);if(exists(temp))fs.unlinkSync(temp);}
  return readScratch(s.id,s.generation);
 }
 function saveScratch(id,expectedGeneration,{baseRevision,changeId=null,patch=null,source='',format='plain-text-markdown',metadata}){
  return locked(()=>{
   const d=load(id),prior=getScratch(id);
   check((prior?.generation??0)===expectedGeneration,'Recovery revision conflict');
   check(d.draftRevision===baseRevision,'Draft revision conflict');
   check(patch===null||d.changeIds.includes(changeId),'Recovery change not found');
   check(patch!==null||source.length>0||metadata!==undefined,'No unfinished input to recover');
   return appendScratch({id,generation:expectedGeneration+1,baseRevision,changeId,patch,source,format,discarded:false,...(metadata===undefined?{}:{metadata})});
  });
 }
 function discardScratch(id,expectedGeneration){
  return locked(()=>{
   const d=load(id),prior=getScratch(id);
   check(prior&&!prior.discarded&&prior.generation===expectedGeneration,'Recovery revision conflict');
   return appendScratch({id,generation:expectedGeneration+1,baseRevision:d.draftRevision,changeId:null,patch:null,source:'',discarded:true});
  });
 }
 // Unassigned contributions are immutable, independent of any patch version.
 const contributionModel=require('./contributions.cjs');
 const inboxName=id=>{check(typeof id==='string'&&uuid.test(id),'Invalid contribution ID');return 'inbox-'+id+'.json';};
 function readInbox(id){
  verifyRoot();const file=path.join(root,inboxName(id)),st=fs.lstatSync(file);
  check(st.isFile()&&!st.isSymbolicLink()&&st.size<=maxBytes,'Unsafe inbox file');
  if(process.platform!=='win32')check(st.uid===process.getuid()&&(st.mode&0o077)===0,'Unsafe inbox permissions');
  const env=JSON.parse(fs.readFileSync(file,'utf8'));
  check(env&&env.format===1&&typeof env.payload==='string'&&digest(env.payload)===env.sha256,'Inbox integrity failed');
  const row=JSON.parse(env.payload);contributionModel.validateContributions([row]);
  check(row.contributionId===id,'Inbox identity mismatch');return row;
 }
 function listInbox(){
  verifyRoot();
  const ids=fs.readdirSync(root).filter(n=>n.startsWith('inbox-')&&n.endsWith('.json')).map(n=>n.slice(6,-5)).sort();
  check(ids.length<=100,'Inbox record limit');
  const rows=ids.map(readInbox);
  check(rows.reduce((sum,r)=>sum+Buffer.byteLength(r.source,'utf8'),0)<=8*1024*1024,'Inbox size limit');
  return rows;
 }
 const sameContribution=(a,b)=>require('node:util').isDeepStrictEqual(a,b);
 const collides=(a,b)=>a.contributionId===b.contributionId||a.sourceSha256===b.sourceSha256;
 function ensureContributionAvailability(rows,exceptDraftId=null,allowedInboxRows=[]){
  if(!rows?.length)return;
  const inbox=listInbox(),others=[];
  for(const [id,revs] of inventory())if(id!==exceptDraftId)others.push(...(readRevision(id,revs.at(-1)).contributions||[]));
  for(const row of rows){
   check(!others.some(x=>collides(x,row)),'Duplicate contribution in workspace');
   for(const original of inbox.filter(x=>collides(x,row))){
    check(sameContribution(original,row)&&allowedInboxRows.some(x=>sameContribution(x,row)),'Duplicate contribution in inbox; use explicit assignment');
   }
  }
 }
 function inboxAssignments(){
  const rows=listInbox(),drafts=[];
  for(const [id,revs] of inventory())drafts.push(readRevision(id,revs.at(-1)));
  return rows.map(row=>{
   const owners=drafts.filter(d=>(d.contributions||[]).some(x=>collides(x,row)));
   check(owners.length<=1,'Duplicate contribution assignment; recovery review required');
   const d=owners[0];
   if(d)check(d.contributions.some(x=>sameContribution(x,row)),'Inbox assignment source mismatch');
   return {row,assignment:d?{draftId:d.id,version:d.version,draftRevision:d.draftRevision}:null};
  });
 }
 function assignInbox(id,sourceSha256,draftId,expectedRevision){
  return locked(()=>{
   const row=readInbox(id);
   check(row.sourceSha256===sourceSha256,'Contribution source conflict');
   const d=load(draftId);
   check(d.draftRevision===expectedRevision,'Draft revision conflict');
   const next=require('./draft-model.cjs').stageContribution(d,expectedRevision,row.source);
   ensureContributionAvailability(next.contributions,draftId,[...(d.contributions||[]),row]);
   return append(next);
  });
 }
 function reviewInbox(source){
  const row=contributionModel.stageContribution([],source)[0];
  ensureContributionAvailability([row]);
  const current=listInbox();
  check(current.length<100&&current.reduce((sum,r)=>sum+Buffer.byteLength(r.source,'utf8'),Buffer.byteLength(row.source,'utf8'))<=8*1024*1024,'Inbox size limit');
  return row;
 }
 function saveInbox(source){
  return locked(()=>{
   const row=reviewInbox(source),payload=JSON.stringify(row);
   const bytes=Buffer.from(JSON.stringify({format:1,sha256:digest(payload),payload})+'\n');
   const dest=path.join(root,inboxName(row.contributionId)),temp=path.join(root,'.pending-'+crypto.randomUUID());
   let fd;
   try{
    fd=fs.openSync(temp,'wx',0o600);fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
    fs.linkSync(temp,dest);syncDirectory();
   }finally{if(fd!==undefined)fs.closeSync(fd);if(exists(temp))fs.unlinkSync(temp);}
   return readInbox(row.contributionId);
  });
 }
 function append(d){
  validateStored(d);
  const payload=JSON.stringify(d),bytes=Buffer.from(JSON.stringify({format:1,sha256:digest(payload),payload})+'\n');
  check(bytes.length<=maxBytes,'Draft exceeds local storage limit');
  const dest=filename(d.id,d.draftRevision),temp=path.join(root,'.pending-'+crypto.randomUUID());
  let fd;
  try{
   fd=fs.openSync(temp,'wx',0o600);
   fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
   // Atomic, no-overwrite commit point; an interrupted temp file is never a revision.
   fs.linkSync(temp,dest);syncDirectory();
  }finally{
   if(fd!==undefined)fs.closeSync(fd);
   if(exists(temp))fs.unlinkSync(temp);
  }
  return readRevision(d.id,d.draftRevision);
 }
 function create(d){
  return locked(()=>{
   validateStored(d);
   check(d.draftRevision===0&&d.publicationRevision===0,'New draft must start at revision zero');
   check(!list().some(x=>x.id===d.id||compareVersions(x.version,d.version)===0),'Duplicate local draft ID or version');
   if(!d.historicalOrigin)check(!reserved.some(v=>compareVersions(v,d.version)===0),'Version already exists in historical archive');
   else check(reserved.some(v=>v===d.version),'Historical draft requires a matching archive inventory');
   ensureContributionAvailability(d.contributions,d.id);
   return append(d);
  });
 }
 function save(id,expectedRevision,next){
  return locked(()=>{
   const current=load(id);
   check(current.draftRevision===expectedRevision,'Draft revision conflict');
   validateStored(next);
   check(next.draftRevision===expectedRevision+1,'Next revision must advance exactly once');
   for(const k of ['id','version','entryDate','publicationRevision','schemaVersion'])check(next[k]===current[k],'Immutable draft field: '+k);
   check(require('node:util').isDeepStrictEqual(next.historicalOrigin,current.historicalOrigin),'Immutable historical origin');
   check(require('node:util').isDeepStrictEqual(next.packageOrigins,current.packageOrigins),'Immutable package provenance');
   // Saved review history is append-only in ordinary saves; explicit snapshot
   // restore retains earlier history in immutable prior revisions.
   const priorReviews=current.contributionReviews||[];
   check(require('node:util').isDeepStrictEqual((next.contributionReviews||[]).slice(0,priorReviews.length),priorReviews),'Immutable contribution review history');
   for(const key of ['contributionApprovals','contributionIntegrations']){
    const prior=current[key]||[];
    check(require('node:util').isDeepStrictEqual((next[key]||[]).slice(0,prior.length),prior),'Immutable contribution authorization and integration history');
   }
   ensureContributionAvailability(next.contributions,id,current.contributions||[]);
   return append(next);
  });
 }
 function history(id){
  const revs=inventory().get(id);check(revs?.length,'Draft not found');
  return revs.map(revision=>{
   try{readRevision(id,revision);return {revision,valid:true};}
   catch{return {revision,valid:false};}
  });
 }
 // Explicit restore of an older validated snapshot, without deleting newer work.
 // A corrupt latest revision is intentionally not overwritten by this operation.
 function restore(id,expectedRevision,sourceRevision){
  return locked(()=>{
   const current=load(id);
   check(current.draftRevision===expectedRevision,'Draft revision conflict');
   check(Number.isSafeInteger(sourceRevision)&&sourceRevision>=0&&sourceRevision<expectedRevision,'Select an earlier revision');
   const prior=readRevision(id,sourceRevision);
   for(const k of ['id','version','entryDate','publicationRevision','schemaVersion'])check(prior[k]===current[k],'Snapshot identity mismatch');
   check(require('node:util').isDeepStrictEqual(prior.historicalOrigin,current.historicalOrigin),'Snapshot historical origin mismatch');
   check(require('node:util').isDeepStrictEqual(prior.packageOrigins,current.packageOrigins),'Snapshot package provenance mismatch');
   ensureContributionAvailability(prior.contributions,id,prior.contributions||[]);
   prior.draftRevision=expectedRevision+1;
   return append(prior);
  });
 }
 // Copy all validated snapshots to a NEW owner-controlled directory. Never
 // overwrite a backup or silently skip a corrupt revision. No network or Git.
 function backupTo(location){
  return locked(()=>{
   check(typeof location==='string'&&path.isAbsolute(location),'Use an absolute private backup path');
   const target=path.resolve(location),parent=fs.realpathSync(path.dirname(target));
   check(path.join(parent,path.basename(target))===target,'Use a real backup path without redirected parents');
   const inside=(a,b)=>{const relative=path.relative(a,b);return relative===''||(!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep));};
   check(!inside(root,target)&&!inside(target,root),'Backup must be separate from the workspace');
   outsideGit(target);
   check(!exists(target),'Backup destination already exists');
   const revisions=[],scratch=[];
   for(const [id,revs] of inventory()){
    for(const revision of revs){readRevision(id,revision);revisions.push({id,revision});}
    for(const generation of scratchNumbers(id)){readScratch(id,generation);scratch.push({id,generation});}
   }
   const inbox=listInbox();
   const files=[...revisions.map(({id,revision})=>({name:path.basename(filename(id,revision)),id,revision})),...scratch.map(({id,generation})=>({name:scratchName(id,generation),id,generation})),...inbox.map(row=>({name:inboxName(row.contributionId),inboxId:row.contributionId}))];
   // A corrupt or incomplete source fails before destination creation.
   fs.mkdirSync(target,{mode:0o700});directory(target);
   const marker=path.join(target,'.backup-incomplete');
   function writeNew(file,bytes){
    const fd=fs.openSync(file,'wx',0o600);
    try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
   }
   writeNew(marker,'Backup is not complete.\n');
   syncDirectory(target);syncDirectory(parent);
   const manifest={format:1,files:[]};
   for(const {id,revision,generation,name,inboxId} of files){
    const source=path.join(root,name),dest=path.join(target,name);
    const bytes=fs.readFileSync(source);
    // Recheck bytes after reading, not just the earlier inventory.
    const envelope=JSON.parse(bytes.toString('utf8'));
    check(digest(envelope.payload)===envelope.sha256,'Source changed during backup');
    const payload=JSON.parse(envelope.payload);
    if(inboxId!==undefined){contributionModel.validateContributions([payload]);check(payload.contributionId===inboxId,'Inbox identity changed during backup');}
    else if(generation!==undefined){validateScratch(payload);check(payload.id===id&&payload.generation===generation,'Recovery identity changed during backup');}
    else{validateStored(payload);check(payload.id===id&&payload.draftRevision===revision,'Source identity changed during backup');}
    writeNew(dest,bytes);
    const sha256=crypto.createHash('sha256').update(bytes).digest('hex');
    check(crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex')===sha256,'Backup verification failed');
    manifest.files.push({name,sha256});
   }
   writeNew(path.join(target,'backup-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
   syncDirectory(target);
   // Completion marker removed only after every snapshot is copied and checked.
   fs.unlinkSync(marker);syncDirectory(target);
   return {drafts:new Set(revisions.map(x=>x.id)).size,revisions:revisions.length,verified:true};
  });
 }
 function recoveryStatus(){
  verifyRoot();
  return {writeLocked:!!exists(lock),pendingFiles:fs.readdirSync(root).filter(x=>x.startsWith('.pending-')).length};
 }
 return Object.freeze({create,save,list,load,history,readRevision,restore,backupTo,recoveryStatus,getScratch,saveScratch,discardScratch,listInbox,reviewInbox,saveInbox,inboxAssignments,assignInbox});
}
module.exports={openWorkspace};

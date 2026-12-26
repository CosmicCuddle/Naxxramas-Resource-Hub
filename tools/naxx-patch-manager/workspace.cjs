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
   const revisions=[];
   for(const [id,revs] of inventory())for(const revision of revs){
    readRevision(id,revision);revisions.push({id,revision});
   }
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
   for(const {id,revision} of revisions){
    const source=filename(id,revision),name=path.basename(source),dest=path.join(target,name);
    const bytes=fs.readFileSync(source);
    // Recheck bytes after reading, not just the earlier inventory.
    const envelope=JSON.parse(bytes.toString('utf8'));
    check(digest(envelope.payload)===envelope.sha256,'Source changed during backup');
    const payload=JSON.parse(envelope.payload);validateStored(payload);
    check(payload.id===id&&payload.draftRevision===revision,'Source identity changed during backup');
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
 return Object.freeze({create,save,list,load,history,readRevision,restore,backupTo,recoveryStatus});
}
module.exports={openWorkspace};

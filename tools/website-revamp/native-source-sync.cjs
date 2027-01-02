'use strict';
// Review-only native data update planner. No file writes, Git ref operations,
// journal authority or announcement. Existing v1/v3 replay stays immutable.
const assert=require('node:assert/strict'),{isDeepStrictEqual:eq}=require('node:util'),{createHash}=require('node:crypto');
const {parseEmbedded,buildSlimPublicShell}=require('./slim-public-shell.cjs');
const {inventory}=require('../naxx-patch-manager/modular-publication-review.cjs');
const routes=require('../../assets/naxx-easy-save-routes.js');
const HTML=['site-content.html','patches/content.html','change-notes/content.html'];
const NOTES=['patches/update-1.0.6.8.4.json','change-notes/update-1.0.6.8.4.json'];
const PATHS=[...HTML,...NOTES],LOADER='patch-notes/index.html',PATCH='patches/content.html';
const protectedSections=new Set(['Patches','Change Notes','Optional Patches']);
const allowed=new Set(['siteTitle','siteSubtitle','sideFooterTitle','sideFooterSubtitle','mainFooterTitle','mainFooterSubtitle','navigationLabels','navigationIcons','navigationIconImages','customMenuPages','classSuboptions','classHandbookTitles','deletedClassHandbooks','classHandbooksResetV1','genericDungeonHandbookTitle','classHandbookBackgrounds','dungeonHandbooks','dungeonHandbookDetails','dungeonHandbookBackgrounds','playerbotInformation','classIconImages','temporaryBans','sectionText','pageBackgrounds','resources']);
const sha=b=>createHash('sha256').update(b).digest('hex');
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
const byPath=(a,b)=>a.path<b.path?-1:a.path>b.path?1:0;
const safe=(v,msg)=>assert.ok(v,msg);
function parse(text){
 safe(typeof text==='string'&&Buffer.byteLength(text)<=64*1024*1024,'Invalid native source size');
 try{return parseEmbedded(text)}catch{throw Error('Native source data could not be parsed');}
}
function resources(data){
 const ids=new Set();for(const r of data.resources){safe(r&&typeof r.id==='string'&&r.id.length>0&&typeof r.section==='string'&&!ids.has(r.id),'Invalid or duplicate native resource identity');ids.add(r.id);}
 return data.resources.filter(r=>protectedSections.has(r.section));
}
function inspectNative(before,after){
 const a=parse(before),b=parse(after);
 safe(a.before===b.before&&a.after===b.after,'Native HTML, script or style changes require separate review');
 safe(eq(resources(a.data),resources(b.data)),'Patch Notes, Change Notes and Optional Patches must use their separate publication review');
 const changed=[];
 for(const key of new Set([...Object.keys(a.data),...Object.keys(b.data)])){
  if(eq(a.data[key],b.data[key]))continue;
  safe(allowed.has(key),'Unsupported native data field changed');
  if(key==='sectionText'||key==='pageBackgrounds'){
   for(const section of protectedSections)safe(eq(a.data[key]?.[section],b.data[key]?.[section]),'Protected patch section metadata changed');
  }
  changed.push(key);
 }
 safe(changed.length>0,'No semantic native data change');
 return changed.sort();
}
function planNativeSourceSync({sourceCommit,expectedSourceCommit,baseFiles,updates,priorAssets,loader}){
 safe(hex(sourceCommit,40)&&sourceCommit===expectedSourceCommit,'Native draft is stale');
 safe(Array.isArray(baseFiles)&&baseFiles.length===PATHS.length,'Complete native baseline required');
 const base=new Map();
 for(const f of baseFiles){
  safe(f&&PATHS.includes(f.path)&&!base.has(f.path)&&typeof f.text==='string'&&hex(f.sha256,64)&&sha(f.text)===f.sha256,'Invalid native baseline');
  base.set(f.path,f);
 }
 const before=inventory(priorAssets);
 safe(typeof loader==='string'&&sha(loader)===before.get(LOADER),'Modular loader differs from baseline');
 safe(Array.isArray(updates)&&updates.length>0&&updates.length<=HTML.length,'Expected native data-only updates');
 const seen=new Set(),nativeChanges=[],files=[];
 for(const f of updates){
  safe(f&&HTML.includes(f.path)&&!seen.has(f.path)&&typeof f.text==='string','Unsupported native update path');
  seen.add(f.path);const old=base.get(f.path);
  safe(f.beforeSha256===old.sha256,'Native update baseline differs');
  const fields=inspectNative(old.text,f.text),afterSha256=sha(f.text);
  nativeChanges.push({path:f.path,beforeSha256:old.sha256,afterSha256,fields});
  files.push({path:f.path,text:f.text,candidateSha256:afterSha256});
 }
 // Validate the exact existing Easy Save ownership and mirror rules, not
 // merely a caller-supplied list of modified HTML files. Initial scope is
 // native main-page data; patch/optional edits and guide markup are separate.
 const main=updates.find(f=>f.path===HTML[0]);
 safe(main,'Native synchronization must originate from the main Admin route');
 let planned;
 try{
  planned=routes.plan({route:'main',files:Object.fromEntries([...base].map(([p,f])=>[p,f.text])),before:parse(base.get(HTML[0]).text).data,after:parse(main.text).data});
 }catch{throw Error('Native Easy Save ownership or mirror validation failed');}
 safe(planned.files.length===updates.length,'Native update does not include every required mirror');
 for(const f of planned.files){
  const actual=updates.find(x=>x.path===f.path);
  safe(actual&&HTML.includes(f.path)&&eq(parse(actual.text).data,parse(f.text).data),'Native update differs from Easy Save source ownership plan');
 }
 const next=new Map(before),derivedChanges=[];
 function add(path,bytes){
  const binary=Buffer.isBuffer(bytes),digest=sha(bytes),old=before.get(path)??null;
  if(path!==LOADER)safe(path.includes(digest)&&(old===null||old===digest),'Immutable public asset mismatch');
  if(old===digest)return;
  derivedChanges.push({path,beforeSha256:old,afterSha256:digest});
  next.set(path,digest);
  files.push({path,...(binary?{bytes}:{text:bytes}),candidateSha256:digest});
 }
 // Preserve every existing archive and content-addressed object. Only the
 // native shell and its exact loader reference can move in this first scope.
 const update=updates.find(f=>f.path===PATCH);
 if(update){
  const prior=buildSlimPublicShell(base.get(PATCH).text),candidate=buildSlimPublicShell(update.text);
  const oldPath='patch-notes/data/shell/'+prior.summary.shellSha256+'.html';
  const newPath='patch-notes/data/shell/'+candidate.summary.shellSha256+'.html';
  safe(before.get(oldPath)===prior.summary.shellSha256,'Prior native shell differs from journal inventory');
  for(const f of prior.files)safe(before.get(f.path)===f.sha256,'Prior native image differs from inventory');
  safe(oldPath!==newPath,'Native patch source changed without public shell change');
  safe(loader.split(oldPath).length===3,'Unexpected modular loader shell references');
  add(newPath,candidate.shell);
  for(const f of candidate.files){safe(sha(f.bytes)===f.sha256,'Generated image digest differs');add(f.path,f.bytes);}
  add(LOADER,loader.replaceAll(oldPath,newPath));
 }
 safe(nativeChanges.length+derivedChanges.length<=100,'Native synchronization exceeds bounded review scope');
 const resultInventory=[...next].map(([path,sha256])=>({path,sha256})).sort(byPath);
 inventory(resultInventory);
 const manifest={format:1,operation:'native-source-sync',announcement:'suppressed-infrastructure',sourceCommit,nativeChanges:nativeChanges.sort(byPath),derivedChanges:derivedChanges.sort(byPath),inventory:resultInventory,unchangedNative:PATHS.filter(p=>!seen.has(p)).sort().map(p=>({path:p,sha256:base.get(p).sha256}))};
 return {manifest,manifestSha256:sha(JSON.stringify(manifest)),files:files.sort(byPath),canPublish:false,canAppend:false,canAnnounce:false};
}
module.exports={inspectNative,planNativeSourceSync};

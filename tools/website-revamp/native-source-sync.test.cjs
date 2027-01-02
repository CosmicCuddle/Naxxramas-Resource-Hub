'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {inspectNative,planNativeSourceSync}=require('./native-source-sync.cjs');
const {buildSlimPublicShell,parseEmbedded}=require('./slim-public-shell.cjs');
const sha=b=>createHash('sha256').update(b).digest('hex');
const sourceCommit='a'.repeat(40),patch='patches/content.html',home='site-content.html',change='change-notes/content.html',loaderPath='patch-notes/index.html';
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWf8AAAAASUVORK5CYII=';
const data=()=>({adminPassword:'synthetic-editor-only',siteTitle:'Old title',classHandbookTitles:{Mage:'Original title'},resources:[{id:'r1',section:'Patches',content:'original'},{id:'r2',section:'Optional Patches',content:'optional'},{id:'r3',section:'Class Handbooks',content:'original handbook'}],sectionText:{Patches:'unchanged',Home:'old'},pageBackgrounds:{},classHandbookBackgrounds:{Mage:{data:'data:image/png;base64,'+png}},dungeonHandbookBackgrounds:{},classIconImages:{},dungeonHandbookDetails:{}});
const html=d=>'<!doctype html><script id="embedded-data">window.NAXX_DATA = '+JSON.stringify(d)+';</script><script>function openAdmin(){originalOpen();}function unlockAdmin(){originalUnlock();}function enterVisualAdminMode(){originalEnter();}</script>';
function fixture(){
 const original=html(data()),slim=buildSlimPublicShell(original),shell='patch-notes/data/shell/'+slim.summary.shellSha256+'.html';
 const loader='var SOURCE="/Naxxramas-Resource-Hub/'+shell+'"; editor.source("'+shell+'","force-cache");';
 const baseFiles=[home,patch,change].map(path=>({path,text:original,sha256:sha(original)}));
 for(const [path,section] of [['patches/update-1.0.6.8.4.json','Patches'],['change-notes/update-1.0.6.8.4.json','Change Notes']]){
  const text=JSON.stringify({id:'external-'+section,section,title:'Patch 1.0.6.8.4',content:'note'});
  baseFiles.push({path,text,sha256:sha(text)});
 }
 const archive='{"release":"historical"}',archivePath='patch-notes/data/releases/historical-1.0.6.8.'+sha(archive)+'.json';
 const priorAssets=[{path:loaderPath,sha256:sha(loader)},...['preview.js','presentation.js','preview.css'].map(p=>({path:'patch-notes/'+p,sha256:sha(p)})),{path:shell,sha256:slim.summary.shellSha256},{path:archivePath,sha256:sha(archive)},...slim.files.map(({path,sha256})=>({path,sha256}))];
 const update=(path,fn)=>{const d=data();fn(d);return {path,beforeSha256:sha(original),text:html(d)}};
 return {input:{sourceCommit,expectedSourceCommit:sourceCommit,baseFiles,priorAssets,loader,updates:[]},update,archivePath,shell,original};
}
test('shared title update regenerates only the necessary shell and loader, retaining original archive and images',()=>{
 const f=fixture(),rename=d=>d.siteTitle='New title';
 const result=planNativeSourceSync({...f.input,updates:[f.update(home,rename),f.update(patch,rename),f.update(change,rename)]});
 assert.equal(result.manifest.nativeChanges.length,3);assert.equal(result.manifest.derivedChanges.length,2);assert.equal(result.files.length,5);
 assert.equal(result.canPublish,false);assert.equal(result.canAppend,false);assert.equal(result.canAnnounce,false);
 const map=new Map(result.manifest.inventory.map(r=>[r.path,r.sha256]));
 for(const r of f.input.priorAssets.filter(r=>r.path!==loaderPath))assert.equal(map.get(r.path),r.sha256);
 const shell=result.files.find(x=>x.path.startsWith('patch-notes/data/shell/'));
 assert.equal(parseEmbedded(shell.text).data.siteTitle,'New title');assert.equal(parseEmbedded(shell.text).data.adminPassword,null);
 assert.ok(!shell.text.includes(data().adminPassword));
 const loader=result.files.find(x=>x.path===loaderPath);
 assert.equal(loader.text.split(shell.path).length,3);assert.ok(!loader.text.includes(f.shell));assert.equal(sha(JSON.stringify(result.manifest)),result.manifestSha256);
});
test('home-only change advances native baseline without touching derived archive assets',()=>{
 const f=fixture(),r=planNativeSourceSync({...f.input,updates:[f.update(home,d=>d.classHandbookTitles.Mage='Edited title')]});
 assert.equal(r.files.length,1);assert.equal(r.manifest.derivedChanges.length,0);
 assert.deepEqual(new Map(r.manifest.inventory.map(x=>[x.path,x.sha256])),new Map(f.input.priorAssets.map(x=>[x.path,x.sha256])));
});
test('patch history, optional patch records, external note files and patch metadata are protected',()=>{
 const f=fixture();
 for(const edit of [d=>d.resources[0].content='changed',d=>d.resources.splice(1,1),d=>d.resources[0].section='Home',d=>d.resources.push({id:'new',section:'Change Notes'}),d=>d.sectionText.Patches='changed']){
  assert.throws(()=>planNativeSourceSync({...f.input,updates:[f.update(patch,edit)]}),/separate publication review|Protected patch section/);
 }
 assert.throws(()=>planNativeSourceSync({...f.input,updates:[{path:'patches/update-1.0.6.8.4.json',beforeSha256:sha('{"id":"external-note"}'),text:'{}'}]}),/Unsupported native update path/);
});
test('stale inputs, credential changes, duplicate resources, code changes, unknown fields and invalid loader rejected',()=>{
 const f=fixture(),u=f.update(patch,d=>d.siteTitle='New');
 assert.throws(()=>planNativeSourceSync({...f.input,expectedSourceCommit:'b'.repeat(40),updates:[u]}),/stale/);
 assert.throws(()=>planNativeSourceSync({...f.input,updates:[{...u,beforeSha256:'b'.repeat(64)}]}),/baseline differs/);
 assert.throws(()=>planNativeSourceSync({...f.input,updates:[u,u]}),/Unsupported native update path/);
 assert.throws(()=>inspectNative(f.original,html({...data(),adminPassword:'different'})),/Unsupported native data field/);
 assert.throws(()=>inspectNative(f.original,html({...data(),newField:'unknown'})),/Unsupported native data field/);
 const d=data();d.resources.push(d.resources[0]);assert.throws(()=>inspectNative(f.original,html(d)),/duplicate native resource/);
 assert.throws(()=>inspectNative(f.original,u.text.replace('originalOpen()','otherOpen()')),/HTML, script or style/);
 assert.throws(()=>planNativeSourceSync({...f.input,loader:f.input.loader+'x',updates:[u]}),/loader differs/);
});
test('semantic no-op is rejected rather than producing a spurious source transition',()=>{
 const f=fixture();assert.throws(()=>inspectNative(f.original,f.original),/No semantic native data change/);
});

test('incomplete shared changes and missing mirrored resource updates are refused',()=>{
 const f=fixture();
 assert.throws(()=>planNativeSourceSync({...f.input,updates:[f.update(home,d=>d.siteTitle='New')]}),/every required mirror/);
 assert.throws(()=>planNativeSourceSync({...f.input,updates:[f.update(home,d=>d.resources[2].content='Edited handbook')]}),/every required mirror/);
 assert.throws(()=>planNativeSourceSync({...f.input,updates:[f.update(patch,d=>d.siteTitle='New')]}),/main Admin route/);
});

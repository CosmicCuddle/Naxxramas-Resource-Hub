'use strict';
// Public candidate only. Existing original export, source paths and editor
// session gate remain unchanged. Rebuild after any native source change.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const {buildSlimPublicShell}=require('./slim-public-shell.cjs');
const {buildModularPreview}=require('./modular-preview.cjs');
const sha=t=>createHash('sha256').update(t,'utf8').digest('hex');
function replaceOnce(text,before,after){
 assert.equal(text.split(before).length,2,'Unexpected public loader marker');
 return text.replace(before,()=>after);
}
function adaptSlimLoader(loader,shellPath){
 assert.ok(/^patch-notes\/data\/shell\/[a-f0-9]{64}\.html$/.test(shellPath),'Invalid immutable shell path');
 const gate="if(editor?.editing){location.replace(new URL('patches/'+location.search+location.hash,root).href);return;}";
 assert.equal(loader.split(gate).length,2,'Missing original editing-session redirect');
 const original="editor.source('patches/content.html','no-cache')";
 assert.ok(loader.indexOf(gate)<loader.indexOf(original),'Editor must redirect before reading public shell');
 let out=replaceOnce(loader,'var SOURCE="../patches/content.html";','var SOURCE="/Naxxramas-Resource-Hub/'+shellPath+'";');
 out=replaceOnce(out,original,"editor.source('"+shellPath+"','force-cache')");
 out=replaceOnce(out,'fetch(SOURCE,{cache:"no-cache"})','fetch(SOURCE,{cache:"force-cache"})');
 assert.ok(out.includes(gate)&&out.includes("patches/update-1.0.6.8.4.json")&&out.includes('NaxxRevampPresentation.render(html,true)'),'Native loader behavior changed');
 return out;
}
function buildPublicPerformanceCandidate({nativeSource,nativeSourceSha256,loader,loaderSha256,archiveState,stylesheet,stylesheetSha256}){
 assert.equal(sha(nativeSource),nativeSourceSha256,'Native source digest changed');
 assert.equal(sha(loader),loaderSha256,'Native loader digest changed');
 assert.equal(sha(stylesheet),stylesheetSha256,'Native stylesheet digest changed');
 const addition=fs.readFileSync(path.join(__dirname,'advanced-preview.css'),'utf8').replace(/\r\n/g,'\n');
 const css=stylesheet+'\n'+addition;
 const slim=buildSlimPublicShell(nativeSource),modular=buildModularPreview(archiveState);
 const shellPath='patch-notes/data/shell/'+slim.summary.shellSha256+'.html',newLoader=adaptSlimLoader(loader,shellPath);
 const files=[...modular.files,{path:'patch-notes/preview.css',baselineSha256:stylesheetSha256,candidateSha256:sha(css),text:css},{path:'patch-notes/index.html',baselineSha256:loaderSha256,candidateSha256:sha(newLoader),text:newLoader},{path:shellPath,baselineSha256:null,candidateSha256:slim.summary.shellSha256,text:slim.shell},...slim.files.map(f=>({path:f.path,baselineSha256:null,candidateSha256:f.sha256,bytes:f.bytes,mime:f.mime}))];
 assert.equal(new Set(files.map(f=>f.path)).size,files.length,'Duplicate candidate asset path');
 return {files,summary:{...slim.summary,archiveManifestSha256:modular.manifestSha256,assetCount:files.length},canPublish:false,canAnnounce:false};
}
module.exports={adaptSlimLoader,buildPublicPerformanceCandidate};

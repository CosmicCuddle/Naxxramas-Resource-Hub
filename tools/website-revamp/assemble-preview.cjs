'use strict';
// Isolated public preview only. Never write to the repository or publish.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),cp=require('node:child_process'),assert=require('node:assert/strict');
const {adaptLoader,adaptGuideEntry,adaptGuideBootstrap,adaptTalentEntry,presentationSource}=require('./route-fixture.cjs');
const {bundle}=require('./preview-bundle.cjs');
const {legacyDestination}=require('./legacy-route.cjs');
const PIN='c898f0f9a057f492608ad6d2d0b24cb2e8c6497b',prefix='/Naxxramas-Resource-Hub/';
const root=fs.realpathSync(path.resolve(__dirname,'../..'));
const git=args=>cp.execFileSync('git',args,{cwd:root,maxBuffer:64*1024*1024});
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
const rawPaths=['site-content.html','patches/content.html','change-notes/content.html','patches/update-1.0.6.8.4.json','change-notes/update-1.0.6.8.4.json','new-players/content.html','rules/content.html','apply/content.html'];
const overlayPaths=['index.html','patches/index.html','change-notes/index.html','patch-notes/index.html','patch-notes/presentation.js','patch-notes/preview.js','patch-notes/preview.css','new-players/index.html','rules/index.html','apply/index.html','assets/naxx-three-page-bootstrap.js','talents/index.html'].sort();
function include(p){return p==='index.html'||p==='site-content.html'||/^(apply|new-players|rules|patches|change-notes|assets|talents)\//.test(p)&&!/(^|\/)(tests|README\.md)(\/|$)/.test(p);}
function addStaticGate(html){
 const marker='window.NaxxEasySaveConfig=window.NaxxEasySavePublicMode?.load(window)||null;';
 if(html.split(marker).length!==2)throw Error('Native activation marker not unique');
 // Dynamic destination calculated on actual URL, preserving query and hash.
 return html.replace(marker,()=>marker+'if(!window.NaxxEasySaveConfig){const target=('+legacyDestination.toString()+')(location.href);if(target){location.replace(target);}}');
}
function gateLegacy(loader){
 // Avoid starting original asynchronous source load after a redirect.
 const marker=loader.includes('<script>\n(function(){')?'<script>\n(function(){':'<script>\n(function () {';
 if(loader.split(marker).length!==2)throw Error('Native loader marker not unique');
 return loader.replace(marker,()=>marker+'\n  if(!window.NaxxEasySaveConfig){const target=('+legacyDestination.toString()+')(location.href);if(target){location.replace(target);return;}}');
}
function assemble(){
 const parent=fs.mkdtempSync(path.join(os.tmpdir(),'naxx-wp03-'));
 const out=path.join(parent,'Naxxramas-Resource-Hub');fs.mkdirSync(out);
 try{
  const entries=git(['ls-tree','-rz',PIN]).toString('utf8').split('\0').filter(Boolean).map(s=>{const m=/^(\d+) blob ([0-9a-f]{40})\t(.+)$/.exec(s);if(!m)throw Error('Unexpected tree entry');return {mode:m[1],sha:m[2],path:m[3]};}).filter(e=>include(e.path));
  const originals=new Map();
  for(const e of entries){
   assert.equal(e.mode,'100644','Unexpected source mode: '+e.path);
   assert.ok(/^[a-zA-Z0-9_.\/-]+$/.test(e.path)&&!e.path.split('/').some(x=>x==='.'||x==='..'||!x),'Unsafe source path');
   const dest=path.join(out,e.path);fs.mkdirSync(path.dirname(dest),{recursive:true});
   const data=git(['cat-file','blob',e.sha]);fs.writeFileSync(dest,data,{flag:'wx'});originals.set(e.path,{sha:e.sha,digest:digest(data)});
  }
  const read=p=>fs.readFileSync(path.join(out,p),'utf8');
  const patches=read('patches/index.html');
  const overlay={
   'index.html':gateLegacy(adaptLoader(read('index.html'),false)),
   'patches/index.html':gateLegacy(patches),
   'change-notes/index.html':gateLegacy(read('change-notes/index.html')),
   'patch-notes/index.html':adaptLoader(patches,true),
   'patch-notes/presentation.js':presentationSource(),
   'patch-notes/preview.js':bundle()+';',
   'patch-notes/preview.css':fs.readFileSync(path.join(__dirname,'native-preview.css'),'utf8'),
   'new-players/index.html':adaptGuideEntry(read('new-players/index.html')),
   'rules/index.html':adaptGuideEntry(read('rules/index.html')),
   'apply/index.html':adaptGuideEntry(read('apply/index.html')),
   'assets/naxx-three-page-bootstrap.js':adaptGuideBootstrap(read('assets/naxx-three-page-bootstrap.js')),
   'talents/index.html':adaptTalentEntry(read('talents/index.html'))
  };
  assert.deepEqual(Object.keys(overlay).sort(),overlayPaths);
  for(const [p,text] of Object.entries(overlay)){
   const dest=path.join(out,p);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,text);
  }
  const changes=[];
  for(const [p,o] of originals){
   const actual=digest(fs.readFileSync(path.join(out,p)));
   if(overlayPaths.includes(p)){assert.notEqual(actual,o.digest);changes.push({path:p,originalBlob:o.sha,sha256:actual});}
   else assert.equal(actual,o.digest,'Unexpected source modification: '+p);
  }
  for(const p of overlayPaths.filter(p=>!originals.has(p)))changes.push({path:p,originalBlob:null,sha256:digest(fs.readFileSync(path.join(out,p)))});
  assert.deepEqual(changes.map(c=>c.path).sort(),overlayPaths);
  for(const p of rawPaths)assert.equal(digest(fs.readFileSync(path.join(out,p))),originals.get(p).digest);
  const manifest={status:'isolated-preview',canPublish:false,pinnedCommit:PIN,developmentCommit:git(['rev-parse','HEAD']).toString().trim(),originalWebsiteFiles:entries.length,changes,verifiedRawSources:rawPaths};
  fs.writeFileSync(path.join(parent,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return {parent,out,manifest};
 }catch(e){fs.rmSync(parent,{recursive:true,force:true});throw e;}
}
if(require.main===module){const result=assemble();try{console.log(JSON.stringify(result.manifest,null,2));}finally{fs.rmSync(result.parent,{recursive:true,force:true});}}
module.exports={assemble};

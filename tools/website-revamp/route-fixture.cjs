'use strict';
const {injectGlobalSearch}=require('./global-search-hook.cjs');
const {mergeIndex,destination,data}=require('./global-search-adapter.cjs');
const {bundle}=require('./preview-bundle.cjs');
const {legacyDestination}=require('./legacy-route.cjs');
const prefix='/Naxxramas-Resource-Hub/';
function replaceOnce(text,before,after){
 if(text.split(before).length!==2)throw Error('Unexpected loader marker: '+before);
 return text.replace(before,()=>after);
}
function presentationSource(archive=data()){
 const json=JSON.stringify(archive).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
 return '(function(){"use strict";const mergeIndex=('+mergeIndex.toString()+'),destination=('+destination.toString()+'),archive='+json+';const injectGlobalSearch=('+injectGlobalSearch.toString()+'),injectPublicNavigation=('+injectPublicNavigation.toString()+'),injectContent=('+injectContent.toString()+');window.NaxxRevampPresentation=Object.freeze({render:(html,canonical)=>canonical?injectContent(html,archive):injectPublicNavigation(injectGlobalSearch(html,archive))});})();';
}
function adaptLoader(loader,canonical){
 const marker=canonical?'<script>\n(function(){':'<script>\n(function () {';
 loader=replaceOnce(loader,marker,'<script src="'+prefix+'patch-notes/presentation.js"></script>\n'+marker);
 if(canonical){
  // Canonical presentation is not a new source owner. Use original paths,
  // including the fallback for a loader without the Easy Save bootstrap.
  loader=replaceOnce(loader,'var SOURCE="content.html";','var SOURCE="../patches/content.html";');
  loader=replaceOnce(loader,'fetch("update-1.0.6.8.4.json"','fetch("../patches/update-1.0.6.8.4.json"');
  const setup="var root=new URL('../',location.href),editor=window.NaxxEasySavePublicBootstrap?.setup(window,root,'patches');";
  loader=replaceOnce(loader,setup,setup+"\n  if(editor?.editing){location.replace(new URL('patches/'+location.search+location.hash,root).href);return;}");
 }
 const ready='if(editor)await editor.ready();';
 return replaceOnce(loader,ready,ready+'\n      if(!editor?.editing)html=window.NaxxRevampPresentation.render(html,'+canonical+');');
}
function legacyLoader(loader,target){
 const marker='window.NaxxEasySaveConfig=window.NaxxEasySavePublicMode?.load(window)||null;';
 // Native loader still runs for a valid editor session. Public redirect
 // happens before any source read and uses the existing validated session.
 const gate='if(!window.NaxxEasySaveConfig){const target=new URL('+JSON.stringify(target).replace(/</g,'\\u003c')+');target.hash=location.hash;location.replace(target.href); }';
 // Put the remaining loader inside a conditional by guarding its IIFE.
 const iife=loader.includes('<script>\n(function(){')?'<script>\n(function(){':'<script>\n(function () {';
 if(loader.split(marker).length!==2)throw Error('Unexpected native editor activation');
 return replaceOnce(loader,iife,iife+'\n  '+gate.replace('location.replace(target.href);','location.replace(target.href);return;'));
}
function adaptGuideEntry(html){
 const marker='<script src="../assets/naxx-three-page-bootstrap.js?v=4"></script>';
 return replaceOnce(html,marker,'<script src="'+prefix+'patch-notes/presentation.js"></script>\n'+marker);
}
function adaptGuideBootstrap(js){
 const marker='if(editor)await editor.ready(guideMarkup);';
 return replaceOnce(js,marker,marker+'\n      if(!editor?.editing)html=window.NaxxRevampPresentation.render(html,false);');
}
function adaptTalentEntry(html){
 html=replaceOnce(html,'<a href="../patches/">Patch Notes</a>','<a href="../patch-notes/">Patch Notes</a>');
 return replaceOnce(html,'<a href="../change-notes/">Change Notes</a>','');
}
function fixture(url,loader,rootLoader,css,source=bundle(),presentation=presentationSource(),options={}){
 const u=new URL(url);
 if(u.origin!=='https://offline.invalid'&&!(options.interceptedEditorQA===true&&u.origin==='https://cosmiccuddle.github.io'))throw Error('Offline fixture only');
 const target=legacyDestination(u.href);
 if(target){
  const native=u.pathname===prefix||u.pathname===prefix+'index.html'?rootLoader:u.pathname.startsWith(prefix+'change-notes/')?options.changeLoader:loader;
  if(!native)throw Error('Missing original legacy loader');
  return {status:200,body:legacyLoader(native,target)};
 }
 if(u.pathname===prefix||u.pathname===prefix+'index.html')return {status:200,body:adaptLoader(rootLoader,false)};
 if(u.pathname===prefix+'patch-notes/')return {status:200,body:adaptLoader(loader,true)};
 if(u.pathname===prefix+'patch-notes/presentation.js')return {status:200,contentType:'text/javascript',body:presentation};
 if(u.pathname===prefix+'patch-notes/preview.js')return {status:200,contentType:'text/javascript',body:source};
 if(u.pathname===prefix+'patch-notes/preview.css')return {status:200,contentType:'text/css',body:css};
 if(options.crossPage){
  const relative=u.pathname.slice(prefix.length);
  const guide=['new-players','rules','apply'].find(x=>relative===x+'/'||relative===x+'/index.html');
  if(guide)return {status:200,body:adaptGuideEntry(options.crossPage.guideEntries[guide])};
  if(relative==='assets/naxx-three-page-bootstrap.js')return {status:200,contentType:'text/javascript',body:adaptGuideBootstrap(options.crossPage.guideBootstrap)};
  if(relative==='talents/'||relative==='talents/index.html')return {status:200,body:adaptTalentEntry(options.crossPage.talentEntry)};
 }
 // Raw original source and note requests fall through to the native file server.
 return null;
}
// Keep native Patches/Change Notes keys and data intact. The public label
// is presentation only; the editing model still owns the original sections.
function injectPublicNavigation(html){
 const changes=[
  ['"Change Notes",\n        "Patches",\n        "Optional Patches",',
   '...((isVisualAdminMode() || isAdminMode()) ? ["Change Notes"] : []),\n        "Patches",\n        "Optional Patches",'],
  ['function navigationDisplayLabel(key){',
   'function navigationDisplayLabel(key){\n  if(key==="Patches" && !isVisualAdminMode() && !isAdminMode()) return "Patch Notes";'],
  ['function getSectionHeading(sec){',
   'function getSectionHeading(sec){\n  if(sec==="Patches" && !isVisualAdminMode() && !isAdminMode()) return "Patch Notes";'],
  ['"Patches":"patches/"','"Patches":"patch-notes/"'],
  ['data-pro-nav="updates" onclick="showSection(\'Change Notes\')"',
   'data-pro-nav="updates" onclick="showSection((isVisualAdminMode()||isAdminMode())?\'Change Notes\':\'Patches\')"'],
  ['class="wh-pro-dropdown-item" onclick="showSection(\'Change Notes\')"',
   'class="wh-pro-dropdown-item unified-legacy-menu" onclick="showSection(\'Change Notes\')"'],
  ['<span>Patches</span><small>Main patch downloads and instructions.</small>',
   '<span class="unified-legacy-menu">Patches</span><small class="unified-legacy-menu">Main patch downloads and instructions.</small><span class="unified-public-menu">Patch Notes</span><small class="unified-public-menu">Release notes, changes and patch downloads.</small>']
 ];
 for(const [before,after] of changes){
  if(html.split(before).length!==2)throw Error('Unexpected native navigation source: '+before.slice(0,60));
  html=html.replace(before,()=>after);
 }
 const css='<style id="unified-public-navigation">body:not(.visual-admin-active) .unified-legacy-menu{display:none!important}body.visual-admin-active .unified-public-menu{display:none!important}</style>';
 const at=html.toLowerCase().lastIndexOf('</head>');
 if(at<0)throw Error('Unexpected native head ending');
 return html.slice(0,at)+css+html.slice(at);
}
function injectContent(html,archive=data()){
 html=injectPublicNavigation(injectGlobalSearch(html,archive));
 const at=html.toLowerCase().lastIndexOf('</body>');
 if(at<0)throw Error('Unexpected native shell ending');
 return html.slice(0,at)+'<link rel="stylesheet" href="/Naxxramas-Resource-Hub/patch-notes/preview.css"><script>window.addEventListener("load",()=>setTimeout(()=>{const script=document.createElement("script");script.src="/Naxxramas-Resource-Hub/patch-notes/preview.js";document.head.append(script);},0),{once:true});</script>'+html.slice(at);
}
module.exports={fixture,injectContent,injectPublicNavigation,adaptLoader,presentationSource,legacyLoader,adaptGuideEntry,adaptGuideBootstrap,adaptTalentEntry};

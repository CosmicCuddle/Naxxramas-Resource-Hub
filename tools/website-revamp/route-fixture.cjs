'use strict';
const {injectGlobalSearch}=require('./global-search-hook.cjs');
const {bundle}=require('./preview-bundle.cjs');
const {legacyDestination}=require('./legacy-route.cjs');
function fixture(url,loader,css,content,update,source=bundle()){
 const u=new URL(url),prefix='/Naxxramas-Resource-Hub/';
 if(u.origin!=='https://offline.invalid')throw Error('Offline fixture only');
 const target=legacyDestination(u.href);
 if(target)return {status:200,body:'<!doctype html><meta charset="utf-8"><title>Patch Notes</title><script>const target=new URL('+JSON.stringify(target).replace(/</g,'\\u003c')+');target.hash=location.hash;location.replace(target.href);</script>'};
 if(u.pathname===prefix+'patch-notes/'){
  // The native loader uses document.write; inject adapter into its content response instead.
  const old="editor.source('patches/content.html','no-cache')";
  if(loader.split(old).length!==2)throw Error('Unexpected native loader source');
  return {status:200,body:loader.replace(old,"editor.source('patch-notes/content.html','no-cache')")};
 }
 if(u.pathname===prefix+'patch-notes/content.html')return {status:200,body:injectContent(content)};
 if(u.pathname===prefix+'patch-notes/update-1.0.6.8.4.json')return {status:200,contentType:'application/json',body:update};
 if(u.pathname===prefix+'patch-notes/preview.js')return {status:200,contentType:'text/javascript',body:source};
 if(u.pathname===prefix+'patch-notes/preview.css')return {status:200,contentType:'text/css',body:css};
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
function injectContent(html){
 html=injectPublicNavigation(injectGlobalSearch(html));
 const at=html.toLowerCase().lastIndexOf('</body>');
 if(at<0)throw Error('Unexpected native shell ending');
 return html.slice(0,at)+'<link rel="stylesheet" href="/Naxxramas-Resource-Hub/patch-notes/preview.css"><script>window.addEventListener("load",()=>setTimeout(()=>{const script=document.createElement("script");script.src="/Naxxramas-Resource-Hub/patch-notes/preview.js";document.head.append(script);},0),{once:true});</script>'+html.slice(at);
}
module.exports={fixture,injectContent,injectPublicNavigation};

'use strict';
const {bundle}=require('./preview-bundle.cjs');
const {legacyDestination}=require('./legacy-route.cjs');
function fixture(url,loader,css,content,update,source=bundle()){
 const u=new URL(url),prefix='/Naxxramas-Resource-Hub/';
 if(u.origin!=='https://offline.invalid')throw Error('Offline fixture only');
 const target=legacyDestination(u.href);
 if(target)return {status:302,headers:{location:target},body:''};
 if(u.pathname===prefix+'patch-notes/'){
  // The native loader uses document.write; inject adapter into its content response instead.
  return {status:200,body:loader};
 }
 if(u.pathname===prefix+'patch-notes/content.html')return {status:200,body:injectContent(content)};
 if(u.pathname===prefix+'patch-notes/update-1.0.6.8.4.json')return {status:200,contentType:'application/json',body:update};
 if(u.pathname===prefix+'patch-notes/preview.js')return {status:200,contentType:'text/javascript',body:source};
 if(u.pathname===prefix+'patch-notes/preview.css')return {status:200,contentType:'text/css',body:css};
 return null;
}
function injectContent(html){
 const end='</body>';
 if(!html.endsWith('</body></html>'))throw Error('Unexpected native shell ending');
 return html.slice(0,-14)+'<link rel="stylesheet" href="/Naxxramas-Resource-Hub/patch-notes/preview.css"><script>window.addEventListener("load",()=>setTimeout(()=>{const script=document.createElement("script");script.src="/Naxxramas-Resource-Hub/patch-notes/preview.js";document.head.append(script);},0),{once:true});</script>'+end+'</html>';
}
module.exports={fixture,injectContent};

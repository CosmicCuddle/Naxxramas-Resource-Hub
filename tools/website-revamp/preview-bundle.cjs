'use strict';
const {mountPreview,previewInputs,mount,matchRecords,bindLocalLinks}=require('./preview-mount.cjs');
// Only own the public preview; never replace a newer native editor render.
function watchPreview(grid,eligible,create,observed){
 const Observer=grid.ownerDocument.defaultView.MutationObserver;
 let active=null,stopped=false;
 function release(){if(!active)return;const old=active;active=null;old.dispose();}
 function reconcile(){
  if(stopped)return;
  try{
   const allowed=eligible();
   const root=grid.querySelector('#unified-patch-preview');
   if(active&&(!allowed||active.root!==root))release();
   if(allowed&&!active&&!grid.querySelector('#unified-patch-preview')){
    const dispose=create();
    active={root:grid.querySelector('#unified-patch-preview'),dispose};
   }
  }catch(error){stop();throw error;}
 }
 const observer=new Observer(reconcile);
 function stop(){if(stopped)return;stopped=true;observer.disconnect();release();}
 observer.observe(grid,{childList:true});
 for(const element of observed)if(element)observer.observe(element,{attributes:true,attributeFilter:['class']});
 reconcile();
 return stop;
}
function publicPreviewEligible(grid){
 const doc=grid.ownerDocument,win=doc.defaultView;
 const publicSite=doc.getElementById('publicSite'),adminArea=doc.getElementById('adminArea');
 return grid.isConnected&&doc.getElementById('resourceGrid')===grid&&
  win.location.pathname==='/Naxxramas-Resource-Hub/patch-notes/'&&
  typeof currentSection!=='undefined'&&currentSection==='Patches'&&
  !!publicSite&&!publicSite.classList.contains('hidden')&&
  !!adminArea&&adminArea.classList.contains('hidden')&&
  !doc.body.classList.contains('visual-admin-active')&&
  typeof isAdminMode==='function'&&!isAdminMode()&&
  typeof isVisualAdminMode==='function'&&!isVisualAdminMode();
}
function bundle(inputs=previewInputs()){
 const json=JSON.stringify({html:inputs.html}).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
 return '(function(){ "use strict"; const inputs='+json+'; if(typeof __naxxPatchSearchData!=="function")throw Error("Shared patch index unavailable"); const data=__naxxPatchSearchData(); const grid=document.getElementById("resourceGrid"); if(!grid)throw Error("Native grid unavailable"); const eligible=()=>('+publicPreviewEligible.toString()+')(grid); const create=()=>('+mountPreview.toString()+')(grid,inputs.html,data,('+mount.toString()+'),('+matchRecords.toString()+'),('+bindLocalLinks.toString()+')); return ('+watchPreview.toString()+')(grid,eligible,create,[document.body,document.getElementById("publicSite"),document.getElementById("adminArea")]); })()';
}
module.exports={bundle,watchPreview,publicPreviewEligible};

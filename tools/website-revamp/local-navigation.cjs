'use strict';
function bindLocalLinks(root){
 const doc=root.ownerDocument;
 const page=new URL(doc.location.href);
 function resolve(){
  for(const a of root.querySelectorAll('a[href^="#"]')){
   const hash=a.getAttribute('href');
   const url=new URL(page.href);
   url.hash=hash;
   a.href=url.href;
  }
 }
 resolve();
 const observer=new doc.defaultView.MutationObserver(resolve);
 observer.observe(root,{childList:true,subtree:true});
 return ()=>observer.disconnect();
}
module.exports={bindLocalLinks};

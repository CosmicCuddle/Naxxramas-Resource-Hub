'use strict';
function bindLocalLinks(root){
 const doc=root.ownerDocument;
 const page=new URL(doc.location.href),win=doc.defaultView;
 function reveal(id){
  const target=doc.getElementById(id);
  if(!target||!root.contains(target))return null;
  for(let el=target;el&&el!==root;el=el.parentElement){
   if(el.tagName==='DETAILS')el.open=true;
   if(el.classList.contains('unified-change-section')){
    const details=el.querySelector(':scope > .unified-change-details');
    if(details)details.open=true;
   }
  }
  return target;
 }
 function revealHash(){
  let id='';
  try{id=decodeURIComponent(win.location.hash.slice(1));}catch{}
  const target=id&&reveal(id);
  if(target)target.scrollIntoView({block:'start'});
 }
 function onClick(event){
  const control=event.target.closest('button[data-patch-expand]');
  if(control&&root.contains(control)){
   const card=control.closest('.unified-release-card');
   if(card)for(const detail of card.querySelectorAll('.unified-change-details'))detail.open=control.dataset.patchExpand==='true';
   return;
  }
  const link=event.target.closest('a[href]');
  if(!link||!root.contains(link)||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  const url=new URL(link.href,page.href);
  if(url.origin!==page.origin||url.pathname!==page.pathname||url.search!==page.search||!url.hash)return;
  let id='';
  try{id=decodeURIComponent(url.hash.slice(1));}catch{}
  if(id)reveal(id);
  if(url.hash===win.location.hash)revealHash();
 }
 function resolve(){
  for(const a of root.querySelectorAll('a[href^="#"]')){
   const hash=a.getAttribute('href');
   const url=new URL(page.href);
   url.hash=hash;
   a.href=url.href;
  }
 }
 resolve();
 root.addEventListener('click',onClick);
 win.addEventListener('hashchange',revealHash);
 revealHash();
 const observer=new doc.defaultView.MutationObserver(resolve);
 observer.observe(root,{childList:true,subtree:true});
 return ()=>{observer.disconnect();root.removeEventListener('click',onClick);win.removeEventListener('hashchange',revealHash);};
}
module.exports={bindLocalLinks};

'use strict';
function bindLocalLinks(root){
 const doc=root.ownerDocument;
 const page=new URL(doc.location.href),win=doc.defaultView,html=doc.documentElement;
 const topProp='--naxx-patch-scroll-top',bottomProp='--naxx-patch-scroll-bottom';
 const saved=[topProp,bottomProp].map(name=>({name,value:html.style.getPropertyValue(name),priority:html.style.getPropertyPriority(name)}));
 const chrome=['.compact-top','.mobile-top','#whProGlobalBar','#siteFooter'].map(selector=>doc.querySelector(selector)).filter(Boolean);
 function updateInsets(){
  let top=0,bottom=0;
  for(const el of chrome){
   const style=win.getComputedStyle(el),rect=el.getBoundingClientRect();
   if(style.display==='none'||style.visibility==='hidden'||!rect.height)continue;
   if(el.id==='siteFooter'&&style.position==='fixed')bottom=Math.max(bottom,rect.height);
   else if(['sticky','fixed'].includes(style.position)){
    const offset=Math.max(0,parseFloat(style.top)||0);
    top=Math.max(top,offset+rect.height);
   }
  }
  html.style.setProperty(topProp,Math.ceil(top+12)+'px');
  html.style.setProperty(bottomProp,Math.ceil(bottom+12)+'px');
 }
 const resizeObserver=new win.ResizeObserver(updateInsets);
 for(const el of chrome)resizeObserver.observe(el);
 win.addEventListener('resize',updateInsets);
 updateInsets();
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
  if(target){updateInsets();target.scrollIntoView({block:'start',behavior:'instant'});}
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
 return ()=>{
  observer.disconnect();resizeObserver.disconnect();
  root.removeEventListener('click',onClick);win.removeEventListener('hashchange',revealHash);win.removeEventListener('resize',updateInsets);
  for(const {name,value,priority} of saved){if(value)html.style.setProperty(name,value,priority);else html.style.removeProperty(name);}
 };
}
module.exports={bindLocalLinks};

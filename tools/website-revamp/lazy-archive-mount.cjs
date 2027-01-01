'use strict';
// Mount only requested release fragments. Leave original release links,
// native source ownership and search data unchanged.
function mountLazyArchive(root,manifest,reader){
 const doc=root.ownerDocument,win=doc.defaultView,body=root.querySelector('.unified-archive-content');
 if(!body)throw Error('Archive body unavailable');
 const slots=new Map(),loaded=new Set(),pending=new Map();
 let disposed=false,generation=0;
 for(const r of manifest.releases){
  const slot=doc.createElement('div');slot.className='unified-release-slot';slot.dataset.releaseId=r.id;
  const button=doc.createElement('button');button.type='button';button.className='change-note-index-button';button.textContent='Load patch '+r.version;
  const status=doc.createElement('p');status.setAttribute('role','status');status.className='unified-search-status';
  slot.append(button,status);body.append(slot);slots.set(r.id,{slot,button,status});
  button.addEventListener('click',()=>{if(reader.owner(hashId())===r.id)navigate();else load(r.id).catch(()=>{});});
 }
 function load(id){
  if(disposed)return Promise.reject(Error('Archive disposed'));
  if(loaded.has(id))return Promise.resolve();
  if(pending.has(id))return pending.get(id);
  const item=slots.get(id);
  if(!item)return Promise.reject(Error('Unknown release'));
  item.button.disabled=true;item.status.textContent='Loading patch…';
  const p=reader.load(id).then(html=>{
   if(disposed||!root.isConnected)return;
   const template=doc.createElement('template');template.innerHTML=html;
   // Manifest provides the complete expected anchor set for each fragment.
   // Reject duplicates and collisions before inserting into the live DOM.
   const nodes=[...template.content.querySelectorAll('[id]')],ids=nodes.map(n=>n.id),expected=Object.entries(manifest.anchors).filter(([,owner])=>owner===id).map(([anchor])=>anchor);
   if(new Set(ids).size!==ids.length||ids.length!==expected.length||expected.some(a=>!ids.includes(a))||ids.some(a=>doc.getElementById(a)))throw Error('Unexpected release anchors');
   if(!template.content.querySelector('section[id="'+id+'"]'))throw Error('Release section missing');
   item.slot.replaceWith(template.content);loaded.add(id);
   win.dispatchEvent(new win.Event('naxx-patch-release-loaded'));
  }).catch(error=>{
   if(!disposed){item.status.textContent='Unable to load this patch. Please retry.';item.button.disabled=false;item.button.textContent='Retry patch '+manifest.releases.find(r=>r.id===id).version;}
   throw error;
  }).finally(()=>pending.delete(id));
  pending.set(id,p);return p;
 }
 function hashId(){try{return decodeURIComponent(win.location.hash.slice(1));}catch{return '';}}
 async function navigate(){
  const ticket=++generation,id=hashId(),owner=reader.owner(id);
  if(owner===undefined||owner===null)return;
  try{
   await load(owner);
   if(disposed||ticket!==generation||id!==hashId())return;
   const target=doc.getElementById(id);
   if(!target||!root.contains(target))return;
   // Existing native fragment handler opens the correct details and accounts
   // for sticky navigation; notify it only after the release is present.
   win.dispatchEvent(new win.Event('naxx-patch-release-navigate'));
  }catch{
   if(disposed||ticket!==generation)return;
   slots.get(owner)?.button.focus();
  }
 }
 function click(event){
  const link=event.target.closest?.('a[href]');
  if(!link||!root.contains(link)||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  const current=new URL(win.location.href),url=new URL(link.href,current);
  if(url.origin!==current.origin||url.pathname!==current.pathname||url.search!==current.search||!url.hash)return;
  let id;try{id=decodeURIComponent(url.hash.slice(1));}catch{return;}
  const owner=reader.owner(id);
  if(owner===undefined||owner===null||loaded.has(owner))return;
  event.preventDefault();
  if(url.hash!==current.hash)win.history.pushState(win.history.state,'',url.href);
  navigate();
 }
 root.addEventListener('click',click);
 win.addEventListener('hashchange',navigate);win.addEventListener('popstate',navigate);
 // Load latest by default; a deep link additionally loads only its owner.
 load(manifest.latest).catch(()=>{});navigate();
 return ()=>{disposed=true;generation++;reader.dispose();root.removeEventListener('click',click);win.removeEventListener('hashchange',navigate);win.removeEventListener('popstate',navigate);};
}
module.exports={mountLazyArchive};

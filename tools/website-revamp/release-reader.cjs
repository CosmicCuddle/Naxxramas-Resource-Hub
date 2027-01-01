'use strict';
// On-demand release reader, independent of native editor state. Fetch only
// immutable manifest-listed paths; verify exact bytes before parsing or mounting.
function releaseReader(manifest,base,fetcher,cryptoApi){
 const safe=/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/,hex=/^[a-f0-9]{64}$/;
 const insist=(ok,msg)=>{if(!ok)throw Error(msg);};
 insist(manifest?.format===1&&Array.isArray(manifest.releases)&&manifest.releases.length&&manifest.anchors,'Invalid release manifest');
 const byId=new Map();
 for(const r of manifest.releases){
  insist(safe.test(r.id)&&hex.test(r.sha256)&&r.path==='patch-notes/data/releases/'+r.id+'.'+r.sha256+'.json'&&!byId.has(r.id),'Invalid release path or identity');
  byId.set(r.id,r);
 }
 insist(manifest.latest===manifest.releases[0].id,'Invalid latest release');
 for(const [anchor,id] of Object.entries(manifest.anchors))insist(safe.test(anchor)&&(id===null||byId.has(id)),'Invalid anchor mapping');
 for(const id of byId.keys())insist(Object.hasOwn(manifest.anchors,id)&&manifest.anchors[id]===id,'Missing release anchor');
 const origin=new URL(base),cache=new Map(),pending=new Map(),controllers=new Set(),failed=new Set();
 insist(origin.protocol==='https:'||origin.protocol==='http:','Invalid archive origin');
 let disposed=false;
 async function request(r){
  const controller=new AbortController(),url=new URL(r.path,origin);
  controllers.add(controller);
  const timer=setTimeout(()=>controller.abort(),30000);
  try{
   const response=await fetcher(url.href,{credentials:'omit',redirect:'error',cache:failed.has(r.id)?'reload':'force-cache',signal:controller.signal});
   insist(response.ok&&!response.redirected&&(!response.url||response.url===url.href),'Release request failed');
   const max=8*1024*1024,parts=[];let length=0;
   const reader=response.body?.getReader();
   insist(reader,'Missing release body');
   try{
    for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;insist(length<=max,'Release exceeds size limit');parts.push(value);}
   }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
   const bytes=new Uint8Array(length);let offset=0;
   for(const p of parts){bytes.set(p,offset);offset+=p.byteLength;}
   const digest=Array.from(new Uint8Array(await cryptoApi.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
   insist(digest===r.sha256,'Release integrity mismatch');
   const payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
   insist(payload&&Object.keys(payload).length===3&&payload.format===1&&payload.releaseId===r.id&&typeof payload.html==='string','Invalid release payload');
   insist(!disposed,'Archive reader disposed');
   cache.set(r.id,payload.html);failed.delete(r.id);return payload.html;
  }catch(e){failed.add(r.id);throw e;}finally{clearTimeout(timer);controllers.delete(controller);}
 }
 function load(id){
  insist(!disposed,'Archive reader disposed');
  insist(byId.has(id),'Unknown release');
  if(cache.has(id))return Promise.resolve(cache.get(id));
  if(pending.has(id))return pending.get(id);
  const p=request(byId.get(id)).finally(()=>pending.delete(id));pending.set(id,p);return p;
 }
 function owner(anchor){return Object.hasOwn(manifest.anchors,anchor)?manifest.anchors[anchor]:undefined;}
 function dispose(){disposed=true;for(const c of controllers)c.abort();cache.clear();failed.clear();}
 return {load,owner,dispose};
}
module.exports={releaseReader};

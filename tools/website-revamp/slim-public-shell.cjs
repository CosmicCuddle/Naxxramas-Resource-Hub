'use strict';
// Read-only public-shell candidate generator. Never modify the source export,
// write binary assets or publish. Keep the original owner/editor route intact.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const sha=x=>createHash('sha256').update(x).digest('hex');
const ROOT='/Naxxramas-Resource-Hub/';
const groups=['classHandbookBackgrounds','dungeonHandbookBackgrounds','pageBackgrounds','classIconImages'];
const marker='window.NAXX_DATA = ';
function parseEmbedded(source){
 const matches=[...source.matchAll(/<script id="embedded-data">([\s\S]*?)<\/script>/g)];
 assert.equal(matches.length,1,'Expected one native embedded data block');
 const m=matches[0],body=m[1].trim();
 assert.ok(body.startsWith(marker)&&body.endsWith(';'),'Unexpected embedded data format');
 let data;try{data=JSON.parse(body.slice(marker.length,-1));}catch{throw Error('Invalid native embedded data');}
 assert.ok(data&&Array.isArray(data.resources),'Native resource inventory missing');
 return {data,before:source.slice(0,m.index),after:source.slice(m.index+m[0].length)};
}
function replaceOnce(text,before,after){
 assert.equal(text.split(before).length,2,'Unexpected native public shell marker');
 return text.replace(before,()=>after);
}
function decodeImage(value){
 const match=/^data:image\/(png|jpeg|webp|gif|avif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
 assert.ok(match,'Unsupported embedded image');
 const [,type,encoded]=match,bytes=Buffer.from(encoded,'base64');
 assert.ok(bytes.length>0&&bytes.length<=16*1024*1024&&bytes.toString('base64')===encoded,'Invalid image encoding');
 const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 const webp=bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
 const gif=['GIF87a','GIF89a'].includes(bytes.toString('ascii',0,6));
 const avif=bytes.toString('ascii',4,8)==='ftyp'&&['avif','avis'].includes(bytes.toString('ascii',8,12));
 assert.ok(({png,jpeg,webp,gif,avif})[type],'Image type does not match bytes');
 return {bytes,type};
}
function mediaLocations(data){
 const locations=[];
 for(const group of groups){
  const store=data[group];
  assert.ok(store&&typeof store==='object'&&!Array.isArray(store),'Missing native image store');
  for(const item of Object.values(store))if(item&&typeof item==='object'&&typeof item.data==='string'&&item.data.startsWith('data:'))locations.push(item);
 }
 const details=data.dungeonHandbookDetails;
 assert.ok(details&&typeof details==='object'&&!Array.isArray(details),'Missing dungeon details');
 for(const detail of Object.values(details)){
  if(!Array.isArray(detail?.quests))continue;
  for(const quest of detail.quests)if(typeof quest?.mapImage?.data==='string'&&quest.mapImage.data.startsWith('data:'))locations.push(quest.mapImage);
 }
 return locations;
}
function buildSlimPublicShell(source){
 assert.ok(typeof source==='string'&&source.length>0,'Missing native source');
 const {data,before,after}=parseEmbedded(source),publicData=structuredClone(data);
 assert.ok(typeof data.adminPassword==='string'&&data.adminPassword.length>0,'Unexpected native editor credential format');
 const originals=mediaLocations(data),targets=mediaLocations(publicData);
 assert.equal(originals.length,targets.length);
 const assets=new Map(),refs=[];
 for(let i=0;i<targets.length;i++){
  const value=originals[i].data,{bytes,type}=decodeImage(value),digest=sha(bytes),ext=type==='jpeg'?'jpg':type;
  const path='patch-notes/data/media/'+digest+'.'+ext,href=ROOT+path;
  if(!assets.has(path))assets.set(path,{path,sha256:digest,bytes,mime:'image/'+type});
  else assert.ok(assets.get(path).bytes.equals(bytes),'Conflicting image identity');
  targets[i].data=href;refs.push({href,original:value,target:targets[i]});
 }
 // Prove that the media substitutions alone can be inverted without
 // changing any original resource, description, image name or metadata.
 const exported=JSON.stringify(publicData);
 for(const r of refs)r.target.data=r.original;
 assert.ok(JSON.stringify(publicData)===JSON.stringify(data),'Native data changed outside image fields');
 const slimData=JSON.parse(exported);
 // Never replicate the existing client-side password into the new shell.
 // This is not a security boundary or a revocation of the old source.
 slimData.adminPassword=null;
 const safeJson=JSON.stringify(slimData).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
 let shell=before+'<script id="embedded-data">'+marker+safeJson+';</script>'+after;
 // Public-only candidate; owner workflow must be routed to the unchanged
 // original loader before any public shell is used. No native save on this copy.
 shell=replaceOnce(shell,'function openAdmin(){','function openAdmin(){\n  alert("Open Admin on the Resource Hub home page, then return to Patch Notes using the existing editing session.");location.assign("/Naxxramas-Resource-Hub/");return;');
 shell=replaceOnce(shell,'function unlockAdmin(){','function unlockAdmin(){\n  return;');
 shell=replaceOnce(shell,'function enterVisualAdminMode(){','function enterVisualAdminMode(){\n  return;');
 assert.ok(!shell.includes(data.adminPassword),'Legacy credential remains in generated shell');
 const restored=parseEmbedded(shell).data;
 assert.ok(restored.adminPassword===null,'Legacy credential field must be disabled');
 const paths=[...assets.values()].sort((a,b)=>a.path.localeCompare(b.path));
 return {shell,files:paths,summary:{sourceSha256:sha(source),shellSha256:sha(shell),sourceBytes:Buffer.byteLength(source),shellBytes:Buffer.byteLength(shell),mediaReferences:refs.length,uniqueImages:paths.length,mediaBytes:paths.reduce((n,x)=>n+x.bytes.length,0)},canPublish:false,canAnnounce:false};
}
module.exports={parseEmbedded,buildSlimPublicShell};

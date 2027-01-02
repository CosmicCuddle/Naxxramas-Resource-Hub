'use strict';
// Strict reader for the existing Easy Save ZIP32 exports. No extraction,
// writes, shell execution, network access or automatic publication.
const assert=require('node:assert/strict'),{inflateRawSync}=require('node:zlib'),{createHash}=require('node:crypto');
const {crc32}=require('../../assets/naxx-easy-save-zip.js');
const routes=require('../../assets/naxx-easy-save-routes.js');
const PATHS=['site-content.html','patches/content.html','change-notes/content.html'];
const PREFIX='COPY-INTO-REPOSITORY/',INFO='UPLOAD-INSTRUCTIONS.txt',CAP=128*1024*1024,FILECAP=64*1024*1024;
const safe=(v,msg)=>assert.ok(v,msg),sha=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const utf8=b=>{const s=b.toString('utf8');safe(Buffer.from(s,'utf8').equals(b),'Invalid UTF-8 Easy Save entry');return s;};
function readNativeZip(bytes){
 safe(Buffer.isBuffer(bytes)&&bytes.length>=22&&bytes.length<=CAP,'Invalid Easy Save ZIP size');
 const u16=i=>bytes.readUInt16LE(i),u32=i=>bytes.readUInt32LE(i),end=bytes.length-22;
 safe(u32(end)===0x06054b50&&u16(end+4)===0&&u16(end+6)===0&&u16(end+20)===0,'Expected single-disk Easy Save ZIP32 without comments');
 const count=u16(end+10),start=u32(end+16),size=u32(end+12);
 safe(count>=2&&count<=4&&u16(end+8)===count&&start+size===end,'Unexpected Easy Save ZIP directory');
 const names=new Set(),rows=[];let cursor=start,total=0,localEnd=0;
 for(let i=0;i<count;i++){
  safe(cursor+46<=end&&u32(cursor)===0x02014b50,'Invalid Easy Save central header');
  const flags=u16(cursor+8),method=u16(cursor+10),crc=u32(cursor+16),packed=u32(cursor+20),raw=u32(cursor+24),n=u16(cursor+28),offset=u32(cursor+42);
  safe(u16(cursor+4)===20&&u16(cursor+6)===20&&flags===0x800&&[0,8].includes(method)&&u16(cursor+30)===0&&u16(cursor+32)===0&&u16(cursor+34)===0&&u16(cursor+36)===0&&u32(cursor+38)===0,'Unsupported ZIP metadata');
  safe(n>0&&n<=256&&cursor+46+n<=end&&raw>0&&raw<=FILECAP&&packed>0&&packed<=CAP,'Invalid ZIP entry bounds');
  const nameBytes=bytes.subarray(cursor+46,cursor+46+n),name=utf8(nameBytes);
  safe((name===INFO||PATHS.some(p=>name===PREFIX+p))&&!names.has(name),'Unsupported or duplicate Easy Save entry');
  safe(name!==INFO||raw<=16384,'Oversized Easy Save instructions');
  total+=raw;safe(total<=CAP,'Easy Save expanded size exceeds limit');names.add(name);
  safe(offset===localEnd&&offset+30+n+packed<=start&&u32(offset)===0x04034b50,'Overlapping or invalid ZIP local entry');
  safe(u16(offset+4)===20&&u16(offset+6)===flags&&u16(offset+8)===method&&u16(offset+10)===u16(cursor+12)&&u16(offset+12)===u16(cursor+14)&&u32(offset+14)===crc&&u32(offset+18)===packed&&u32(offset+22)===raw&&u16(offset+26)===n&&u16(offset+28)===0,'ZIP local and central headers disagree');
  safe(bytes.subarray(offset+30,offset+30+n).equals(nameBytes),'ZIP filename mismatch');
  const compressed=bytes.subarray(offset+30+n,offset+30+n+packed);
  let content;
  if(method===0){safe(raw===packed,'Stored ZIP size mismatch');content=compressed;}
  else{
   try{const r=inflateRawSync(compressed,{maxOutputLength:raw,info:true});safe(r.engine.bytesWritten===packed,'Trailing DEFLATE data');content=r.buffer;}catch{throw Error('Invalid or oversized Easy Save DEFLATE entry');}
  }
  safe(content.length===raw&&crc32(content)===crc,'ZIP content size or CRC mismatch');
  rows.push({name,text:utf8(content)});localEnd=offset+30+n+packed;cursor+=46+n;
 }
 safe(cursor===end&&localEnd===start&&names.has(INFO),'Unexpected ZIP data or missing instructions');
 return rows;
}
// The instructions are not authority. Reproduce them with the real exporter
// and actual Git baseline metadata. Never follow paths or commands in a ZIP.
function bindNativeZip(bytes,{sourceCommit,baseFiles}){
 safe(/^[a-f0-9]{40}$/.test(sourceCommit)&&Array.isArray(baseFiles)&&baseFiles.length===3,'Exact native ZIP baseline required');
 const base=new Map();for(const f of baseFiles){safe(f&&PATHS.includes(f.path)&&!base.has(f.path)&&Buffer.isBuffer(f.bytes)&&f.bytes.length>0&&f.bytes.length<=FILECAP,'Invalid native ZIP baseline file');base.set(f.path,f.bytes);}
 const rows=readNativeZip(bytes),files=rows.filter(f=>f.name!==INFO).map(f=>({path:f.name.slice(PREFIX.length),text:f.text}));
 safe(files.some(f=>f.path===PATHS[0]),'Only main Admin native data edits are supported at present');
 const baseMeta=Object.fromEntries([...base].map(([p,b])=>[p,{gitBlob:blob(b)}]));
 const expected=routes.packageEntries({files},{repository:'CosmicCuddle/Naxxramas-Resource-Hub',branch:'main',baseCommit:sourceCommit,baseFiles:baseMeta});
 safe(expected.find(f=>f.name===INFO).data===rows.find(f=>f.name===INFO).text,'Easy Save package source revision, fingerprints or instructions differ; reopen the editor');
 const updates=files.map(f=>({...f,beforeSha256:sha(base.get(f.path))}));
 safe(updates.every(f=>sha(f.text)!==f.beforeSha256),'Unchanged source included in Easy Save package');
 return {sourceCommit,zipSha256:sha(bytes),updates,canPublish:false,canAppend:false,canAnnounce:false};
}
module.exports={readNativeZip,bindNativeZip};

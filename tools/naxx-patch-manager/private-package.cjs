'use strict';
// First private package reader: strict, bounded, in-memory ZIP subset.
// No filesystem extraction, execution, remote fetch, draft writes or publication.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto'),{inflateRawSync}=require('node:zlib');
const names=Object.freeze(['release.json','changes.json','client-files.json','contributions.json','validation-report.json','CHANGELOG.md','README.md','package-manifest.json']);
const mediaPath=/^media\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.png$/;
const maxArchive=8*1024*1024,maxEntry=4*1024*1024,maxExpanded=8*1024*1024;
const check=(ok,message)=>{if(!ok)throw Error(message);};
const sha=b=>createHash('sha256').update(b).digest('hex');
const table=Uint32Array.from({length:256},(_,i)=>{for(let n=0;n<8;n++)i=(i&1)?0xedb88320^(i>>>1):i>>>1;return i>>>0;});
function crc32(b){let c=0xffffffff;for(const v of b)c=table[(c^v)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function decode(b){const s=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b);check(!s.includes('\0'),'NUL in package text');return s;}
function readZip(input,required=names,allowExtra=name=>mediaPath.test(name),maxExtras=8){
 check(Buffer.isBuffer(input)&&input.length>=22&&input.length<=maxArchive,'Invalid or oversize ZIP');
 const b=input,eo=b.length-22,u16=o=>b.readUInt16LE(o),u32=o=>b.readUInt32LE(o);
 // Deliberately no ZIP64, spanning, trailing data or comments in this initial subset.
 check(u32(eo)===0x06054b50&&u16(eo+4)===0&&u16(eo+6)===0&&u16(eo+20)===0,'Unsupported ZIP footer');
 const count=u16(eo+10),centralSize=u32(eo+12),central=u32(eo+16);
 check(count>=required.length&&count<=required.length+maxExtras&&u16(eo+8)===count&&central+centralSize===eo,'Invalid ZIP directory');
 const files=new Map(),ranges=[];let at=central,total=0;
 for(let i=0;i<count;i++){
  check(at+46<=eo&&u32(at)===0x02014b50,'Invalid ZIP central entry');
  const flags=u16(at+8),method=u16(at+10),crc=u32(at+16),compressed=u32(at+20),size=u32(at+24);
  const length=u16(at+28),extra=u16(at+30),comment=u16(at+32),disk=u16(at+34),attrs=u32(at+38),local=u32(at+42);
  check((flags&~0x800)===0&&[0,8].includes(method)&&disk===0,'Unsupported ZIP flags or method');
  check(extra===0&&comment===0&&at+46+length<=eo,'Unsupported ZIP entry metadata');
  const name=decode(b.subarray(at+46,at+46+length));
  check((required.includes(name)||allowExtra(name))&&!files.has(name),'Unexpected or duplicate ZIP path');
  const unixType=(attrs>>>16)&0xf000;
  check((unixType===0||unixType===0x8000)&&!(attrs&0x10),'Nonregular ZIP entry');
  check(size<=maxEntry&&compressed<=maxArchive&&total+size<=maxExpanded,'ZIP expansion limit exceeded');
  check(local+30<=central&&u32(local)===0x04034b50,'Invalid ZIP local header');
  check(u16(local+6)===flags&&u16(local+8)===method&&u32(local+14)===crc&&u32(local+18)===compressed&&u32(local+22)===size,'Local and central ZIP headers differ');
  const localLength=u16(local+26),localExtra=u16(local+28),start=local+30+localLength+localExtra,end=start+compressed;
  check(localExtra===0&&localLength===length&&end<=central&&decode(b.subarray(local+30,start))===name,'Invalid local ZIP entry');
  const raw=b.subarray(start,end);
  let out;
  if(method===0){check(compressed===size,'Stored ZIP size mismatch');out=Buffer.from(raw);}
  else{
   const result=inflateRawSync(raw,{maxOutputLength:Math.max(1,size),info:true});
   check(result.engine.bytesWritten===compressed,'Unexpected compressed trailing data');out=result.buffer;
  }
  check(out.length===size&&crc32(out)===crc,'ZIP entry integrity failed');
  files.set(name,out);ranges.push([local,end]);total+=size;at+=46+length;
 }
 check(at===eo&&required.every(n=>files.has(n)),'Incomplete ZIP directory');
 ranges.sort((a,b)=>a[0]-b[0]);let next=0;
 for(const [start,end] of ranges){check(start===next,'Overlapping or hidden ZIP local data');next=end;}
 check(next===central,'Hidden ZIP data');
 return files;
}
const plainObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>plainObject(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
function validatePrivatePackage(input){
 const files=readZip(input),json=name=>JSON.parse(decode(files.get(name)));
 const manifest=json('package-manifest.json');
 check(exact(manifest,['schemaVersion','kind','files'])&&manifest.schemaVersion===1&&manifest.kind==='naxx-private-review'&&Array.isArray(manifest.files)&&manifest.files.length===files.size-1,'Unsupported private package manifest');
 const seen=new Set();
 for(const f of manifest.files){
  check(exact(f,['path','size','sha256'])&&f.path!=='package-manifest.json'&&files.has(f.path)&&!seen.has(f.path),'Invalid manifest inventory');
  const data=files.get(f.path);
  check(Number.isSafeInteger(f.size)&&f.size===data.length&&typeof f.sha256==='string'&&/^[a-f0-9]{64}$/.test(f.sha256)&&f.sha256===sha(data),'Package manifest integrity failed');
  seen.add(f.path);
 }
 const release=json('release.json'),changes=json('changes.json'),clientFiles=json('client-files.json'),contributions=json('contributions.json'),validation=json('validation-report.json');
 // Only envelope validation. These are untrusted records, not an approval or
 // import-ready release. Full semantic checks and media handling are later gates.
 check(plainObject(release)&&Array.isArray(changes)&&Array.isArray(clientFiles)&&Array.isArray(contributions)&&plainObject(validation),'Invalid package record envelope');
 const media=release.media;
 const paths=[...files.keys()].filter(n=>mediaPath.test(n));
 check(media===undefined?paths.length===0:Array.isArray(media)&&media.length>0&&media.length===paths.length,'Media inventory mismatch');
 if(media) {
  const ids=new Set();
  for(const item of media){
   check(plainObject(item)&&typeof item.id==='string'&&mediaPath.test('media/'+item.id+'.png')&&!ids.has(item.id)&&files.has('media/'+item.id+'.png')&&!Object.hasOwn(item,'data'),'Invalid media inventory');
   ids.add(item.id);
  }
 }
 decode(files.get('CHANGELOG.md'));decode(files.get('README.md'));
 return {format:'naxx-private-review-v1',archiveSha256:sha(input),manifest,release,changes,clientFiles,contributions,validation,files,canImport:false,canPublish:false};
}
module.exports={validatePrivatePackage,crc32,names,readZip};

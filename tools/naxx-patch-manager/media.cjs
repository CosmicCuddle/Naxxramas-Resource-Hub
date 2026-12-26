'use strict';
// Restricted private PNG attachments. No file path reads or public output.
const {createHash,randomUUID}=require('node:crypto'),{inflateSync}=require('node:zlib');
const {crc32}=require('./private-package.cjs');
const maxImage=1024*1024,maxTotal=3*1024*1024,maxCount=8;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const sha=b=>createHash('sha256').update(b).digest('hex');
function inspectPNG(b){
 check(Buffer.isBuffer(b)&&b.length>=45&&b.length<=maxImage,'PNG attachment size limit');
 check(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),'Invalid PNG signature');
 let at=8,width,height,channels,ended=false,compressed=[],chunks=0;
 const ancillary=new Set();
 while(at<b.length){
  check(++chunks<=256&&at+12<=b.length,'Invalid PNG chunk');
  const length=b.readUInt32BE(at),type=b.toString('ascii',at+4,at+8),end=at+12+length;
  check(end<=b.length,'Truncated PNG chunk');
  check(crc32(b.subarray(at+4,end-4))===b.readUInt32BE(end-4),'PNG chunk integrity failed');
  const data=b.subarray(at+8,end-4);
  if(type==='IHDR'){
   check(at===8&&length===13,'Invalid PNG header');
   width=data.readUInt32BE(0);height=data.readUInt32BE(4);
   channels=data[9]===2?3:data[9]===6?4:0;
   check(width>0&&height>0&&width<=4096&&height<=4096&&width*height<=4000000,'PNG dimensions exceed limit');
   check(data[8]===8&&channels&&data[10]===0&&data[11]===0&&data[12]===0,'Only non-interlaced 8-bit RGB/RGBA PNG supported');
  }else if(['sRGB','gAMA','cHRM','pHYs'].includes(type)){
   check(width&&!compressed.length&&!ancillary.has(type),'Invalid PNG metadata order or duplicate');
   if(type==='sRGB')check(length===1&&data[0]<=3,'Invalid PNG colour intent');
   if(type==='gAMA')check(length===4&&data.readUInt32BE(0)>0,'Invalid PNG gamma');
   if(type==='cHRM'){
    check(length===32,'Invalid PNG chromaticity');
    for(let i=0;i<32;i+=8){
     const x=data.readUInt32BE(i),y=data.readUInt32BE(i+4);
     check(x<=100000&&y>0&&y<=100000&&x+y<=100000,'Invalid PNG chromaticity');
    }
   }
   if(type==='pHYs')check(length===9&&data[8]<=1,'Invalid PNG pixel density');
   ancillary.add(type);
  }else if(type==='IDAT'){
   check(width&&length>0,'Invalid PNG image data');compressed.push(data);
  }else if(type==='IEND'){
   check(width&&compressed.length&&length===0&&end===b.length,'Invalid PNG end');
   ended=true;
  }else throw Error('Unsupported PNG chunk; use a clean RGB/RGBA screenshot');
  at=end;
 }
 check(ended,'Missing PNG end');
 const stride=width*channels+1,size=stride*height,raw=Buffer.concat(compressed);
 const result=inflateSync(raw,{maxOutputLength:size,info:true});
 check(result.buffer.length===size&&result.engine.bytesWritten===raw.length,'Invalid PNG scanline data');
 for(let i=0;i<size;i+=stride)check(result.buffer[i]<=4,'Invalid PNG filter');
 return {width,height,sizeBytes:b.length,sha256:sha(b)};
}
function decode(data){
 check(typeof data==='string'&&data.length<=Math.ceil(maxImage/3)*4&&/^[A-Za-z0-9+/]+={0,2}$/.test(data),'Invalid attachment encoding');
 const b=Buffer.from(data,'base64');check(b.toString('base64')===data,'Noncanonical attachment encoding');return b;
}
function validateMedia(rows,changeIds){
 check(Array.isArray(rows)&&rows.length>0&&rows.length<=maxCount,'Invalid media inventory');
 const ids=new Set(),hashes=new Set();let size=0;
 for(const r of rows){
  const fields=['id','changeId','filename','caption','altText','mimeType','width','height','sizeBytes','sha256','data','visibility'];
  check(r&&Object.keys(r).length===fields.length&&fields.every(k=>Object.hasOwn(r,k))&&uuid.test(r.id)&&changeIds.includes(r.changeId)&&r.mimeType==='image/png'&&r.visibility==='private','Invalid media record');
  check(typeof r.filename==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}\.png$/i.test(r.filename),'Invalid PNG filename');
  check(typeof r.caption==='string'&&r.caption.length<=500&&typeof r.altText==='string'&&r.altText.trim().length>0&&r.altText.length<=500,'Invalid media caption or alt text');
  const info=inspectPNG(decode(r.data));
  check(Object.keys(info).every(k=>r[k]===info[k]),'Media checksum or dimensions differ');
  check(!ids.has(r.id)&&!hashes.has(r.sha256),'Duplicate media ID or image');
  ids.add(r.id);hashes.add(r.sha256);size+=r.sizeBytes;
  check(size<=maxTotal,'Draft media size limit');
 }
 return true;
}
function addMedia(rows,changeIds,input){
 const fields=['changeId','filename','caption','altText','data'];
 check(input&&Object.keys(input).length===fields.length&&fields.every(k=>Object.hasOwn(input,k)),'Unsupported media fields');
 const next=[...rows,{...structuredClone(input),id:randomUUID(),mimeType:'image/png',...inspectPNG(decode(input.data)),visibility:'private'}];
 validateMedia(next,changeIds);return next;
}
module.exports={inspectPNG,validateMedia,addMedia,decode,maxImage,maxTotal,maxCount};

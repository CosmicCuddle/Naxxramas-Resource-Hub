'use strict';
// Synthetic 2x2 RGB screenshot fixture, not an actual player image.
const {crc32}=require('./private-package.cjs'),{deflateSync}=require('node:zlib');
function chunk(type,data){
 const name=Buffer.from(type),head=Buffer.alloc(4),tail=Buffer.alloc(4);
 head.writeUInt32BE(data.length);tail.writeUInt32BE(crc32(Buffer.concat([name,data])));
 return Buffer.concat([head,name,data,tail]);
}
function png({width=2,height=2,color=2,filter=0,extra=false,tail=false}={}){
 const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=color;
 const raw=Buffer.alloc(14,80);raw[0]=raw[7]=filter;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),...(extra?[chunk('tEXt',Buffer.from('Comment\0synthetic'))]:[]),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0)),...(tail?[Buffer.from('trailing')]:[])]);
}
module.exports={png};

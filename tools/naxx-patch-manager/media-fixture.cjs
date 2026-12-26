'use strict';
// Synthetic 2x2 RGB screenshot fixture, not an actual player image.
const {crc32}=require('./private-package.cjs'),{deflateSync}=require('node:zlib');
function chunk(type,data){
 const name=Buffer.from(type),head=Buffer.alloc(4),tail=Buffer.alloc(4);
 head.writeUInt32BE(data.length);tail.writeUInt32BE(crc32(Buffer.concat([name,data])));
 return Buffer.concat([head,name,data,tail]);
}
function png({width=2,height=2,color=2,filter=0,extra=false,tail=false,metadata=false}={}){
 const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=color;
 const gamma=Buffer.alloc(4);gamma.writeUInt32BE(45455);
 const density=Buffer.alloc(9);density.writeUInt32BE(3780);density.writeUInt32BE(3780,4);density[8]=1;
 const chromaticity=Buffer.alloc(32);[31270,32900,64000,33000,30000,60000,15000,6000].forEach((v,i)=>chromaticity.writeUInt32BE(v,i*4));
 const raw=Buffer.alloc(14,80);raw[0]=raw[7]=filter;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),...(metadata?[chunk('cHRM',chromaticity),chunk('gAMA',gamma),chunk('sRGB',Buffer.from([0])),chunk('pHYs',density)]:[]),...(extra?[chunk('tEXt',Buffer.from('Comment\0synthetic'))]:[]),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0)),...(tail?[Buffer.from('trailing')]:[])]);
}
module.exports={png};

'use strict';
const assert=require('node:assert/strict'),{crc32}=require('./private-package.cjs');
const limit=4*1024*1024,totalLimit=8*1024*1024;
function zipStored(files,names){
 assert.ok(files.size>=names.length&&files.size<=names.length+8&&names.every(n=>files.has(n)),'Incomplete package');
 let total=0,offset=0;const locals=[],centrals=[];
 for(const name of [...names,...[...files.keys()].filter(n=>!names.includes(n)).sort()]){
  const data=files.get(name),n=Buffer.from(name);
  assert.ok(Buffer.isBuffer(data)&&data.length<=limit,'Package entry exceeds size limit');
  total+=data.length;assert.ok(total<=totalLimit,'Package exceeds expanded size limit');
  const crc=crc32(data),l=Buffer.alloc(30),c=Buffer.alloc(46);
  l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt16LE(0x800,6);
  l.writeUInt16LE(33,12); // 1980-01-01, deterministic DOS timestamp
  l.writeUInt32LE(crc,14);l.writeUInt32LE(data.length,18);l.writeUInt32LE(data.length,22);l.writeUInt16LE(n.length,26);
  c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x800,8);c.writeUInt16LE(33,14);
  c.writeUInt32LE(crc,16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(offset,42);
  locals.push(l,n,data);centrals.push(c,n);offset+=l.length+n.length+data.length;
 }
 const directory=Buffer.concat(centrals),e=Buffer.alloc(22);
 e.writeUInt32LE(0x06054b50);e.writeUInt16LE(files.size,8);e.writeUInt16LE(files.size,10);e.writeUInt32LE(directory.length,12);e.writeUInt32LE(offset,16);
 assert.ok(offset+directory.length+22<=totalLimit,'Package exceeds ZIP size limit');
 return Buffer.concat([...locals,directory,e]);
}
module.exports={zipStored};

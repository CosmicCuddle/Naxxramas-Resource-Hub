'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto'),{deflateRawSync}=require('node:zlib');
const {validatePrivatePackage,crc32}=require('./private-package.cjs');
const sha=b=>createHash('sha256').update(b).digest('hex');
function fixture(){
 const files=new Map(Object.entries({'release.json':'{"title":"Synthetic package"}','changes.json':'[{"title":"Fixture","description":"Test"}]','client-files.json':'[]','contributions.json':'[]','validation-report.json':'{}','CHANGELOG.md':'# Fixture','README.md':'Synthetic test only'}).map(([n,s])=>[n,Buffer.from(s)]));
 const manifest={schemaVersion:1,kind:'naxx-private-review',files:[...files].map(([path,b])=>({path,size:b.length,sha256:sha(b)}))};
 files.set('package-manifest.json',Buffer.from(JSON.stringify(manifest)));return files;
}
function zip(files,{method=0,attrs=0,flags=0}={}){
 const local=[],central=[];let offset=0;
 for(const [key,data] of files){
  const name=Buffer.from(key),raw=method===8?deflateRawSync(data):data,crc=crc32(data);
  const l=Buffer.alloc(30);l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt16LE(flags,6);l.writeUInt16LE(method,8);l.writeUInt32LE(crc,14);l.writeUInt32LE(raw.length,18);l.writeUInt32LE(data.length,22);l.writeUInt16LE(name.length,26);
  const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(flags,8);c.writeUInt16LE(method,10);c.writeUInt32LE(crc,16);c.writeUInt32LE(raw.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(name.length,28);c.writeUInt32LE(attrs,38);c.writeUInt32LE(offset,42);
  local.push(l,name,raw);central.push(c,name);offset+=l.length+name.length+raw.length;
 }
 const directory=Buffer.concat(central),e=Buffer.alloc(22);
 e.writeUInt32LE(0x06054b50);e.writeUInt16LE(files.size,8);e.writeUInt16LE(files.size,10);e.writeUInt32LE(directory.length,12);e.writeUInt32LE(offset,16);
 return Buffer.concat([...local,directory,e]);
}
test('stored and deflated private package envelopes verify without authorizing import or publication',()=>{
 for(const method of [0,8]){
  const b=zip(fixture(),{method}),p=validatePrivatePackage(b);
  assert.equal(p.archiveSha256,sha(b));assert.equal(p.files.size,8);
  assert.equal(p.release.title,'Synthetic package');assert.equal(p.canImport,false);assert.equal(p.canPublish,false);
 }
});
test('ZIP reader refuses unsafe paths, nonregular entries and unsupported flags',()=>{
 const files=fixture();files.delete('README.md');files.set('../README.md',Buffer.from('Fixture'));
 assert.throws(()=>validatePrivatePackage(zip(files)),/path/);
 assert.throws(()=>validatePrivatePackage(zip(fixture(),{attrs:0xa0000000})),/Nonregular/);
 assert.throws(()=>validatePrivatePackage(zip(fixture(),{flags:1})),/flags/);
 const extra=fixture();extra.set('media/fixture.png',Buffer.from('test'));assert.throws(()=>validatePrivatePackage(zip(extra)),/path|directory/);
});
test('ZIP integrity and manifest integrity failures are detected separately',()=>{
 const corrupted=zip(fixture());corrupted[30+'release.json'.length]^=1;
 assert.throws(()=>validatePrivatePackage(corrupted),/integrity/);
 const files=fixture();files.set('README.md',Buffer.from('Changed'));
 assert.throws(()=>validatePrivatePackage(zip(files)),/manifest integrity/);
 const header=zip(fixture());header.writeUInt32LE(999,22);
 assert.throws(()=>validatePrivatePackage(header),/headers differ/);
 assert.throws(()=>validatePrivatePackage(zip(fixture()).subarray(0,-1)),/footer/);
});
test('ZIP rejects oversized expanded entry before inflation',()=>{
 const files=fixture();files.set('README.md',Buffer.alloc(4*1024*1024+1,65));
 assert.throws(()=>validatePrivatePackage(zip(files,{method:8})),/expansion limit/);
});

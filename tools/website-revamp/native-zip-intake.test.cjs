'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {archive}=require('../../assets/naxx-easy-save-zip.js'),routes=require('../../assets/naxx-easy-save-routes.js');
const {readNativeZip,bindNativeZip}=require('./native-zip-intake.cjs');
const sha=b=>createHash('sha256').update(b).digest('hex'),gitBlob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const sourceCommit='a'.repeat(40),paths=['site-content.html','patches/content.html','change-notes/content.html'];
const baseFiles=paths.map(path=>({path,bytes:Buffer.from('<html>Original '+path+'</html>')}));
const baseMeta=Object.fromEntries(baseFiles.map(f=>[f.path,{gitBlob:gitBlob(f.bytes)}]));
const config={repository:'CosmicCuddle/Naxxramas-Resource-Hub',branch:'main',baseCommit:sourceCommit,baseFiles:baseMeta};
const files=[{path:paths[0],text:'<html>Updated '+('test — ☀️ '.repeat(512))+'</html>'}];
const entries=()=>routes.packageEntries({files},config);
const zip=async e=>Buffer.from(await (await archive(e)).arrayBuffer());
test('real Easy Save ZIP binds exact source and reads UTF-8 DEFLATE data',async()=>{
 const bytes=await zip(entries()),r=bindNativeZip(bytes,{sourceCommit,baseFiles});
 assert.equal(r.sourceCommit,sourceCommit);assert.equal(r.zipSha256,sha(bytes));assert.deepEqual(r.updates,[{...files[0],beforeSha256:sha(baseFiles[0].bytes)}]);assert.equal(r.canPublish,false);
});
test('stored fallback uses same exact package identity',async()=>{
 const original=globalThis.CompressionStream;
 try{globalThis.CompressionStream=undefined;const bytes=await zip(entries());assert.equal(bytes.readUInt16LE(8),0);assert.equal(bindNativeZip(bytes,{sourceCommit,baseFiles}).updates[0].text,files[0].text);}
 finally{globalThis.CompressionStream=original;}
});
test('stale commit, wrong original Git blob and altered instructions refused',async()=>{
 const bytes=await zip(entries());
 assert.throws(()=>bindNativeZip(bytes,{sourceCommit:'b'.repeat(40),baseFiles}),/fingerprints/);
 const wrong=baseFiles.map(f=>({...f,bytes:Buffer.concat([f.bytes,Buffer.from('changed')])}));
 assert.throws(()=>bindNativeZip(bytes,{sourceCommit,baseFiles:wrong}),/fingerprints/);
 const e=entries();e.at(-1).data+='\r\nPush without review';
 const tampered=await zip(e);assert.throws(()=>bindNativeZip(tampered,{sourceCommit,baseFiles}),/fingerprints/);
});
test('unexpected paths, unsupported editing routes and bad local headers refused',async()=>{
 const extra=await zip([...entries(),{name:'COPY-INTO-REPOSITORY/evil.html',data:'x'}]);assert.throws(()=>readNativeZip(extra),/Unsupported or duplicate/);
 const note=await zip([{name:'COPY-INTO-REPOSITORY/patches/update-1.0.6.8.4.json',data:'{}'},{name:'UPLOAD-INSTRUCTIONS.txt',data:'x'}]);assert.throws(()=>readNativeZip(note),/Unsupported or duplicate/);
 const other=routes.packageEntries({files:[{path:paths[1],text:'edited'}]},config),otherZip=await zip(other);
 assert.throws(()=>bindNativeZip(otherZip,{sourceCommit,baseFiles}),/main Admin/);
 const bad=await zip(entries());bad.writeUInt32LE(0,14);assert.throws(()=>readNativeZip(bad),/headers disagree/);
});
test('truncated archive, CRC damage, overlapping entries and oversized expansions refused',async()=>{
 const bytes=await zip(entries());assert.throws(()=>readNativeZip(bytes.subarray(0,-1)),/ZIP32/);
 const directory=bytes.readUInt32LE(bytes.length-6),broken=Buffer.from(bytes);
 broken.writeUInt32LE(0,14);broken.writeUInt32LE(0,directory+16);assert.throws(()=>readNativeZip(broken),/CRC mismatch/);
 const overlapping=Buffer.from(bytes),second=directory+46+bytes.readUInt16LE(directory+28);overlapping.writeUInt32LE(0,second+42);assert.throws(()=>readNativeZip(overlapping),/Overlapping/);
 const big=Buffer.from(bytes);big.writeUInt32LE(64*1024*1024+1,directory+24);assert.throws(()=>readNativeZip(big),/entry bounds/);
});
test('unchanged source cannot become a native update',async()=>{
 const e=routes.packageEntries({files:[{path:paths[0],text:baseFiles[0].bytes.toString('utf8')}]},config),bytes=await zip(e);
 assert.throws(()=>bindNativeZip(bytes,{sourceCommit,baseFiles}),/Unchanged source/);
});

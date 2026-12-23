'use strict';
// Read-only baseline validator. Never execute embedded website JavaScript.
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const BASE = 'c898f0f9a057f492608ad6d2d0b24cb2e8c6497b';
const files = {
 'site-content.html':'71ab9f2bf4cf12282fcbe135f7ec787805715b62',
 'patches/content.html':'1a9e3155a95c6b0c3249acecd7dc857e0b81c25e',
 'change-notes/content.html':'3e44794c0985f4a43b5e73fcc4f190c3ce26914b',
 'patches/update-1.0.6.8.4.json':'4d540f9f241422a02e156bc148ac4c3f3dc2921f',
 'change-notes/update-1.0.6.8.4.json':'bc053b0d538311b01e5784efe93814cd63049780'
};
const expected = new Map([
 ['rmtshzdcjufey',3],['rmtsi6ey71kcx',3],['rmtvtzepytkr4',3],
 ['rmtvuqejea1a5',3],['rmtvv1z9ifcoa',3],['rmtws093r7qa1',3],
 ['rmu1btc6t6vqw',3],['rmu1bziw3qjbe',3],['rmuxy0enqsbow',1],
 ['rmuy4jopaggb7',1],['rmv1303z7h8u6',1],['rmv12o4jgmo0k',1],
 ['rmu5kd3saain3',3],['rmu5ked4wetoy',3]
]);
const git = (...args) => cp.execFileSync('git',args,{maxBuffer:64*1024*1024});
function parse(path, bytes) {
 const s = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 if(path.endsWith('.json')) return [JSON.parse(s)];
 const matches = [...s.matchAll(/<script\b[^>]*\bid=(["'])embedded-data\1[^>]*>\s*window\.NAXX_DATA\s*=\s*([\s\S]*?)\s*;\s*<\/script\s*>/gi)];
 assert.equal(matches.length,1,'Expected exactly one embedded data block');
 const data = JSON.parse(matches[0][2]);
 assert.ok(Array.isArray(data.resources));
 return data.resources;
}
function audit(read) {
 const groups = new Map();
 for(const [path,oid] of Object.entries(files)){
  const bytes=read(path);
  const actual=crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  assert.equal(actual,oid,'Pinned blob mismatch: '+path);
  const seen=new Set();
  for(const row of parse(path,bytes)){
   if(!['Patches','Change Notes','Optional Patches'].includes(row.section))continue;
   assert.ok(expected.has(row.id),'Unexpected historical ID');
   assert.ok(!seen.has(row.id),'Duplicate ID in source');
   seen.add(row.id);
   assert.equal(Object.keys(row).length,43,'Unexpected record shape');
   assert.equal(typeof row.content,'string');
   assert.ok(Array.isArray(row.changeNoteIndex));
   const list=groups.get(row.id)||[];
   list.push({path,row});
   groups.set(row.id,list);
  }
 }
 let historical=0,optional=0,index=0;
 for(const [id,count] of expected){
  const list=groups.get(id)||[];
  assert.equal(list.length,count,'Occurrence mismatch: '+id);
  const first=list[0].row;
  for(const {row} of list){
   const keys=new Set([...Object.keys(first),...Object.keys(row)]);
   for(const key of keys){
    if(id==='rmu1bziw3qjbe'&&key==='isOldPatch')continue;
    assert.deepEqual(row[key],first[key],'Mirror mismatch: '+id+' / '+key);
   }
  }
  if(first.section==='Optional Patches')optional+=count;
  else {historical+=count;index+=first.changeNoteIndex.length;}
 }
 assert.equal(historical,28);assert.equal(optional,6);assert.equal(index,322);
 for(const {path,row} of groups.get('rmu1bziw3qjbe'))assert.equal(row.isOldPatch,path==='patches/content.html');
 assert.equal(groups.get('rmtvuqejea1a5')[0].row.content,groups.get('rmtvv1z9ifcoa')[0].row.content);
 return {baseline:BASE,historicalOccurrences:historical,optionalOccurrences:optional,distinctIds:groups.size,explicitHistoricalIndexEntries:index,canPublish:false};
}
if(require.main===module)console.log(JSON.stringify(audit(path=>git('show',BASE+':'+path)),null,2));
module.exports={audit,parse};

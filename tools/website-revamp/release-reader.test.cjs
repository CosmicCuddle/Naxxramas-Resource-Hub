'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{createHash,webcrypto}=require('node:crypto');
const {releaseReader}=require('./release-reader.cjs');
function fixture(){
 const bodies=new Map(),releases=['historical-1.0.6.8.4','historical-1.0.6.7'].map(id=>{
  const text=JSON.stringify({format:1,releaseId:id,html:'<section id="'+id+'">Patch</section>'})+'\n',sha256=createHash('sha256').update(text).digest('hex');
  const path='patch-notes/data/releases/'+id+'.'+sha256+'.json';bodies.set('https://offline.invalid/Hub/'+path,text);return {id,path,sha256};
 });
 const manifest={format:1,latest:releases[0].id,releases,anchors:{top:null,old:releases[1].id,...Object.fromEntries(releases.map(r=>[r.id,r.id]))}};
 return {manifest,bodies};
}
test('only requested releases are fetched; concurrent and repeat requests share verified cache',async()=>{
 const {manifest,bodies}=fixture(),calls=[];
 const reader=releaseReader(manifest,'https://offline.invalid/Hub/',async url=>{calls.push(url);return new Response(bodies.get(url));},webcrypto);
 assert.equal(reader.owner('old'),manifest.releases[1].id);assert.equal(reader.owner('top'),null);assert.equal(reader.owner('missing'),undefined);
 const latest=manifest.latest;
 assert.equal(calls.length,0);
 const [a,b]=await Promise.all([reader.load(latest),reader.load(latest)]);
 assert.equal(a,b);assert.equal(await reader.load(latest),a);assert.equal(calls.length,1);
 await reader.load(reader.owner('old'));assert.equal(calls.length,2);
 reader.dispose();assert.throws(()=>reader.load(latest),/disposed/);
});
test('altered release rejected; retry reloads verified bytes',async()=>{
 const {manifest,bodies}=fixture(),modes=[];
 const reader=releaseReader(manifest,'https://offline.invalid/Hub/',async(url,opts)=>{modes.push(opts.cache);return new Response(modes.length===1?'corrupt':bodies.get(url));},webcrypto);
 await assert.rejects(reader.load(manifest.latest),/integrity mismatch/);
 assert.ok((await reader.load(manifest.latest)).includes('Patch'));
 assert.deepEqual(modes,['force-cache','reload']);reader.dispose();
});
test('unexpected manifest paths and anchors are refused before network use',()=>{
 const {manifest}=fixture(),fetcher=()=>{throw Error('Unexpected fetch');};
 for(const change of [m=>m.releases[0].path='../private.json',m=>m.anchors.old='not-a-release',m=>m.latest='missing']){
  const bad=structuredClone(manifest);change(bad);assert.throws(()=>releaseReader(bad,'https://offline.invalid/Hub/',fetcher,webcrypto));
 }
});
test('disposal cancels an in-flight request',async()=>{
 const {manifest}=fixture();
 const reader=releaseReader(manifest,'https://offline.invalid/Hub/',(_url,opts)=>new Promise((_resolve,reject)=>opts.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true})),webcrypto);
 const p=reader.load(manifest.latest);reader.dispose();await assert.rejects(p,/aborted/);
});

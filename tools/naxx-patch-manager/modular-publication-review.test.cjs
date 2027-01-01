'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {planAssets,inventory}=require('./modular-publication-review.cjs');
const sha=b=>createHash('sha256').update(b).digest('hex');
const paths=['patch-notes/index.html','patch-notes/presentation.js','patch-notes/preview.css','patch-notes/preview.js'];
const file=(path,text)=>({path,text,candidateSha256:sha(text)});
const immutable=text=>file('patch-notes/data/releases/historical-1.0.6.7.'+sha(text)+'.json',text);
const media=bytes=>({path:'patch-notes/data/media/'+sha(bytes)+'.png',bytes,candidateSha256:sha(bytes)});
const base=paths.map(path=>({path,sha256:sha(path)}));
const candidate=files=>({files,canPublish:false,canAnnounce:false});
const initial=()=>candidate([...paths.map(p=>file(p,p+' successor')),immutable('old release'),media(Buffer.from([0,255,1,13,10]))]);
test('initial transition binds changed mutable assets and exact binary and text additions',()=>{
 const c=initial(),plan=planAssets(c,base);
 assert.equal(plan.changes.length,6);assert.equal(plan.inventory.length,6);assert.deepEqual(plan.retained,[]);
 for(const f of c.files)assert.ok(plan.changes.some(x=>x.path===f.path&&x.afterSha256===sha(f.bytes??f.text)));
 assert.equal(plan.changes.filter(x=>x.beforeSha256===null).length,2);
});
test('later candidate reuses unchanged files, preserves prior immutable assets and never deletes',()=>{
 const first=initial(),prior=planAssets(first,base).inventory;
 const second=candidate([...first.files.slice(0,4),immutable('new release'),first.files.at(-1)]);
 const p=planAssets(second,prior);
 assert.equal(p.changes.length,1);assert.equal(p.changes[0].beforeSha256,null);
 assert.equal(p.retained.length,1);assert.equal(p.retained[0].path,first.files[4].path);
 assert.equal(p.inventory.length,7);
});
test('rejects invalid hashes, unsafe paths, collisions, missing mutable files and publication authority',()=>{
 const c=initial();
 for(const bad of [
  {...c,canPublish:true},
  {...c,files:c.files.slice(1)},
  {...c,files:[...c.files,c.files[0]]},
  {...c,files:[...c.files,file('patch-notes/data/../secret.json','x')]},
  {...c,files:[...c.files,{...immutable('x'),text:'modified'}]},
  {...c,files:[...c.files,{...media(Buffer.from([1,2])),path:'patch-notes/data/media/'+sha('other')+'.png'}]}
 ])assert.throws(()=>planAssets(bad,base));
 assert.throws(()=>inventory([...base,base[0]]),/Duplicate/);
 assert.throws(()=>inventory(base.slice(1)),/Incomplete/);
});

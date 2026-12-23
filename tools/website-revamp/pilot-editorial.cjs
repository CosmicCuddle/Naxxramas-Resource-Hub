'use strict';
const assert=require('node:assert/strict');
const {generate}=require('./unified-pilot.cjs');
const editorial=require('./pilot-editorial.json');
function integrate(release=generate(),draft=editorial){
 assert.equal(draft.status,'migration-review');
 assert.equal(draft.canPublish,false);
 assert.equal(release.canPublish,false);
 assert.equal(release.manifest.announcement,'suppressed-historical');
 const ids=draft.groups.map(g=>g.id);
 assert.deepEqual([...ids].sort(),['shaman-rockbiter','warlock-wrack']);
 const groups=release.groups.map(g=>{
  const entry=draft.groups.find(e=>e.id===g.id);
  if(!entry)return g;
  assert.deepEqual(entry.sourceIds,g.sections.map(s=>s.id));
  assert.equal(typeof entry.text,'string');
  assert.ok(entry.text.trim());
  return {...g,editorial:{text:entry.text,sourceIds:[...entry.sourceIds],status:'pending-review'}};
 });
 return {...release,groups,editorialReview:'pending',canPublish:false};
}
if(require.main===module){
 const r=integrate();
 console.log(JSON.stringify({groups:r.groups.length,editorialGroups:r.groups.filter(g=>g.editorial).map(g=>({id:g.id,sources:g.editorial.sourceIds.length})),canPublish:r.canPublish},null,2));
}
module.exports={integrate};

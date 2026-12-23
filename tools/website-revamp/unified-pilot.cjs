'use strict';
const assert=require('node:assert/strict');
const {build}=require('./pilot-candidate.cjs');
const {map}=require('./pilot-section-map.cjs');
const {inventory}=require('./pilot-anchors.cjs');
const titles={rmv1303z7h8u6:'PATCH 1.0.6.8.4 — PATCH NOTES',rmv12o4jgmo0k:'CHANGE 1.0.6.8.4 — SERVER UPDATE'};
function generate(candidate=build()){
 const m=map(candidate), rows=inventory(candidate);
 const groups=Object.entries(m.features).map(([id,ids])=>({
  id,title:id==='warlock-wrack'?'Warlock — Wrack':id==='shaman-rockbiter'?'Shaman — Rockbiter Weapon':m.sections.find(s=>s.id===ids[0]).heading||titles[m.sections.find(s=>s.id===ids[0]).legacyId],
  sections:ids.map(id=>m.sections.find(s=>s.id===id))
 }));
 const aliases=rows.flatMap(r=>[{legacyAnchor:r.indexAnchor,target:'release-index'},...r.headings.map(h=>({legacyAnchor:h.legacyAnchor,target:h.target}))]);
 const indexes=rows.map(r=>({legacyId:r.legacyId,items:r.index.map(i=>{
  if(i.target)return i;
  assert.equal(i.label,titles[r.legacyId]);
  const target=r.legacyId+'-part-0';
  assert.ok(m.sections.some(s=>s.id===target&&s.heading===null));
  return {...i,target,match:'title-introduction'};
 })}));
 const sections=groups.flatMap(g=>g.sections);
 assert.equal(sections.length,m.sections.length);
 assert.equal(new Set(sections.map(s=>s.id)).size,sections.length);
 for(const {original} of candidate.records)assert.equal(sections.filter(s=>s.legacyId===original.id).sort((a,b)=>a.start-b.start).map(s=>s.text).join(''),original.content);
 for(const a of aliases)assert.ok(a.target==='release-index'||sections.some(s=>s.id===a.target));
 for(const r of indexes)for(const i of r.items)assert.ok(sections.some(s=>s.id===i.target));
 return {manifest:candidate.manifest,groups,aliases,indexes,originalRecords:candidate.records,editorialReview:'pending',canPublish:false};
}
if(require.main===module){
 const result=generate();
 if(process.argv.includes('--summary'))console.log(JSON.stringify({groups:result.groups.length,sections:result.groups.flatMap(g=>g.sections).length,aliases:result.aliases.length,indexEntries:result.indexes.flatMap(r=>r.items).length,titleDispositions:result.indexes.flatMap(r=>r.items).filter(i=>i.match==='title-introduction').length,canPublish:false},null,2));
 else console.log(JSON.stringify(result,null,2));
}
module.exports={generate};

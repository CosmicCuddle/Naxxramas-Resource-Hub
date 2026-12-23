'use strict';
const assert=require('node:assert/strict');
const {build}=require('./pilot-candidate.cjs');
const groups=new Map([
 ['Wrack — New Warlock Spell','warlock-wrack'],
 ['Spell.dbc — Wrack','warlock-wrack'],
 ['Warlock — Wrack','warlock-wrack'],
 ['Warlock Playerbots — Wrack Support','warlock-wrack'],
 ['Rockbiter Weapon — Restoration','shaman-rockbiter'],
 ['Rockbiter Weapon — Attack Power','shaman-rockbiter'],
 ['Rockbiter Weapon — Threat Generation','shaman-rockbiter'],
 ['Spell.dbc — Rockbiter Weapon','shaman-rockbiter'],
 ['Spell.dbc — Rockbiter Threat Aura','shaman-rockbiter'],
 ['Spell.dbc — Rockbiter Attack Power Helpers','shaman-rockbiter'],
 ['Shaman — Rockbiter Weapon','shaman-rockbiter']
]);
function split(record){
 const text=record.content;
 const headings=[...text.matchAll(/^#{1,6}[ \t]+([^\r\n]+)\r?$/gm)];
 const starts=[0,...headings.map(m=>m.index).filter(i=>i>0)];
 return starts.map((start,i)=>{
  const end=starts[i+1]??text.length;
  const heading=headings.find(m=>m.index===start)?.[1].trim()??null;
  const id=record.id+'-part-'+i;
  return {id,legacyId:record.id,start,end,heading,group:groups.get(heading)??id,text:text.slice(start,end)};
 });
}
function map(candidate=build()){
 const sections=candidate.records.flatMap(r=>split(r.original));
 assert.equal(new Set(sections.map(s=>s.id)).size,sections.length);
 for(const {original} of candidate.records){
  const parts=sections.filter(s=>s.legacyId===original.id);
  assert.equal(parts.map(s=>s.text).join(''),original.content);
 }
 const features={};
 for(const s of sections)(features[s.group]??=[]).push(s.id);
 return {sections,features,canPublish:false,anchorReview:'pending'};
}
if(require.main===module){
 const m=map();
 console.log(JSON.stringify({sections:m.sections.length,groups:Object.keys(m.features).length,wrack:m.features['warlock-wrack'],rockbiter:m.features['shaman-rockbiter'],canPublish:m.canPublish,anchorReview:m.anchorReview},null,2));
}
module.exports={split,map};

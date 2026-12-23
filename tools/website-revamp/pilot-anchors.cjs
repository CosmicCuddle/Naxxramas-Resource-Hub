'use strict';
const assert=require('node:assert/strict');
const {build}=require('./pilot-candidate.cjs');
const {map}=require('./pilot-section-map.cjs');
function norm(v){return String(v||'').replace(/^#{1,6}\s*/,'').trim().toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').replace(/\s+/g,' ').trim();}
function inventory(candidate=build()){
 const mapped=map(candidate);
 return candidate.records.map(({original:r})=>{
  const parts=mapped.sections.filter(s=>s.legacyId===r.id);
  const headings=parts.filter(s=>/^#{1,2} /.test(s.text)).map((s,i)=>({legacyAnchor:'resource-'+r.id+'-section-'+(i+1),target:s.id,label:s.heading}));
  const index=r.changeNoteIndex.map(label=>{
   const wanted=norm(label);
   const exact=headings.find(h=>norm(h.label)===wanted);
   const fallback=exact||headings.find(h=>wanted&&(norm(h.label).includes(wanted)||wanted.includes(norm(h.label))));
   return {label,target:fallback?.target??null,match:exact?'exact':fallback?'fallback':'unmatched'};
  });
  assert.equal(new Set(headings.map(h=>h.legacyAnchor)).size,headings.length);
  return {legacyId:r.id,indexAnchor:'resource-'+r.id+'-index',headings,index};
 });
}
if(require.main===module)console.log(JSON.stringify(inventory().map(r=>({legacyId:r.legacyId,headings:r.headings.length,index:r.index.length,exact:r.index.filter(i=>i.match==='exact').length,fallback:r.index.filter(i=>i.match==='fallback').length,unmatched:r.index.filter(i=>i.match==='unmatched')})),null,2));
module.exports={inventory,norm};

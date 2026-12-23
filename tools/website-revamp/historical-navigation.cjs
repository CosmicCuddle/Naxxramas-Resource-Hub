'use strict';
const assert=require('node:assert/strict');
const {catalog}=require('./historical-catalog.cjs');
const {split}=require('./pilot-section-map.cjs');
const {norm}=require('./pilot-anchors.cjs');
function navigation(c=catalog()){
 const records=c.candidates.flatMap(release=>release.records.map(record=>{
  const original=record.occurrences[0].row;
  // The audited mirror discrepancy affects metadata only, not text or index.
  const sections=split(original).map(s=>({...s,group:s.id}));
  assert.equal(sections.map(s=>s.text).join(''),original.content);
  const headings=sections.filter(s=>/^#{1,2} /.test(s.text)).map((s,i)=>({
   legacyAnchor:'resource-'+record.id+'-section-'+(i+1),target:s.id,label:s.heading
  }));
  const explicit=original.changeNoteIndex.map(s=>String(s).trim()).filter(Boolean);
  const labels=explicit.length?explicit:headings.map(h=>h.label);
  const index=labels.map(label=>{
   const wanted=norm(label);
   const exact=headings.find(h=>norm(h.label)===wanted);
   const fallback=exact||headings.find(h=>wanted&&(norm(h.label).includes(wanted)||wanted.includes(norm(h.label))));
   return {label,target:fallback?.target??null,match:exact?'exact':fallback?'fallback':'unmatched'};
  });
  return {version:release.version,legacyId:record.id,sections,headings,index,indexSource:explicit.length?'explicit':'derived',indexAnchor:'resource-'+record.id+'-index'};
 }));
 const ids=records.flatMap(r=>r.sections.map(s=>s.id));
 const aliases=records.flatMap(r=>[r.indexAnchor,...r.headings.map(h=>h.legacyAnchor)]);
 assert.equal(new Set(ids).size,ids.length);
 assert.equal(new Set(aliases).size,aliases.length);
 assert.equal(records.length,12);
 return {records,canPublish:false};
}
if(require.main===module){
 const n=navigation();
 console.log(JSON.stringify(n.records.map(r=>({version:r.version,legacyId:r.legacyId,sections:r.sections.length,headings:r.headings.length,indexSource:r.indexSource,index:r.index.length,unmatched:r.index.filter(i=>i.match==='unmatched').map(i=>i.label),fallback:r.index.filter(i=>i.match==='fallback').length})),null,2));
}
module.exports={navigation};

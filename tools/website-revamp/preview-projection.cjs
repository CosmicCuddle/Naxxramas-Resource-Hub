'use strict';
const assert=require('node:assert/strict');
const {generate}=require('./unified-archive.cjs');
function project(a=generate()){
 assert.equal(a.canPublish,false);
 assert.equal(a.status,'migration-review');
 const releases=a.releases.map(v=>{
  assert.equal(v.canPublish,false);
  assert.equal(v.announcement,'suppressed-historical');
  return {releaseId:v.releaseId,version:v.version,dates:[...v.dates],records:v.records.map(r=>{
   const original=r.occurrences[0].row;
   return {id:r.id,title:original.title,section:original.section,entryDate:original.entryDate,
    summary:original.summary,sections:r.navigation.sections.map(s=>({id:s.id,text:s.text,heading:s.heading})),
    index:r.navigation.index.map(i=>({label:i.label,target:i.target,reviewTarget:i.reviewTarget??null})),
    aliases:r.navigation.headings.map(h=>({id:h.legacyAnchor,target:h.target})),
    reviewDestinations:v.reviewDestinations.filter(d=>d.legacyId===r.id).map(d=>({id:d.id,sectionId:d.sectionId,offset:d.offset,label:d.label}))};
  })};
 });
 return {schemaVersion:1,status:'isolated-preview',canPublish:false,releases};
}
if(require.main===module){
 const p=project();
 console.log(JSON.stringify({status:p.status,releases:p.releases.length,records:p.releases.flatMap(v=>v.records).length,canPublish:p.canPublish}));
}
module.exports={project};

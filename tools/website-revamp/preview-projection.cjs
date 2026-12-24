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
   const downloads=[...new Map(r.occurrences.filter(o=>o.row.downloadUrl).map(o=>{
    const {downloadUrl:url,downloadName:name}=o.row;
    const parsed=new URL(url);
    assert.ok(['https:','http:'].includes(parsed.protocol)&&!parsed.username&&!parsed.password,'Unsafe historical URL');
    return [JSON.stringify([url,name]),{url,name,status:'historical-reference',enabled:false}];
   })).values()];
   const indexId=r.navigation.index.length?r.id+'-index':null;
   return {downloads,indexId,id:r.id,title:original.title,section:original.section,entryDate:original.entryDate,
    summary:original.summary,sections:r.navigation.sections.map(s=>({id:s.id,text:s.text,heading:s.heading})),
    index:r.navigation.index.map(i=>({label:i.label,target:i.target,reviewTarget:i.reviewTarget??null})),
    aliases:[...r.navigation.headings.map(h=>({id:h.legacyAnchor,target:h.target})),...(indexId?[{id:r.navigation.indexAnchor,target:indexId}]:[])],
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

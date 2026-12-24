'use strict';
const assert=require('node:assert/strict');
const {project}=require('./preview-projection.cjs');
const {view}=require('./archive-view.cjs');
const editorial=require('./pilot-editorial.json');
function display(p=project()){
 const releases=structuredClone(view(p));
 const rows=releases.flatMap(v=>v.records);
 const old=rows.find(r=>r.id==='rmtvuqejea1a5'),canonical=rows.find(r=>r.id==='rmtvv1z9ifcoa');
 assert.ok(old&&canonical);
 assert.equal(old.sections.map(s=>s.text).join(''),canonical.sections.map(s=>s.text).join(''));
 old.displayReference={releaseId:'historical-1.0.6.8',recordId:canonical.id};
 old.sections=[];
 canonical.provenance=[{recordId:old.id,title:old.title,entryDate:old.entryDate}];
 const pilot=releases.find(v=>v.version==='1.0.6.8.4');
 assert.ok(pilot);
 const sections=pilot.records.flatMap(r=>r.sections);
 const seen=new Set();
 pilot.editorialGroups=editorial.groups.map(g=>{
  for(const id of g.sourceIds){assert.ok(sections.some(s=>s.id===id));assert.ok(!seen.has(id));seen.add(id);}
  return {id:g.id,text:g.text,sourceIds:[...g.sourceIds]};
 });
 for(const r of rows){
  r.index=r.index.map(i=>({...i,displayTarget:i.reviewTarget??i.target}));
  assert.ok(r.downloads.every(d=>d.enabled===false));
 }
 return {status:'isolated-preview',canPublish:false,releases};
}
module.exports={display};

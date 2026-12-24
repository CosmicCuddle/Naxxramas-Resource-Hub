'use strict';
const assert=require('node:assert/strict');
const {display}=require('./approved-display.cjs');
function searchDisplay(d=display(),{query='',scope='archive',current=null,section=null}={}){
 assert.equal(d.canPublish,false);
 assert.ok(['archive','current'].includes(scope));
 assert.ok(section===null||['Patches','Change Notes'].includes(section));
 const words=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
 const records=new Map(d.releases.flatMap(v=>v.records.map(r=>[r.id,r])));
 return d.releases.filter(v=>scope==='archive'||v.releaseId===current).flatMap(v=>v.records.filter(r=>!section||r.section===section).filter(r=>{
  const canonical=r.displayReference?records.get(r.displayReference.recordId):r;
  assert.ok(canonical);
  const ids=new Set(canonical.sections.map(s=>s.id));
  const editorial=(v.editorialGroups||[]).filter(g=>g.sourceIds.some(id=>ids.has(id)));
  const hay=[v.version,...v.dates,r.title,r.summary,...canonical.sections.map(s=>s.text),...editorial.map(g=>g.text)].join(' ').toLowerCase();
  return words.every(w=>hay.includes(w));
 }).map(r=>({releaseId:v.releaseId,recordId:r.id,target:r.displayReference?.recordId??r.id,title:r.title})));
}
module.exports={searchDisplay};

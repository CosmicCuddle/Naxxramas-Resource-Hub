'use strict';
const assert=require('node:assert/strict');
const {display}=require('./approved-display.cjs');
const {indexChanges}=require('./change-search.cjs');
function indexDisplay(d=display()){
 assert.equal(d.canPublish,false);
 const records=new Map(d.releases.flatMap(v=>v.records.map(r=>[r.id,r])));
 return {...indexChanges(d),releases:d.releases.map(v=>({id:v.releaseId,version:v.version})),records:d.releases.flatMap(v=>v.records.map(r=>{
  const canonical=r.displayReference?records.get(r.displayReference.recordId):r;
  assert.ok(canonical);
  const ids=new Set(canonical.sections.map(s=>s.id));
  const editorial=(v.editorialGroups||[]).filter(g=>g.sourceIds.some(id=>ids.has(id)));
  return {releaseId:v.releaseId,recordId:r.id,target:canonical.id,title:r.title,section:r.section,haystack:[v.version,...v.dates,r.title,r.summary,...canonical.sections.map(s=>s.text),...editorial.map(g=>g.text)].join(' ').toLowerCase()};
 }))};
}
function matchRecords(data,{query='',scope='archive',current=null,section=null}={}){
 if(!['archive','current'].includes(scope)||!(section===null||['Patches','Change Notes'].includes(section)))throw Error('Invalid search filters');
 const words=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
 return data.records.filter(r=>(scope==='archive'||r.releaseId===current)&&(!section||r.section===section)&&words.every(w=>r.haystack.includes(w))).map(({releaseId,recordId,target,title})=>({releaseId,recordId,target,title}));
}
function searchDisplay(d=display(),options={}){return matchRecords(indexDisplay(d),options);}
module.exports={searchDisplay,indexDisplay,matchRecords};

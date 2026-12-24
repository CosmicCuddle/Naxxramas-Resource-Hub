'use strict';
const assert=require('node:assert/strict');
const {project}=require('./preview-projection.cjs');
function compareVersion(a,b){
 const x=a.split('.').map(Number),y=b.split('.').map(Number);
 for(let i=0;i<Math.max(x.length,y.length);i++){const d=(y[i]??0)-(x[i]??0);if(d)return d;}
 return 0;
}
function view(p=project()){
 assert.equal(p.canPublish,false);
 return [...p.releases].sort((a,b)=>compareVersion(a.version,b.version));
}
function search(releases,{query='',scope='archive',current=null,section=null}={}){
 assert.ok(['archive','current'].includes(scope));
 assert.ok(section===null||['Patches','Change Notes'].includes(section));
 const words=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
 return releases.filter(v=>scope!=='current'||v.releaseId===current).flatMap(v=>v.records.filter(r=>!section||r.section===section).filter(r=>{
  const hay=[v.version,...v.dates,r.title,r.summary,...r.sections.map(s=>s.text)].join(' ').toLowerCase();
  return words.every(w=>hay.includes(w));
 }).map(r=>({releaseId:v.releaseId,version:v.version,recordId:r.id,title:r.title})));
}
module.exports={compareVersion,view,search};

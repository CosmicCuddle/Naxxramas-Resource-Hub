'use strict';
const assert=require('node:assert/strict');
const taxonomy=require('./historical-search-taxonomy.json');
function indexChanges(d){
 assert.equal(d.canPublish,false);
 const records=new Map(d.releases.flatMap(v=>v.records.map(r=>[r.id,r])));
 const changes=[];
 for(const v of d.releases){
  const emitted=new Set();
  for(const r of v.records){
   const canonical=r.displayReference?records.get(r.displayReference.recordId):r;
   assert.ok(canonical);
   for(const s of canonical.sections){
    const group=(v.editorialGroups||[]).find(g=>g.sourceIds.includes(s.id));
    const target=group?group.id:s.id;
    if(emitted.has(target))continue;
    emitted.add(target);
    const metadata=group?taxonomy.editorial[group.id]:null;
    const title=group?(group.id==='warlock-wrack'?'Warlock — Wrack':'Shaman — Rockbiter Weapon'):(s.heading||r.title+' — Introduction and context');
    const original=group?group.sourceIds.map(id=>v.records.flatMap(x=>x.sections).find(x=>x.id===id)?.text||'').join(' '):s.text;
    const sections=group?[...new Set(v.records.filter(x=>x.sections.some(y=>group.sourceIds.includes(y.id))).map(x=>x.section))]:[r.section];
    changes.push({releaseId:v.releaseId,version:v.version,target,title,sections,category:metadata?.category||'unknown',updateType:metadata?.updateType||'unknown',
     haystack:[v.version,...v.dates,target,title,r.title,original,group?.text||''].join(' ').toLowerCase()});
   }
  }
 }
 return {categories:taxonomy.categories,updateTypes:taxonomy.updateTypes,changes};
}
function matchChanges(data,{query='',scope='archive',current=null,section=null,category='',updateType=''}={}){
 if(!['archive','current'].includes(scope))throw Error('Invalid search scope');
 if(section!==null&&!['Patches','Change Notes'].includes(section))throw Error('Invalid source filter');
 if(category&&!data.categories.some(([id])=>id===category))throw Error('Invalid category');
 if(updateType&&!data.updateTypes.some(([id])=>id===updateType))throw Error('Invalid update type');
 const q=query.trim().toLowerCase(),words=q.split(/\s+/).filter(Boolean);
 return data.changes.filter(c=>(scope==='archive'||c.releaseId===current)&&(!section||c.sections.includes(section))&&(!category||c.category===category)&&(!updateType||c.updateType===updateType)&&words.every(w=>c.haystack.includes(w)))
  .map(c=>({c,score:!q?0:q===c.version||q===c.target.toLowerCase()?100:q===c.title.toLowerCase()?95:c.title.toLowerCase().includes(q)?80:words.every(w=>c.title.toLowerCase().includes(w))?75:45}))
  .sort((a,b)=>b.score-a.score).map(({c})=>({releaseId:c.releaseId,version:c.version,target:c.target,title:c.title,category:c.category,updateType:c.updateType}));
}
module.exports={indexChanges,matchChanges};

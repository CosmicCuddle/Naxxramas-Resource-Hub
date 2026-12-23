'use strict';
const assert=require('node:assert/strict');
const {catalog}=require('./historical-catalog.cjs');
const {navigation}=require('./historical-navigation.cjs');
const {repair}=require('./historical-navigation-repairs.cjs');
const editorial=require('./pilot-editorial.json');
const dispositions=require('./historical-dispositions.json');
function generate(c=catalog()){
 assert.equal(c.canPublish,false);
 assert.equal(dispositions.canPublish,false);
 assert.equal(editorial.canPublish,false);
 const nav=repair(navigation(c));
 const releases=c.candidates.map(v=>{
  assert.equal(v.canPublish,false);
  assert.equal(v.announcement,'suppressed-historical');
  const records=v.records.map(r=>{
   const n=nav.records.find(x=>x.legacyId===r.id);
   assert.ok(n);
   const text=n.sections.map(s=>s.text).join('');
   for(const o of r.occurrences)assert.equal(o.row.content,text);
   return {...r,navigation:n};
  });
  const sectionIds=new Set(records.flatMap(r=>r.navigation.sections.map(s=>s.id)));
  const editorialGroups=v.version==='1.0.6.8.4'?editorial.groups.map(g=>{
   assert.ok(g.sourceIds.every(id=>sectionIds.has(id)));
   return {...g,status:'pending-review'};
  }):[];
  return {...v,releaseId:'historical-'+v.version,records,editorialGroups,
   reviewDestinations:nav.destinations.filter(d=>records.some(r=>r.id===d.legacyId)),
   status:'migration-review',canPublish:false};
 });
 return {schemaVersion:1,baseline:c.baseline,status:'migration-review',releases,
  historicalDecisions:dispositions,optionalEvidence:c.optionalEvidence,canPublish:false};
}
if(require.main===module){
 const a=generate();
 console.log(JSON.stringify({releases:a.releases.map(v=>({version:v.version,records:v.records.length,sections:v.records.flatMap(r=>r.navigation.sections).length,reviewDestinations:v.reviewDestinations.length,editorialGroups:v.editorialGroups.length})),optionalOccurrences:a.optionalEvidence.length,canPublish:a.canPublish},null,2));
}
module.exports={generate};

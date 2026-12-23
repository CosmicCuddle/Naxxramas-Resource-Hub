'use strict';
const assert=require('node:assert/strict');
const {navigation}=require('./historical-navigation.cjs');
const repairs=[
 {legacyId:'rmtsi6ey71kcx',label:'MultiBot Bridge',marker:'#MULTIBOT BRIDGE',kind:'display-heading'},
 {legacyId:'rmv1303z7h8u6',label:'PATCH 1.0.6.8.4 — PATCH NOTES',marker:'PATCH 1.0.6.8.4 — PATCH NOTES',kind:'introduction'},
 {legacyId:'rmv12o4jgmo0k',label:'CHANGE 1.0.6.8.4 — SERVER UPDATE',marker:'CHANGE 1.0.6.8.4 — SERVER UPDATE',kind:'introduction'}
];
function repair(n=navigation()){
 assert.equal(n.canPublish,false);
 const destinations=[];
 const records=n.records.map(r=>{
  const index=r.index.map(i=>{
   if(i.match!=='unmatched')return i;
   const fix=repairs.find(f=>f.legacyId===r.legacyId&&f.label===i.label);
   assert.ok(fix,'Unexpected unmatched entry: '+i.label);
   const parts=fix.kind==='introduction'?r.sections.slice(0,1):r.sections;
   const hits=parts.flatMap(s=>[...s.text.matchAll(new RegExp('^'+fix.marker.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&')+'\\r?$','gm'))].map(m=>({section:s,offset:m.index})));
   assert.equal(hits.length,1,'Expected unique source marker: '+i.label);
   const {section,offset}=hits[0];
   const id=r.legacyId+'-review-'+fix.kind;
   destinations.push({id,legacyId:r.legacyId,sectionId:section.id,offset,label:i.label,kind:fix.kind,status:'pending-review'});
   return {...i,reviewTarget:id,reviewMatch:fix.kind};
  });
  return {...r,index};
 });
 assert.equal(destinations.length,repairs.length);
 assert.equal(new Set(destinations.map(d=>d.id)).size,repairs.length);
 return {...n,records,destinations,canPublish:false};
}
if(require.main===module)console.log(JSON.stringify(repair().destinations,null,2));
module.exports={repair};

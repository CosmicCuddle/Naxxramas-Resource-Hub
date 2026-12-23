'use strict';
const assert=require('node:assert/strict'),cp=require('node:child_process');
const {audit,parse}=require('./audit-baseline.cjs');
const base='c898f0f9a057f492608ad6d2d0b24cb2e8c6497b';
const paths=['site-content.html','patches/content.html','change-notes/content.html','patches/update-1.0.6.8.4.json','change-notes/update-1.0.6.8.4.json'];
const read=p=>cp.execFileSync('git',['show',base+':'+p],{maxBuffer:64*1024*1024});
const labels={
 rmtshzdcjufey:'1.0.6.7',rmtvuqejea1a5:'1.0.6.7',rmtsi6ey71kcx:'1.0.6.7.3',
 rmtvtzepytkr4:'1.0.6.8',rmtvv1z9ifcoa:'1.0.6.8',rmtws093r7qa1:'1.0.6.8.1',
 rmu1btc6t6vqw:'1.0.6.8.2',rmu1bziw3qjbe:'1.0.6.8.2',rmuxy0enqsbow:'1.0.6.8.3',rmuy4jopaggb7:'1.0.6.8.3',
 rmv1303z7h8u6:'1.0.6.8.4',rmv12o4jgmo0k:'1.0.6.8.4'
};
function catalog(reader=read){
 audit(reader);
 const records=new Map(),optional=[];
 for(const path of paths)for(const row of parse(path,reader(path))){
  if(row.section==='Optional Patches'){optional.push({path,row});continue;}
  if(!['Patches','Change Notes'].includes(row.section))continue;
  assert.ok(labels[row.id]);
  const list=records.get(row.id)||[];list.push({path,row});records.set(row.id,list);
 }
 const releases=Object.entries(labels).reduce((out,[id,label])=>{
  const occurrences=records.get(id);assert.ok(occurrences?.length);
  (out[label]??=[]).push({id,occurrences});return out;
 },{});
 const candidates=Object.entries(releases).map(([version,records])=>{
  const dates=[...new Set(records.flatMap(r=>r.occurrences.map(o=>o.row.entryDate)))].sort();
  const flags=[];
  if(dates.length>1)flags.push('multiple-source-dates');
  if(version==='1.0.6.7'||version==='1.0.6.8')flags.push('cross-version-identical-content-review');
  if(version==='1.0.6.8.2')flags.push('old-patch-flag-divergence');
  return {version,dates,flags,records,announcement:'suppressed-historical',canPublish:false};
 });
 assert.equal(candidates.length,7);assert.equal(records.size,12);
 assert.equal(candidates.flatMap(c=>c.records).flatMap(r=>r.occurrences).length,28);
 assert.equal(optional.length,6);
 return {baseline:base,candidates,optionalEvidence:optional,canPublish:false};
}
if(require.main===module){const c=catalog();console.log(JSON.stringify(c.candidates.map(r=>({version:r.version,dates:r.dates,flags:r.flags,records:r.records.length,occurrences:r.records.flatMap(s=>s.occurrences).length,canPublish:r.canPublish})),null,2));}
module.exports={catalog};

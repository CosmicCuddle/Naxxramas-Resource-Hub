'use strict';
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const cp=require('node:child_process');
const {audit}=require('./audit-baseline.cjs');
const base='c898f0f9a057f492608ad6d2d0b24cb2e8c6497b';
const read=p=>cp.execFileSync('git',['show',base+':'+p],{maxBuffer:64*1024*1024});
const specs=[
 ['patches/update-1.0.6.8.4.json','4d540f9f241422a02e156bc148ac4c3f3dc2921f','rmv1303z7h8u6','Patches',19],
 ['change-notes/update-1.0.6.8.4.json','bc053b0d538311b01e5784efe93814cd63049780','rmv12o4jgmo0k','Change Notes',144]
];
function build(reader=read){
 audit(reader);
 const records=specs.map(([path,blob,legacyId,section,indexCount])=>{
  const bytes=reader(path);
  assert.equal(crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),blob);
  const row=JSON.parse(bytes.toString('utf8'));
  assert.equal(row.id,legacyId);assert.equal(row.section,section);
  assert.equal(row.entryDate,'2026-10-09');assert.equal(row.changeNoteIndex.length,indexCount);
  return {source:{path,blob,legacyId,section,indexCount,contentSha256:crypto.createHash('sha256').update(row.content,'utf8').digest('hex')},original:row};
 });
 const manifest={schemaVersion:1,releaseId:'historical-1.0.6.8.4',version:'1.0.6.8.4',releaseDate:'2026-10-09',status:'migration-review',announcement:'suppressed-historical',sources:records.map(r=>r.source),review:{semanticPreservation:'pending',legacyAnchors:'pending',canPublish:false}};
 return {manifest,records};
}
if(require.main===module)console.log(JSON.stringify(build().manifest,null,2));
module.exports={build};

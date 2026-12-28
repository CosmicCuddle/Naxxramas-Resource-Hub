'use strict';
// Standalone private developer contribution package. No extraction or authority.
const {createHash}=require('node:crypto'),assert=require('node:assert/strict');
const {readZip}=require('./private-package.cjs'),{zipStored}=require('./zip-writer.cjs'),{parseContribution}=require('./contributions.cjs');
const names=Object.freeze(['contribution.json','changes.json','PLAYER-PATCH-NOTES.md','TECHNICAL-SUMMARY.md','dependencies.json','testing-evidence.json','decision-references.json','manifest.json']);
const sha=b=>createHash('sha256').update(b).digest('hex');
const json=x=>Buffer.from(JSON.stringify(x,null,2)+'\n','utf8');
const utf8=b=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b);
function inventory(source){
 const {contribution:c}=parseContribution(source);
 const files=new Map([
  ['contribution.json',Buffer.from(source,'utf8')],
  ['changes.json',json(c.changes)],
  ['PLAYER-PATCH-NOTES.md',Buffer.from(c.noPlayerFacingChanges?'No player-facing changes.\n':c.changes.map(x=>'# '+x.title+'\n'+x.description).join('\n\n')+'\n','utf8')],
  ['TECHNICAL-SUMMARY.md',Buffer.from(c.technicalSummary+'\n','utf8')],
  ['dependencies.json',json(c.dependencies)],['testing-evidence.json',json(c.testing)],['decision-references.json',json(c.decisionReferences)]
 ]);
 files.set('manifest.json',json({schemaVersion:1,kind:'naxx-developer-contribution',files:[...files].map(([path,b])=>({path,size:b.length,sha256:sha(b)}))}));
 return files;
}
function inspectContributionPackage(bytes){
 // No media in this first standalone format; refuse rather than discard it.
 const files=readZip(bytes,names,()=>false,0);
 const source=utf8(files.get('contribution.json'));
 const expected=inventory(source);
 for(const [name,b] of expected)assert.ok(files.get(name).equals(b),'Contribution package companion or manifest mismatch');
 const parsed=parseContribution(source);
 return {...parsed,source,archiveSha256:sha(bytes),canPublish:false};
}
function exportContributionPackage(source){
 const bytes=zipStored(inventory(source),names),verified=inspectContributionPackage(bytes);
 assert.equal(verified.source,source,'Contribution source changed');
 return bytes;
}
module.exports={exportContributionPackage,inspectContributionPackage};

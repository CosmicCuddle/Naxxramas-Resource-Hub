'use strict';
// Private saved-revision export. No disk writes, publication, or approval.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {validatePrivatePackage,crc32,names}=require('./private-package.cjs');
const m=require('./draft-model.cjs');
const sha=b=>createHash('sha256').update(b).digest('hex');
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const limit=4*1024*1024,totalLimit=8*1024*1024;
const json=x=>Buffer.from(JSON.stringify(x,null,2)+'\n','utf8');
const keys=['schemaVersion','id','version','title','entryDate','status','updateType','classifications','changeIds','imports','publicationRevision','draftRevision','visibility','canPublish','historicalOrigin','packageOrigins','contributionReviews','contributionApprovals','contributionIntegrations'];
const changeKeys=['id','releaseId','title','description','primaryCategoryId','updateType','changeType'];
function validateExportDraft(d){
 m.validateDraft(d);
 assert.ok(Object.keys(d).every(k=>keys.includes(k)||k==='changes'||k==='clientFiles'||k==='media'||k==='contributions'),'Unexpected private draft field');
 assert.ok(uuid.test(d.id)&&d.publicationRevision===0,'Unsupported private release identity');
 assert.ok(d.changes.every(c=>uuid.test(c.id)&&Object.keys(c).length===changeKeys.length&&changeKeys.every(k=>Object.hasOwn(c,k))),'Unexpected change record');
 const seen=new Set(),sources=new Set();
 for(const i of d.imports){
  assert.ok(i&&Object.keys(i).length===5&&['id','source','sourceSha256','format','changeIds'].every(k=>Object.hasOwn(i,k)),'Unexpected import evidence');
  assert.ok(uuid.test(i.id)&&!seen.has(i.id)&&!sources.has(i.sourceSha256),'Duplicate import evidence');
  const p=m.previewImport(i.source,i.format);
  assert.equal(p.sourceSha256,i.sourceSha256,'Original import source integrity failed');
  assert.ok(Array.isArray(i.changeIds)&&i.changeIds.length===p.sections.length&&new Set(i.changeIds).size===i.changeIds.length&&i.changeIds.every(c=>d.changeIds.includes(c)),'Import evidence change mapping failed');
  seen.add(i.id);sources.add(i.sourceSha256);
 }
 return true;
}
function reviewReport(d){
 return {schemaVersion:1,draftId:d.id,draftRevision:d.draftRevision,...m.reviewDraft(d),packageScope:'saved-revision-only',unsupported:[d.clientFiles?'client-file-binaries':'client-files',d.contributions?'contribution-integration':'contributions',d.media?'public-media':'media'],canImport:false,canPublish:false};
}
function zipStored(files){
 assert.ok(files.size>=names.length&&files.size<=names.length+8&&names.every(n=>files.has(n)),'Incomplete package');
 let total=0,offset=0;const locals=[],centrals=[];
 for(const name of [...names,...[...files.keys()].filter(n=>!names.includes(n)).sort()]){
  const data=files.get(name),n=Buffer.from(name);
  assert.ok(Buffer.isBuffer(data)&&data.length<=limit,'Package entry exceeds size limit');
  total+=data.length;assert.ok(total<=totalLimit,'Package exceeds expanded size limit');
  const crc=crc32(data),l=Buffer.alloc(30),c=Buffer.alloc(46);
  l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt16LE(0x800,6);
  l.writeUInt16LE(33,12); // 1980-01-01, deterministic DOS timestamp
  l.writeUInt32LE(crc,14);l.writeUInt32LE(data.length,18);l.writeUInt32LE(data.length,22);l.writeUInt16LE(n.length,26);
  c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x800,8);c.writeUInt16LE(33,14);
  c.writeUInt32LE(crc,16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(offset,42);
  locals.push(l,n,data);centrals.push(c,n);offset+=l.length+n.length+data.length;
 }
 const directory=Buffer.concat(centrals),e=Buffer.alloc(22);
 e.writeUInt32LE(0x06054b50);e.writeUInt16LE(files.size,8);e.writeUInt16LE(files.size,10);e.writeUInt32LE(directory.length,12);e.writeUInt32LE(offset,16);
 assert.ok(offset+directory.length+22<=totalLimit,'Package exceeds ZIP size limit');
 return Buffer.concat([...locals,directory,e]);
}
function inspectSavedRevision(input){
 const p=validatePrivatePackage(input);
 assert.ok(Object.keys(p.release).every(k=>keys.includes(k)||k==='media'),'Unsupported release field');
 if(p.clientFiles.length)require('./client-files.cjs').validateClientFiles(p.clientFiles);
 if(p.contributions.length)require('./contributions.cjs').validateContributions(p.contributions);
 const {media,...release}=p.release;
 const d={...release,changes:p.changes,...(p.clientFiles.length?{clientFiles:p.clientFiles}:{}),...(p.contributions.length?{contributions:p.contributions}:{}),...(media?{media:media.map(item=>({...item,data:p.files.get('media/'+item.id+'.png').toString('base64')}))}:{})};
 validateExportDraft(d);
 assert.deepEqual(p.validation,reviewReport(d),'Validation report does not match draft');
 return {draft:d,archiveSha256:p.archiveSha256,canImport:false,canPublish:false};
}
function exportSavedRevision(d){
 validateExportDraft(d);
 const {changes,clientFiles,media,contributions,...release}=d;
 if(media)release.media=media.map(({data,...item})=>item);
 assert.ok(clientFiles===undefined||clientFiles.length>0,'Empty explicit client inventory not supported');
 const files=new Map([
  ['release.json',json(release)],['changes.json',json(changes)],['client-files.json',json(clientFiles||[])],['contributions.json',json(contributions||[])],
  ['validation-report.json',json(reviewReport(d))],
  ['CHANGELOG.md',Buffer.from('# Private draft — '+d.version+'\n\n'+changes.map(c=>'# '+c.title+'\n'+c.description).join('\n\n')+'\n','utf8')],
  ['README.md',Buffer.from('NAXX private saved-revision review package.\nNot approved for publication or automatic import.\nIncludes original import evidence and historical origin where present.\n'+(clientFiles?'Client file metadata is unverified. File binaries, contributions, media, earlier revisions and unfinished recovery copies are not included.':'Client files, contributions, media, earlier revisions and unfinished recovery copies are not included.')+' This is not a workspace backup.\nKeep private; do not commit, share or upload without owner review.\n','utf8')]
 ]);
 if(media){
  for(const item of [...media].sort((a,b)=>a.id.localeCompare(b.id)))files.set('media/'+item.id+'.png',require('./media.cjs').decode(item.data));
  files.set('README.md',Buffer.from('NAXX private saved-revision review package.\nNot approved for publication or automatic import.\nIncludes private PNG attachments, original import evidence and historical origin where present.\nClient binaries, contributions, earlier revisions and recovery copies excluded. Not a workspace backup.\nKeep private; do not commit, share or upload without owner review.\n','utf8'));
 }
 if(contributions){
  files.set('README.md',Buffer.from('NAXX private saved-revision review package.\nNot approved for publication or automatic import.\nIncludes pending developer contribution sources; evidence is unverified. Includes original import evidence and historical origin where present.\nClient binaries, earlier revisions and recovery copies excluded. Not a workspace backup.\nKeep private; do not commit, share or upload without owner review.\n','utf8'));
 }
 const manifest={schemaVersion:1,kind:'naxx-private-review',files:[...files].map(([path,b])=>({path,size:b.length,sha256:sha(b)}))};
 files.set('package-manifest.json',json(manifest));
 const zip=zipStored(files),verified=inspectSavedRevision(zip);
 assert.deepEqual(verified.draft,d,'Private package round-trip changed draft');
 return {zip,sha256:verified.archiveSha256,filename:'NAXX-private-'+d.version+'-r'+d.draftRevision+'.zip'};
}
module.exports={exportSavedRevision,inspectSavedRevision};

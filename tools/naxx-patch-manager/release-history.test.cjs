'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const m=require('./draft-model.cjs'),{prepareCandidate}=require('./publication-review.cjs'),{prepareArchiveReview,splitPayload,LIVE}=require('./archive-publication-review.cjs'),{loadArchive,openHistoricalDraft}=require('./historical-adapter.cjs'),{prepareQuietEdit}=require('./quiet-edit-review.cjs');
const {publicationBaseline,prepareNextRelease,fileDigests,listCurrentTargets,prepareCurrentEdit}=require('./release-history.cjs');
function draft(version,title){
 let d=m.createDraft({version,title,entryDate:'2026-12-28'});
 d=m.editRelease(d,0,{updateType:'server',classifications:['Gameplay']});
 return m.addChange(d,1,{title:title+' heading',description:title+' body',primaryCategoryId:'general',updateType:'server',changeType:'Fixed'});
}
const review=(d,base)=>({candidateSha256:prepareCandidate(d,base).candidateSha256,ownerReference:'Synthetic review',confirmed:true});
function record(d,result,approval,commit,operation='first-publication'){
 return {operation,draft:d,review:approval,assetApproval:{manifestSha256:result.manifestSha256,ownerReference:'Synthetic full asset review',confirmed:true},receipt:{status:'verified-live',baselineCommit:result.manifest.sourceCommit,deploymentCommit:commit,manifestSha256:result.manifestSha256,observedFiles:fileDigests(result),reference:'Synthetic live evidence only'}};
}
const parse=r=>splitPayload(r.files[1].text,'}),archive=',';const injectGlobalSearch=').value;
const html=r=>splitPayload(r.files[0].text,'const inputs=','; if(typeof __naxxPatchSearchData').value.html;
test('successive reviewed releases preserve prior bodies, exact search records and identities',()=>{
 const d=draft('1.0.7.0.0','Synthetic first'),base=publicationBaseline([]),a=review(d,base),first=prepareArchiveReview(d,a);
 const history=[record(d,first,a,'a'.repeat(40))],nextBase=publicationBaseline(history);
 assert.equal(nextBase.sourceCommit,'a'.repeat(40));assert.equal(nextBase.publishedVersions.length,8);
 const d2=draft('1.0.7.0.1','Synthetic second'),a2=review(d2,nextBase),second=prepareNextRelease(d2,a2,history);
 assert.equal(second.manifest.sourceCommit,nextBase.sourceCommit);assert.deepEqual(second.manifest.wrapperChanges,[]);
 assert.equal(second.files[0].baselineSha256,first.files[0].candidateSha256);
 assert.ok(html(second).includes('Synthetic first body'));assert.ok(html(second).includes('Synthetic second body'));
 const before=parse(first),after=parse(second),id=second.manifest.releaseId;
 for(const k of ['changes','records','releases'])assert.deepEqual(after[k].filter(r=>(k==='releases'?r.id:r.releaseId)!==id),before[k]);
 const secondRecord=record(d2,second,a2,'b'.repeat(40));
 assert.equal(publicationBaseline([...history,secondRecord]).publishedVersions.length,9);
 assert.throws(()=>prepareNextRelease(d2,a2,[...history,secondRecord]),/newer/);
 assert.throws(()=>prepareNextRelease(d2,a2,[]),/changed/);
});
test('later release retains a reviewed historical correction instead of resetting archive',()=>{
 const archive=loadArchive(),original=openHistoricalDraft(archive,'historical-1.0.6.8.4');
 const id=original.historicalOrigin.mappings.find(x=>x.publicTarget==='warlock-wrack').changeId;
 const edited=m.editChange(original,0,id,{description:'Synthetic preserved correction'});
 const quiet=prepareQuietEdit(edited),history=[record(edited,quiet,null,'c'.repeat(40),'historical-edit')];
 const d=draft('1.0.7.0.0','Synthetic after correction'),a=review(d,publicationBaseline(history)),next=prepareNextRelease(d,a,history);
 assert.ok(html(next).includes('Synthetic preserved correction'));
 assert.equal(parse(next).releases.length,8);
 assert.equal(next.canPublish,false);assert.equal(next.canAnnounce,false);
 assert.throws(()=>publicationBaseline([...history,history[0]]),/current-baseline/);
});
test('replay refuses stale receipt, missing exact asset approval and altered draft',()=>{
 const d=draft('1.0.7.0.0','Synthetic first'),a=review(d,publicationBaseline([])),first=prepareArchiveReview(d,a),e=record(d,first,a,'d'.repeat(40));
 for(const patch of [{status:'failed'},{baselineCommit:'f'.repeat(40)},{deploymentCommit:LIVE},{manifestSha256:'0'.repeat(64)}])assert.throws(()=>publicationBaseline([{...e,receipt:{...e.receipt,...patch}}]),/receipt/);
 const files=structuredClone(e.receipt.observedFiles);files[0].sha256='0'.repeat(64);
 assert.throws(()=>publicationBaseline([{...e,receipt:{...e.receipt,observedFiles:files}}]),/digests differ/);
 assert.throws(()=>publicationBaseline([{...e,assetApproval:{...e.assetApproval,confirmed:false}}]),/asset-level/);
 assert.throws(()=>publicationBaseline([{...e,draft:m.editRelease(d,d.draftRevision,{title:'Changed'})}]),/changed/);
});

test('current-baseline quiet edit preserves newer releases and supports later review replay',()=>{
 const d=draft('1.0.7.0.0','Synthetic first'),a=review(d,publicationBaseline([])),first=prepareArchiveReview(d,a);
 const history=[record(d,first,a,'a'.repeat(40))];
 const d2=draft('1.0.7.0.1','Synthetic second'),a2=review(d2,publicationBaseline(history)),second=prepareNextRelease(d2,a2,history);
 history.push(record(d2,second,a2,'b'.repeat(40)));
 const list=listCurrentTargets(first.manifest.releaseId,history),target=list.targets[0];
 const edit={sourceCommit:list.sourceCommit,releaseId:list.releaseId,editId:'12345678-1234-4234-8234-123456789abc',corrections:[{target:target.target,previousSha256:target.descriptionSha256,description:'Synthetic corrected first body'}],additions:[{id:'12345678-1234-4234-8234-123456789abd',title:'Synthetic forgotten heading',description:'Synthetic forgotten body',primaryCategoryId:'general',updateType:'server',changeType:'Added'}]};
 const result=prepareCurrentEdit(edit,history);
 assert.equal(result.manifest.announcement,'suppressed-edit');assert.equal(result.canAnnounce,false);
 assert.deepEqual(result.manifest.dates,list.dates);
 assert.ok(html(result).includes('Synthetic corrected first body'));assert.ok(html(result).includes('Synthetic second body'));
 assert.ok(!html(result).includes('Synthetic first body'));
 const before=parse(second),after=parse(result);
 assert.deepEqual(after.releases,before.releases);
 for(const k of ['changes','records'])assert.deepEqual(after[k].filter(r=>r.releaseId===second.manifest.releaseId),before[k].filter(r=>r.releaseId===second.manifest.releaseId));
 assert.ok(after.changes.find(r=>r.target===target.target).category==='general');
 assert.ok(after.records.find(r=>r.releaseId===list.releaseId).haystack.includes('synthetic first heading'));
 history.push(record(edit,result,null,'c'.repeat(40),'edit'));
 assert.equal(publicationBaseline(history).publishedVersions.length,9);
 assert.throws(()=>prepareCurrentEdit(edit,history),/Duplicate edit identity/);
 assert.throws(()=>prepareCurrentEdit({...edit,editId:'12345678-1234-4234-8234-123456789abf'},history),/baseline changed/);
 const next=draft('1.0.7.0.2','Synthetic third'),a3=review(next,publicationBaseline(history)),third=prepareNextRelease(next,a3,history);
 assert.ok(html(third).includes('Synthetic corrected first body'));assert.ok(html(third).includes('Synthetic forgotten body'));
});
test('current historical corrections and stale text guards preserve previous publications',()=>{
 const d=draft('1.0.7.0.0','Synthetic first'),a=review(d,publicationBaseline([])),first=prepareArchiveReview(d,a),history=[record(d,first,a,'a'.repeat(40))];
 const list=listCurrentTargets('historical-1.0.6.8.4',history),target=list.targets.find(x=>x.target==='warlock-wrack');
 const edit={sourceCommit:list.sourceCommit,releaseId:list.releaseId,editId:'12345678-1234-4234-8234-123456789abe',corrections:[{target:target.target,previousSha256:target.descriptionSha256,description:'Synthetic later historical correction'}],additions:[]};
 const result=prepareCurrentEdit(edit,history);assert.ok(html(result).includes('Synthetic later historical correction'));
 assert.ok(html(result).includes('Synthetic first body'));
 assert.throws(()=>prepareCurrentEdit({...edit,corrections:[{...edit.corrections[0],previousSha256:'0'.repeat(64)}]},history),/Original text changed/);
 const locked=list.targets.find(x=>!x.editable);assert.ok(locked);
 assert.throws(()=>prepareCurrentEdit({...edit,corrections:[{target:locked.target,previousSha256:locked.descriptionSha256,description:'Unsafe offset edit'}]},history),/repaired-offset/);
 history.push(record(edit,result,null,'b'.repeat(40),'edit'));
 const fresh=listCurrentTargets(list.releaseId,history),corrected=fresh.targets.find(x=>x.target===target.target);
 assert.equal(corrected.description,'Synthetic later historical correction');
});

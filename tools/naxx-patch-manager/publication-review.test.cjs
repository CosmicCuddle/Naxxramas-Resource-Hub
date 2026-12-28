'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),m=require('./draft-model.cjs'),{prepareCandidate,verifyReview}=require('./publication-review.cjs');
const base={sourceCommit:'a'.repeat(40),publishedVersions:['1.0.6.8.4','1.0.6.7']};
function fixture(){
 let d=m.createDraft({version:'1.0.7.0.0',title:'Synthetic release',entryDate:'2026-12-28'});
 d=m.editRelease(d,0,{updateType:'server',classifications:['Gameplay']});
 d=m.acceptTextImport(d,1,m.previewTextImport('# Synthetic heading\nPRIVATE ORIGINAL SOURCE MARKER'));
 d=m.editChange(d,2,d.changeIds[0],{description:'Reviewed text <script>fixture</script>',primaryCategoryId:'general',updateType:'server',changeType:'Fixed'});
 return d;
}
const approval=c=>({candidateSha256:c.candidateSha256,ownerReference:'Synthetic owner decision',confirmed:true});
test('publication review is deterministic, read-only, allowlisted and escaped',()=>{
 const d=fixture(),before=structuredClone(d),c=prepareCandidate(d,base);
 assert.deepEqual(prepareCandidate(d,base),c);assert.deepEqual(d,before);
 assert.deepEqual(Object.keys(c.publicContent),['schemaVersion','releaseId','version','title','entryDate','updateType','classifications','changes']);
 assert.deepEqual(Object.keys(c.publicContent.changes[0]),['id','title','description','primaryCategoryId','updateType','changeType']);
 assert.equal(c.publicContent.changes[0].id,'draft-change-'+d.changeIds[0]);
 assert.ok(!JSON.stringify(c).includes('PRIVATE ORIGINAL SOURCE MARKER'));
 assert.ok(c.html.includes('&lt;script&gt;fixture&lt;/script&gt;'));assert.ok(!c.html.includes('<script>'));
 assert.equal(c.canPublish,false);assert.equal(verifyReview(d,base,approval(c)).canAnnounce,false);
});
test('publication review binds exact draft revision, content, baseline and inventory',()=>{
 const d=fixture(),c=prepareCandidate(d,base),a=approval(c);
 assert.equal(verifyReview(d,base,a).reviewMatched,true);
 assert.throws(()=>verifyReview(m.editRelease(d,d.draftRevision,{title:'Changed'}),base,a),/changed/);
 assert.throws(()=>verifyReview({...d,draftRevision:d.draftRevision+1},base,a),/changed/);
 assert.throws(()=>verifyReview(d,{...base,sourceCommit:'b'.repeat(40)},a),/changed/);
 assert.throws(()=>verifyReview(d,{...base,publishedVersions:[...base.publishedVersions,'1.0.6.8.3']},a),/changed/);
 assert.throws(()=>verifyReview(d,base,{...a,confirmed:false}),/Explicit/);
 assert.throws(()=>verifyReview(d,base,{...a,ownerReference:''}),/Explicit/);
});
test('publication review refuses duplicate, older, incomplete and unreviewed data',()=>{
 const d=fixture();
 for(const v of [d.version,'1.0.8.0.0'])assert.throws(()=>prepareCandidate(d,{...base,publishedVersions:[v]}),/newer/);
 assert.throws(()=>prepareCandidate(d,{...base,publishedVersions:['1.0.6.7','1.0.6.7.0']}),/Duplicate/);
 assert.throws(()=>prepareCandidate(d,{...base,publishedVersions:[]}),/baseline/);
 assert.throws(()=>prepareCandidate(d,{...base,sourceCommit:'main'}),/baseline/);
 assert.throws(()=>prepareCandidate(m.editChange(d,d.draftRevision,d.changeIds[0],{description:''}),base),/unresolved/);
 assert.throws(()=>prepareCandidate(m.stageContribution(d,d.draftRevision,JSON.stringify(require('./contribution-fixture.cjs').contribution())),base),/unresolved/);
 assert.throws(()=>prepareCandidate({...d,publicationRevision:1},base),/separate/);
});

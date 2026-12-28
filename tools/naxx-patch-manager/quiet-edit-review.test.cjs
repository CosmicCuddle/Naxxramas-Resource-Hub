'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const m=require('./draft-model.cjs'),{loadArchive,openHistoricalDraft}=require('./historical-adapter.cjs'),{prepareQuietEdit,verifyQuietEdit}=require('./quiet-edit-review.cjs'),{splitPayload,acceptedArchive}=require('./archive-publication-review.cjs'),{matchChanges}=require('../website-revamp/change-search.cjs');
const archive=loadArchive(),fresh=()=>openHistoricalDraft(archive,'historical-1.0.6.8.4');
function corrected(){
 const d=fresh(),id=d.historicalOrigin.mappings.find(x=>x.publicTarget==='warlock-wrack').changeId;
 return m.editChange(d,0,id,{description:'Synthetic consolidated correction <script>literal</script>'});
}
test('quiet correction preserves archive identities and original panels, never announces',()=>{
 const d=corrected(),prior=structuredClone(d),result=prepareQuietEdit(d);
 assert.deepEqual(d,prior);
 assert.equal(result.manifest.announcement,'suppressed-historical');assert.equal(result.canAnnounce,false);assert.equal(result.canPublish,false);
 assert.deepEqual(result.manifest.changedTargets,['warlock-wrack']);
 assert.deepEqual(result.manifest.dates,d.historicalOrigin.dates);
 const p=splitPayload(result.files[0].text,'const inputs=','; if(typeof __naxxPatchSearchData').value.html;
 assert.ok(p.includes('Synthetic consolidated correction &lt;script&gt;literal&lt;/script&gt;'));
 assert.equal((p.match(/Original historical text/g)||[]).length,11);
 const index=splitPayload(result.files[1].text,'}),archive=',';const injectGlobalSearch=').value;
 assert.equal(index.releases.length,7);assert.ok(matchChanges(index,{query:'Synthetic consolidated correction'}).some(x=>x.target==='warlock-wrack'));
 for(const f of result.files)new vm.Script(f.text);
 const a={manifestSha256:result.manifestSha256,ownerReference:'Synthetic edit review',confirmed:true};
 assert.deepEqual(verifyQuietEdit(d,a),result);
 assert.throws(()=>verifyQuietEdit(m.editChange(d,d.draftRevision,d.historicalOrigin.mappings.find(x=>x.publicTarget==='warlock-wrack').changeId,{description:'Changed again'}),a),/changed/);
});
test('classified additions retain original version and are searchable without new release',()=>{
 const original=fresh(),d=m.addChange(original,0,{title:'Synthetic appended heading',description:'Synthetic appended body',primaryCategoryId:'general',updateType:'server',changeType:'Added'});
 const result=prepareQuietEdit(d),index=splitPayload(result.files[1].text,'}),archive=',';const injectGlobalSearch=').value;
 assert.equal(result.manifest.version,original.version);assert.equal(result.manifest.changedTargets.length,0);assert.equal(result.manifest.addedTargets.length,1);
 assert.equal(index.releases.length,7);assert.equal(index.records.length,13);
 assert.ok(matchChanges(index,{query:'Synthetic appended heading',category:'general',updateType:'server'}).some(x=>x.target===result.manifest.addedTargets[0]));
 assert.throws(()=>prepareQuietEdit(m.addChange(original,0,{title:'Incomplete',description:'Synthetic'})),/classification/);
});
test('quiet edits refuse no-op, changed metadata, reordering, headings and repaired offsets',()=>{
 const d=fresh(),o=d.historicalOrigin,release=archive.approved.releases.find(r=>r.releaseId===o.releaseId);
 assert.throws(()=>prepareQuietEdit(d),/No saved edit/);
 assert.throws(()=>prepareQuietEdit(m.editRelease(d,0,{title:'Changed title'})),/metadata/);
 assert.throws(()=>prepareQuietEdit(m.moveChange(d,0,d.changeIds[0],1)),/order/);
 assert.throws(()=>prepareQuietEdit(m.editChange(d,0,d.changeIds[0],{title:'Changed heading'})),/body corrections/);
 const mapping=o.mappings.find(m=>release.records.some(r=>r.reviewDestinations.some(x=>x.sectionId===m.publicTarget)));
 assert.ok(mapping,'Fixture needs repaired anchor');
 assert.throws(()=>prepareQuietEdit(m.editChange(d,0,mapping.changeId,{description:'Unsafe offset change'})),/offset review/);
});

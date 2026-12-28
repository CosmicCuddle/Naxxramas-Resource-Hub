'use strict';
// Read-only preparation of a two-asset review candidate from the accepted live trial.
// No writes, checkout, remote requests, deployment, approval or announcement.
const assert=require('node:assert/strict'),cp=require('node:child_process'),path=require('node:path'),{createHash}=require('node:crypto');
const {prepareCandidate,verifyReview}=require('./publication-review.cjs');
const {loadArchive}=require('./historical-adapter.cjs');
const {render}=require('../website-revamp/native-render.cjs');
const {indexDisplay}=require('../website-revamp/display-search.cjs');
const LIVE='98c34f38a51a7dea37bd082fc4a95e457870e4f4';
const paths=['patch-notes/preview.js','patch-notes/presentation.js'];
const sha=text=>createHash('sha256').update(text,'utf8').digest('hex');
const normalized=x=>JSON.parse(JSON.stringify(x));
const encode=x=>JSON.stringify(x).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
function splitPayload(text,start,end){
 assert.ok(typeof text==='string'&&text.split(start).length===2&&text.split(end).length===2,'Unexpected accepted asset payload boundary');
 const i=text.indexOf(start)+start.length,j=text.indexOf(end,i);
 assert.ok(j>i,'Invalid asset payload range');
 return {before:text.slice(0,i),value:JSON.parse(text.slice(i,j)),after:text.slice(j)};
}
function replacePayload(parts,value){return parts.before+encode(value)+parts.after;}
// The accepted browser wrapper refreshes on text blur as well as input,
// removing a clicked search result before navigation. Apply exactly one
// reviewed event-handler correction, preserving all other wrapper bytes.
function repairSearchHandlers(text){
 const before="panel.addEventListener('input',()=>refresh());panel.addEventListener('change',()=>refresh());",after="panel.addEventListener('input',event=>{if(event.target===get('patch-query'))refresh();});panel.addEventListener('change',event=>{if(event.target.tagName==='SELECT')refresh();});";
 assert.equal(text.split(before).length,2,'Unexpected accepted search handler');
 return text.replace(before,()=>after);
}
function anchors(html){
 const ids=[...html.matchAll(/ id="([^"]+)"/g)].map(m=>m[1]),set=new Set(ids);
 assert.equal(ids.length,set.size,'Duplicate archive target');
 for(const m of html.matchAll(/ href="#([^"]+)"/g))assert.ok(set.has(m[1]),'Missing archive link target');
 return set;
}
function readLiveAsset(file){
 assert.ok(paths.includes(file));
 return cp.execFileSync('git',['show',LIVE+':'+file],{cwd:path.resolve(__dirname,'../..'),encoding:'utf8',maxBuffer:32*1024*1024});
}
function acceptedArchive(){
 const archive=loadArchive(),original=archive.approved;
 const originals=paths.map(readLiveAsset);
 const preview=splitPayload(originals[0],'const inputs=','; if(typeof __naxxPatchSearchData');
 const presentation=splitPayload(originals[1],'}),archive=',';const injectGlobalSearch=');
 // Refuse a stale generator or divergent live trial. Do not silently reconstruct
 // or overwrite historical records if the pinned deployed assets disagree.
 assert.deepEqual(preview.value,{html:render(original)},'Accepted preview differs from audited archive');
 assert.deepEqual(presentation.value,normalized(indexDisplay(original)),'Accepted search differs from audited archive');
 return {archive,original,originals,preview,presentation};
}
function buildArchiveReview(d,approval,state){
 const {original,originals,preview,presentation,sourceCommit,searchRepaired}=state;
 const baseline={sourceCommit,publishedVersions:original.releases.map(r=>r.version)};
 assert.deepEqual(preview.value,{html:render(original)},'Baseline preview mismatch');
 const reviewed=verifyReview(d,baseline,approval),candidate=prepareCandidate(d,baseline);
 const p=candidate.publicContent,sections=p.changes.map(c=>({id:c.id,heading:c.title,text:c.description}));
 const release={releaseId:p.releaseId,version:p.version,dates:[p.entryDate],records:[{id:'draft-record-'+d.id,indexId:'draft-index-'+d.id,title:p.title,section:null,sections,index:sections.map(c=>({label:c.heading,displayTarget:c.id})),aliases:[],reviewDestinations:[],downloads:[]}]};
 const projection={canPublish:false,releases:[release,...structuredClone(original.releases)]};
 assert.deepEqual(projection.releases.slice(1),original.releases);
 const html=render(projection),oldIds=anchors(preview.value.html),newIds=anchors(html);
 for(const id of oldIds)assert.ok(newIds.has(id),'Historical anchor lost: '+id);
 const search=normalized(indexDisplay(projection));
 // Native record-level global search must also find headings of new changes.
 // Historical search rows are deliberately untouched.
 const record=search.records.find(r=>r.releaseId===p.releaseId);
 assert.ok(record&&record.target==='draft-record-'+d.id,'New release search record missing');
 record.haystack=[record.haystack,...p.changes.map(c=>c.title)].join(' ').toLowerCase();
 const newChanges=new Map(p.changes.map(c=>[c.id,c]));
 for(const row of search.changes.filter(r=>r.releaseId===p.releaseId)){
  const c=newChanges.get(row.target);assert.ok(c,'Unreviewed search target');
  row.category=c.primaryCategoryId;row.updateType=c.updateType;
 }
 for(const group of ['changes','records','releases']){
  const key=group==='releases'?'id':'releaseId';
  const previous=search[group].filter(r=>r[key]!==p.releaseId);
  if(!searchRepaired)assert.deepEqual(previous,presentation.value[group],'Historical search changed');
  else {
   // Previous reviewed classifications and heading-only global search terms
   // are not reconstructed by the historical index generator.
   const identity=r=>group==='changes'?[r.releaseId,r.target]:group==='records'?[r.releaseId,r.recordId,r.target]:[r.id,r.version];
   assert.deepEqual(previous.map(identity),presentation.value[group].map(identity),'Prior search identity changed');
   search[group]=[...search[group].filter(r=>r[key]===p.releaseId),...structuredClone(presentation.value[group])];
  }
 }
 for(const row of [...search.changes,...search.records])assert.ok(newIds.has(row.target),'Search target missing');
 const outputs=[searchRepaired?replacePayload(preview,{html}):repairSearchHandlers(replacePayload(preview,{html})),replacePayload(presentation,search)];
 const files=paths.map((file,i)=>({path:file,baselineSha256:sha(originals[i]),candidateSha256:sha(outputs[i]),text:outputs[i]}));
 const manifest={sourceCommit,reviewedCandidateSha256:reviewed.candidateSha256,releaseId:p.releaseId,version:p.version,historicalReleaseCount:original.releases.length,historicalAnchorCount:oldIds.size,wrapperChanges:searchRepaired?[]:['preview.js: separate text input from select change to preserve search result clicks'],files:files.map(({text,...entry})=>entry)};
 return {result:{manifest,manifestSha256:sha(JSON.stringify(manifest)),files,canPublish:false,canAnnounce:false},projection};
}
function prepareArchiveReview(d,approval){
 return buildArchiveReview(d,approval,{...acceptedArchive(),sourceCommit:LIVE,searchRepaired:false}).result;
}
module.exports={prepareArchiveReview,buildArchiveReview,acceptedArchive,splitPayload,replacePayload,repairSearchHandlers,anchors,LIVE};

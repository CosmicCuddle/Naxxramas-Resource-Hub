'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {ARCHIVE,API,RAW,SITE,prepareFromState,verifyUsing}=require('./canonical-transition-verifier.cjs');
const digest=b=>createHash('sha256').update(b).digest('hex');
const oldFiles=new Map([['patch-notes/preview.js','synthetic existing preview'],['patch-notes/presentation.js','synthetic existing search']]);
const state={journalHead:'a'.repeat(64),baseline:{sourceCommit:'b'.repeat(40),publishedVersions:['1.0.6.7']},projection:{releases:[{version:'1.0.6.7',records:[{downloads:[{name:'disabled',url:'https://example.invalid/hidden',enabled:false}]}]}]},publicHtml:'<p>Historical download (disabled): disabled</p>',assets:[...oldFiles].map(([path,body])=>({path,sha256:digest(body)}))};
const targetEngine={version:2,commit:'c'.repeat(40)},deploymentCommit='d'.repeat(40);
const prepared=prepareFromState(state,targetEngine);
const input={targetEngine,deploymentCommit,assetApproval:{manifestSha256:prepared.review.manifestSha256,ownerReference:'Synthetic exact review',confirmed:true}};
function transport({changed,parents,mutate,drift=false,existing=false,paginated=false}={}){
 let mainReads=0;
 return async url=>{
  let body,status=200,headers={};
  if(url===API+'/git/ref/heads/main'){
   mainReads++;body=JSON.stringify({ref:'refs/heads/main',object:{type:'commit',sha:drift&&mainReads>1?'e'.repeat(40):deploymentCommit}});
  }else if(url===API+'/commits/'+deploymentCommit){
   body=JSON.stringify({sha:deploymentCommit,parents:(parents||[state.baseline.sourceCommit]).map(sha=>({sha})),files:changed||[{filename:ARCHIVE,status:'added'}]});
   if(paginated)headers.link='<https://example.invalid>; rel="next"';
  }else if(url===RAW+state.baseline.sourceCommit+'/'+ARCHIVE){
   status=existing?200:404;body='';
  }else{
   const path=url.startsWith(SITE)?url.slice(SITE.length).split('?')[0]:url.startsWith(RAW)?url.slice(RAW.length+41):null;
   if(path===ARCHIVE)body=prepared.archive;
   else{assert.ok(oldFiles.has(path),'Unexpected test URL');body=oldFiles.get(path);}
   if(mutate)body=mutate(url,body);
  }
  return new Response(body,{status,headers});
 };
}
test('export contains only exact public HTML, never hidden projection fields',()=>{
 assert.deepEqual(JSON.parse(prepared.archive.toString('utf8')),{format:1,html:state.publicHtml});
 assert.ok(!prepared.archive.includes('example.invalid'));
 assert.equal(prepared.review.manifest.announcement,'suppressed-infrastructure');
});
test('independent synthetic commit and live bytes verify without append or publication authority',async()=>{
 const verified=await verifyUsing(state,input,transport());
 assert.equal(verified.evidence.deploymentCommit,deploymentCommit);
 assert.equal(verified.evidence.archiveSha256,prepared.review.manifest.archiveSha256);
 assert.equal(verified.canAppend,false);assert.equal(verified.canAnnounce,false);assert.equal(verified.canPublish,false);
});
test('unexpected source changes, existing data file, incorrect parents and pagination are refused',async()=>{
 for(const config of [{changed:[{filename:ARCHIVE,status:'modified'}]},{changed:[{filename:ARCHIVE,status:'added'},{filename:'index.html',status:'modified'}]},{parents:[]},{existing:true},{paginated:true}])await assert.rejects(verifyUsing(state,input,transport(config)));
});
test('legacy byte changes, archive changes, stale approval and concurrent main movement are refused',async()=>{
 for(const path of ['patch-notes/preview.js','patch-notes/presentation.js',ARCHIVE]){
  await assert.rejects(verifyUsing(state,input,transport({mutate:(url,body)=>url.startsWith(SITE)&&url.includes(path+'?')?'altered':body})));
 }
 await assert.rejects(verifyUsing(state,input,transport({drift:true})),/Public main changed/);
 await assert.rejects(verifyUsing(state,{...input,assetApproval:{...input.assetApproval,manifestSha256:'0'.repeat(64)}},transport()),/approval/);
});

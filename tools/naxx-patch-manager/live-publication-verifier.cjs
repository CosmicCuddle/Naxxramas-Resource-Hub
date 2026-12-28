'use strict';
// Read-only verification of a reviewed candidate against the actual public
// GitHub repository and website. No credentials, writes, deploys or sends.
const assert=require('node:assert/strict'),{createHash,randomUUID}=require('node:crypto');
const {prepareNextRelease,prepareCurrentEdit,verifyAssetApproval,publicationBaseline,fileDigests}=require('./release-history.cjs');
const {prepareQuietEdit}=require('./quiet-edit-review.cjs');
const API='https://api.github.com/repos/CosmicCuddle/Naxxramas-Resource-Hub';
const RAW='https://raw.githubusercontent.com/CosmicCuddle/Naxxramas-Resource-Hub/';
const SITE='https://cosmiccuddle.github.io/Naxxramas-Resource-Hub/';
const files=['patch-notes/preview.js','patch-notes/presentation.js'];
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[a-f0-9]+$/.test(s);
const note=s=>typeof s==='string'&&s.trim().length>0&&s.length<=1000;
const sha=b=>createHash('sha256').update(b).digest('hex');
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
async function readResponse(fetcher,url,{json=false,limit=8*1024*1024}={}){
 const response=await fetcher(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',headers:{'Cache-Control':'no-cache','Accept':json?'application/vnd.github+json':'*/*'},signal:AbortSignal.timeout(30000)});
 assert.ok(response.status===200&&!response.redirected&&response.body,'Expected successful direct public response');
 assert.ok(!response.url||response.url===url,'Unexpected response URL');
 assert.ok(!response.headers.get('link'),'Unexpected paginated response; manual review required');
 const length=response.headers.get('content-length');
 if(length!==null)assert.ok(/^\d+$/.test(length)&&Number(length)<=limit,'Public response too large');
 const chunks=[];let size=0;
 for await(const part of response.body){
  size+=part.length;assert.ok(size<=limit,'Public response too large');chunks.push(Buffer.from(part));
 }
 const bytes=Buffer.concat(chunks);
 return json?JSON.parse(bytes.toString('utf8')):bytes;
}
function candidateFor(input,history){
 assert.ok(exact(input,['operation','draft','review','assetApproval','deploymentCommit','reference']),'Invalid verification request');
 assert.ok(hex(input.deploymentCommit,40)&&note(input.reference),'Invalid deployment identity or reference');
 let result;
 if(input.operation==='first-publication')result=prepareNextRelease(input.draft,input.review,history);
 else if(input.operation==='edit'){
  assert.equal(input.review,null,'Quiet edit uses asset approval');result=prepareCurrentEdit(input.draft,history);
 }else{
  assert.equal(input.operation,'historical-edit','Unsupported publication operation');
  assert.equal(history.length,0,'Genesis historical edit only');assert.equal(input.review,null);
  result=prepareQuietEdit(input.draft);
 }
 verifyAssetApproval(result,input.assetApproval);
 assert.deepEqual(result.files.map(f=>f.path),files);
 assert.notEqual(input.deploymentCommit,result.manifest.sourceCommit,'Expected distinct successor commit');
 for(const f of result.files)assert.equal(sha(Buffer.from(f.text,'utf8')),f.candidateSha256);
 return result;
}
// Internal transport seam for offline tests. The production entry point below
// always uses Node's fetch against fixed public HTTPS origins.
async function verifyUsing(input,history,fetcher){
 const candidate=candidateFor(input,history),baseline=candidate.manifest.sourceCommit,commit=input.deploymentCommit;
 const main=async()=>{
  const ref=await readResponse(fetcher,API+'/git/ref/heads/main',{json:true});
  assert.ok(ref.ref==='refs/heads/main'&&ref.object?.type==='commit'&&ref.object.sha===commit,'Public main does not match approved deployment');
 };
 await main();
 const info=await readResponse(fetcher,API+'/commits/'+commit,{json:true,limit:16*1024*1024});
 assert.equal(info.sha,commit,'Deployment commit mismatch');
 assert.deepEqual(info.parents?.map(p=>p.sha),[baseline],'Deployment must be direct successor of reviewed baseline');
 assert.ok(Array.isArray(info.files)&&info.files.length===files.length&&info.files.every(f=>f.status==='modified'),'Deployment must modify only the reviewed assets');
 assert.deepEqual(info.files.map(f=>f.filename).sort(),[...files].sort(),'Unexpected changed file');
 const nonce=randomUUID(),observedFiles=[];
 for(const f of candidate.files){
  const baseBytes=await readResponse(fetcher,RAW+baseline+'/'+f.path);
  assert.equal(sha(baseBytes),f.baselineSha256,'Committed baseline asset mismatch');
  const committed=await readResponse(fetcher,RAW+commit+'/'+f.path);
  assert.equal(sha(committed),f.candidateSha256,'Committed candidate asset mismatch');
  const observed=await readResponse(fetcher,SITE+f.path+'?naxx-verify='+nonce);
  const liveHash=sha(observed);
  assert.equal(liveHash,f.candidateSha256,'Live website asset mismatch');
  observedFiles.push({path:f.path,sha256:liveHash});
 }
 await main();
 assert.deepEqual(observedFiles,fileDigests(candidate));
 const record={operation:input.operation,draft:structuredClone(input.draft),review:structuredClone(input.review),assetApproval:structuredClone(input.assetApproval),receipt:{status:'verified-live',baselineCommit:baseline,deploymentCommit:commit,manifestSha256:candidate.manifestSha256,observedFiles,reference:input.reference}};
 // Revalidate before returning a record for explicit private journal append.
 publicationBaseline([...history,record]);
 return {record,checkedOrigins:[API,RAW,SITE],canPublish:false,canAnnounce:false};
}
async function verifyLivePublication(input,history){
 return verifyUsing(structuredClone(input),structuredClone(history),globalThis.fetch);
}
module.exports={verifyLivePublication,verifyUsing,API,RAW,SITE};

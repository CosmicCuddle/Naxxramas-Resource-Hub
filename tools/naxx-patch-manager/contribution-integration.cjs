'use strict';
// Local review attestations only. No identity authentication, deployment or publishing.
const {parseContribution}=require('./contributions.cjs');
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const str=(s,max)=>typeof s==='string'&&s.trim().length>0&&s.length<=max&&!s.includes('\0');
const evidence=x=>Array.isArray(x)&&x.length>0&&x.length<=20&&x.every(v=>str(v,1000))&&new Set(x).size===x.length;
const transferCount=d=>(d.packageOrigins||[]).length;
function latestReview(d,id){
 const events=d.contributionReviews||[];
 for(let i=events.length-1;i>=0;i--)if(events[i].contributionId===id)return i;
 return -1;
}
function source(d,id,digest){
 const row=(d.contributions||[]).find(r=>r.contributionId===id);
 check(row&&row.sourceSha256===digest,'Contribution source mismatch');
 return parseContribution(row.source).contribution;
}
function eligible(c){
 check(c.testing.status==='reported-passed'&&c.testing.evidence.length>0,'Testing evidence required before authorization');
 check(c.dependencies.every(x=>x.status==='reported-complete'),'Unresolved contribution dependencies');
 check(c.changes.every(x=>![x.primaryCategoryId,x.updateType,x.changeType].includes('unknown')),'Incomplete contribution classifications');
}
function validateApprovals(d){
 const approvals=d.contributionApprovals||[],links=d.contributionIntegrations||[];
 check(!Object.hasOwn(d,'contributionApprovals')||(Array.isArray(approvals)&&approvals.length>0&&approvals.length<=100),'Invalid authorization history');
 check(!Object.hasOwn(d,'contributionIntegrations')||(Array.isArray(links)&&links.length>0&&links.length<=20),'Invalid integration history');
 check(!(approvals.length||links.length)||!d.historicalOrigin,'Historical contribution integration unsupported');
 const seen=new Set(),integrated=new Set(),mapped=new Set();
 for(const a of approvals){
  check(exact(a,['contributionId','sourceSha256','reviewIndex','transferCount','ownerReference','verificationNote','evidenceReferences']),'Invalid owner authorization record');
  const c=source(d,a.contributionId,a.sourceSha256);eligible(c);
  const event=(d.contributionReviews||[])[a.reviewIndex];
  check(Number.isSafeInteger(a.reviewIndex)&&a.reviewIndex>=0&&event?.contributionId===a.contributionId&&event.sourceSha256===a.sourceSha256&&event.outcome==='technical-reviewed','Missing technical review for authorization');
  check(Number.isSafeInteger(a.transferCount)&&a.transferCount>=0&&a.transferCount<=transferCount(d),'Invalid authorization transfer boundary');
  check(str(a.ownerReference,1000)&&str(a.verificationNote,4000)&&evidence(a.evidenceReferences),'Owner authorization reference and independent evidence required');
  const key=a.contributionId+':'+a.reviewIndex+':'+a.transferCount;
  check(!seen.has(key),'Duplicate owner authorization');seen.add(key);
 }
 for(const link of links){
  check(exact(link,['contributionId','sourceSha256','approvalIndex','changeIds']),'Invalid integration record');
  const a=approvals[link.approvalIndex],c=source(d,link.contributionId,link.sourceSha256);
  check(Number.isSafeInteger(link.approvalIndex)&&link.approvalIndex>=0&&a?.contributionId===link.contributionId&&a.sourceSha256===link.sourceSha256,'Missing integration authorization record');
  check(latestReview(d,link.contributionId)===a.reviewIndex,'Integrated contribution review changed');
  check(!integrated.has(link.contributionId),'Duplicate contribution integration');integrated.add(link.contributionId);
  check(Array.isArray(link.changeIds)&&link.changeIds.length===c.changes.length,'Invalid integration change mapping');
  for(const id of link.changeIds){check(d.changeIds.includes(id)&&!mapped.has(id),'Missing or duplicate integrated change ID');mapped.add(id);}
 }
 return true;
}
function recordAuthorization(d,input){
 check(!d.historicalOrigin,'Historical contribution integration unsupported');
 check(exact(input,['contributionId','sourceSha256','ownerReference','verificationNote','evidenceReferences','confirmed'])&&input.confirmed===true,'Explicit owner authorization required');
 check(!(d.contributionIntegrations||[]).some(x=>x.contributionId===input.contributionId),'Duplicate contribution integration');
 const c=source(d,input.contributionId,input.sourceSha256);eligible(c);
 const reviewIndex=latestReview(d,input.contributionId),event=(d.contributionReviews||[])[reviewIndex];
 check(event?.outcome==='technical-reviewed','Technical review required');
 const {confirmed,...record}=input;
 d.contributionApprovals=[...(d.contributionApprovals||[]),{...record,reviewIndex,transferCount:transferCount(d)}];
 validateApprovals(d);
}
function planIntegration(d,input){
 check(!d.historicalOrigin,'Historical contribution integration unsupported');
 check(exact(input,['contributionId','sourceSha256','approvalIndex','confirmed'])&&input.confirmed===true,'Explicit private integration confirmation required');
 const c=source(d,input.contributionId,input.sourceSha256);eligible(c);
 check(!(d.contributionIntegrations||[]).some(x=>x.contributionId===input.contributionId),'Duplicate contribution integration');
 const a=(d.contributionApprovals||[])[input.approvalIndex];
 check(Number.isSafeInteger(input.approvalIndex)&&input.approvalIndex>=0&&a?.contributionId===input.contributionId&&a.sourceSha256===input.sourceSha256&&a.reviewIndex===latestReview(d,input.contributionId)&&a.transferCount===transferCount(d),'Fresh local owner authorization required');
 return c.changes.map(({title,description,primaryCategoryId,updateType,changeType})=>({title,description,primaryCategoryId,updateType,changeType}));
}
module.exports={validateApprovals,recordAuthorization,planIntegration,latestReview};

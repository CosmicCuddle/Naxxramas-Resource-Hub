'use strict';
// Private metadata only. No file reads, download, installation or verification of remote content.
const {randomUUID}=require('node:crypto');
const fields=['filename','packageVersion','sizeBytes','sha256','compatibility','requirement','downloadUrl','instructions'];
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
function validateRecord(c){
 check(c&&typeof c==='object'&&!Array.isArray(c)&&Object.keys(c).length===fields.length+2&&fields.every(k=>Object.hasOwn(c,k))&&uuid.test(c.id)&&c.verification==='unverified','Invalid client record fields');
 check(typeof c.filename==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.mpq$/i.test(c.filename),'Invalid MPQ filename');
 check(typeof c.packageVersion==='string'&&c.packageVersion.trim().length>0&&c.packageVersion.length<=100&&!/[\x00-\x1f\x7f]/.test(c.packageVersion),'Invalid client package version');
 check(c.sizeBytes===null||(Number.isSafeInteger(c.sizeBytes)&&c.sizeBytes>0),'Invalid client file size');
 check(c.sha256===null||(typeof c.sha256==='string'&&/^[a-f0-9]{64}$/.test(c.sha256)),'Invalid client SHA256');
 check(typeof c.compatibility==='string'&&c.compatibility.length<=2000,'Invalid client compatibility');
 check(['required','optional','unknown'].includes(c.requirement),'Invalid client requirement');
 check(typeof c.instructions==='string'&&c.instructions.length<=10000,'Invalid client instructions');
 check(typeof c.downloadUrl==='string'&&c.downloadUrl.length<=2048,'Invalid download reference');
 if(c.downloadUrl){
  check(!/[\x00-\x20\x7f\\]/.test(c.downloadUrl),'Invalid download reference');
  let u;try{u=new URL(c.downloadUrl);}catch{throw Error('Invalid download reference');}
  check(u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.hostname.includes('.'),'Only credential-free HTTPS references without queries or fragments allowed');
 }
 return true;
}
function validateClientFiles(rows){
 check(Array.isArray(rows)&&rows.length<=100,'Invalid client file inventory');
 const ids=new Set(),names=new Set();
 for(const c of rows){validateRecord(c);const name=c.filename.toLowerCase();
  check(!ids.has(c.id)&&!names.has(name),'Duplicate client file ID or filename');ids.add(c.id);names.add(name);}
 return true;
}
function addClientFile(rows,input){
 check(input&&Object.keys(input).length===fields.length&&fields.every(k=>Object.hasOwn(input,k)),'Unsupported client file fields');
 const next=[...rows,{...structuredClone(input),id:randomUUID(),verification:'unverified'}];
 validateClientFiles(next);return next;
}
function editClientFile(rows,id,patch){
 check(patch&&Object.keys(patch).every(k=>fields.includes(k)),'Unsupported client file fields');
 check(rows.some(c=>c.id===id),'Client file not found');
 const next=rows.map(c=>c.id===id?{...c,...structuredClone(patch)}:c);
 validateClientFiles(next);return next;
}
module.exports={validateClientFiles,addClientFile,editClientFile};

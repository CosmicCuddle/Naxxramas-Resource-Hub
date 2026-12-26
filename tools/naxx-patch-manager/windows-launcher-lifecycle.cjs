'use strict';
// Invoked only by the hosted Windows test with its ACL-checked unique fixture.
const assert=require('node:assert/strict'),path=require('node:path'),{fork}=require('node:child_process');
const workspace=process.argv[2];
assert.ok(process.platform==='win32'&&/^NAXX-Patch-Manager-Test-[a-f0-9]{32}$/.test(path.basename(workspace||'')),'Synthetic fixture required');
async function withLauncher(fn){
 const child=fork(path.join(__dirname,'launch-review.cjs'),['--synthetic-review',workspace],{stdio:['ignore','ignore','ignore','ipc']});
 let timer,exited=false;
 const exit=new Promise(resolve=>child.once('exit',code=>{exited=true;resolve(code);}));
 try{
  const access=await new Promise((resolve,reject)=>{
   timer=setTimeout(()=>reject(Error('Synthetic launcher startup timed out')),45000);
   child.once('message',resolve);
   child.once('error',()=>reject(Error('Synthetic launcher failed')));
   child.once('exit',()=>reject(Error('Synthetic launcher exited before startup')));
  });
  clearTimeout(timer);
  assert.match(access.origin,/^http:\/\/127\.0\.0\.1:\d+$/);
  assert.ok(typeof access.code==='string'&&access.code.length>=32,'Synthetic login code missing');
  let cookie='';
  async function call(url,body){
   const res=await fetch(access.origin+url,{signal:AbortSignal.timeout(10000),method:body===undefined?'GET':'POST',headers:{...(cookie?{Cookie:cookie}:{}),...(body===undefined?{}:{Origin:access.origin,'Content-Type':'application/json','X-NAXX-Local':'1'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
   return {res,data:await res.json()};
  }
  assert.equal((await call('/api/dashboard')).res.status,401);
  const {res}=await call('/api/login',{code:access.code});
  assert.equal(res.status,200);cookie=res.headers.get('set-cookie').split(';')[0];
  await fn(call);
  child.send('stop');
  const code=await Promise.race([exit,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Synthetic launcher did not stop')),10000);})]);
  clearTimeout(timer);assert.equal(code,0);
 }finally{clearTimeout(timer);if(!exited){child.kill();await exit;}}
}
async function main(){
 let id;
 await withLauncher(async call=>{
  const {res,data}=await call('/api/create',{version:'1.0.7.0.0',title:'Synthetic launcher fixture',entryDate:'2026-12-26'});
  assert.equal(res.status,201);id=data.id;
  assert.equal((await call('/api/draft/'+id+'/add',{revision:0,patch:{title:'Synthetic saved change',description:'Restart fixture'}})).res.status,200);
  assert.equal((await call('/api/publish',{})).res.status,404);
 });
 await withLauncher(async call=>{
  const {res,data}=await call('/api/draft/'+id);
  assert.equal(res.status,200);assert.equal(data.draftRevision,1);
  assert.equal(data.changes[0].description,'Restart fixture');assert.equal(data.review.canPublish,false);
 });
 console.log('Synthetic Windows launcher startup, login, persistent save, shutdown and restart passed.');
}
main().catch(()=>{console.error('Synthetic launcher lifecycle failed; no credentials or draft content logged.');process.exitCode=1;});

'use strict';
// Rebuild ONLY the public candidate and stage exact Git objects. No private
// repository input, no main update, no release or announcement.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process'),{createHash,randomUUID}=require('node:crypto');
const source='b07a9e2405d2a8af7041db07164b9a3c1eb01ea4',engine='b7343b63476e882612a4e092c4208e90ebc94748';
const trial='refs/heads/trial/website-modular-2027-01-02',rollback='refs/heads/rollback/website-modular-trial-2027-01-02';
const sha=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const api='https://api.github.com/repos/CosmicCuddle/Naxxramas-Resource-Hub',site='https://cosmiccuddle.github.io/Naxxramas-Resource-Hub/';
const deps=['patches/content.html','patches/update-1.0.6.8.4.json','assets/naxx-easy-save-public-mode.js','assets/naxx-easy-save-session.js','assets/naxx-easy-save-public-bootstrap.js','assets/naxx-easy-save-public-entry.js','assets/naxx-easy-save-headings.js','assets/naxx-resource-navigation.js','assets/naxx-handbook-progression-fix.js'];
async function get(url,limit){
 const r=await fetch(url,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(30000)});
 assert.ok(r.status===200&&!r.redirected&&(!r.url||r.url===url)&&r.body,'Public baseline unavailable');
 let n=0;const parts=[];for await(const b of r.body){n+=b.length;assert.ok(n<=limit,'Public response too large');parts.push(Buffer.from(b));}return Buffer.concat(parts);
}
async function main(){let stage='environment',temp;try{
 assert.equal(process.env.GITHUB_REPOSITORY,'CosmicCuddle/Naxxramas-Resource-Hub');
 assert.equal(process.env.GITHUB_REF,'refs/heads/dev/website-modular-asset-transfer');assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
 const root=fs.realpathSync(process.env.GITHUB_WORKSPACE),runner=fs.realpathSync(process.env.RUNNER_TEMP),engineRoot=path.join(runner,'naxx-transfer-engine');
 const inventoryBytes=fs.readFileSync(path.join(root,'tools/website-revamp/modular-transfer-inventory.json')),inventory=JSON.parse(inventoryBytes.toString('utf8'));
 const marker=JSON.parse(fs.readFileSync(path.join(root,'tools/website-revamp/execute-approved-modular-transfer.json'),'utf8'));
 assert.deepEqual(marker,{source,engine,inventorySha256:sha(inventoryBytes),approval:'one-owner-approved-public-asset-transfer-only'});
 assert.equal(inventory.sourceCommit,source);assert.equal(inventory.files.length,88);
 const env={...process.env};for(const k of Object.keys(env))if(/^GIT_/i.test(k)||/^NODE_(OPTIONS|PATH)$/i.test(k)||/TOKEN|SECRET/i.test(k))delete env[k];env.GIT_NO_REPLACE_OBJECTS='1';
 function git(args,input,cwd=root,extra={}){
  return execFileSync('git',args,{cwd,env:{...env,...extra},input,timeout:60000,maxBuffer:64*1024*1024,stdio:['pipe','pipe','pipe']});
 }
 const str=(args,input,cwd,extra)=>git(args,input,cwd,extra).toString('utf8').trim();
 assert.equal(str(['rev-parse','HEAD'],undefined,engineRoot),engine);
 assert.equal(str(['status','--porcelain','--untracked-files=all','--ignored=matching'],undefined,engineRoot),'');
 const {buildFixture,PIN}=require(path.join(engineRoot,'tools/website-revamp/performance-fixture.cjs'));assert.equal(PIN,source);
 stage='exact public candidate regeneration';
 const {candidate}=buildFixture();assert.equal(candidate.canPublish,false);assert.equal(candidate.canAnnounce,false);
 const expected=new Map(inventory.files.map(f=>[f.path,f]));assert.equal(expected.size,88);assert.equal(candidate.files.length,88);
 let total=0;
 for(const f of candidate.files){
  const e=expected.get(f.path);assert.ok(e,'Unexpected candidate path');
  assert.ok(/^patch-notes\/(?:index\.html|preview\.js|preview\.css|presentation\.js|data\/(?:media\/[a-f0-9]{64}\.(?:jpg|png|avif|webp)|releases\/[A-Za-z0-9_.-]+\.json|shell\/[a-f0-9]{64}\.html))$/.test(f.path)&&!f.path.includes('..'),'Unsafe candidate path');
  const bytes=Buffer.isBuffer(f.bytes)?f.bytes:Buffer.from(f.text,'utf8');
  assert.equal(bytes.length,e.bytes);assert.equal(sha(bytes),e.sha256);assert.equal(blob(bytes),e.gitBlob);
  assert.equal(f.candidateSha256,e.sha256);assert.equal(f.baselineSha256,e.beforeSha256);total+=bytes.length;
  expected.delete(f.path);
 }
 assert.equal(expected.size,0);assert.equal(total,25030220);
 console.log('PASS: all 88 regenerated public assets match approved SHA256, size and Git blob identities');
 stage='fresh live baseline';
 const checkMain=async()=>{const r=JSON.parse((await get(api+'/git/ref/heads/main',1024*1024)).toString('utf8'));assert.equal(r.ref,'refs/heads/main');assert.equal(r.object.sha,source);};
 await checkMain();
 const read=p=>git(['show',source+':'+p]);
 const nonce=randomUUID(),baseline=inventory.files.filter(f=>f.beforeSha256!==null).map(f=>({path:f.path,sha256:f.beforeSha256}));
 assert.equal(baseline.length,4);for(const p of deps)baseline.push({path:p,sha256:sha(read(p))});
 for(const f of baseline){assert.equal(sha(read(f.path)),f.sha256);assert.equal(sha(await get(site+f.path+'?naxx-review='+nonce,64*1024*1024)),f.sha256,'Live baseline differs');}
 await checkMain();console.log('PASS: 13 original committed and live file hashes match');
 stage='isolated Git tree';
 temp=fs.mkdtempSync(path.join(runner,'naxx-modular-transfer-'));
 const indexEnv={GIT_INDEX_FILE:path.join(temp,'index')};git(['read-tree',source],undefined,root,indexEnv);
 for(const f of candidate.files){
  const e=inventory.files.find(x=>x.path===f.path),bytes=Buffer.isBuffer(f.bytes)?f.bytes:Buffer.from(f.text,'utf8');
  const id=str(['hash-object','-w','--stdin'],bytes);assert.equal(id,e.gitBlob);
  git(['update-index','--add','--cacheinfo','100644,'+id+','+f.path],undefined,root,indexEnv);
 }
 const tree=str(['write-tree'],undefined,root,indexEnv);
 const commit=str(['-c','user.name=NAXX website maintenance','-c','user.email=naxx-website@users.noreply.github.com','-c','commit.gpgsign=false','commit-tree',tree,'-p',source],Buffer.from('Prepare verified modular website trial\n'));
 assert.equal(str(['rev-parse',commit+'^']),source);
 const diff=str(['diff','--name-status','--no-renames',source,commit]).split('\n').filter(Boolean).sort();
 const wanted=inventory.files.map(f=>(f.beforeSha256===null?'A':'M')+'\t'+f.path).sort();
 assert.deepEqual(diff,wanted);
 for(const f of inventory.files){assert.equal(str(['rev-parse',commit+':'+f.path]),f.gitBlob);assert.equal(sha(git(['show',commit+':'+f.path])),f.sha256);}
 assert.equal(str(['status','--porcelain','--untracked-files=all']),'');
 await checkMain();
 const out=path.join(runner,'naxx-modular-transfer-commit');fs.writeFileSync(out,commit+'\n',{flag:'wx'});
 console.log('PASS: direct-child trial commit verified; exactly 84 additions and 4 replacements; no main update');
 }catch{console.error('Modular asset transfer refused at stage: '+stage);process.exitCode=1;}finally{if(temp)fs.rmSync(temp,{recursive:true,force:true});}}
main();

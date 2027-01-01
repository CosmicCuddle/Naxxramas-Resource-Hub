'use strict';
// Exact v3 generator pin. This is a proposed development engine, not
// permission to use it for the production journal or public deployment.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const MODULAR=Object.freeze({version:3,commit:'b7343b63476e882612a4e092c4208e90ebc94748'});
function cleanEnv(){
 const env={...process.env};
 for(const k of Object.keys(env))if(/^GIT_/i.test(k)||/^NODE_(OPTIONS|PATH)$/i.test(k))delete env[k];
 env.GIT_NO_REPLACE_OBJECTS='1';
 return env;
}
function verifyModularCheckout(root){
 const cwd=fs.realpathSync(root);
 try{
  const git=(...args)=>execFileSync('git',['-C',cwd,...args],{env:cleanEnv(),encoding:'utf8',timeout:30000,maxBuffer:32*1024*1024,stdio:['ignore','pipe','pipe']});
  assert.equal(fs.realpathSync(git('rev-parse','--show-toplevel').trim()),cwd);
  assert.equal(git('rev-parse','HEAD').trim(),MODULAR.commit);
  assert.equal(git('rev-parse','--abbrev-ref','HEAD').trim(),'HEAD');
  assert.equal(git('status','--porcelain=v1','--untracked-files=all','--ignored=matching'),'');
  for(const entry of git('ls-files','-v','-z').split('\0').filter(Boolean))assert.equal(entry[0],'H');
 }catch{throw Error('Modular replay requires the exact clean detached v3 engine checkout');}
 return cwd;
}
module.exports={MODULAR,verifyModularCheckout,cleanEnv};

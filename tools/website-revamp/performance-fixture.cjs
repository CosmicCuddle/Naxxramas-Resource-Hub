'use strict';
// Accepted-source integration fixture. All inputs are the exact reviewed public
// Git blobs. Never fetch a private journal, write an asset or print source data.
const {execFileSync}=require('node:child_process'),{createHash}=require('node:crypto'),path=require('node:path');
const {buildPublicPerformanceCandidate}=require('./public-performance-candidate.cjs');
const PIN='b07a9e2405d2a8af7041db07164b9a3c1eb01ea4',root=path.resolve(__dirname,'../..');
const sha=b=>createHash('sha256').update(b).digest('hex');
function readPinned(p){return execFileSync('git',['show',PIN+':'+p],{cwd:root,maxBuffer:64*1024*1024});}
function buildFixture(){
 const nativeSource=readPinned('patches/content.html').toString('utf8'),loader=readPinned('patch-notes/index.html').toString('utf8'),stylesheet=readPinned('patch-notes/preview.css').toString('utf8');
 const paths=['patch-notes/preview.js','patch-notes/presentation.js'],publicAssets=paths.map(p=>readPinned(p).toString('utf8'));
 const archiveState={publicAssets,assets:paths.map((path,i)=>({path,sha256:sha(publicAssets[i])}))};
 const candidate=buildPublicPerformanceCandidate({nativeSource,nativeSourceSha256:sha(nativeSource),loader,loaderSha256:sha(loader),stylesheet,stylesheetSha256:sha(stylesheet),archiveState});
 return {candidate,nativeSource,loader,stylesheet,archiveState};
}
module.exports={PIN,root,readPinned,buildFixture,sha};

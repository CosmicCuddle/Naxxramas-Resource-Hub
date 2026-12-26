'use strict';
// Review only. Use the Windows PowerShell wrapper for ACL verification.
const fs=require('node:fs'),path=require('node:path');
const {openWorkspace}=require('./workspace.cjs');
const h=require('./historical-adapter.cjs'),{startLocalManager}=require('./local-server.cjs');
async function main(){
 const [mode,workspace]=process.argv.slice(2);
 if(process.platform!=='win32'||!['--check-only','--review','--synthetic-review'].includes(mode)||!workspace||process.argv.length!==4)throw Error('Use the Windows review launcher.');
 const name=path.basename(workspace);
 const synthetic=/^NAXX-Patch-Manager-Test-[a-f0-9]{32}$/.test(name);
 if(mode==='--synthetic-review'&&(!synthetic||!process.send))throw Error('Synthetic IPC review requires isolated fixture.');
 if(mode==='--review'&&name!=='NAXX-Patch-Manager-Review')throw Error('Review workspace required.');
 if(mode==='--check-only'&&name!=='NAXX-Patch-Manager-Review'&&!synthetic)throw Error('Review workspace required.');
 const local=fs.realpathSync(process.env.LOCALAPPDATA);
 if(path.dirname(fs.realpathSync(workspace))!==local)throw Error('Workspace must be directly under Local AppData.');
 if(Number(process.versions.node.split('.')[0])<22)throw Error('Node.js 22 or later is required.');
 process.chdir(path.resolve(__dirname,'../..'));
 const archive=h.loadArchive(),store=openWorkspace(workspace,{reservedVersions:h.listHistorical(archive).map(v=>v.version)});
 if(mode==='--check-only'){console.log('Review launcher preflight passed; no server or secret created.');return;}
 const recovery=store.recoveryStatus();
 if(recovery.writeLocked)throw Error('Interrupted or active writer detected. No lock was removed.');
 const app=await startLocalManager({store,archive});
 if(mode==='--synthetic-review'){
  // Test-only parent receives credentials via local IPC, never stdout/log/artifact.
  let stopping=false;
  async function shutdown(){
   if(stopping)return;stopping=true;
   await app.close();if(process.connected)process.disconnect();
  }
  process.on('message',m=>{if(m==='stop')void shutdown();});
  process.once('disconnect',()=>{void shutdown();});
  process.send({origin:app.origin,code:app.accessCode});
  return;
 }
 console.log('NAXX Patch Manager — synthetic review only. Do not enter actual unpublished notes.');
 console.log('Open locally: '+app.origin);
 console.log('One-time access code: '+app.accessCode);
 console.log('Keep this window open. Ctrl+C stops the local manager.');
 let closing=false;
 async function stop(){if(closing)return;closing=true;await app.close();}
 process.once('SIGINT',()=>{void stop();});process.once('SIGTERM',()=>{void stop();});
}
main().catch(()=>{console.error('Review launcher refused to start. Check Git history, Node.js and private workspace permissions. No publication attempted.');process.exitCode=1;});

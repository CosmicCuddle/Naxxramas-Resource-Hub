'use strict';
// Review only. Use the Windows PowerShell wrapper for ACL verification.
const fs=require('node:fs'),path=require('node:path');
const {openWorkspace}=require('./workspace.cjs');
const h=require('./historical-adapter.cjs'),{startLocalManager}=require('./local-server.cjs');
async function main(){
 const [mode,workspace]=process.argv.slice(2);
 if(process.platform!=='win32'||!['--check-only','--review'].includes(mode)||!workspace||process.argv.length!==4)throw Error('Use the Windows review launcher.');
 const name=path.basename(workspace);
 if(name!=='NAXX-Patch-Manager-Review'&&!(mode==='--check-only'&&/^NAXX-Patch-Manager-Test-[a-f0-9]{32}$/.test(name)))throw Error('Review workspace required.');
 const local=fs.realpathSync(process.env.LOCALAPPDATA);
 if(path.dirname(fs.realpathSync(workspace))!==local)throw Error('Workspace must be directly under Local AppData.');
 if(Number(process.versions.node.split('.')[0])<22)throw Error('Node.js 22 or later is required.');
 process.chdir(path.resolve(__dirname,'../..'));
 const archive=h.loadArchive(),store=openWorkspace(workspace,{reservedVersions:h.listHistorical(archive).map(v=>v.version)});
 if(mode==='--check-only'){console.log('Review launcher preflight passed; no server or secret created.');return;}
 const recovery=store.recoveryStatus();
 if(recovery.writeLocked)throw Error('Interrupted or active writer detected. No lock was removed.');
 const app=await startLocalManager({store,archive});
 console.log('NAXX Patch Manager — synthetic review only. Do not enter actual unpublished notes.');
 console.log('Open locally: '+app.origin);
 console.log('One-time access code: '+app.accessCode);
 console.log('Keep this window open. Ctrl+C stops the local manager.');
 let closing=false;
 async function stop(){if(closing)return;closing=true;await app.close();}
 process.once('SIGINT',()=>{void stop();});process.once('SIGTERM',()=>{void stop();});
}
main().catch(()=>{console.error('Review launcher refused to start. Check Git history, Node.js and private workspace permissions. No publication attempted.');process.exitCode=1;});

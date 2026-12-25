'use strict';
// Read-only loopback review; no deployment or remote requests by this server.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {assemble}=require('./assemble-preview.cjs');
const prefix='/Naxxramas-Resource-Hub/';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.b64':'text/plain; charset=utf-8','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
const policy="default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'self'; frame-ancestors 'none'";
async function start(port=18765){
 const candidate=assemble();
 const server=http.createServer((req,res)=>{
  const reply=(code,message)=>{res.writeHead(code,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});res.end(message);};
  if(req.headers.host!=='127.0.0.1:'+server.address().port)return reply(403,'Loopback host required');
  if(!['GET','HEAD'].includes(req.method))return reply(405,'Read-only preview');
  try{
   const u=new URL(req.url,'http://127.0.0.1');
   if(u.pathname==='/'){res.writeHead(302,{Location:prefix});return res.end();}
   if(!u.pathname.startsWith(prefix))return reply(404,'Preview path not found');
   const relative=decodeURIComponent(u.pathname.slice(prefix.length));
   if(relative.includes('\\')||relative.split('/').some(x=>x==='.'||x==='..'))return reply(403,'Unsafe path');
   let file=path.resolve(candidate.out,relative);
   if(file!==candidate.out&&!file.startsWith(candidate.out+path.sep))return reply(403,'Unsafe path');
   if(fs.statSync(file).isDirectory()){
    if(!u.pathname.endsWith('/')){res.writeHead(302,{Location:u.pathname+'/'+u.search});return res.end();}
    file=path.join(file,'index.html');
   }
   if(relative==='patch-notes/index.html'){res.writeHead(302,{Location:prefix+'patch-notes/'+u.search});return res.end();}
   file=fs.realpathSync(file);
   if(!file.startsWith(candidate.out+path.sep)||!fs.statSync(file).isFile())return reply(403,'Unsafe file');
   res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Content-Length':fs.statSync(file).size,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':policy});
   if(req.method==='HEAD')return res.end();
   fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res);
  }catch{return reply(404,'Preview file not found');}
 });
 try{await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});}
 catch(e){fs.rmSync(candidate.parent,{recursive:true,force:true});throw e;}
 let closed=false;
 return {url:'http://127.0.0.1:'+server.address().port+prefix,manifest:candidate.manifest,close:async()=>{if(closed)return;closed=true;await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});fs.rmSync(candidate.parent,{recursive:true,force:true});}};
}
if(require.main===module){
 start().then(review=>{
  console.log('Naxxramas LOCAL REVIEW ONLY: '+review.url+'patch-notes/');
  console.log('Read-only server. External assets and application submission blocked. Easy Save public editing unsupported on localhost. Ctrl+C stops the preview.');
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>review.close().then(()=>process.exit(0)));
 }).catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports={start};

'use strict';
// Local-only authenticated prototype. No publishing, arbitrary filesystem or Git routes.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const m=require('./draft-model.cjs'),h=require('./historical-adapter.cjs');
const taxonomy=require('../website-revamp/historical-search-taxonomy.json');
const changeTypes=['Added','Buffed','Nerfed','Adjusted','Fixed','Restored','Disabled','Removed','Reverted','Optimised','Documentation','unknown'];
const token=()=>crypto.randomBytes(32).toString('base64url');
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
const cookieName='naxx_local_session';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function view(d){
 return {id:d.id,version:d.version,title:d.title,entryDate:d.entryDate,updateType:d.updateType,classifications:d.classifications,draftRevision:d.draftRevision,changes:d.changes,
  contributionReviews:d.contributionReviews||[],contributionApprovals:d.contributionApprovals||[],contributionIntegrations:d.contributionIntegrations||[],contributionTransferCount:(d.packageOrigins||[]).length,contributions:(d.contributions||[]).map(row=>({status:row.status,sourceSha256:row.sourceSha256,contribution:require('./contributions.cjs').parseContribution(row.source).contribution})),clientFiles:d.clientFiles||[],media:(d.media||[]).map(({data,...item})=>item),historical:d.historicalOrigin?{releaseId:d.historicalOrigin.releaseId,dates:d.historicalOrigin.dates}:null,review:m.reviewDraft(d)};
}
const staticFiles=new Map([['/',['dashboard.html','text/html; charset=utf-8']],['/dashboard.js',['dashboard.js','text/javascript; charset=utf-8']],['/dashboard.css',['dashboard.css','text/css; charset=utf-8']],['/approved-preview.css',['../website-revamp/native-preview.css','text/css; charset=utf-8']]]);
function strictObject(body,keys){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!keys.includes(k)))throw Error('Unsupported request fields');
}
async function readBody(req){
 if(req.headers['content-type']!=='application/json')throw Error('JSON required');
 let size=0;const chunks=[];
 for await(const chunk of req){size+=chunk.length;if(size>3*1024*1024)throw Error('Request too large');chunks.push(chunk);}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
async function startLocalManager({store,archive,port=0,sessionMs=30*60*1000}){
 if(!store||!archive)throw Error('Explicit workspace and archive required');
 const catalogue=h.listHistorical(archive);
 let code=token(),session=null,attempts=0,origin,host;
 function respond(res,status,body,headers={}){
  const data=JSON.stringify(body);
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',...headers});res.end(data);
 }
 const server=http.createServer({requestTimeout:15000,headersTimeout:10000,maxHeaderSize:8192},async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==host)return respond(res,403,{error:'Local access only'});
  // No query-string secrets, alternate origins, CORS or arbitrary file paths.
  if(!req.url||req.url.includes('?')||req.url.includes('#'))return respond(res,400,{error:'Unsupported URL'});
  if(req.headers.origin&&req.headers.origin!==origin)return respond(res,403,{error:'Origin refused'});
  if(req.headers['sec-fetch-site']==='cross-site')return respond(res,403,{error:'Cross-site request refused'});
  // Serve only trusted, source-controlled search functions; no private data in this static script.
  if(req.method==='GET'&&req.url==='/approved-preview-search.js'){
   const {mount}=require('../website-revamp/search-controls.cjs');
   const {matchChanges}=require('../website-revamp/change-search.cjs');
   res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'});
   return res.end("'use strict';window.naxxPrivatePreviewSearch={mount:"+mount.toString()+",match:"+matchChanges.toString()+"};");
  }
  if(req.method==='GET'&&staticFiles.has(req.url)){
   const [file,type]=staticFiles.get(req.url);
   res.writeHead(200,{'Content-Type':type});return res.end(fs.readFileSync(path.join(__dirname,file)));
  }
  if(req.method==='POST'&&req.headers.origin!==origin)return respond(res,403,{error:'Origin required'});
  if(req.url==='/api/login'&&req.method==='POST'){
   if(!code||attempts>=8)return respond(res,403,{error:'Restart local manager for a new access code'});
   attempts++;
   try{
    const body=await readBody(req);strictObject(body,['code']);
    if(!code)return respond(res,403,{error:'Access code already consumed'});
    if(!equal(body.code,code))return respond(res,401,{error:'Invalid access code'});
    code=null;session={id:token(),expires:Date.now()+sessionMs};
    return respond(res,200,{ok:true},{'Set-Cookie':cookieName+'='+session.id+'; Path=/; HttpOnly; SameSite=Strict'});
   }catch{return respond(res,400,{error:'Invalid login request'});}
  }
  const cookies=(req.headers.cookie||'').split(';').map(s=>s.trim());
  const supplied=cookies.filter(s=>s.startsWith(cookieName+'='));
  if(!session||Date.now()>=session.expires||supplied.length!==1||!equal(supplied[0].slice(cookieName.length+1),session.id))return respond(res,401,{error:'Local login required'});
  const activeSession=session;
  function stillAuthenticated(){return session===activeSession&&Date.now()<activeSession.expires;}
  async function authenticatedBody(){
   const body=await readBody(req);
   if(!stillAuthenticated())throw Error('Session expired or locked');
   activeSession.expires=Date.now()+sessionMs;
   return body;
  }
  // Additional non-simple header for every authenticated mutation.
  if(req.method==='POST'&&req.headers['x-naxx-local']!=='1')return respond(res,403,{error:'Local request header required'});
  try{
   if(req.method==='GET'&&req.url==='/api/dashboard')return respond(res,200,{drafts:store.list(),historical:catalogue,categories:taxonomy.categories,updateTypes:taxonomy.updateTypes,changeTypes,releaseClassifications:m.releaseClassifications,templates:require('./templates.cjs')});
   if(req.method==='GET'&&req.url==='/api/session')return respond(res,200,{ok:true,remainingMs:Math.max(0,activeSession.expires-Date.now())});
   if(req.method==='POST'&&req.url==='/api/logout'){session=null;return respond(res,200,{ok:true},{'Set-Cookie':cookieName+'=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0'});}
   if(req.method==='GET'&&req.url==='/api/inbox'){
    return respond(res,200,{drafts:store.list(),entries:store.inboxAssignments().map(({row,assignment})=>({status:row.status,sourceSha256:row.sourceSha256,assignment,contribution:require('./contributions.cjs').parseContribution(row.source).contribution}))});
   }
   if(req.method==='POST'&&req.url==='/api/inbox-review'){
    delete activeSession.inboxReview;
    const body=await authenticatedBody();strictObject(body,['source']);
    const row=store.reviewInbox(body.source),reviewId=token();
    activeSession.inboxReview={reviewId,source:row.source};
    return respond(res,200,{reviewId,...require('./contributions.cjs').parseContribution(row.source),canPublish:false});
   }
   if(req.method==='POST'&&req.url==='/api/inbox-package-review'){
    delete activeSession.inboxReview;
    if(req.headers['content-type']!=='application/zip')throw Error('ZIP required');
    let length=0;const chunks=[];
    for await(const chunk of req){length+=chunk.length;if(length>8*1024*1024)throw Error('Package too large');chunks.push(chunk);}
    if(!stillAuthenticated())throw Error('Session expired or locked');
    const p=require('./contribution-package.cjs').inspectContributionPackage(Buffer.concat(chunks));
    const row=store.reviewInbox(p.source),reviewId=token();
    activeSession.inboxReview={reviewId,source:row.source};activeSession.expires=Date.now()+sessionMs;
    return respond(res,200,{reviewId,contribution:p.contribution,sourceSha256:p.sourceSha256,archiveSha256:p.archiveSha256,canPublish:false});
   }
   if(req.method==='POST'&&req.url==='/api/inbox-accept'){
    const body=await authenticatedBody();strictObject(body,['reviewId']);
    const review=activeSession.inboxReview;
    if(!review||!equal(body.reviewId,review.reviewId))throw Error('Inbox review required');
    delete activeSession.inboxReview;
    const row=store.saveInbox(review.source);
    return respond(res,201,{status:row.status,sourceSha256:row.sourceSha256,contribution:require('./contributions.cjs').parseContribution(row.source).contribution,canPublish:false});
   }
   if(req.method==='POST'&&req.url==='/api/inbox-assign'){
    const body=await authenticatedBody();strictObject(body,['contributionId','sourceSha256','draftId','revision']);
    if(typeof body.contributionId!=='string'||!uuid.test(body.contributionId)||typeof body.draftId!=='string'||!uuid.test(body.draftId)||typeof body.sourceSha256!=='string'||!/^[a-f0-9]{64}$/.test(body.sourceSha256)||!Number.isSafeInteger(body.revision)||body.revision<0)throw Error('Invalid assignment identity');
    return respond(res,200,view(store.assignInbox(body.contributionId,body.sourceSha256,body.draftId,body.revision)));
   }
   if(req.method==='POST'&&req.url==='/api/inbox-cancel'){
    const body=await authenticatedBody();strictObject(body,[]);
    delete activeSession.inboxReview;return respond(res,200,{ok:true});
   }
   if(req.method==='POST'&&req.url==='/api/package-review'){
    delete activeSession.packageReview;
    if(req.headers['content-type']!=='application/zip')throw Error('ZIP required');
    let length=0;const chunks=[];
    for await(const chunk of req){length+=chunk.length;if(length>8*1024*1024)throw Error('Package too large');chunks.push(chunk);}
    if(!stillAuthenticated())throw Error('Session expired or locked');
    const prepared=require('./private-import.cjs').preparePackage(Buffer.concat(chunks),archive,store),reviewId=token();
    activeSession.packageReview={reviewId,prepared};activeSession.expires=Date.now()+sessionMs;
    return respond(res,200,{reviewId,sourceRevision:prepared.sourceRevision,archiveSha256:prepared.archiveSha256,draft:view(prepared.draft),canPublish:false});
   }
   if(req.method==='POST'&&req.url==='/api/package-accept'){
    const body=await authenticatedBody();strictObject(body,['reviewId']);
    const review=activeSession.packageReview;
    if(!review||!equal(body.reviewId,review.reviewId))throw Error('Package review required');
    delete activeSession.packageReview;
    return respond(res,201,view(require('./private-import.cjs').acceptPackage(review.prepared,store)));
   }
   if(req.method==='POST'&&req.url==='/api/create'){
    const body=await authenticatedBody();strictObject(body,['version','title','entryDate']);
    return respond(res,201,view(store.create(h.newDraftAgainstArchive(archive,body))));
   }
   if(req.method==='POST'&&req.url==='/api/open-history'){
    const body=await authenticatedBody();strictObject(body,['releaseId','entryDate']);
    const existing=store.list().find(d=>d.id===h.stableId(body.releaseId));
    if(existing)return respond(res,200,view(store.load(existing.id)));
    return respond(res,201,view(store.create(h.openHistoricalDraft(archive,body.releaseId,{entryDate:body.entryDate}))));
   }
   const match=/^\/api\/draft\/([^/]+)(?:\/(edit|add|move|release|import-preview|import-accept|history|restore|snapshot|scratch|scratch-discard|preview|export|client-add|client-edit|media-add|media-view|contribution-review|contribution-accept|contribution-decision|contribution-authorize|contribution-integrate))?$/.exec(req.url);
   if(match&&uuid.test(match[1])){
    const id=match[1],op=match[2],d=store.load(id);
    if(req.method==='GET'&&!op)return respond(res,200,view(d));
    if(req.method==='POST'&&op==='media-view'){
     const body=await authenticatedBody();strictObject(body,['revision','mediaId']);
     const current=store.load(id);
     if(current.draftRevision!==body.revision)throw Error('Draft revision conflict');
     if(typeof body.mediaId!=='string'||!uuid.test(body.mediaId))throw Error('Invalid attachment ID');
     const item=(current.media||[]).find(x=>x.id===body.mediaId);
     if(!item)throw Error('Attachment not found');
     const media=require('./media.cjs'),bytes=media.decode(item.data);
     const info=media.inspectPNG(bytes);
     if(info.sha256!==item.sha256)throw Error('Attachment integrity failed');
     res.writeHead(200,{'Content-Type':'image/png','Content-Length':bytes.length,'X-NAXX-Media-SHA256':info.sha256});
     return res.end(bytes);
    }
    if(req.method==='POST'&&op==='export'){
     const body=await authenticatedBody();strictObject(body,['revision']);
     const current=store.load(id);
     if(current.draftRevision!==body.revision)throw Error('Draft revision conflict');
     const result=require('./private-export.cjs').exportSavedRevision(current);
     res.writeHead(200,{'Content-Type':'application/zip','Content-Length':result.zip.length,'Content-Disposition':'attachment; filename="'+result.filename+'"','X-NAXX-Package-SHA256':result.sha256});
     return res.end(result.zip);
    }
    if(req.method==='POST'&&op==='preview'){
     const body=await authenticatedBody();strictObject(body,['revision','scope']);
     if(body.scope!==undefined&&!['patch','archive'].includes(body.scope))throw Error('Unsupported preview scope');
     const current=store.load(id);
     if(current.draftRevision!==body.revision)throw Error('Draft revision conflict');
     const preview=require('./draft-preview.cjs');
     return respond(res,200,body.scope==='archive'?preview.previewArchive(current,archive):preview.previewDraft(current));
    }
    if(req.method==='GET'&&op==='scratch')return respond(res,200,{scratch:store.getScratch(id)});
    if(req.method==='POST'&&op==='scratch'){
     const body=await authenticatedBody();strictObject(body,['generation','baseRevision','changeId','patch','source','format','metadata']);
     const {generation,...input}=body;
     return respond(res,200,{scratch:store.saveScratch(id,generation,input)});
    }
    if(req.method==='POST'&&op==='scratch-discard'){
     const body=await authenticatedBody();strictObject(body,['generation']);
     return respond(res,200,{scratch:store.discardScratch(id,body.generation)});
    }
    if(req.method==='GET'&&op==='history')return respond(res,200,{currentRevision:d.draftRevision,revisions:store.history(id)});
    if(req.method==='POST'&&op==='snapshot'){
     const body=await authenticatedBody();strictObject(body,['revision']);
     // Review only: no draft mutation and no raw historical snapshot disclosure.
     return respond(res,200,view(store.readRevision(id,body.revision)));
    }
    if(req.method==='POST'&&op==='restore'){
     const body=await authenticatedBody();strictObject(body,['revision','sourceRevision']);
     const restored=store.restore(id,body.revision,body.sourceRevision);
     delete activeSession.importReview;
     return respond(res,200,view(restored));
    }
    if(req.method==='POST'&&op){
     const body=await authenticatedBody();
     if(op==='contribution-authorize'){
      strictObject(body,['revision','authorization']);
      const next=m.authorizeContribution(d,body.revision,body.authorization);
      return respond(res,200,view(store.save(id,body.revision,next)));
     }
     if(op==='contribution-integrate'){
      strictObject(body,['revision','integration']);
      const next=m.integrateContribution(d,body.revision,body.integration);
      return respond(res,200,view(store.save(id,body.revision,next)));
     }
     if(op==='contribution-decision'){
      strictObject(body,['revision','decision']);
      const next=m.recordContributionReview(d,body.revision,body.decision);
      return respond(res,200,view(store.save(id,body.revision,next)));
     }
     if(op==='contribution-review'){
      delete activeSession.contributionReview;
      strictObject(body,['revision','source']);
      if(body.revision!==d.draftRevision)throw Error('Draft revision conflict');
      const p=require('./contributions.cjs').parseContribution(body.source);
      m.stageContribution(d,body.revision,body.source);
      const reviewId=token();
      activeSession.contributionReview={reviewId,id,revision:body.revision,source:body.source};
      return respond(res,200,{reviewId,...p,canPublish:false});
     }
     if(op==='contribution-accept'){
      strictObject(body,['revision','reviewId']);
      const review=activeSession.contributionReview;
      if(!review||!equal(body.reviewId,review.reviewId)||review.id!==id||review.revision!==body.revision)throw Error('Contribution review required');
      delete activeSession.contributionReview;
      const next=m.stageContribution(d,body.revision,review.source);
      return respond(res,200,view(store.save(id,body.revision,next)));
     }
     if(op==='import-preview'){
      strictObject(body,['revision','source','format']);
      if(body.revision!==d.draftRevision)throw Error('Draft revision conflict');
      const preview=m.previewImport(body.source,body.format),reviewId=token();
      activeSession.importReview={reviewId,id,revision:d.draftRevision,preview};
      return respond(res,200,{reviewId,format:preview.format,sections:preview.sections,sourceSha256:preview.sourceSha256});
     }
     if(op==='import-accept'){
      strictObject(body,['revision','reviewId']);
      const review=activeSession.importReview;
      if(!review||!equal(body.reviewId,review.reviewId)||review.id!==id||review.revision!==body.revision)throw Error('Import review required');
      const next=m.acceptTextImport(d,body.revision,review.preview);
      const saved=store.save(id,body.revision,next);
      delete activeSession.importReview;
      return respond(res,200,view(saved));
     }
     strictObject(body,['revision','changeId','patch','offset']);
     let next;
     if(op==='edit')next=m.editChange(d,body.revision,body.changeId,body.patch);
     if(op==='add')next=m.addChange(d,body.revision,body.patch);
     if(op==='move')next=m.moveChange(d,body.revision,body.changeId,body.offset);
     if(op==='release')next=m.editRelease(d,body.revision,body.patch);
     if(op==='client-add')next=m.addClientFile(d,body.revision,body.patch);
     if(op==='client-edit')next=m.editClientFile(d,body.revision,body.changeId,body.patch);
     if(op==='media-add')next=m.addMedia(d,body.revision,body.patch);
     return respond(res,200,view(store.save(id,body.revision,next)));
    }
   }
   return respond(res,404,{error:'Unsupported local operation'});
  }catch(e){
   // Do not reflect imported notes, filesystem paths, or stack traces.
   if(e.message==='Session expired or locked')return respond(res,401,{error:'Local login required'});
   const conflict=/conflict|Duplicate|already exists/.test(e.message);
   return respond(res,conflict?409:400,{error:conflict?'Draft conflict or duplicate version; reload before editing':'Operation refused; verify the supplied fields or workspace state'});
  }
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
 host='127.0.0.1:'+server.address().port;origin='http://'+host;
 return {origin,accessCode:code,close:()=>new Promise((resolve,reject)=>{session=null;code=null;server.close(e=>e?reject(e):resolve());server.closeAllConnections();})};
}
module.exports={startLocalManager};

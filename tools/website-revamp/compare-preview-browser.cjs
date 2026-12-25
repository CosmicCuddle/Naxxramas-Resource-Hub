'use strict';
// Disposable paired comparison. Intercepted responses disable HTTP cache;
// repeat-context reloads are NOT measurements of a real warm browser cache.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {chromium}=require(process.env.NAXX_PLAYWRIGHT||'playwright');
const {fixture,presentationSource}=require('./route-fixture.cjs');
const {bundle}=require('./preview-bundle.cjs');
const root=fs.realpathSync('.'),origin='https://offline.invalid',prefix='/Naxxramas-Resource-Hub/';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2'};
const loader=fs.readFileSync('patches/index.html','utf8'),rootLoader=fs.readFileSync('index.html','utf8'),changeLoader=fs.readFileSync('change-notes/index.html','utf8'),css=fs.readFileSync(path.join(__dirname,'native-preview.css'),'utf8'),source=bundle()+';',presentation=presentationSource();
const cases=[{name:'legacy-patches',slug:'patches/',candidate:false},{name:'legacy-change-notes',slug:'change-notes/',candidate:false},{name:'unified',slug:'patch-notes/',candidate:true}];
const median=a=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)];
async function run(){
 const browser=await chromium.launch({headless:true}),temp=fs.mkdtempSync(path.join(os.tmpdir(),'naxx-wp03-visual-')),results=[];
 try{
  for(const width of [1440,390])for(let trial=0;trial<5;trial++){
   // Rotate order between trials to reduce fixed order bias.
   for(let i=0;i<cases.length;i++){
    const c=cases[(i+trial)%cases.length],ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
    let bytes=0,blocked=0,missing=0,errors=[];
    try{
     await ctx.route('**/*',async route=>{
      const u=new URL(route.request().url());
      if(u.origin!==origin||!u.pathname.startsWith(prefix)||!['GET','HEAD'].includes(route.request().method())){blocked++;return route.abort();}
      const f=c.candidate?fixture(u.href,loader,rootLoader,css,source,presentation,{changeLoader}):null;
      if(f){bytes+=Buffer.byteLength(f.body);return route.fulfill({...f,contentType:f.contentType||types['.html']});}
      try{
       let p=path.resolve(root,decodeURIComponent(u.pathname.slice(prefix.length)));
       if(fs.statSync(p).isDirectory())p=path.join(p,'index.html');
       p=fs.realpathSync(p);if(!p.startsWith(root+path.sep))throw Error('outside root');
       const body=fs.readFileSync(p);bytes+=body.length;
       return route.fulfill({body,contentType:types[path.extname(p)]||'application/octet-stream'});
      }catch{missing++;return route.fulfill({status:404,body:'Not found'});}
     });
     const page=await ctx.newPage();page.on('pageerror',()=>errors.push('pageerror'));
     for(const phase of ['cold-context','repeat-context']){
      bytes=blocked=missing=0;errors=[];
      const start=performance.now();
      if(phase==='cold-context')await page.goto(origin+prefix+c.slug,{waitUntil:'domcontentloaded',timeout:90000});
      else await page.reload({waitUntil:'domcontentloaded',timeout:90000});
      await page.waitForFunction(candidate=>{
       if(!document.body?.classList.contains('runeforged-steel-ui')||!document.getElementById('searchInput'))return false;
       return candidate?document.querySelectorAll('#unified-patch-preview article.card').length===12&&!!document.getElementById('patch-query'):!!document.querySelector('#resourceGrid .card');
      },c.candidate,{timeout:90000});
      const readyMs=Math.round(performance.now()-start);
      await page.waitForLoadState('load',{timeout:90000});
      const metrics=await page.evaluate(candidate=>{
       const search=document.getElementById(candidate?'patch-query':'searchInput'),t=performance.now();
       search.value='Wrack Shadow Mastery';search.dispatchEvent(new Event('input',{bubbles:true}));
       const synchronousSearchMs=performance.now()-t;
       const resultCount=document.querySelectorAll(candidate?'#patch-results a':'#globalSearchResults .global-search-result').length;
       search.value='';search.dispatchEvent(new Event('input',{bubbles:true}));
       const style=getComputedStyle(document.body),grid=document.getElementById('resourceGrid'),gs=getComputedStyle(grid);
       const nav=document.querySelectorAll('.side-nav button').length;
       const index=document.querySelector('.unified-release-index');
       return {synchronousSearchMs,resultCount,theme:document.body.classList.contains('runeforged-steel-ui'),font:style.fontFamily,background:style.backgroundColor,gridDisplay:gs.display,nav,overflow:document.documentElement.scrollWidth>innerWidth+3,index:index?{height:index.clientHeight,scrollable:index.scrollHeight>index.clientHeight}:null,domNodes:document.querySelectorAll('*').length,navigation:performance.getEntriesByType('navigation').map(n=>({domContentLoaded:n.domContentLoadedEventEnd,load:n.loadEventEnd}))};
      },c.candidate);
      assert.equal(metrics.theme,true);assert.equal(metrics.overflow,false);assert.equal(errors.length,0);assert.equal(missing,0);
      if(c.candidate)assert.deepEqual(metrics.index,{height:220,scrollable:true});
      let screenshot=null;
      if(trial===0&&phase==='cold-context'){
       const file=path.join(temp,c.name+'-'+width+'.png');
       const data=await page.screenshot({path:file,fullPage:false,animations:'disabled'});
       screenshot={bytes:data.length,sha256:crypto.createHash('sha256').update(data).digest('hex')};
      }
      results.push({width,case:c.name,trial,phase,readyMs,servedBytes:bytes,blocked,missing,pageErrors:errors.length,...metrics,screenshot});
     }
    }finally{await ctx.close();}
   }
  }
  const summary=[];
  for(const width of [1440,390])for(const c of cases)for(const phase of ['cold-context','repeat-context']){
   const a=results.filter(x=>x.width===width&&x.case===c.name&&x.phase===phase);
   assert.equal(a.length,5);
   summary.push({width,case:c.name,phase,medianReadyMs:median(a.map(x=>x.readyMs)),rangeReadyMs:[Math.min(...a.map(x=>x.readyMs)),Math.max(...a.map(x=>x.readyMs))],medianServedBytes:median(a.map(x=>x.servedBytes)),medianSyncSearchMs:median(a.map(x=>x.synchronousSearchMs)),medianDomNodes:median(a.map(x=>x.domNodes))});
  }
  console.log(JSON.stringify({mode:'offline paired comparison; cache disabled by interception',browser:browser.version(),summary,results,canPublish:false},null,2));
 }finally{await browser.close();fs.rmSync(temp,{recursive:true,force:true});}
}
run().catch(e=>{console.error(String(e.message).split('\n')[0]);process.exitCode=1;});

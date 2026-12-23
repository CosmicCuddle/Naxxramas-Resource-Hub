'use strict';
// Offline benchmark: use an already installed Playwright and Chromium.
// Usage: node tools/website-revamp/benchmark.cjs /absolute/path/to/checkout
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require(process.env.NAXX_PLAYWRIGHT||'playwright');
const root=fs.realpathSync(process.argv[2]||'.');
const origin='https://offline.invalid';
const prefix='/Naxxramas-Resource-Hub/';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2'};
async function run(){
 const browser=await chromium.launch({headless:true});
 const results=[];
 try{
  for(const width of [1440,390])for(const slug of ['', 'patches/','change-notes/']){
   for(let trial=0;trial<5;trial++){
    const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
    let bytes=0,blocked=0,missing=0;
    try{
     await ctx.route('**/*',async route=>{
      const u=new URL(route.request().url());
      if(u.origin!==origin||!u.pathname.startsWith(prefix)||!['GET','HEAD'].includes(route.request().method())){blocked++;return route.abort();}
      try{
       let p=path.resolve(root,decodeURIComponent(u.pathname.slice(prefix.length)));
       if(fs.statSync(p).isDirectory())p=path.join(p,'index.html');
       p=fs.realpathSync(p);
       if(!p.startsWith(root+path.sep))throw Error('outside root');
       const body=fs.readFileSync(p);
       bytes+=body.length;
       return route.fulfill({body,contentType:types[path.extname(p)]||'application/octet-stream'});
      }catch{missing++;return route.fulfill({status:404,body:'Not found'});}
     });
     const page=await ctx.newPage();
     const errors=[];
     page.on('pageerror',()=>errors.push('pageerror'));
     const start=Date.now();
     await page.goto(origin+prefix+slug,{waitUntil:'domcontentloaded',timeout:90000});
     await page.waitForFunction(()=>!!document.getElementById('resourceGrid')&&!!document.getElementById('searchInput'),{},{timeout:90000});
     const readyMs=Date.now()-start;
     const metrics=await page.evaluate(()=>({navigation:performance.getEntriesByType('navigation').map(n=>({domContentLoaded:n.domContentLoadedEventEnd,load:n.loadEventEnd})),overflow:document.documentElement.scrollWidth>innerWidth+3}));
     assert.equal(new URL(page.url()).origin,origin);
     results.push({width,slug,trial,readyMs,servedBytes:bytes,blocked,missing,pageErrors:errors.length,...metrics});
    }finally{await ctx.close();}
   }
  }
 }finally{await browser.close();}
 console.log(JSON.stringify({mode:'offline intercepted cold context',browser:browser.version(),results,canPublish:false},null,2));
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});

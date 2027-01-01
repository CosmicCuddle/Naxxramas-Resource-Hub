'use strict';
// Split the already-reviewed rendered archive, not private draft/projection
// data. Reassembly must reproduce every original character and anchor.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const sha=t=>createHash('sha256').update(t,'utf8').digest('hex');
function splitPublicArchive(html,data){
 assert.ok(typeof html==='string'&&html.length>0&&Array.isArray(data.releases)&&data.releases.length,'Missing public archive');
 const start='<div class="unified-archive-content">',end='</div></section>';
 assert.equal(html.split(start).length,2,'Unexpected archive body boundary');
 assert.ok(html.endsWith(end),'Unexpected archive ending');
 const at=html.indexOf(start)+start.length,prefix=html.slice(0,at),body=html.slice(at,-end.length);
 const starts=data.releases.map(r=>{
  assert.ok(/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/.test(r.id),'Invalid release identity');
  const marker='<section id="'+r.id+'">';
  assert.equal(body.split(marker).length,2,'Missing or duplicate release boundary');
  const pos=body.indexOf(marker),prior=body.slice(0,pos),year=/<h2 class="unified-year-heading">[^<]*<\/h2>$/.exec(prior);
  return year?pos-year[0].length:pos;
 });
 assert.equal(starts[0],0,'Unexpected content before first release');
 assert.ok(starts.every((n,i)=>i===0||n>starts[i-1]),'Release order differs');
 const anchors=Object.create(null),parts=[],files=[];
 const remember=(text,release)=>{
  for(const m of text.matchAll(/ id="([^"]+)"/g)){
   const id=m[1];assert.ok(/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/.test(id)&&!Object.hasOwn(anchors,id),'Invalid or duplicate anchor');
   anchors[id]=release;
  }
 };
 remember(prefix,null);
 for(const [i,r] of data.releases.entries()){
  const part=body.slice(starts[i],starts[i+1]??body.length);
  assert.ok(part.endsWith('</article></section>'),'Unexpected release ending');
  remember(part,r.id);parts.push(part);
  const text=JSON.stringify({format:1,releaseId:r.id,html:part})+'\n',digest=sha(text);
  files.push({path:'patch-notes/data/releases/'+r.id+'.'+digest+'.json',sha256:digest,text});
 }
 assert.equal(prefix+parts.join('')+end,html,'Archive reassembly changed content');
 for(const m of html.matchAll(/ href="#([^"]+)"/g))assert.ok(Object.hasOwn(anchors,m[1]),'Missing legacy or navigation destination');
 for(const row of [...data.changes,...data.records])assert.ok(Object.hasOwn(anchors,row.target),'Search destination missing');
 const manifest={format:1,prefix,suffix:end,latest:data.releases[0].id,releases:data.releases.map((r,i)=>({id:r.id,version:r.version,path:files[i].path,sha256:files[i].sha256})),anchors};
 const text=JSON.stringify(manifest)+'\n';
 return {manifest,manifestText:text,manifestSha256:sha(text),files,canPublish:false,canAnnounce:false};
}
module.exports={splitPublicArchive};

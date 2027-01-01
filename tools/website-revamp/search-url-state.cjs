'use strict';
// Patch Notes owns only these namespaced URL parameters. Other native query
// parameters and fragment links must remain untouched.
function searchState(data){
 const groups={sections:['Patches','Change Notes'],categories:data.categories.map(x=>x[0]),updateTypes:data.updateTypes.map(x=>x[0]),versions:data.releases.map(x=>x.id)};
 const keys={sections:'pn-section',categories:'pn-category',updateTypes:'pn-update',versions:'pn-version'};
 const latest=data.releases[0]?.id||null;
 function normalize(value={}){
  const q=typeof value.query==='string'?value.query.slice(0,240):'';
  const query=q.trim().split(/\s+/).filter(Boolean).slice(0,20).join(' ');
  const scope=value.scope==='current'?'current':'archive';
  const current=groups.versions.includes(value.current)?value.current:latest;
  const out={query,scope,current};
  for(const k of Object.keys(groups)){
   const selected=Array.isArray(value[k])?value[k]:[];
   out[k]=groups[k].filter(v=>selected.includes(v));
  }
  return out;
 }
 function read(href){
  const p=new URL(href).searchParams;
  const out={query:p.get('pn-q')||'',scope:p.get('pn-scope'),current:p.get('pn-current')};
  for(const k of Object.keys(keys))out[k]=p.getAll(keys[k]);
  return normalize(out);
 }
 function write(href,value){
  const url=new URL(href),p=url.searchParams,s=normalize(value);
  for(const k of ['pn-q','pn-scope','pn-current',...Object.values(keys)])p.delete(k);
  if(s.query)p.set('pn-q',s.query);
  if(s.scope==='current'){p.set('pn-scope','current');if(s.current)p.set('pn-current',s.current);}
  for(const k of Object.keys(keys))for(const v of s[k])p.append(keys[k],v);
  return url.href;
 }
 return {normalize,read,write};
}
module.exports={searchState};

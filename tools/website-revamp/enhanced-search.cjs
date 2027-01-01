'use strict';
// Successor search engine: consume the exact approved change index without
// mutating metadata or assigning historical classifications. Browser-safe,
// self-contained function so a future bundle can share it with global search.
function searchChanges(data,options={}){
 const {query='',scope='archive',current=null,sections=[],categories=[],updateTypes=[],versions=[]}=options;
 if(!['archive','current'].includes(scope))throw Error('Invalid scope');
 const validate=(values,allowed)=>{if(!Array.isArray(values)||values.some(v=>!allowed.includes(v)))throw Error('Invalid search filter');};
 validate(sections,['Patches','Change Notes']);
 validate(categories,data.categories.map(x=>x[0]));
 validate(updateTypes,data.updateTypes.map(x=>x[0]));
 validate(versions,data.releases.map(x=>x.id));
 if(scope==='current'&&!data.releases.some(r=>r.id===current))throw Error('Unknown selected patch');
 if(typeof query!=='string'||query.length>240)throw Error('Invalid search query');
 const norm=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\u2010-\u2015]/g,'-').trim();
 const q=norm(query),words=q.split(/\s+/).filter(Boolean);
 if(words.length>20)throw Error('Too many query terms');
 // DM intentionally remains ambiguous. Do not choose a dungeon for the
 // player or invent a historical classification. Whole-token expansions only.
 const aliases={dm:['deadmines','dire maul'],vc:['deadmines']};
 const idQuery=/^(?:(spell|item|quest|npc)\s*(?:id\s*)?[:#]?\s*|id\s*[:#]?\s*|#)?(\d+)$/.exec(q);
 const numeric=(text,n)=>new RegExp('(?:^|[^0-9a-z])'+n+'(?![0-9a-z])').test(text);
 function near(a,b){
  if(a===b)return true;
  if(a.length<5||b.length<4||Math.abs(a.length-b.length)>1)return false;
  if(a.length===b.length){
   const diff=[];for(let i=0;i<a.length;i++)if(a[i]!==b[i])diff.push(i);
   return diff.length===1||(diff.length===2&&diff[1]===diff[0]+1&&a[diff[0]]===b[diff[1]]&&a[diff[1]]===b[diff[0]]);
  }
  if(a.length>b.length)[a,b]=[b,a];
  for(let i=0;i<b.length;i++)if(b.slice(0,i)+b.slice(i+1)===a)return true;
  return false;
 }
 const rows=[];
 for(const c of data.changes){
  if(scope==='current'&&c.releaseId!==current||versions.length&&!versions.includes(c.releaseId)||sections.length&&!sections.some(s=>c.sections.includes(s))||categories.length&&!categories.includes(c.category)||updateTypes.length&&!updateTypes.includes(c.updateType))continue;
  const title=norm(c.title),body=norm(c.haystack),target=norm(c.target),titleWords=title.match(/[\p{L}]+/gu)||[];
  let score=0,matchKind='filter';
  if(q){
   if(q===target||q===norm(c.version)){score=120;matchKind='exact';}
   else if(idQuery){
    const [,kind,n]=idQuery;
    // Typed IDs must be explicitly labelled in the source text; an
    // untyped number is a textual number match, not a verified entity ID.
    const label=kind?new RegExp('(?:^|[^a-z])'+kind+'\\s+id\\s*[:#]?\\s*'+n+'(?![0-9a-z])'):new RegExp('(?:^|[^a-z])(?:spell|item|quest|npc)\\s+id\\s*[:#]?\\s*'+n+'(?![0-9a-z])');
    if(label.test(body)){score=110;matchKind='labelled-id';}
    else if(!kind&&numeric(body,n)){score=65;matchKind='number';}
    else continue;
   }else if(q===title){score=100;matchKind='exact-title';}
   else if(title.includes(q)&&!Object.hasOwn(aliases,q)){score=90;matchKind='title';}
   else{
    let fuzzy=false,alias=false,allTitle=true,matched=true;
    for(const w of words){
     if(/^\d+$/.test(w)){if(!numeric(body,w)){matched=false;break;}allTitle=allTitle&&numeric(title,w);continue;}
     if(Object.hasOwn(aliases,w)){
      const terms=aliases[w],raw=new RegExp('(?:^|[^a-z0-9])'+w+'(?:$|[^a-z0-9])');
      if(!terms.some(t=>body.includes(t))&&!raw.test(body)){matched=false;break;}
      alias=true;allTitle=allTitle&&(terms.some(t=>title.includes(t))||raw.test(title));continue;
     }
     if(title.includes(w))continue;
     allTitle=false;
     if(body.includes(w))continue;
     // One-edit typo tolerance only for alphabetic title words, never IDs,
     // versions, numbers or arbitrary historical body text.
     if(/^\p{L}{5,}$/u.test(w)&&titleWords.some(t=>near(w,t))){fuzzy=true;continue;}
     matched=false;break;
    }
    if(!matched)continue;
    score=fuzzy?30:allTitle?80:alias?60:50;
    matchKind=fuzzy?'similar-title':alias?'alias':allTitle?'title':'text';
   }
  }
  rows.push({releaseId:c.releaseId,version:c.version,target:c.target,title:c.title,category:c.category,updateType:c.updateType,score,matchKind});
 }
 return rows.sort((a,b)=>b.score-a.score);
}
function mergeChangeLevelGlobal(native,data){
 const historical=new Set(['Patches','Change Notes']);
 const kept=native.filter(r=>!historical.has(r.section));
 const rows=new Map();
 for(const c of data.changes){
  // Shared historical body may have multiple release identities; keep each
  // result, but never invent a target or replace unrelated native rows.
  const key=c.releaseId+'\0'+c.target;
  if(rows.has(key))throw Error('Duplicate change identity');
  if(!/^[a-zA-Z0-9_-]+$/.test(c.target))throw Error('Invalid patch target');
  rows.set(key,{kind:'unifiedPatch',title:c.title,section:'Patch Notes',badge:'Patch '+c.version,snippet:'Patch '+c.version,haystack:c.haystack,target:c.target,releaseId:c.releaseId});
 }
 return [...kept,{kind:'unifiedPatch',title:'Patch Notes',section:'Patch Notes',badge:'Page',snippet:'Historical patch archive',haystack:'patch notes patches change notes',target:''},...rows.values()];
}
module.exports={searchChanges,mergeChangeLevelGlobal};

'use strict';
const {indexDisplay}=require('./display-search.cjs');
function mergeIndex(native,data){
 const historical=new Set(['Patches','Change Notes']);
 const kept=native.filter(r=>!historical.has(r.section));
 return [...kept,{kind:'unifiedPatch',title:'Patch Notes',section:'Patch Notes',badge:'Page',snippet:'Historical patch archive',haystack:'patch notes patches change notes',target:''},...data.records.map(r=>({kind:'unifiedPatch',title:r.title,section:'Patch Notes',badge:'Patch Notes',snippet:'Historical patch archive',haystack:r.haystack,target:r.target}))];
}
function destination(result,origin){
 if(result.kind!=='unifiedPatch')return null;
 if(result.target&&!/^[a-zA-Z0-9_-]+$/.test(result.target))throw Error('Invalid patch target');
 const u=new URL('/Naxxramas-Resource-Hub/patch-notes/',origin);
 if(result.target)u.hash=result.target;
 return u.href;
}
function data(){return indexDisplay();}
module.exports={mergeIndex,destination,data};

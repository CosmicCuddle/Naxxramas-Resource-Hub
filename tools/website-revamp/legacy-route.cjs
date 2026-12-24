'use strict';
function legacyDestination(input){
 const url=new URL(input);
 const root='/Naxxramas-Resource-Hub/';
 if(!['https:','http:'].includes(url.protocol)||url.username||url.password)return null;
 const legacyPaths=[root+'patches/',root+'patches/index.html',root+'change-notes/',root+'change-notes/index.html'];
 const rootPaths=[root,root+'index.html'];
 const section=url.searchParams.get('section');
 if(!legacyPaths.includes(url.pathname)&&!(rootPaths.includes(url.pathname)&&['Patches','Change Notes'].includes(section)))return null;
 url.pathname=root+'patch-notes/';
 if(['Patches','Change Notes'].includes(section))url.searchParams.delete('section');
 return url.href;
}
module.exports={legacyDestination};

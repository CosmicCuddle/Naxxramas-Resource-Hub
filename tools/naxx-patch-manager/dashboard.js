'use strict';
const el=id=>document.getElementById(id);
let draft=null,selected=null,busy=false,dirty=false;
const status=s=>{el('status').textContent=s;};
const setDirty=value=>{dirty=value;};
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
function action(fn){return async e=>{e?.preventDefault();if(busy)return;busy=true;try{await fn();}catch(err){status(err.message);}finally{busy=false;}};}
async function api(url,body){
 const options=body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-NAXX-Local':'1'},body:JSON.stringify(body)};
 const res=await fetch(url,options),data=await res.json();
 if(!res.ok){if(res.status===401&&url!=='/api/login'){el('dashboard').hidden=true;el('login').hidden=false;}throw Error(data.error||'Request failed');}
 return data;
}
function button(parent,label,fn){
 const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',action(fn));parent.append(b);return b;
}
function checkDirty(){if(dirty)throw Error('Save the selected change before switching.');}
async function dashboard(){
 const data=await api('/api/dashboard');el('drafts').replaceChildren();el('history').replaceChildren();
 for(const d of data.drafts)button(el('drafts'),d.version+' — '+d.title,async()=>{checkDirty();show(await api('/api/draft/'+d.id));});
 for(const h of data.historical){
  const row=document.createElement('div'),label=document.createElement('label'),select=document.createElement('select');
  label.textContent='Patch '+h.version+' — source date';select.setAttribute('aria-label',label.textContent);
  for(const date of h.dates){const o=document.createElement('option');o.value=date;o.textContent=date;select.append(o);}
  row.append(label,select);button(row,'Open '+h.version,async()=>{checkDirty();show(await api('/api/open-history',{releaseId:h.releaseId,entryDate:select.value}));await dashboard();});
  el('history').append(row);
 }
}
function choose(id){
 selected=draft.changes.find(c=>c.id===id)||null;
 el('edit-form').hidden=!selected;el('up').disabled=!selected;el('down').disabled=!selected;
 if(selected){el('change-title').value=selected.title;el('description').value=selected.description;}
 setDirty(false);
}
function show(d,id){
 draft=d;el('editor').hidden=false;el('editor-title').textContent='Patch '+d.version+' — '+d.title;
 el('editor-meta').textContent='Saved revision '+d.draftRevision+' · '+(d.historical?'Historical dates: '+d.historical.dates.join(' / '):d.entryDate)+' · Private draft';
 el('changes').replaceChildren();
 for(const c of d.changes)button(el('changes'),c.title,async()=>{checkDirty();choose(c.id);});
 choose(id||d.changes[0]?.id);status('Draft opened locally.');
}
el('login-form').addEventListener('submit',action(async()=>{
 const code=el('access-code').value;el('access-code').value='';
 await api('/api/login',{code});el('login').hidden=true;el('dashboard').hidden=false;await dashboard();status('Local workspace unlocked.');
}));
el('create-form').addEventListener('submit',action(async()=>{
 checkDirty();show(await api('/api/create',{version:el('version').value,title:el('title').value,entryDate:el('date').value}));await dashboard();
}));
el('edit-form').addEventListener('input',()=>setDirty(true));
el('edit-form').addEventListener('submit',action(async()=>{
 if(!selected)return;const id=selected.id;
 show(await api('/api/draft/'+draft.id+'/edit',{revision:draft.draftRevision,changeId:id,patch:{title:el('change-title').value,description:el('description').value}}),id);status('Change saved privately.');
}));
el('add').addEventListener('click',action(async()=>{
 checkDirty();const d=await api('/api/draft/'+draft.id+'/add',{revision:draft.draftRevision,patch:{title:'New change',description:''}});show(d,d.changes.at(-1).id);
}));
for(const [id,offset] of [['up',-1],['down',1]])el(id).addEventListener('click',action(async()=>{
 checkDirty();if(!selected)return;const changeId=selected.id;
 show(await api('/api/draft/'+draft.id+'/move',{revision:draft.draftRevision,changeId,offset}),changeId);
}));
el('logout').addEventListener('click',action(async()=>{
 checkDirty();await api('/api/logout',{});draft=null;selected=null;el('dashboard').hidden=true;el('editor').hidden=true;
 el('changes').replaceChildren();el('drafts').replaceChildren();el('history').replaceChildren();el('description').value='';el('change-title').value='';el('editor-title').textContent='';el('editor-meta').textContent='';
 el('login').hidden=false;status('Workspace locked. Restart the local manager for a new access code.');
}));

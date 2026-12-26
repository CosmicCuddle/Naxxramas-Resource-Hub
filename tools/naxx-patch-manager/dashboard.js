'use strict';
const el=id=>document.getElementById(id);
let draft=null,selected=null,busy=false,dirty=false,importReview=null;
const status=s=>{el('status').textContent=s;};
const setDirty=value=>{dirty=value;};
window.addEventListener('beforeunload',e=>{if(dirty||el('import-source').value.trim()){e.preventDefault();e.returnValue='';}});
function action(fn){return async e=>{e?.preventDefault();if(busy)return;busy=true;
 const controls=[...document.querySelectorAll('input,textarea,select')],states=controls.map(x=>x.disabled);
 controls.forEach(x=>x.disabled=true);
 try{await fn();}catch(err){status(err.message);}finally{controls.forEach((x,i)=>x.disabled=states[i]);busy=false;}};}
function clearImport(){importReview=null;el('import-source').value='';el('import-sections').replaceChildren();el('import-review').hidden=true;}
function lockView(){
 draft=null;selected=null;setDirty(false);clearImport();el('dashboard').hidden=true;el('editor').hidden=true;
 for(const id of ['changes','drafts','history','editor-title','editor-meta'])el(id).replaceChildren();
 for(const id of ['description','change-title','version','title','date','access-code'])el(id).value='';
 el('login').hidden=false;
}
async function api(url,body){
 const options=body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-NAXX-Local':'1'},body:JSON.stringify(body)};
 const res=await fetch(url,options),data=await res.json();
 if(!res.ok){if(res.status===401&&url!=='/api/login'){lockView();throw Error('Session expired. Saved drafts retained; unsaved fields cleared. Restart local manager.');}throw Error(data.error||'Request failed');}
 return data;
}
function button(parent,label,fn){
 const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',action(fn));parent.append(b);return b;
}
function checkDirty(){if(dirty)throw Error('Save the selected change before switching.');}
function checkSwitch(){checkDirty();if(el('import-source').value.trim())throw Error('Import or discard the pasted notes before switching drafts.');}
function options(id,rows){
 const node=el(id);node.replaceChildren();
 for(const [value,label] of rows){const o=document.createElement('option');o.value=value;o.textContent=label;node.append(o);}
}
async function dashboard(){
 const data=await api('/api/dashboard');
 options('category',data.categories);options('update-type',data.updateTypes);options('change-type',data.changeTypes.map(v=>[v,v==='unknown'?'Unclassified':v]));
 if(selected){el('category').value=selected.primaryCategoryId;el('update-type').value=selected.updateType;el('change-type').value=selected.changeType;}
 el('drafts').replaceChildren();el('history').replaceChildren();
 for(const d of data.drafts)button(el('drafts'),d.version+' — '+d.title,async()=>{checkSwitch();show(await api('/api/draft/'+d.id));});
 for(const h of data.historical){
  const row=document.createElement('div'),label=document.createElement('label'),select=document.createElement('select');
  label.textContent='Patch '+h.version+' — source date';select.setAttribute('aria-label',label.textContent);
  for(const date of h.dates){const o=document.createElement('option');o.value=date;o.textContent=date;select.append(o);}
  row.append(label,select);button(row,'Open '+h.version,async()=>{checkSwitch();show(await api('/api/open-history',{releaseId:h.releaseId,entryDate:select.value}));await dashboard();});
  el('history').append(row);
 }
}
function choose(id){
 selected=draft.changes.find(c=>c.id===id)||null;
 el('edit-form').hidden=!selected;el('up').disabled=!selected;el('down').disabled=!selected;
 if(selected){el('change-title').value=selected.title;el('description').value=selected.description;el('category').value=selected.primaryCategoryId;el('update-type').value=selected.updateType;el('change-type').value=selected.changeType;}
 setDirty(false);
}
function show(d,id){
 if(!draft||draft.id!==d.id)clearImport();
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
 checkSwitch();show(await api('/api/create',{version:el('version').value,title:el('title').value,entryDate:el('date').value}));await dashboard();
}));
el('edit-form').addEventListener('input',()=>setDirty(true));
el('edit-form').addEventListener('submit',action(async()=>{
 if(!selected)return;const id=selected.id;
 show(await api('/api/draft/'+draft.id+'/edit',{revision:draft.draftRevision,changeId:id,patch:{title:el('change-title').value,description:el('description').value,primaryCategoryId:el('category').value,updateType:el('update-type').value,changeType:el('change-type').value}}),id);status('Change saved privately.');
}));
el('add').addEventListener('click',action(async()=>{
 checkDirty();const d=await api('/api/draft/'+draft.id+'/add',{revision:draft.draftRevision,patch:{title:'New change',description:''}});show(d,d.changes.at(-1).id);
}));
for(const [id,offset] of [['up',-1],['down',1]])el(id).addEventListener('click',action(async()=>{
 checkDirty();if(!selected)return;const changeId=selected.id;
 show(await api('/api/draft/'+draft.id+'/move',{revision:draft.draftRevision,changeId,offset}),changeId);
}));
el('import-source').addEventListener('input',()=>{importReview=null;el('import-review').hidden=true;el('import-sections').replaceChildren();});
el('discard-import').addEventListener('click',action(async()=>{clearImport();status('Pasted notes discarded; saved draft unchanged.');}));
el('preview-import').addEventListener('click',action(async()=>{
 checkDirty();
 const result=await api('/api/draft/'+draft.id+'/import-preview',{revision:draft.draftRevision,source:el('import-source').value});
 importReview=result.reviewId;el('import-sections').replaceChildren();
 for(const s of result.sections){const article=document.createElement('article'),heading=document.createElement('h4'),body=document.createElement('pre');heading.textContent=s.title;body.textContent=s.description;article.append(heading,body);el('import-sections').append(article);}
 el('import-review').hidden=false;status('Review the imported changes before adding them.');
}));
el('accept-import').addEventListener('click',action(async()=>{
 checkDirty();if(!importReview)throw Error('Review the import first.');
 const next=await api('/api/draft/'+draft.id+'/import-accept',{revision:draft.draftRevision,reviewId:importReview});
 clearImport();show(next,next.changes.at(-1)?.id);status('Reviewed changes saved privately.');
}));
el('logout').addEventListener('click',action(async()=>{
 checkSwitch();await api('/api/logout',{});lockView();status('Workspace locked. Restart the local manager for a new access code.');
}));
setInterval(async()=>{if(el('dashboard').hidden||busy)return;try{await api('/api/session');}catch(e){status(e.message);}},15000);

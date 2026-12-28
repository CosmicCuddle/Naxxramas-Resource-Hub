'use strict';
const el=id=>document.getElementById(id);
let draft=null,selected=null,busy=false,dirty=false,importReview=null,saveTimer=null,autoPaused=false,undoStack=[],redoStack=[],reviewedRevision=null,reviewedScratch=null,scratchTimer=null,scratchOwner=null,scratchPaused=false,metadataOpen=false,metadataDirty=false,templates=[],websitePreviewOpen=false,packageReviewId=null,clientOpen=false,clientDirty=false,mediaOpen=false,contributionOpen=false,contributionReviewId=null,inboxOpen=false,inboxReviewId=null;
const status=s=>{el('status').textContent=s;};
const saveState=s=>{el('save-state').textContent=s;};
function scratchState(message){el('scratch-state').textContent=message;el('metadata-scratch-state').textContent=message;}
function cancelScratch(){clearTimeout(scratchTimer);scratchTimer=null;}
function hasUnfinishedInput(){return dirty||metadataDirty||!!el('import-source').value.length;}
function currentMetadata(){
 return {title:el('release-title').value,updateType:el('release-update').value,classifications:[...el('release-classifications').querySelectorAll('input:checked')].map(c=>c.value)};
}
function scratchInput(){
 return {baseRevision:draft.draftRevision,changeId:dirty?selected?.id:null,patch:dirty?currentPatch():null,source:metadataDirty?'':el('import-source').value,format:el('import-format').value,...(metadataDirty?{metadata:currentMetadata()}:{})};
}
function sameScratch(s,input){
 return !!s&&!s.discarded&&s.baseRevision===input.baseRevision&&s.changeId===input.changeId&&JSON.stringify(s.patch)===JSON.stringify(input.patch)&&s.source===input.source&&(s.format??'plain-text-markdown')===input.format&&JSON.stringify(s.metadata)===JSON.stringify(input.metadata);
}
function scheduleScratch(){
 cancelScratch();
 if(!draft||!hasUnfinishedInput()||!el('auto-recovery').checked||scratchPaused)return;
 if(metadataDirty)scratchState('Unfinished patch details — recovery pending.');
 scratchTimer=setTimeout(()=>{
  if(busy){scheduleScratch();return;}
  void checkpointScratch();
 },800);
}
async function checkpointScratch(force=false){
 if(busy||!draft||(!force&&(scratchPaused||!el('auto-recovery').checked))||!hasUnfinishedInput())return;
 cancelScratch();busy=true;
 const id=draft.id,input=scratchInput();
 try{
  const {scratch:prior}=await api('/api/draft/'+id+'/scratch');
  if(prior&&!prior.discarded&&(scratchOwner?.id!==id||scratchOwner.generation!==prior.generation)){
   scratchPaused=true;scratchState('Earlier recovery copy found. Review it before replacing.');return;
  }
  let saved=prior;
  if(!sameScratch(prior,input)){
   const result=await api('/api/draft/'+id+'/scratch',{generation:prior?.generation??0,...input});saved=result.scratch;
  }
  scratchOwner={id,generation:saved.generation};scratchPaused=false;
  clearScratchReview();scratchState('Unfinished input protected locally.');
  // Typing may continue during the asynchronous checkpoint.
  if(JSON.stringify(scratchInput())!==JSON.stringify(input))scheduleScratch();
 }catch(e){
  scratchPaused=true;
  if(draft)scratchState('Recovery not saved — review or save manually.');
  status(e.message);
 }finally{busy=false;if(dirty&&!autoPaused&&!saveTimer)scheduleSave();}
}
function cancelSave(){clearTimeout(saveTimer);saveTimer=null;}
function setDirty(value){
 dirty=value;
 if(!value){cancelSave();saveState('Saved locally');}
 else saveState('Unsaved changes');
}
function scheduleSave(){
 cancelSave();
 if(!dirty||!selected||!el('autosave').checked||autoPaused)return;
 saveTimer=setTimeout(()=>{
  if(busy){scheduleSave();return;}
  if(!dirty||!selected||!el('autosave').checked||autoPaused)return;
  void runSave(true);
 },1200);
}
window.addEventListener('beforeunload',e=>{if(dirty||metadataDirty||clientDirty||mediaOpen||contributionOpen||(inboxOpen&&(el('inbox-source').value.trim()||el('inbox-file').files.length))||el('import-source').value.trim()){e.preventDefault();e.returnValue='';}});
function action(fn){return async e=>{e?.preventDefault();if(busy)return;busy=true;
 const controls=[...document.querySelectorAll('input,textarea,select')],states=controls.map(x=>x.disabled);
 controls.forEach(x=>x.disabled=true);
 try{await fn();}catch(err){status(err.message);}finally{controls.forEach((x,i)=>x.disabled=states[i]);busy=false;}};}
function updateRevisionButtons(){
 el('undo').disabled=!undoStack.length;el('redo').disabled=!redoStack.length;
}
function clearRevisionReview(){
 reviewedRevision=null;el('revision-preview').hidden=true;
 el('revision-summary').textContent='';el('revision-content').replaceChildren();
}
function closeRevisions(){
 clearRevisionReview();el('revision-select').replaceChildren();el('revision-panel').hidden=true;
}
function rememberMutation(previous){
 undoStack.push(previous);redoStack=[];closeRevisions();updateRevisionButtons();
}
function clearScratchReview(){
 reviewedScratch=null;el('scratch-review').hidden=true;el('scratch-summary').textContent='';
 el('scratch-fields').value='';el('scratch-source').value='';
}
function displayScratch(s){
 clearScratchReview();
 if(!s||s.discarded){status('No active recovery copy for this draft.');return;}
 reviewedScratch=s;
 const same=s.baseRevision===draft.draftRevision&&(!s.patch||draft.changes.some(c=>c.id===s.changeId));
 el('scratch-summary').textContent='Recovery copy '+s.generation+' · based on revision '+s.baseRevision+(same?'':' · older revision; review and copy text manually.');
 el('scratch-fields').value=s.metadata?JSON.stringify(s.metadata,null,2):s.patch?JSON.stringify(s.patch,null,2):'';
 if(s.metadata)el('scratch-summary').textContent+=' · Patch details';
 el('scratch-source').value=s.source;
 el('scratch-summary').textContent+=' · '+(s.format??'plain-text-markdown');
 el('apply-scratch').disabled=!same;el('scratch-review').hidden=false;
}
function clearImport(){cancelScratch();el('import-file').value='';el('import-format').value='plain-text-markdown';importReview=null;el('import-source').value='';el('import-sections').replaceChildren();el('import-review').hidden=true;}
function lockView(){
 closeInbox();
 closeContributions();closeMedia();closeClientFiles();
 clearPackageReview();el('package-file').value='';
 closeWebsitePreview();closeMetadata();
 cancelScratch();scratchOwner=null;scratchPaused=false;clearScratchReview();cancelSave();autoPaused=false;draft=null;selected=null;undoStack=[];redoStack=[];closeRevisions();updateRevisionButtons();setDirty(false);clearImport();el('session-warning').hidden=true;el('dashboard').hidden=true;el('editor').hidden=true;
 for(const id of ['changes','drafts','history','editor-title','editor-meta'])el(id).replaceChildren();
 for(const id of ['description','change-title','version','title','date','access-code'])el(id).value='';
 el('login').hidden=false;
}
async function api(url,body){
 const options=body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json','X-NAXX-Local':'1'},body:JSON.stringify(body)};
 const res=await fetch(url,options),data=await res.json();
 if(!res.ok){if(res.status===401&&url!=='/api/login'){
 const hadUnsaved=dirty||metadataDirty||clientDirty||mediaOpen||contributionOpen||(inboxOpen&&(el('inbox-source').value.trim()||el('inbox-file').files.length))||!!el('import-source').value.trim();
 lockView();throw Error(hadUnsaved?'Session expired. Saved revisions retained; unsaved input was not saved. Restart local manager.':'Session expired. Saved drafts retained. Restart local manager.');
 }throw Error(data.error||'Request failed');}
 return data;
}
function button(parent,label,fn){
 const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',action(fn));parent.append(b);return b;
}
function checkDirty(){if(inboxOpen)throw Error('Close the contribution inbox before switching.');if(contributionOpen)throw Error('Save or close the contribution panel before switching.');if(mediaOpen)throw Error('Save or close the media panel before switching.');if(clientOpen)throw Error('Save or close the client record before switching.');if(websitePreviewOpen)throw Error('Return to editing before switching drafts.');if(metadataOpen)throw Error('Save or discard patch details before switching.');if(dirty)throw Error('Save the selected change before switching.');}
function clearPackageReview(){
 packageReviewId=null;el('package-review').hidden=true;el('package-summary').textContent='';el('package-digest').textContent='';el('package-changes').replaceChildren();
}
function checkSwitch(){checkDirty();if(el('import-source').value.trim())throw Error('Import or discard the pasted notes before switching drafts.');}
function options(id,rows){
 const node=el(id);node.replaceChildren();
 for(const [value,label] of rows){const o=document.createElement('option');o.value=value;o.textContent=label;node.append(o);}
}
el('package-file').addEventListener('change',clearPackageReview);
el('cancel-package').addEventListener('click',action(async()=>{clearPackageReview();el('package-file').value='';status('Package review cancelled.');}));
el('review-package').addEventListener('click',action(async()=>{
 checkSwitch();clearPackageReview();
 const file=el('package-file').files[0];
 if(!file||!file.name.toLowerCase().endsWith('.zip')||file.size===0||file.size>8*1024*1024)throw Error('Choose a compatible ZIP up to 8 MiB.');
 const res=await fetch('/api/package-review',{method:'POST',headers:{'Content-Type':'application/zip','X-NAXX-Local':'1'},body:file});
 const p=await res.json();
 if(!res.ok){if(res.status===401)lockView();throw Error(p.error||'Package review refused.');}
 if(p.canPublish!==false||p.draft.draftRevision!==0)throw Error('Unexpected review state.');
 packageReviewId=p.reviewId;
 el('package-summary').textContent='Patch '+p.draft.version+' — '+p.draft.title+' · '+p.draft.entryDate+' · source revision '+p.sourceRevision+' · '+p.draft.changes.length+' changes';
 el('package-digest').textContent='SHA256: '+p.archiveSha256;
 const metaRelease=document.createElement('p');metaRelease.textContent=[p.draft.updateType,...p.draft.classifications].join(' · ');el('package-changes').append(metaRelease);
 for(const c of p.draft.changes){
  const detail=document.createElement('details'),heading=document.createElement('summary'),body=document.createElement('pre'),meta=document.createElement('p');
  heading.textContent=c.title;body.textContent=c.description;meta.textContent=[c.primaryCategoryId,c.updateType,c.changeType].join(' · ');detail.append(heading,meta,body);el('package-changes').append(detail);
 }
 for(const c of p.draft.clientFiles||[]){
  const detail=document.createElement('details'),heading=document.createElement('summary'),body=document.createElement('pre');
  heading.textContent='Client file: '+c.filename+' — unverified';body.textContent=JSON.stringify(c,null,2);detail.append(heading,body);el('package-changes').append(detail);
 }
 for(const item of p.draft.media||[]){
  const line=document.createElement('p');line.textContent='Private screenshot: '+item.filename+' · '+item.width+' × '+item.height+' · '+item.sha256+' · '+item.altText;el('package-changes').append(line);
 }
 for(const row of p.draft.contributions||[]){
  const detail=document.createElement('details'),heading=document.createElement('summary'),content=document.createElement('pre');
  heading.textContent='Pending contribution: '+row.contribution.contributorId+' — '+row.contribution.contributionId;content.textContent=JSON.stringify(row,null,2);detail.append(heading,content);el('package-changes').append(detail);
 }
 for(const error of p.draft.review.errors){const line=document.createElement('p');line.textContent=error;el('package-changes').append(line);}
 el('package-review').hidden=false;status('Private package reviewed. No draft has been created.');
}));
el('accept-package').addEventListener('click',action(async()=>{
 checkSwitch();if(!packageReviewId)throw Error('Review the package first.');
 const reviewId=packageReviewId;clearPackageReview();
 const d=await api('/api/package-accept',{reviewId});
 el('package-file').value='';show(d);await dashboard();status('Private package imported as a new local draft.');
}));
async function dashboard(){
 const data=await api('/api/dashboard');
 templates=data.templates;options('template-select',templates.map(t=>[t.id,t.label]));
 options('release-update',data.updateTypes);
 const classifications=el('release-classifications');classifications.replaceChildren();
 for(const value of data.releaseClassifications){
  const label=document.createElement('label'),input=document.createElement('input');
  label.className='inline-check';input.type='checkbox';input.value=value;label.append(input,document.createTextNode(' '+value));classifications.append(label);
 }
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
 cancelScratch();autoPaused=false;
 selected=draft.changes.find(c=>c.id===id)||null;
 el('edit-form').hidden=!selected;el('up').disabled=!selected;el('down').disabled=!selected;
 if(selected){el('change-title').value=selected.title;el('description').value=selected.description;el('category').value=selected.primaryCategoryId;el('update-type').value=selected.updateType;el('change-type').value=selected.changeType;}
 setDirty(false);
}
function show(d,id,mode='open'){
 closeContributions();closeMedia();closeClientFiles();
 closeWebsitePreview();closeMetadata();
 cancelScratch();clearScratchReview();
 if(!draft||draft.id!==d.id)clearImport();
 if(mode==='open'){cancelScratch();scratchOwner=null;scratchPaused=false;scratchState('Review any existing recovery copy before editing.');undoStack=[];redoStack=[];closeRevisions();}
 else if(mode==='mutation')rememberMutation(draft.draftRevision);
 updateRevisionButtons();
 draft=d;el('editor').hidden=false;el('editor-title').textContent='Patch '+d.version+' — '+d.title;
 el('editor-meta').textContent='Saved revision '+d.draftRevision+' · '+(d.historical?'Historical dates: '+d.historical.dates.join(' / '):d.entryDate)+' · Private draft';
 el('changes').replaceChildren();
 for(const c of d.changes){const item=button(el('changes'),c.title,async()=>{checkDirty();choose(c.id);});item.dataset.changeId=c.id;}
 choose(d.changes.some(c=>c.id===id)?id:d.changes[0]?.id);status('Draft opened locally.');
}
el('login-form').addEventListener('submit',action(async()=>{
 const code=el('access-code').value;el('access-code').value='';
 await api('/api/login',{code});el('login').hidden=true;el('dashboard').hidden=false;await dashboard();status('Local workspace unlocked.');
}));
el('create-form').addEventListener('submit',action(async()=>{
 checkSwitch();show(await api('/api/create',{version:el('version').value,title:el('title').value,entryDate:el('date').value}));await dashboard();
}));
function currentPatch(){
 return {title:el('change-title').value,description:el('description').value,primaryCategoryId:el('category').value,updateType:el('update-type').value,changeType:el('change-type').value};
}
async function runSave(automatic=false){
 if(busy||!selected||metadataOpen||websitePreviewOpen||clientOpen||mediaOpen||contributionOpen)return;
 cancelSave();
 if(!dirty){if(!automatic)status('No unsaved changes.');return;}
 if(!el('edit-form').checkValidity()){
  saveState('Complete the heading before saving.');
  if(!automatic)el('edit-form').reportValidity();
  return;
 }
 const id=selected.id,patch=currentPatch();
 busy=true;saveState('Saving locally…');
 try{
  const next=await api('/api/draft/'+draft.id+'/edit',{revision:draft.draftRevision,changeId:id,patch});
  clearScratchReview();rememberMutation(draft.draftRevision);draft=next;selected=next.changes.find(c=>c.id===id);
  // Do not replace focused inputs. Further typing during an in-flight save
  // must survive the response and be committed as another revision.
  el('editor-meta').textContent='Saved revision '+next.draftRevision+' · '+(next.historical?'Historical dates: '+next.historical.dates.join(' / '):next.entryDate)+' · Private draft';
  for(const item of el('changes').querySelectorAll('button'))if(item.dataset.changeId===id)item.textContent=selected.title;
  setDirty(JSON.stringify(currentPatch())!==JSON.stringify(patch));
  autoPaused=false;
  status(automatic?'Change autosaved privately.':'Change saved privately.');
 }catch(err){
  autoPaused=true;
  if(draft&&dirty)saveState('Not saved — retry Save change.');
  status(err.message);
 }finally{busy=false;if(dirty&&!autoPaused)scheduleSave();scheduleScratch();}
}
el('edit-form').addEventListener('input',e=>{if(e.target.id==='autosave')return;setDirty(true);scheduleSave();scheduleScratch();});
el('autosave').addEventListener('change',()=>{
 // Toggling preference is not a content edit.
 autoPaused=false;cancelSave();
 if(dirty&&el('autosave').checked)scheduleSave();
});
el('edit-form').addEventListener('submit',e=>{e.preventDefault();void runSave(false);});
document.addEventListener('keydown',e=>{
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'&&!el('editor').hidden&&!el('dashboard').hidden){
  e.preventDefault();if(websitePreviewOpen||contributionOpen)return;if(mediaOpen)el('media-form').requestSubmit();else if(clientOpen)el('client-form').requestSubmit();else if(metadataOpen)el('metadata-form').requestSubmit();else void runSave(false);
 }
});
function closeWebsitePreview(){
 websitePreviewOpen=false;document.body.classList.remove('runeforged-steel-ui');
 el('website-preview-panel').hidden=true;el('resourceGrid').replaceChildren();
 el('preview-notices').replaceChildren();el('preview-identity').textContent='';
 el('open-website-preview').hidden=false;el('website-preview-scope').disabled=false;el('open-metadata').hidden=false;el('editor-work').hidden=false;
}
function validPreviewId(id){
 return /^[A-Za-z0-9_-]+$/.test(id)||/^historical-(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){1,4}$/.test(id);
}
function installPreview(html){
 const template=document.createElement('template');template.innerHTML=html;
 const tags=new Set(['SECTION','NAV','H2','H3','P','DIV','A','SPAN','STRONG','ARTICLE','BUTTON','DETAILS','SUMMARY']);
 const attrs=new Set(['class','id','aria-label','href','type','data-patch-expand','open']);
 const ids=new Set();
 for(const n of template.content.querySelectorAll('*')){
  if(!tags.has(n.tagName))throw Error('Unexpected preview element.');
  for(const a of n.attributes)if(!attrs.has(a.name))throw Error('Unexpected preview attribute.');
  if(n.hasAttribute('id')){
   if(!validPreviewId(n.id)||ids.has(n.id)||document.getElementById(n.id))throw Error('Unexpected preview identifier.');
   ids.add(n.id);
  }
  if(n.hasAttribute('href')){
   const href=n.getAttribute('href');
   if(n.tagName!=='A'||!href.startsWith('#')||!validPreviewId(href.slice(1)))throw Error('Unexpected preview link.');
  }
  if(n.tagName==='BUTTON'&&(n.getAttribute('type')!=='button'||!['true','false'].includes(n.dataset.patchExpand)))throw Error('Unexpected preview button.');
 }
 for(const n of template.content.querySelectorAll('a[href]'))if(!ids.has(n.getAttribute('href').slice(1)))throw Error('Preview link target missing.');
 el('resourceGrid').replaceChildren(template.content);
}
el('resourceGrid').addEventListener('click',e=>{
 const anchor=e.target.closest('a[href]'),control=e.target.closest('[data-patch-expand]');
 if(anchor){
  e.preventDefault();const target=document.getElementById(anchor.getAttribute('href').slice(1));
  if(target&&el('resourceGrid').contains(target)){for(let node=target;node&&node!==el('resourceGrid');node=node.parentElement)if(node.tagName==='DETAILS')node.open=true;const detail=target.querySelector('details');if(detail)detail.open=true;target.scrollIntoView({block:'start'});}
 }
 if(control){const card=control.closest('.unified-release-card');if(card)for(const detail of card.querySelectorAll('.unified-change-details'))detail.open=control.dataset.patchExpand==='true';}
});
el('export-private').addEventListener('click',action(async()=>{
 checkSwitch();cancelScratch();cancelSave();
 const res=await fetch('/api/draft/'+draft.id+'/export',{method:'POST',headers:{'Content-Type':'application/json','X-NAXX-Local':'1'},body:JSON.stringify({revision:draft.draftRevision})});
 if(!res.ok){
  if(res.status===401){lockView();throw Error('Session expired. Restart local manager.');}
  const error=await res.json();throw Error(error.error||'Private export refused.');
 }
 const name='NAXX-private-'+draft.version+'-r'+draft.draftRevision+'.zip';
 if(res.headers.get('content-type')!=='application/zip'||res.headers.get('content-disposition')!=='attachment; filename="'+name+'"')throw Error('Unexpected private package response.');
 const digest=res.headers.get('x-naxx-package-sha256');
 const bytes=await res.arrayBuffer();
 if(bytes.byteLength>8*1024*1024||!digest||!/^[a-f0-9]{64}$/.test(digest))throw Error('Invalid private package size or digest.');
 const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
 if(hash!==digest)throw Error('Private package integrity failed.');
 const url=URL.createObjectURL(new Blob([bytes],{type:'application/zip'})),a=document.createElement('a');
 try{a.href=url;a.download=name;document.body.append(a);a.click();}
 finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 status('Private package download requested. Keep it local; publication remains disabled.');
}));
el('open-website-preview').addEventListener('click',action(async()=>{
 checkSwitch();cancelScratch();cancelSave();
 const scope=el('website-preview-scope').value;
 const p=await api('/api/draft/'+draft.id+'/preview',{revision:draft.draftRevision,scope});
 if(p.id!==draft.id||p.revision!==draft.draftRevision||p.canPublish!==false)throw Error('Preview identity mismatch.');
 installPreview(p.html);
 try{
  const root=el('resourceGrid').querySelector('#unified-patch-preview');
  if(!root||!p.search||!Array.isArray(p.search.changes)||!Array.isArray(p.search.releases))throw Error('Preview search unavailable.');
  for(const item of p.search.changes){
   const target=validPreviewId(item.target)&&document.getElementById(item.target);
   if(!target||!root.contains(target))throw Error('Preview search target missing.');
  }
  window.naxxPrivatePreviewSearch.mount(root,p.search,window.naxxPrivatePreviewSearch.match);
  // Text input already refreshes on input. Its blur/change must not rebuild the
  // clicked result between pointer-down and click. Keep select change handlers.
  root.querySelector('#patch-query').addEventListener('change',event=>event.stopPropagation());
 }catch(error){closeWebsitePreview();throw error;}
 el('preview-identity').textContent='Patch '+p.version+' — '+p.title+' · Saved revision '+p.revision+(p.scope==='archive'?' · '+p.releaseCount+' release archive':' · Selected patch');
 el('preview-notices').replaceChildren();
 const state=document.createElement('p');state.textContent=p.readyForPreview?'Draft validation passed. Publication unavailable.':'Draft incomplete — review validation before future publication.';el('preview-notices').append(state);
 for(const warning of [...p.limitations,...p.errors]){const line=document.createElement('p');line.textContent=warning;el('preview-notices').append(line);}
 websitePreviewOpen=true;document.body.classList.add('runeforged-steel-ui');
 el('editor-work').hidden=true;el('open-metadata').hidden=true;el('open-website-preview').hidden=true;el('website-preview-panel').hidden=false;
 status('Private saved-revision preview opened.');
}));
el('close-website-preview').addEventListener('click',action(async()=>{closeWebsitePreview();status('Returned to editing.');}));
function clearInboxReview(){
 inboxReviewId=null;el('inbox-review').hidden=true;el('inbox-digest').textContent='';el('inbox-content').textContent='';
}
function closeInbox(){
 inboxOpen=false;clearInboxReview();el('inbox-source').value='';el('inbox-file').value='';el('inbox-list').replaceChildren();el('inbox-panel').hidden=true;
}
async function refreshInbox(){
 const data=await api('/api/inbox');el('inbox-list').replaceChildren();
 for(const row of data.entries){
  const detail=document.createElement('details'),summary=document.createElement('summary'),content=document.createElement('pre');
  summary.textContent=row.contribution.contributorId+' — '+(row.assignment?'assigned to '+row.assignment.version:'unassigned')+' — pending review';
  content.textContent=JSON.stringify(row,null,2);detail.append(summary,content);
  if(!row.assignment&&data.drafts.length){
   const label=document.createElement('label'),select=document.createElement('select');
   select.setAttribute('aria-label','Destination patch for '+row.contribution.contributionId);
   label.textContent='Assign to saved patch (pending review only)';
   const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Choose patch';select.append(placeholder);
   for(const target of data.drafts){
    const option=document.createElement('option');option.value=target.id;option.textContent=target.version+' — '+target.title+' (revision '+target.draftRevision+')';select.append(option);
   }
   label.append(select);detail.append(label);
   button(detail,'Assign pending contribution',async()=>{
    if(!inboxOpen||el('inbox-source').value.trim()||el('inbox-file').files.length)throw Error('Save or discard the unsaved submission before assigning.');
    const target=data.drafts.find(d=>d.id===select.value);
    if(!target)throw Error('Choose the destination patch first.');
    const saved=await api('/api/inbox-assign',{contributionId:row.contribution.contributionId,sourceSha256:row.sourceSha256,draftId:target.id,revision:target.draftRevision});
    await api('/api/inbox-cancel',{});closeInbox();
    show(saved);await dashboard();status('Contribution assigned as pending review. Player-facing changes unchanged.');
   });
  }
  el('inbox-list').append(detail);
 }
 if(!data.entries.length)el('inbox-list').textContent='No unassigned submissions.';
}
el('open-inbox').addEventListener('click',action(async()=>{
 checkSwitch();cancelSave();cancelScratch();await refreshInbox();inboxOpen=true;el('inbox-panel').hidden=false;
}));
el('inbox-source').addEventListener('input',clearInboxReview);
el('inbox-file').addEventListener('change',clearInboxReview);
el('review-inbox').addEventListener('click',action(async()=>{
 if(!inboxOpen)return;
 clearInboxReview();
 const file=el('inbox-file').files[0],source=el('inbox-source').value;
 if(file&&source.trim())throw Error('Choose JSON or ZIP, not both.');
 let p;
 if(file){
  if(!file.name.toLowerCase().endsWith('.zip')||file.size===0||file.size>8*1024*1024)throw Error('Choose a compatible contribution ZIP up to 8 MiB.');
  const res=await fetch('/api/inbox-package-review',{method:'POST',headers:{'Content-Type':'application/zip','X-NAXX-Local':'1'},body:file});
  p=await res.json();
  if(!res.ok){if(res.status===401)lockView();throw Error(p.error||'Contribution package refused.');}
 }else p=await api('/api/inbox-review',{source});
 if(p.canPublish!==false)throw Error('Unexpected inbox review boundary.');
 inboxReviewId=p.reviewId;el('inbox-digest').textContent='Source SHA256: '+p.sourceSha256+(p.archiveSha256?' · Package SHA256: '+p.archiveSha256:'');
 el('inbox-content').textContent=JSON.stringify(p.contribution,null,2);el('inbox-review').hidden=false;
 status('Unassigned submission reviewed. Nothing saved.');
}));
el('accept-inbox').addEventListener('click',action(async()=>{
 if(!inboxOpen||!inboxReviewId)throw Error('Review the submission first.');
 const reviewId=inboxReviewId;clearInboxReview();
 await api('/api/inbox-accept',{reviewId});el('inbox-source').value='';el('inbox-file').value='';await refreshInbox();
 status('Contribution saved in private inbox, unassigned.');
}));
el('close-inbox').addEventListener('click',action(async()=>{
 await api('/api/inbox-cancel',{});closeInbox();status('Inbox closed. Unsaved submission discarded.');
}));
function clearContributionReview(){
 contributionReviewId=null;el('contribution-review').hidden=true;el('contribution-digest').textContent='';el('contribution-content').textContent='';
}
function closeContributions(){
 contributionOpen=false;clearContributionReview();el('contribution-source').value='';el('contribution-list').replaceChildren();
 el('contribution-panel').hidden=true;el('open-contributions').hidden=false;el('editor-work').hidden=false;
}
el('open-contributions').addEventListener('click',action(async()=>{
 checkSwitch();cancelSave();cancelScratch();
 el('contribution-list').replaceChildren();
 for(const row of draft.contributions||[]){
  const detail=document.createElement('details'),summary=document.createElement('summary'),content=document.createElement('pre');
  const events=(draft.contributionReviews||[]).filter(e=>e.contributionId===row.contribution.contributionId);
  const last=events.at(-1),state=!last||last.outcome==='reopened'?'pending-review':last.outcome;
  const cid=row.contribution.contributionId;
  const integrated=(draft.contributionIntegrations||[]).find(x=>x.contributionId===cid);
  const reviewIndex=(draft.contributionReviews||[]).findLastIndex(x=>x.contributionId===cid);
  const approvals=(draft.contributionApprovals||[]).filter(x=>x.contributionId===cid);
  const approvalIndex=(draft.contributionApprovals||[]).findLastIndex(x=>x.contributionId===cid&&x.reviewIndex===reviewIndex&&x.transferCount===draft.contributionTransferCount);
  summary.textContent=row.contribution.contributorId+' — '+(integrated?'integrated privately':state==='technical-reviewed'&&approvalIndex>=0?'locally authorized':state)+' — '+cid;
  content.textContent=JSON.stringify({submission:row,reviewHistory:events,authorizationHistory:approvals,integration:integrated||null},null,2);detail.append(summary,content);
  if(integrated){
   el('contribution-list').append(detail);continue;
  }
  if(state==='technical-reviewed'&&!draft.historical){
   const ready=row.contribution.testing.status==='reported-passed'&&row.contribution.dependencies.every(x=>x.status==='reported-complete')&&row.contribution.changes.every(x=>![x.primaryCategoryId,x.updateType,x.changeType].includes('unknown'));
   const guidance=document.createElement('p');
   guidance.textContent=!ready?'Blocked: reported testing, dependencies or classifications are incomplete.':approvalIndex>=0?'A local owner authorization record exists. Review the exact proposed player-facing text before integration.':'Record the owner decision reference and your independent review of the evidence. Imported authorizations do not count in this workspace.';
   detail.append(guidance);
   function field(text,control){const l=document.createElement('label');l.textContent=text;l.append(control);detail.append(l);}
   if(ready&&approvalIndex<0){
    const ref=document.createElement('input'),verification=document.createElement('textarea'),refs=document.createElement('textarea'),confirm=document.createElement('input');
    ref.maxLength=1000;verification.maxLength=4000;confirm.type='checkbox';
    ref.setAttribute('aria-label','Owner decision reference for '+cid);verification.setAttribute('aria-label','Independent verification note for '+cid);
    refs.setAttribute('aria-label','Authorization evidence for '+cid);confirm.setAttribute('aria-label','Confirm owner authorization for '+cid);
    field('Owner decision reference',ref);field('Independent verification findings (including dependencies and tests)',verification);field('Evidence references (one per line)',refs);field('I confirm the owner authorized private integration of this contribution. This is not publication or verified identity.',confirm);
    button(detail,'Record owner authorization',async()=>{
     if(!contributionOpen||el('contribution-source').value.trim())throw Error('Save or discard the unsaved submission first.');
     const authorization={contributionId:cid,sourceSha256:row.sourceSha256,ownerReference:ref.value,verificationNote:verification.value,evidenceReferences:refs.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),confirmed:confirm.checked};
     const next=await api('/api/draft/'+draft.id+'/contribution-authorize',{revision:draft.draftRevision,authorization});
     show(next,selected?.id,'mutation');status('Owner authorization recorded locally. No changes integrated or published.');
    });
   }else if(ready){
    const confirm=document.createElement('input');confirm.type='checkbox';confirm.setAttribute('aria-label','Confirm private integration for '+cid);
    field('Integrate only the submitted player-facing text into this saved private draft. Original evidence remains private. No publication.',confirm);
    button(detail,'Integrate into private draft',async()=>{
     if(!contributionOpen||el('contribution-source').value.trim())throw Error('Save or discard the unsaved submission first.');
     const integration={contributionId:cid,sourceSha256:row.sourceSha256,approvalIndex,confirmed:confirm.checked};
     const next=await api('/api/draft/'+draft.id+'/contribution-integrate',{revision:draft.draftRevision,integration});
     show(next,selected?.id,'mutation');status('Contribution integrated into private draft. Publication remains disabled.');
    });
   }
  }
  const choices=document.createElement('select'),note=document.createElement('textarea'),evidence=document.createElement('textarea');
  choices.setAttribute('aria-label','Technical decision for '+row.contribution.contributionId);
  note.setAttribute('aria-label','Review note for '+row.contribution.contributionId);note.maxLength=4000;
  evidence.setAttribute('aria-label','Evidence references for '+row.contribution.contributionId);
  const outcomes=state==='pending-review'?[['','Choose decision'],['technical-reviewed','Record technical review (not approval)'],['deferred','Defer'],['rejected','Reject']]:[['','Choose decision'],['reopened','Reopen for review']];
  for(const [value,text] of outcomes){const option=document.createElement('option');option.value=value;option.textContent=text;choices.append(option);}
  for(const [label,control] of [['Decision',choices],['Review findings or reason (required)',note],['Evidence references (one per line; required for technical review)',evidence]]){
   const l=document.createElement('label');l.textContent=label;l.append(control);detail.append(l);
  }
  button(detail,'Record review decision',async()=>{
   if(!contributionOpen||el('contribution-source').value.trim())throw Error('Save or discard the unsaved submission first.');
   if(!choices.value||!note.value.trim())throw Error('Choose a decision and enter a review note.');
   const decision={contributionId:row.contribution.contributionId,sourceSha256:row.sourceSha256,outcome:choices.value,note:note.value,evidenceReferences:evidence.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)};
   const next=await api('/api/draft/'+draft.id+'/contribution-decision',{revision:draft.draftRevision,decision});
   show(next,selected?.id,'mutation');status('Review decision recorded. No approval or patch content changes.');
  });
  el('contribution-list').append(detail);
 }
 contributionOpen=true;el('contribution-panel').hidden=false;el('editor-work').hidden=true;el('open-contributions').hidden=true;
}));
el('contribution-source').addEventListener('input',clearContributionReview);
el('review-contribution').addEventListener('click',action(async()=>{
 if(!contributionOpen)return;
 clearContributionReview();
 const p=await api('/api/draft/'+draft.id+'/contribution-review',{revision:draft.draftRevision,source:el('contribution-source').value});
 if(p.canPublish!==false)throw Error('Unexpected contribution review boundary.');
 contributionReviewId=p.reviewId;el('contribution-digest').textContent='SHA256: '+p.sourceSha256;
 el('contribution-content').textContent=JSON.stringify(p.contribution,null,2);el('contribution-review').hidden=false;
 status('Contribution reviewed privately. No patch changes saved.');
}));
el('accept-contribution').addEventListener('click',action(async()=>{
 if(!contributionOpen||!contributionReviewId)throw Error('Review the contribution first.');
 const reviewId=contributionReviewId;clearContributionReview();
 const next=await api('/api/draft/'+draft.id+'/contribution-accept',{revision:draft.draftRevision,reviewId});
 show(next,selected?.id,'mutation');status('Contribution saved as pending review. Player-facing changes unchanged.');
}));
el('close-contributions').addEventListener('click',action(async()=>{closeContributions();status('Contribution panel closed. Unsaved submission discarded.');}));
const mediaUrls=new Set();
function closeMedia(){
 for(const url of mediaUrls)URL.revokeObjectURL(url);
 mediaUrls.clear();
 mediaOpen=false;el('media-panel').hidden=true;el('open-media').hidden=false;
 el('media-file').value='';el('media-caption').value='';el('media-alt').value='';
 el('media-change').replaceChildren();el('media-list').replaceChildren();el('editor-work').hidden=false;
}
el('open-media').addEventListener('click',action(async()=>{
 checkSwitch();cancelSave();cancelScratch();
 if(!draft.changes.length)throw Error('Create a change before attaching screenshots.');
 options('media-change',draft.changes.map(c=>[c.id,c.title]));
 if(selected)el('media-change').value=selected.id;
 el('media-list').replaceChildren();
 for(const item of draft.media||[]){
  const detail=document.createElement('details'),heading=document.createElement('summary'),body=document.createElement('pre');
  heading.textContent=item.filename+' — '+item.width+' × '+item.height;
  const target=draft.changes.find(c=>c.id===item.changeId);
  body.textContent='Change: '+target?.title+'\nCaption: '+item.caption+'\nDescription: '+item.altText+'\nSHA256: '+item.sha256;
  detail.append(heading,body);
  const preview=document.createElement('div');
  preview.className='private-media-preview';
  let currentUrl=null;
  button(detail,'View saved screenshot',async()=>{
   if(!mediaOpen)return;
   if(currentUrl){URL.revokeObjectURL(currentUrl);mediaUrls.delete(currentUrl);currentUrl=null;}
   preview.replaceChildren();
   const res=await fetch('/api/draft/'+draft.id+'/media-view',{method:'POST',headers:{'Content-Type':'application/json','X-NAXX-Local':'1'},body:JSON.stringify({revision:draft.draftRevision,mediaId:item.id})});
   if(!res.ok){
    if(res.status===401){lockView();throw Error('Local session expired. Restart the manager.');}
    throw Error('Screenshot view refused. Reload the current draft.');
   }
   if(res.headers.get('content-type')!=='image/png'||res.headers.get('x-naxx-media-sha256')!==item.sha256)throw Error('Unexpected image response.');
   const bytes=await res.arrayBuffer();
   if(bytes.byteLength!==item.sizeBytes||bytes.byteLength>1024*1024)throw Error('Image size mismatch.');
   const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
   if(hash!==item.sha256)throw Error('Image checksum mismatch.');
   const url=URL.createObjectURL(new Blob([bytes],{type:'image/png'}));
   const img=document.createElement('img');img.alt=item.altText;img.src=url;
   try{await img.decode();if(img.naturalWidth!==item.width||img.naturalHeight!==item.height)throw Error('Image dimensions mismatch.');}
   catch(e){URL.revokeObjectURL(url);throw Error('Image could not be decoded safely.');}
   if(!mediaOpen||!preview.isConnected){URL.revokeObjectURL(url);return;}
   currentUrl=url;mediaUrls.add(url);preview.replaceChildren(img);
   status('Private screenshot displayed. No public image link.');
  });
  detail.append(preview);el('media-list').append(detail);
 }
 mediaOpen=true;el('media-panel').hidden=false;el('editor-work').hidden=true;el('open-media').hidden=true;
}));
el('media-form').addEventListener('submit',action(async()=>{
 if(!mediaOpen)return;
 const file=el('media-file').files[0];
 if(!file||file.size===0||file.size>1024*1024||!file.name.toLowerCase().endsWith('.png'))throw Error('Choose a nonempty PNG up to 1 MiB.');
 const changeId=el('media-change').value,bytes=new Uint8Array(await file.arrayBuffer());
 let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
 const patch={changeId,filename:file.name,caption:el('media-caption').value,altText:el('media-alt').value,data:btoa(binary)};
 const next=await api('/api/draft/'+draft.id+'/media-add',{revision:draft.draftRevision,patch});
 show(next,changeId,'mutation');status('Private screenshot saved. Publication disabled.');
}));
el('close-media').addEventListener('click',action(async()=>{closeMedia();status('Media panel closed. Unsaved fields discarded.');}));
const clientFields={'client-filename':'filename','client-version':'packageVersion','client-size':'sizeBytes','client-sha':'sha256','client-compatibility':'compatibility','client-requirement':'requirement','client-url':'downloadUrl','client-instructions':'instructions'};
function fillClientRecord(id){
 const record=(draft?.clientFiles||[]).find(c=>c.id===id);
 for(const [key,field] of Object.entries(clientFields))el(key).value=record?.[field]??(field==='requirement'?'unknown':'');
 el('client-local-file').value='';el('client-hash-state').textContent='No file inspected. Up to 128 MiB; larger files require an independently calculated checksum.';
 clientDirty=false;
}
function closeClientFiles(){
 clientOpen=false;clientDirty=false;el('client-panel').hidden=true;el('open-client-files').hidden=false;
 el('client-select').replaceChildren();fillClientRecord('');
 el('editor-work').hidden=false;
}
el('open-client-files').addEventListener('click',action(async()=>{
 checkSwitch();cancelScratch();cancelSave();
 const list=el('client-select');list.replaceChildren();
 const add=document.createElement('option');add.value='';add.textContent='Add a new MPQ record';list.append(add);
 for(const c of draft.clientFiles||[]){const option=document.createElement('option');option.value=c.id;option.textContent=c.filename+' — unverified';list.append(option);}
 list.dataset.previous='';fillClientRecord('');clientOpen=true;el('client-panel').hidden=false;el('editor-work').hidden=true;el('open-client-files').hidden=true;
}));
el('client-select').addEventListener('change',()=>{
 if(clientDirty){el('client-select').value=el('client-select').dataset.previous||'';status('Save or close the current record before selecting another.');return;}
 fillClientRecord(el('client-select').value);el('client-select').dataset.previous=el('client-select').value;
});
el('client-form').addEventListener('input',e=>{if(e.target.id!=='client-local-file')clientDirty=true;});
el('client-local-file').addEventListener('change',()=>{el('client-hash-state').textContent='File selected. Calculate to inspect its bytes locally.';});
el('client-calculate').addEventListener('click',action(async()=>{
 if(!clientOpen)return;
 const file=el('client-local-file').files[0],name=el('client-filename').value;
 const state=el('client-hash-state');
 if(!file)throw Error('Select an MPQ file first.');
 if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\.mpq$/i.test(file.name))throw Error('Invalid MPQ filename.');
 if(name&&name.toLowerCase()!==file.name.toLowerCase())throw Error('Selected filename does not match the client record.');
 if(file.size===0||file.size>128*1024*1024)throw Error('Select a nonempty file up to 128 MiB. For larger files use an independently calculated checksum.');
 if(!window.crypto?.subtle)throw Error('Local browser checksum support is unavailable.');
 state.textContent='Calculating locally…';
 try{
  const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
  const checksum=[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
  const expectedSize=el('client-size').value,expectedSha=el('client-sha').value;
  if((expectedSize!==''&&Number(expectedSize)!==file.size)||(expectedSha&&expectedSha!==checksum)){
   state.textContent='Mismatch — existing metadata retained. Review the selected file and expected values.';
   throw Error('File size or checksum differs from the record. Nothing replaced.');
  }
  if(!name)el('client-filename').value=file.name;
  el('client-size').value=String(file.size);el('client-sha').value=checksum;
  clientDirty=true;
  state.textContent='Local size and SHA-256 calculated. Save explicitly. Client record remains unverified.';
  status('Local file metadata calculated — no file uploaded.');
 }catch(err){
  if(state.textContent==='Calculating locally…')state.textContent='Calculation failed. Existing metadata retained.';
  throw err;
 }
}));

el('client-form').addEventListener('submit',action(async()=>{
 if(!clientOpen)return;
 const patch=Object.fromEntries(Object.entries(clientFields).map(([key,field])=>[field,el(key).value]));
 patch.sizeBytes=patch.sizeBytes===''?null:Number(patch.sizeBytes);patch.sha256=patch.sha256||null;
 const id=el('client-select').value;
 const next=await api('/api/draft/'+draft.id+(id?'/client-edit':'/client-add'),{revision:draft.draftRevision,...(id?{changeId:id}:{}),patch});
 show(next,selected?.id,'mutation');await dashboard();status('Private client file record saved — unverified.');
}));
el('close-client-files').addEventListener('click',action(async()=>{closeClientFiles();status('Client record closed. Unsaved fields discarded.');}));
function closeMetadata(){
 if(metadataOpen)cancelScratch();
 metadataOpen=false;metadataDirty=false;
 el('metadata-panel').hidden=true;el('editor-work').hidden=false;el('open-metadata').hidden=false;
 el('release-title').value='';el('release-update').value='';el('metadata-identity').textContent='';
 for(const c of el('release-classifications').querySelectorAll('input'))c.checked=false;
}
function openMetadata(fields=draft){
 cancelScratch();cancelSave();
 metadataOpen=true;metadataDirty=false;
 el('metadata-identity').textContent='Patch '+draft.version+' · '+(draft.historical?draft.historical.dates.join(' / '):draft.entryDate);
 el('release-title').value=fields.title;el('release-update').value=fields.updateType;
 for(const c of el('release-classifications').querySelectorAll('input'))c.checked=fields.classifications.includes(c.value);
 el('editor-work').hidden=true;el('metadata-panel').hidden=false;el('open-metadata').hidden=true;
 scratchState(el('auto-recovery').checked?'Automatic recovery enabled for unfinished details.':'Automatic recovery disabled. Protect details manually if needed.');
}
el('open-metadata').addEventListener('click',action(async()=>{checkSwitch();openMetadata();}));
el('metadata-form').addEventListener('input',()=>{metadataDirty=true;scheduleScratch();});
el('protect-metadata').addEventListener('click',()=>{if(metadataOpen&&metadataDirty)void checkpointScratch(true);});
el('metadata-form').addEventListener('submit',action(async()=>{
 if(!metadataOpen)return;
 const patch=currentMetadata();
 const id=selected?.id,next=await api('/api/draft/'+draft.id+'/release',{revision:draft.draftRevision,patch});
 show(next,id,'mutation');await dashboard();status('Patch details saved privately.');
}));
el('cancel-metadata').addEventListener('click',action(async()=>{closeMetadata();status('Unsaved patch details discarded.');}));
function formatDescription(kind){
 if(busy||!selected||metadataOpen)return;
 const field=el('description'),value=field.value,start=field.selectionStart,end=field.selectionEnd;
 const prefix={heading:'# ',subheading:'## ',bullet:'- ',plain:''}[kind];
 if(prefix===undefined)return;
 const from=start===0?0:value.lastIndexOf('\n',start-1)+1;
 const last=end>start&&value[end-1]==='\n'?end-1:end;
 const next=value.indexOf('\n',last),to=next===-1?value.length:next;
 const lines=value.slice(from,to).split('\n'),strip=line=>line.replace(/^(?:## |# |- )/,'');
 const result=lines.map(line=>line===''&&lines.length>1?'':prefix+strip(line)).join('\n');
 if(result===value.slice(from,to)){field.focus();return;}
 field.focus();field.setRangeText(result,from,to,'select');
 field.dispatchEvent(new Event('input',{bubbles:true}));
}
for(const control of document.querySelectorAll('[data-format]')){
 control.addEventListener('mousedown',e=>e.preventDefault());
 control.addEventListener('click',()=>formatDescription(control.dataset.format));
}
el('add').addEventListener('click',action(async()=>{
 checkDirty();const d=await api('/api/draft/'+draft.id+'/add',{revision:draft.draftRevision,patch:{title:'New change',description:''}});show(d,d.changes.at(-1).id,'mutation');
}));
for(const [id,offset] of [['up',-1],['down',1]])el(id).addEventListener('click',action(async()=>{
 checkDirty();if(!selected)return;const changeId=selected.id;
 show(await api('/api/draft/'+draft.id+'/move',{revision:draft.draftRevision,changeId,offset}),changeId,'mutation');
}));
el('load-import-file').addEventListener('click',action(async()=>{
 checkDirty();
 if(el('import-source').value.length)throw Error('Review or discard existing pasted notes before loading a file.');
 const file=el('import-file').files[0];
 if(!file)throw Error('Choose a local file first.');
 const extension=file.name.split('.').at(-1).toLowerCase(),formats={txt:'plain-text-markdown',md:'plain-text-markdown',markdown:'plain-text-markdown',json:'json',csv:'csv'};
 if(!Object.hasOwn(formats,extension))throw Error('Unsupported file extension.');
 if(file.size===0||file.size>2000000)throw Error('Choose a nonempty file up to 2 MB.');
 let source;
 try{source=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());}
 catch{throw Error('File must contain valid UTF-8 text.');}
 if(!source.trim()||source.includes('\u0000'))throw Error('File must contain nonempty text without NUL characters.');
 el('import-format').value=formats[extension];el('import-source').value=source;el('import-file').value='';
 el('import-source').dispatchEvent(new Event('input',{bubbles:true}));
 status('Local file loaded. Review before adding changes.');
}));
el('insert-template').addEventListener('click',action(async()=>{
 checkDirty();
 const t=templates.find(x=>x.id===el('template-select').value);
 if(!t)throw Error('Choose a template.');
 if(el('import-source').value.length)throw Error('Review or discard the existing pasted notes before inserting a template.');
 el('import-format').value='plain-text-markdown';el('import-source').value=t.source;
 el('import-source').dispatchEvent(new Event('input',{bubbles:true}));
 status('Template inserted privately. Replace bracketed prompts before reviewing.');
}));
el('import-source').addEventListener('input',()=>{importReview=null;el('import-review').hidden=true;el('import-sections').replaceChildren();scheduleScratch();});
el('import-format').addEventListener('change',()=>{importReview=null;el('import-review').hidden=true;el('import-sections').replaceChildren();scheduleScratch();});
el('discard-import').addEventListener('click',action(async()=>{clearImport();status('Pasted notes discarded; saved draft unchanged.');}));
el('preview-import').addEventListener('click',action(async()=>{
 checkDirty();
 const result=await api('/api/draft/'+draft.id+'/import-preview',{revision:draft.draftRevision,source:el('import-source').value,format:el('import-format').value});
 importReview=result.reviewId;el('import-sections').replaceChildren();
 for(const s of result.sections){const article=document.createElement('article'),heading=document.createElement('h4'),body=document.createElement('pre');heading.textContent=s.title;body.textContent=s.description;const meta=document.createElement('p');meta.textContent=[s.primaryCategoryId??'unknown',s.updateType??'unknown',s.changeType??'unknown'].join(' · ');article.append(heading,meta,body);el('import-sections').append(article);}
 el('import-review').hidden=false;status('Review the imported changes before adding them.');
}));
el('accept-import').addEventListener('click',action(async()=>{
 checkDirty();if(!importReview)throw Error('Review the import first.');
 const next=await api('/api/draft/'+draft.id+'/import-accept',{revision:draft.draftRevision,reviewId:importReview});
 clearImport();show(next,next.changes.at(-1)?.id,'mutation');status('Reviewed changes saved privately.');
}));
async function restoreSaved(sourceRevision,mode){
 checkSwitch();
 const before=draft.draftRevision,id=selected?.id;
 const next=await api('/api/draft/'+draft.id+'/restore',{revision:before,sourceRevision});
 if(mode==='undo'){undoStack.pop();redoStack.push(before);}
 else if(mode==='redo'){redoStack.pop();undoStack.push(before);}
 else{undoStack.push(before);redoStack=[];}
 closeRevisions();show(next,id,'restore');
 status(mode==='undo'?'Saved change undone.':mode==='redo'?'Saved change redone.':'Reviewed revision restored as a new save.');
}
el('undo').addEventListener('click',action(async()=>{if(undoStack.length)await restoreSaved(undoStack.at(-1),'undo');}));
el('redo').addEventListener('click',action(async()=>{if(redoStack.length)await restoreSaved(redoStack.at(-1),'redo');}));
el('show-revisions').addEventListener('click',action(async()=>{
 checkSwitch();clearRevisionReview();
 const data=await api('/api/draft/'+draft.id+'/history');
 if(data.currentRevision!==draft.draftRevision)throw Error('Draft changed elsewhere. Reopen before reviewing revisions.');
 options('revision-select',data.revisions.filter(r=>r.revision<draft.draftRevision).reverse().map(r=>[String(r.revision),'Revision '+r.revision+(r.valid?'':' — damaged')]));
 el('review-revision').disabled=!el('revision-select').options.length;
 el('revision-panel').hidden=false;status('Saved revision history opened.');
}));
el('revision-select').addEventListener('change',clearRevisionReview);
el('review-revision').addEventListener('click',action(async()=>{
 checkSwitch();clearRevisionReview();
 if(!el('revision-select').value)throw Error('Choose an earlier revision.');
 const revision=Number(el('revision-select').value),saved=await api('/api/draft/'+draft.id+'/snapshot',{revision});
 if(saved.id!==draft.id||saved.draftRevision!==revision)throw Error('Snapshot identity mismatch');
 el('revision-summary').textContent='Revision '+revision+' · '+saved.title+' · '+saved.changes.length+' changes';
 for(const c of saved.changes){
  const detail=document.createElement('details'),heading=document.createElement('summary'),body=document.createElement('pre');
  heading.textContent=c.title;body.textContent=c.description;detail.append(heading,body);el('revision-content').append(detail);
 }
 reviewedRevision={id:draft.id,current:draft.draftRevision,source:revision};
 el('revision-preview').hidden=false;status('Read-only revision preview ready.');
}));
el('restore-revision').addEventListener('click',action(async()=>{
 if(!reviewedRevision||reviewedRevision.id!==draft.id||reviewedRevision.current!==draft.draftRevision)throw Error('Review the revision again before restoring.');
 await restoreSaved(reviewedRevision.source,'review');
}));
el('close-revisions').addEventListener('click',action(async()=>{closeRevisions();}));
el('auto-recovery').addEventListener('change',()=>{cancelScratch();if(el('auto-recovery').checked)scheduleScratch();else scratchState('Automatic recovery disabled.');});
el('save-scratch').addEventListener('click',action(async()=>{
 if(!draft)return;
 if(!dirty&&!el('import-source').value.length)throw Error('No unfinished input to save.');
 const {scratch:prior}=await api('/api/draft/'+draft.id+'/scratch');
 if(prior&&!prior.discarded&&reviewedScratch?.generation!==prior.generation&&!(scratchOwner?.id===draft.id&&scratchOwner.generation===prior.generation)){
  displayScratch(prior);status('Review the existing recovery copy before saving a newer one. The old copy remains in storage.');return;
 }
 const input={generation:prior?.generation??0,...scratchInput()};
 const {scratch}=sameScratch(prior,input)?{scratch:prior}:await api('/api/draft/'+draft.id+'/scratch',input);
 scratchOwner={id:draft.id,generation:scratch.generation};scratchPaused=false;cancelScratch();scratchState('Unfinished input protected locally.');
 displayScratch(scratch);status('Recovery copy saved privately. Your patch revision is unchanged.');
}));
el('review-scratch').addEventListener('click',action(async()=>{
 const {scratch}=await api('/api/draft/'+draft.id+'/scratch');displayScratch(scratch);
 if(scratch&&!scratch.discarded)status('Recovery copy reviewed. Nothing has been imported or saved to the patch.');
}));
el('apply-scratch').addEventListener('click',action(async()=>{
 checkSwitch();const s=reviewedScratch;
 if(!s||s.id!==draft.id||s.baseRevision!==draft.draftRevision)throw Error('Recovery copy belongs to an earlier revision.');
 const fresh=await api('/api/draft/'+draft.id+'/scratch');
 if(!fresh.scratch||fresh.scratch.discarded||fresh.scratch.generation!==s.generation)throw Error('Recovery copy changed; review again.');
 if(s.metadata){
  // Restore into the editable form only; explicit save remains required.
  if(![...el('release-update').options].some(o=>o.value===s.metadata.updateType)||s.metadata.classifications.some(v=>![...el('release-classifications').querySelectorAll('input')].some(c=>c.value===v)))throw Error('Recovery classifications need manual review.');
  openMetadata(s.metadata);metadataDirty=true;scratchOwner={id:draft.id,generation:s.generation};scratchPaused=false;clearScratchReview();scratchState('Recovered patch details retained locally.');status('Recovery returned to patch details. Review and save when ready.');return;
 }
 if(s.patch){
  if(!draft.changes.some(c=>c.id===s.changeId))throw Error('Recovery change not found.');
  choose(s.changeId);
  el('change-title').value=s.patch.title;el('description').value=s.patch.description;
  el('category').value=s.patch.primaryCategoryId;el('update-type').value=s.patch.updateType;el('change-type').value=s.patch.changeType;
  el('autosave').checked=false;setDirty(true);autoPaused=true;
 }
 clearImport();el('import-source').value=s.source;el('import-format').value=s.format??'plain-text-markdown';scratchOwner={id:draft.id,generation:s.generation};scratchPaused=false;clearScratchReview();scratchState('Recovered input retained locally.');
 status('Recovery returned to editor. Review and save or import when ready.');
}));
el('discard-scratch').addEventListener('click',action(async()=>{
 const s=reviewedScratch;if(!s||s.id!==draft.id)throw Error('Review the recovery copy first.');
 await api('/api/draft/'+draft.id+'/scratch-discard',{generation:s.generation});
 cancelScratch();scratchOwner=null;scratchPaused=false;scratchState('Recovery copy archived.');
 clearScratchReview();status('Recovery copy archived; saved patch unchanged.');
}));
el('close-scratch').addEventListener('click',action(async()=>{clearScratchReview();}));
el('logout').addEventListener('click',action(async()=>{
 if(websitePreviewOpen)closeWebsitePreview();checkSwitch();await api('/api/logout',{});lockView();status('Workspace locked. Restart the local manager for a new access code.');
}));
setInterval(async()=>{
 if(el('dashboard').hidden||busy)return;
 try{
  const result=await api('/api/session');
  // Ignore an older poll response if the workspace was locked meanwhile.
  if(el('dashboard').hidden)return;
  const warn=result.remainingMs<=120000;
  el('session-warning').hidden=!warn;
  el('session-warning').textContent=warn?'Local session expires soon. Save or review pasted notes before locking.':'';
 }catch(e){status(e.message);}
},15000);

'use strict';
// Public controls use the existing Runeforged Steel classes. Checkbox groups
// avoid requiring Ctrl/Shift to select multiple entries on touch or keyboard.
function mountAdvanced(root,data,match,makeState){
 const doc=root.ownerDocument,win=doc.defaultView,codec=makeState(data);
 const panel=doc.createElement('section');
 panel.className='unified-search-panel';
 panel.setAttribute('aria-label','Search Patch Notes');
 panel.innerHTML='<h2>Find a change</h2><div class="unified-search-fields"><div class="unified-query-field"><label for="patch-query">Search Patch Notes</label><input id="patch-query" type="search" maxlength="240" placeholder="Search spells, quests, items and more"></div><div><label for="patch-scope">Search scope</label><select id="patch-scope"><option value="archive">All patches</option><option value="current">Selected patch</option></select></div><div><label for="patch-version">Selected patch</label><select id="patch-version"></select></div></div><details class="unified-advanced-search"><summary>Additional filters <span id="patch-filter-count"></span></summary><div id="patch-filter-groups" class="unified-search-fields"></div><p>Choose any number in a group. Different groups are combined.</p></details><div class="unified-search-actions"><p role="status" id="patch-count" class="unified-search-status"></p><button type="button" id="patch-clear" class="change-note-index-button" hidden>Clear filters</button></div><ul id="patch-results" hidden></ul><button type="button" id="patch-more" class="change-note-index-button" hidden>Load more changes</button>';
 root.prepend(panel);
 const get=id=>panel.querySelector('#'+id);
 for(const v of data.releases){const opt=doc.createElement('option');opt.value=v.id;opt.textContent=v.version;get('patch-version').append(opt);}
 const choices=[['categories','Category',data.categories],['updateTypes','Update type',data.updateTypes],['versions','Patch versions',data.releases.map(r=>[r.id,r.version])],['sections','Original section',[['Patches','Patches'],['Change Notes','Change Notes']]]];
 const boxes={};
 for(const [key,label,items] of choices){
  const field=doc.createElement('fieldset'),legend=doc.createElement('legend'),list=doc.createElement('div');
  field.className='unified-filter-group';legend.textContent=label;list.className='unified-filter-options';
  field.append(legend,list);boxes[key]=[];
  for(const [value,title] of items){
   const row=doc.createElement('label'),input=doc.createElement('input'),span=doc.createElement('span');
   input.type='checkbox';input.value=value;input.dataset.group=key;span.textContent=title;row.append(input,span);list.append(row);boxes[key].push(input);
  }
  get('patch-filter-groups').append(field);
 }
 let limit=20,typing=false,disposed=false;
 function state(){
  const s={query:get('patch-query').value,scope:get('patch-scope').value,current:get('patch-version').value};
  for(const [key,inputs] of Object.entries(boxes))s[key]=inputs.filter(i=>i.checked).map(i=>i.value);
  return codec.normalize(s);
 }
 function apply(s){
  get('patch-query').value=s.query;get('patch-scope').value=s.scope;get('patch-version').value=s.current||'';
  for(const [key,inputs] of Object.entries(boxes))for(const i of inputs)i.checked=s[key].includes(i.value);
  if(Object.keys(boxes).some(k=>s[k].length))panel.querySelector('details').open=true;
 }
 function sync(mode){
  const href=codec.write(win.location.href,state());
  if(href===win.location.href)return;
  win.history[mode](win.history.state,'',href);
  win.dispatchEvent(new win.Event('naxx-patch-search-state'));
 }
 function refresh(reset=true){
  if(disposed)return;
  if(reset)limit=20;
  const s=state(),count=Object.keys(boxes).reduce((n,k)=>n+s[k].length,0),active=!!s.query||s.scope==='current'||count>0;
  get('patch-version').disabled=s.scope!=='current';
  get('patch-filter-count').textContent=count?'('+count+')':'';
  get('patch-clear').hidden=!active;get('patch-more').hidden=true;
  const list=get('patch-results');list.replaceChildren();list.hidden=true;
  if(!active){get('patch-count').textContent='Search the archive or choose a patch version below.';return;}
  const results=match(data,s);
  get('patch-count').textContent=results.length+' matching changes';
  list.hidden=!results.length;
  for(const r of results.slice(0,limit)){
   const li=doc.createElement('li'),a=doc.createElement('a'),meta=doc.createElement('small'),url=new URL(win.location.href);
   url.hash=r.target;a.href=url.href;a.textContent=r.title;
   meta.textContent='Patch '+r.version+' · '+(data.categories.find(([id])=>id===r.category)?.[1]||'Unclassified')+(r.matchKind==='similar-title'?' · Similar title':'');
   a.append(meta);li.append(a);list.append(li);
  }
  get('patch-more').hidden=results.length<=limit;
 }
 function restore(){typing=false;apply(codec.read(win.location.href));refresh();}
 panel.addEventListener('input',e=>{
  if(e.target!==get('patch-query'))return;
  sync(typing?'replaceState':'pushState');typing=true;refresh();
 });
 // Do not rebuild search results on input blur: that loses pointer clicks.
 panel.addEventListener('focusout',e=>{if(e.target===get('patch-query'))typing=false;});
 panel.addEventListener('change',e=>{
  if(e.target.tagName!=='SELECT'&&!e.target.dataset.group)return;
  typing=false;sync('pushState');refresh();
 });
 get('patch-clear').addEventListener('click',()=>{
  typing=false;apply(codec.normalize());sync('pushState');refresh();get('patch-query').focus();
 });
 get('patch-more').addEventListener('click',()=>{limit+=20;refresh(false);});
 win.addEventListener('popstate',restore);
 restore();
 return ()=>{disposed=true;win.removeEventListener('popstate',restore);panel.remove();};
}
module.exports={mountAdvanced};

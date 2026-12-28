'use strict';
const {indexDisplay:payload}=require('./display-search.cjs');
function mount(root,data,matchChanges){
 const doc=root.ownerDocument;
 const panel=doc.createElement('section');
 panel.setAttribute('aria-label','Search Patch Notes');
 panel.className='unified-search-panel';
 panel.innerHTML='<h2>Find a change</h2><div class="unified-search-fields"><div class="unified-query-field"><label for="patch-query">Search Patch Notes</label><input id="patch-query" type="search" placeholder="Search spells, quests, items and more"></div><div><label for="patch-category">Category</label><select id="patch-category"><option value="">All categories</option></select></div><div><label for="patch-update-type">Update type</label><select id="patch-update-type"><option value="">All update types</option></select></div><div><label for="patch-scope">Search scope</label><select id="patch-scope"><option value="archive">All patches</option><option value="current">Selected patch</option></select></div></div><details class="unified-advanced-search"><summary>Additional filters</summary><div class="unified-search-fields"><div><label for="patch-version">Patch version</label><select id="patch-version"></select></div><div><label for="patch-section">Original section</label><select id="patch-section"><option value="">All sections</option><option>Patches</option><option>Change Notes</option></select></div></div></details><div class="unified-search-actions"><p role="status" id="patch-count" class="unified-search-status"></p><button type="button" id="patch-clear" class="change-note-index-button" hidden>Clear filters</button></div><ul id="patch-results" hidden></ul><button type="button" id="patch-more" class="change-note-index-button" hidden>Load more changes</button>';
 root.prepend(panel);
 const get=id=>panel.querySelector('#'+id);
 function option(id,value,label){const opt=doc.createElement('option');opt.value=value;opt.textContent=label;get(id).append(opt);}
 for(const v of data.releases)option('patch-version',v.id,v.version);
 for(const [id,label] of data.categories)option('patch-category',id,label);
 for(const [id,label] of data.updateTypes)option('patch-update-type',id,label);
 const defaultVersion=data.releases[0]?.id||'';
 let limit=20;
 function refresh(reset=true){
  if(reset)limit=20;
  const current=get('patch-scope').value==='current',version=get('patch-version').value,section=get('patch-section').value;
  const category=get('patch-category').value,updateType=get('patch-update-type').value;
  get('patch-version').disabled=!current;
  const query=get('patch-query').value.trim(),active=!!query||current||!!section||!!category||!!updateType;
  const list=get('patch-results');list.replaceChildren();list.hidden=true;
  get('patch-clear').hidden=!active;get('patch-more').hidden=true;
  if(!active){get('patch-count').textContent='Search the archive or choose a patch version below.';return;}
  const matches=matchChanges(data,{query,scope:current?'current':'archive',current:version,section:section||null,category,updateType});
  get('patch-count').textContent=matches.length+' matching changes';
  list.hidden=!matches.length;
  for(const r of matches.slice(0,limit)){
   const li=doc.createElement('li'),a=doc.createElement('a'),meta=doc.createElement('small');
   a.href='#'+r.target;a.textContent=r.title;
   meta.textContent='Patch '+r.version+' · '+(data.categories.find(([id])=>id===r.category)?.[1]||'Unclassified');
   a.append(meta);li.append(a);list.append(li);
  }
  get('patch-more').hidden=matches.length<=limit;
 }
 panel.addEventListener('input',event=>{if(event.target===get('patch-query'))refresh();});panel.addEventListener('change',event=>{if(event.target.tagName==='SELECT')refresh();});
 get('patch-more').addEventListener('click',()=>{limit+=20;refresh(false);});
 get('patch-clear').addEventListener('click',()=>{
  get('patch-query').value='';get('patch-scope').value='archive';get('patch-version').value=defaultVersion;
  for(const id of ['patch-section','patch-category','patch-update-type'])get(id).value='';
  refresh();get('patch-query').focus();
 });
 refresh();
}
module.exports={payload,mount};

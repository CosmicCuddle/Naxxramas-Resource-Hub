'use strict';
const {indexDisplay:payload}=require('./display-search.cjs');
function mount(root,data,matchRecords){
 const doc=root.ownerDocument;
 const panel=doc.createElement('section');
 panel.setAttribute('aria-label','Search Patch Notes');
 panel.className='unified-search-panel';
 panel.innerHTML='<h2>Find a change</h2><div class="unified-search-fields"><div class="unified-query-field"><label for="patch-query">Search Patch Notes</label><input id="patch-query" type="search" placeholder="Search spells, quests, items and more"></div><div><label for="patch-scope">Search scope</label><select id="patch-scope"><option value="archive">All patches</option><option value="current">Selected patch</option></select></div><div><label for="patch-version">Patch version</label><select id="patch-version"></select></div><div><label for="patch-section">Original section</label><select id="patch-section"><option value="">All sections</option><option>Patches</option><option>Change Notes</option></select></div></div><p role="status" id="patch-count" class="unified-search-status"></p><ul id="patch-results" hidden></ul>';
 root.prepend(panel);
 const get=id=>panel.querySelector('#'+id);
 for(const v of data.releases){const opt=doc.createElement('option');opt.value=v.id;opt.textContent=v.version;get('patch-version').append(opt);}
 function refresh(){
  const current=get('patch-scope').value==='current',version=get('patch-version').value,section=get('patch-section').value;
  get('patch-version').disabled=!current;
  const query=get('patch-query').value.trim(),active=!!query||current||!!section;
  const list=get('patch-results');list.replaceChildren();list.hidden=true;
  if(!active){get('patch-count').textContent='Search the archive or choose a patch version below.';return;}
  const matches=matchRecords(data,{query,scope:current?'current':'archive',current:version,section:section||null});
  get('patch-count').textContent=matches.length+' matching records';
  list.hidden=!matches.length;
  for(const r of matches){const li=doc.createElement('li'),a=doc.createElement('a');a.href='#'+r.target;a.textContent=r.title;li.append(a);list.append(li);}
 }
 panel.addEventListener('input',refresh);panel.addEventListener('change',refresh);refresh();
}
module.exports={payload,mount};

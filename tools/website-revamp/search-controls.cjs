'use strict';
const {indexDisplay:payload}=require('./display-search.cjs');
function mount(root,data,matchRecords){
 const doc=root.ownerDocument;
 const panel=doc.createElement('section');
 panel.setAttribute('aria-label','Search Patch Notes');
 panel.innerHTML='<label for="patch-query">Search Patch Notes</label><input id="patch-query" type="search"><label for="patch-scope">Search scope</label><select id="patch-scope"><option value="archive">All patches</option><option value="current">Selected patch</option></select><label for="patch-version">Patch version</label><select id="patch-version"></select><label for="patch-section">Original section</label><select id="patch-section"><option value="">All sections</option><option>Patches</option><option>Change Notes</option></select><p role="status" id="patch-count"></p><ul id="patch-results"></ul>';
 root.prepend(panel);
 const get=id=>panel.querySelector('#'+id);
 for(const v of data.releases){const opt=doc.createElement('option');opt.value=v.id;opt.textContent=v.version;get('patch-version').append(opt);}
 function refresh(){
  const current=get('patch-scope').value==='current',version=get('patch-version').value,section=get('patch-section').value;
  get('patch-version').disabled=!current;
  const matches=matchRecords(data,{query:get('patch-query').value,scope:current?'current':'archive',current:version,section:section||null});
  get('patch-count').textContent=matches.length+' matching records';
  const list=get('patch-results');list.replaceChildren();
  for(const r of matches){const li=doc.createElement('li'),a=doc.createElement('a');a.href='#'+r.target;a.textContent=r.title;li.append(a);list.append(li);}
 }
 panel.addEventListener('input',refresh);panel.addEventListener('change',refresh);refresh();
}
module.exports={payload,mount};

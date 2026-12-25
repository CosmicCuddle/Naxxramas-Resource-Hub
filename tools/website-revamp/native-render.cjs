'use strict';
const {display}=require('./approved-display.cjs');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function rich(text){
 return String(text).split(/\r?\n/).map(line=>{
  if(line.startsWith('# '))return '<h2>'+esc(line.slice(2))+'</h2>';
  if(line.startsWith('## '))return '<h3>'+esc(line.slice(3))+'</h3>';
  if(line.startsWith('- '))return '<div class="bullet rich-line">• '+esc(line.slice(2))+'</div>';
  return line?'<div class="rich-line">'+esc(line)+'</div>':'<div class="rich-blank-line"></div>';
 }).join('');
}
function render(d=display()){
 if(d.canPublish!==false)throw Error('Preview only');
 return '<section id="unified-patch-preview" aria-label="Patch Notes"><nav aria-label="Patch versions" class="change-note-index unified-archive-panel"><h2>Patch archive</h2><p>Browse by version</p><div class="unified-release-index">'+d.releases.map(v=>'<a class="change-note-index-button" href="#'+esc(v.releaseId)+'">Patch '+esc(v.version)+'</a>').join('')+'</div><p class="unified-archive-hint">Scroll for earlier patches.</p></nav><div class="unified-archive-content">'+d.releases.map(v=>'<section id="'+esc(v.releaseId)+'"><h2>Patch '+esc(v.version)+'</h2><p>'+esc(v.dates.join(' / '))+'</p>'+v.records.map(r=>{
 const head='<article class="card" id="'+esc(r.id)+'"><h2>'+esc(r.title)+'</h2>';
 if(r.displayReference)return head+'<p>Shared historical content: <a href="#'+esc(r.displayReference.recordId)+'">Patch 1.0.6.8</a></p></article>';
 const aliases=target=>r.aliases.filter(a=>a.target===target).map(a=>'<span class="legacy-anchor" id="'+esc(a.id)+'"></span>').join('');
 const index=r.indexId?aliases(r.indexId)+'<nav class="change-note-index" id="'+esc(r.indexId)+'" aria-label="Jump To"><div class="change-note-index-buttons">'+r.index.map(i=>'<a class="change-note-index-button" href="#'+esc(i.displayTarget)+'">'+esc(i.label)+'</a>').join('')+'</div></nav>':'';
 const body=r.sections.map(s=>{
 const group=(v.editorialGroups||[]).find(g=>g.sourceIds.includes(s.id));
 if(group){
  const first=group.sourceIds[0]===s.id;
  return '<section id="'+esc(s.id)+'">'+aliases(s.id)+(first?'<h2 id="'+esc(group.id)+'">'+esc(group.id==='warlock-wrack'?'Warlock — Wrack':'Shaman — Rockbiter Weapon')+'</h2>'+rich(group.text):'<p><a href="#'+esc(group.id)+'">See consolidated description</a></p>')+'<details><summary>Original historical text</summary>'+rich(s.text)+'</details></section>';
 }
 const repairs=r.reviewDestinations.filter(x=>x.sectionId===s.id).sort((a,b)=>a.offset-b.offset);
 let body='',start=0;
 for(const x of repairs){
  if(x.offset<start||x.offset>s.text.length)throw Error('Invalid repair offset');
  body+=rich(s.text.slice(start,x.offset))+'<span class="legacy-anchor" id="'+esc(x.id)+'"></span>';
  start=x.offset;
 }
 body+=rich(s.text.slice(start));
 return '<section id="'+esc(s.id)+'">'+aliases(s.id)+body+'</section>';
 }).join('');
 return head+index+'<div class="rich">'+body+'</div>'+r.downloads.map(x=>'<p>Historical download (disabled): '+esc(x.name)+'</p>').join('')+'</article>';
 }).join('')+'</section>').join('')+'</div></section>';
}
module.exports={render,rich,esc};

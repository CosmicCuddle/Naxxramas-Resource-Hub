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
 return '<section id="unified-patch-preview" aria-label="Patch Notes"><h1>Patch Notes</h1><nav aria-label="Patch versions" class="change-note-index"><div class="unified-release-index">'+d.releases.map(v=>'<a class="change-note-index-button" href="#'+esc(v.releaseId)+'">Patch '+esc(v.version)+'</a>').join('')+'</div></nav>'+d.releases.map(v=>'<section id="'+esc(v.releaseId)+'"><h2>Patch '+esc(v.version)+'</h2><p>'+esc(v.dates.join(' / '))+'</p>'+v.records.map(r=>{
 const head='<article class="card" id="'+esc(r.id)+'"><h2>'+esc(r.title)+'</h2>';
 if(r.displayReference)return head+'<p>Shared historical content: <a href="#'+esc(r.displayReference.recordId)+'">Patch 1.0.6.8</a></p></article>';
 const index=r.indexId?'<nav class="change-note-index" id="'+esc(r.indexId)+'" aria-label="Jump To"><div class="change-note-index-buttons">'+r.index.map(i=>'<a class="change-note-index-button" href="#'+esc(i.displayTarget)+'">'+esc(i.label)+'</a>').join('')+'</div></nav>':'';
 const body=r.sections.map(s=>'<section id="'+esc(s.id)+'">'+r.reviewDestinations.filter(x=>x.sectionId===s.id).map(x=>'<span id="'+esc(x.id)+'"></span>').join('')+rich(s.text)+'</section>').join('');
 return head+index+'<div class="rich">'+body+'</div>'+r.downloads.map(x=>'<p>Historical download (disabled): '+esc(x.name)+'</p>').join('')+'</article>';
 }).join('')+'</section>').join('')+'</section>';
}
module.exports={render,rich,esc};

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
function changeSection(s,aliases,body){
 const title=s.heading||'Introduction and context';
 return '<section class="unified-change-section" id="'+esc(s.id)+'">'+aliases+'<details class="unified-change-details" open><summary>'+esc(title)+'</summary><div class="unified-change-body">'+body+'</div></details></section>';
}
function releaseIndex(v){
 const records=v.records.filter(r=>!r.displayReference&&r.indexId);
 if(!records.length)return '';
 const aliases=records.map(r=>'<span class="unified-source-index-anchor" id="'+esc(r.indexId)+'"></span>'+r.aliases.filter(a=>a.target===r.indexId).map(a=>'<span class="legacy-anchor" id="'+esc(a.id)+'"></span>').join('')).join('');
 const links=records.flatMap(r=>r.index).map(i=>'<a class="change-note-index-button" href="#'+esc(i.displayTarget)+'">'+esc(i.label)+'</a>').join('');
 return '<nav class="change-note-index unified-release-heading-nav" aria-label="Jump To">'+aliases+'<span class="change-note-index-label">Jump to a change</span><div class="change-note-index-buttons unified-heading-index">'+links+'</div></nav>';
}
function releaseNavigation(releases,i){
 const link=(v,label)=>v?'<a class="change-note-index-button" href="#'+esc(v.releaseId)+'">'+label+' · '+esc(v.version)+'</a>':'';
 return '<nav class="unified-release-navigation" aria-label="Patch navigation">'+link(releases[i-1],'Newer patch')+'<a class="change-note-index-button" href="#unified-patch-preview">Back to top</a>'+link(releases[i+1],'Older patch')+'</nav>';
}
function render(d=display()){
 if(d.canPublish!==false)throw Error('Preview only');
 const year=v=>[...new Set(v.dates.map(date=>/^\d{4}/.exec(date)?.[0]||'Unknown year'))].join(' / ');
 return '<section id="unified-patch-preview" aria-label="Patch Notes"><nav aria-label="Patch versions" class="change-note-index unified-archive-panel"><h2>Patch archive</h2><p>Browse by year and version</p><div class="unified-release-index">'+d.releases.map((v,i)=>'<a class="change-note-index-button" href="#'+esc(v.releaseId)+'"><span>'+esc(year(v))+' · Patch '+esc(v.version)+'</span>'+(i===0?'<strong class="unified-latest-label">Latest patch</strong>':'')+'</a>').join('')+'</div><p class="unified-archive-hint">Scroll for earlier patches.</p></nav><div class="unified-archive-content">'+d.releases.map((v,i)=>(i===0||year(v)!==year(d.releases[i-1])?'<h2 class="unified-year-heading">'+esc(year(v))+'</h2>':'')+'<section id="'+esc(v.releaseId)+'">'+(i===0?'<span class="unified-latest-kicker">Latest patch</span>':'')+'<article class="card unified-release-card"><h2>Patch '+esc(v.version)+'</h2><p class="unified-release-date">'+esc(v.dates.join(' / '))+'</p>'+releaseIndex(v)+'<div class="unified-expand-controls"><button type="button" data-patch-expand="true" class="change-note-index-button">Expand all changes</button><button type="button" data-patch-expand="false" class="change-note-index-button">Collapse all changes</button></div>'+v.records.map(r=>{
 const head='<section class="unified-source-content" id="'+esc(r.id)+'">';
 if(r.displayReference)return head+'<p>Shared historical content: <a href="#'+esc(r.displayReference.recordId)+'">Patch 1.0.6.8</a></p><p class="unified-source-reference">Historical source: '+esc(r.title)+'</p></section>';
 const aliases=target=>r.aliases.filter(a=>a.target===target).map(a=>'<span class="legacy-anchor" id="'+esc(a.id)+'"></span>').join('');

 const body=r.sections.map(s=>{
 const group=(v.editorialGroups||[]).find(g=>g.sourceIds.includes(s.id));
 if(group){
  const first=group.sourceIds[0]===s.id;
  return changeSection(s,aliases(s.id),(first?'<h2 id="'+esc(group.id)+'">'+esc(group.id==='warlock-wrack'?'Warlock — Wrack':'Shaman — Rockbiter Weapon')+'</h2>'+rich(group.text):'<p><a href="#'+esc(group.id)+'">See consolidated description</a></p>')+'<details><summary>Original historical text</summary>'+rich(s.text)+'</details>');
 }
 const repairs=r.reviewDestinations.filter(x=>x.sectionId===s.id).sort((a,b)=>a.offset-b.offset);
 let body='',start=0;
 for(const x of repairs){
  if(x.offset<start||x.offset>s.text.length)throw Error('Invalid repair offset');
  body+=rich(s.text.slice(start,x.offset))+'<span class="legacy-anchor" id="'+esc(x.id)+'"></span>';
  start=x.offset;
 }
 body+=rich(s.text.slice(start));
 return changeSection(s,aliases(s.id),body);
 }).join('');
 return head+'<div class="rich">'+body+'</div>'+r.downloads.map(x=>'<p>Historical download (disabled): '+esc(x.name)+'</p>').join('')+'<p class="unified-source-reference">Historical source: '+esc(r.title)+'</p></section>';
 }).join('')+releaseNavigation(d.releases,i)+'</article></section>').join('')+'</div></section>';
}
module.exports={render,rich,esc};

'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {render,rich,esc}=require('./native-render.cjs');
const html=render();
test('seven release anchors, seven unified cards and twelve preserved source destinations',()=>{
 assert.equal((html.match(/<section id="historical-/g)||[]).length,7);
 assert.equal((html.match(/<article class="card unified-release-card"/g)||[]).length,7);
 assert.equal((html.match(/<section class="unified-source-content"/g)||[]).length,12);
 assert.equal((html.match(/aria-label="Patch navigation"/g)||[]).length,7);
 const {display}=require('./approved-display.cjs');
 for(const v of display().releases)for(const r of v.records)assert.ok(html.includes('id="'+r.id+'"'),r.id);
});
test('native rich text classes and escaped markup',()=>{
 assert.equal(rich('# Heading\n## Sub\n- <script>\n'),'<h2>Heading</h2><h3>Sub</h3><div class="bullet rich-line">• &lt;script&gt;</div><div class="rich-blank-line"></div>');
 assert.equal(esc('"&\''),'&quot;&amp;&#39;');
});
test('duplicate record links to canonical body',()=>assert.ok(html.includes('href="#rmtvv1z9ifcoa"')));
test('all rendered IDs unique and local links resolve',()=>{
 const ids=[...html.matchAll(/ id="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(new Set(ids).size,ids.length);
 for(const m of html.matchAll(/ href="#([^"]+)"/g))assert.ok(ids.includes(m[1]),m[1]);
});
test('no active external links or executable markup',()=>{
 assert.ok(!/<script\b|href="https?:/i.test(html));
 assert.ok(html.includes('Historical download (disabled)'));
});
test('publication bypass rejected',()=>assert.throws(()=>render({canPublish:true})));

test('all 338 historical aliases are rendered',()=>{
 const {project}=require('./preview-projection.cjs');
 const aliases=project().releases.flatMap(v=>v.records.flatMap(r=>r.aliases));
 assert.equal(aliases.length,338);
 for(const a of aliases)assert.ok(html.includes('id="'+a.id+'"'),a.id);
});
test('all three repaired destinations are rendered',()=>{
 const {project}=require('./preview-projection.cjs');
 const repairs=project().releases.flatMap(v=>v.records.flatMap(r=>r.reviewDestinations));
 assert.equal(repairs.length,3);
 for(const x of repairs)assert.ok(html.includes('id="'+x.id+'"'),x.id);
});

test('approved consolidated descriptions appear once with original text retained',()=>{
 const editorial=require('./pilot-editorial.json');
 for(const g of editorial.groups){
  assert.equal(html.split('id="'+g.id+'"').length-1,1);
  assert.ok(html.includes(esc(g.text)));
  for(const id of g.sourceIds)assert.ok(html.includes('id="'+id+'"'));
 }
 assert.equal((html.match(/<summary>Original historical text<\/summary>/g)||[]).length,11);
});

test('every historical display section has expandable content and all seven releases have controls',()=>{
 const {display}=require('./approved-display.cjs');
 const sections=display().releases.flatMap(v=>v.records.flatMap(r=>r.sections));
 assert.equal((html.match(/class="unified-change-details" open/g)||[]).length,sections.length);
 assert.equal((html.match(/data-patch-expand="true"/g)||[]).length,7);
 assert.equal((html.match(/data-patch-expand="false"/g)||[]).length,7);
 for(const s of sections)assert.ok(html.includes('class="unified-change-section" id="'+s.id+'"'),s.id);
});

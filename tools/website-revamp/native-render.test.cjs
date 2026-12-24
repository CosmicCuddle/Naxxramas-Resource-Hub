'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {render,rich,esc}=require('./native-render.cjs');
const html=render();
test('seven release anchors and twelve cards',()=>{
 assert.equal((html.match(/<section id="historical-/g)||[]).length,7);
 assert.equal((html.match(/<article class="card"/g)||[]).length,12);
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

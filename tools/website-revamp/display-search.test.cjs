'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {display}=require('./approved-display.cjs');
const {searchDisplay}=require('./display-search.cjs');
const d=display();
test('all records discoverable',()=>assert.equal(searchDisplay(d).length,12));
test('old version resolves to canonical record',()=>{
 const r=searchDisplay(d,{scope:'current',current:'historical-1.0.6.7'}).find(r=>r.recordId==='rmtvuqejea1a5');
 assert.equal(r.target,'rmtvv1z9ifcoa');
});
test('canonical text searchable through old reference',()=>{
 const r=d.releases.flatMap(v=>v.records).find(r=>r.id==='rmtvv1z9ifcoa');
 const word=r.sections[0].text.match(/[a-zA-Z]{5,}/)[0];
 assert.ok(searchDisplay(d,{query:word,scope:'current',current:'historical-1.0.6.7'}).some(x=>x.recordId==='rmtvuqejea1a5'));
});
test('approved editorial text searchable',()=>assert.ok(searchDisplay(d,{query:'Wrack Shadow Mastery',scope:'current',current:'historical-1.0.6.8.4'}).length));
test('no matches returns empty results',()=>assert.deepEqual(searchDisplay(d,{query:'ZZZ_FIXTURE_NOT_PRESENT'}),[]));

test('individual change targets are public, stable and resolve in rendered archive',()=>{
 const {indexChanges,matchChanges}=require('./change-search.cjs');
 const {render}=require('./native-render.cjs');
 const data=indexChanges(d),html=render(d);
 assert.ok(data.changes.length>300);
 assert.equal(new Set(data.changes.map(c=>c.releaseId+':'+c.target)).size,data.changes.length);
 for(const c of data.changes)assert.ok(html.includes('id="'+c.target+'"'),c.target);
 const wrack=matchChanges(data,{query:'Wrack Shadow Mastery',scope:'current',current:'historical-1.0.6.8.4',category:'classes-abilities',updateType:'server-client'});
 assert.equal(wrack[0].target,'warlock-wrack');
 const pilot=matchChanges(data,{scope:'current',current:'historical-1.0.6.8.4',category:'classes-abilities',updateType:'server-client'});
 assert.deepEqual(pilot.map(x=>x.target).sort(),['shaman-rockbiter','warlock-wrack']);
 assert.ok(matchChanges(data,{category:'unknown',updateType:'unknown'}).length>300);
 assert.equal(data.changes.filter(c=>c.category!=='unknown').length,2);
 assert.equal(data.changes.filter(c=>c.updateType!=='unknown').length,2);
 assert.deepEqual(matchChanges(data,{query:'ZZZ_FIXTURE_NOT_PRESENT'}),[]);
});

test('multiword search is tokenized and stable target IDs are searchable',()=>{
 const {matchChanges}=require('./change-search.cjs');
 const data={categories:[],updateTypes:[],changes:[{releaseId:'fixture',version:'1.0.0.0.1',title:'Wrack',target:'wrack-fixture',sections:['Patches'],category:'unknown',updateType:'unknown',haystack:'wrack-fixture shadow talent mastery'}]};
 assert.equal(matchChanges(data,{query:'shadow mastery'})[0].target,'wrack-fixture');
 assert.equal(matchChanges(data,{query:'wrack-fixture'})[0].target,'wrack-fixture');
 assert.equal(matchChanges(data,{query:'mastery shadow'})[0].target,'wrack-fixture');
});

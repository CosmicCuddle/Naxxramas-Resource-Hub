'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {searchState}=require('./search-url-state.cjs');
const data={categories:[['general','General'],['unknown','Unknown']],updateTypes:[['server','Server'],['client','Client']],releases:[{id:'r2',version:'1.0.6.8.4'},{id:'r1',version:'1.0.6.7'}]};
const codec=searchState(data),base='https://offline.invalid/Naxxramas-Resource-Hub/patch-notes/?native=keep#old-anchor';
test('multi-selection URL state round-trips and preserves native parameters and fragment',()=>{
 const s=codec.normalize({query:'spell id 14251',scope:'current',current:'r1',categories:['unknown','general'],updateTypes:['server','client'],versions:['r1','r2'],sections:['Patches','Change Notes']});
 const href=codec.write(base,s),u=new URL(href);
 assert.deepEqual(codec.read(href),s);
 assert.equal(u.searchParams.get('native'),'keep');assert.equal(u.hash,'#old-anchor');
 assert.equal(codec.write(href,s),href);
 assert.equal(codec.write(href,{}),base);
});
test('invalid and repeated URL values normalize without inventing classification or losing valid state',()=>{
 const href=base.replace('#','&pn-category=invalid&pn-category=unknown&pn-category=unknown&pn-version=r1&pn-scope=current&pn-current=gone#');
 const s=codec.read(href);
 assert.deepEqual(s.categories,['unknown']);assert.deepEqual(s.versions,['r1']);assert.equal(s.current,'r2');
 assert.equal(s.scope,'current');assert.equal(s.query,'');
 assert.equal(codec.normalize({query:'x'.repeat(1000)}).query.length,240);
 assert.equal(codec.normalize({query:Array(30).fill('word').join(' ')}).query.split(' ').length,20);
});
test('browser history URL snapshots retain independent filter selections',()=>{
 const first=codec.write(base,{query:'Riposte',categories:['general']});
 const second=codec.write(first,{query:'DM',versions:['r1']});
 assert.equal(codec.read(first).query,'Riposte');assert.deepEqual(codec.read(first).categories,['general']);
 assert.equal(codec.read(second).query,'DM');assert.deepEqual(codec.read(second).versions,['r1']);assert.deepEqual(codec.read(second).categories,[]);
});

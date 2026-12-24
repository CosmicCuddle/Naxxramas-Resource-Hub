'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {legacyDestination}=require('./legacy-route.cjs');
const root='https://offline.invalid/Naxxramas-Resource-Hub/';
test('both historical routes preserve fragment',()=>{
 for(const path of ['patches/','change-notes/','patches/index.html','change-notes/index.html'])assert.equal(legacyDestination(root+path+'#resource-example-section-1'),root+'patch-notes/#resource-example-section-1');
});
test('root section links preserve other parameters and fragment',()=>{
 for(const section of ['Patches','Change Notes'])assert.equal(legacyDestination(root+'?section='+encodeURIComponent(section)+'&view=archive#example'),root+'patch-notes/?view=archive#example');
});
test('unrelated and canonical routes remain untouched',()=>{
 for(const path of ['','optional-patches/','patch-notes/','?section=Optional%20Patches','rules/','patches/other.html'])assert.equal(legacyDestination(root+path),null);
});
test('preserves origin and rejects credential URLs',()=>{
 assert.equal(legacyDestination('http://localhost:8080/Naxxramas-Resource-Hub/patches/'),'http://localhost:8080/Naxxramas-Resource-Hub/patch-notes/');
 assert.equal(legacyDestination('https://user:pass@offline.invalid/Naxxramas-Resource-Hub/patches/'),null);
});

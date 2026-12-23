'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {generate}=require('./unified-pilot.cjs');
const {integrate}=require('./pilot-editorial.cjs');
const draft=require('./pilot-editorial.json');
const release=generate(),result=integrate(release);
test('editorial integration preserves all original data and aliases',()=>{
 assert.deepEqual(result.groups.map(({editorial,...g})=>g),release.groups);
 assert.deepEqual(result.originalRecords,release.originalRecords);
 assert.deepEqual(result.aliases,release.aliases);
 assert.deepEqual(result.indexes,release.indexes);
});
test('exactly two review-only editorial groups',()=>{
 assert.deepEqual(result.groups.filter(g=>g.editorial).map(g=>g.editorial.sourceIds.length),[4,7]);
 assert.equal(result.canPublish,false);
});
for(const [name,change] of [
 ['missing source',d=>d.groups[0].sourceIds.pop()],
 ['duplicate source',d=>d.groups[0].sourceIds.push(d.groups[0].sourceIds[0])],
 ['unknown group',d=>d.groups[0].id='unknown'],
 ['empty description',d=>d.groups[0].text=' '],
 ['publication bypass',d=>d.canPublish=true]
])test('reject '+name,()=>{const d=structuredClone(draft);change(d);assert.throws(()=>integrate(release,d));});

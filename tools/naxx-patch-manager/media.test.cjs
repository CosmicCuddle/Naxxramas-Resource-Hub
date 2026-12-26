'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),m=require('./draft-model.cjs'),{png}=require('./media-fixture.cjs');
const {inspectPNG}=require('./media.cjs'),{exportSavedRevision,inspectSavedRevision}=require('./private-export.cjs'),{validatePrivatePackage}=require('./private-package.cjs');
const draft=()=>m.addChange(m.createDraft({version:'99.0.0.0.1',title:'Fixture',entryDate:'2026-12-26'}),0,{title:'Synthetic change'});
function input(d){return {changeId:d.changeIds[0],filename:'fixture.png',caption:'Synthetic',altText:'Two by two synthetic image',data:png().toString('base64')};}
test('bounded PNG validator rejects malformed data and unsupported chunks',()=>{
 assert.deepEqual([inspectPNG(png()).width,inspectPNG(png()).height],[2,2]);
 const corrupt=png();corrupt[30]^=1;
 for(const b of [Buffer.from('<svg/>'),corrupt,png({width:4097}),png({color:3}),png({filter:5}),png({extra:true}),png({tail:true})])assert.throws(()=>inspectPNG(b));
});
test('private media is change-bound, revisioned, integrity checked and preserved in ZIP',()=>{
 const d=draft(),b=m.addMedia(d,1,input(d)),item=b.media[0];
 assert.equal(d.media,undefined);assert.equal(item.visibility,'private');
 assert.equal(item.changeId,d.changeIds[0]);assert.equal(item.sha256,inspectPNG(png()).sha256);
 assert.ok(m.reviewDraft(b).errors.includes('Private media requires separate publication review'));
 const e=exportSavedRevision(b),p=validatePrivatePackage(e.zip);
 assert.deepEqual(p.files.get('media/'+item.id+'.png'),png());
 assert.equal(p.release.media[0].data,undefined);
 const rebuilt=inspectSavedRevision(e.zip).draft;
 assert.deepEqual(rebuilt,b);assert.deepEqual(exportSavedRevision(rebuilt).zip,e.zip);
 assert.throws(()=>m.addMedia(b,2,input(b)),/Duplicate/);
 assert.throws(()=>m.addMedia(d,0,input(d)),/conflict/);
 assert.throws(()=>m.addMedia(d,1,{...input(d),changeId:'missing'}),/Invalid media record/);
 assert.throws(()=>m.addMedia(d,1,{...input(d),filename:'../fixture.png'}),/filename/);
 assert.throws(()=>m.addMedia(d,1,{...input(d),altText:''}),/alt text/);
 const bad=structuredClone(b);bad.media[0].sha256='a'.repeat(64);
 assert.throws(()=>exportSavedRevision(bad),/checksum/);
});

test('common fixed-size screenshot metadata is accepted without changing the original bytes',()=>{
 const bytes=png({metadata:true}),info=inspectPNG(bytes),d=draft();
 const b=m.addMedia(d,1,{...input(d),data:bytes.toString('base64')});
 assert.equal(info.width,2);assert.equal(info.height,2);
 assert.equal(b.media[0].sha256,info.sha256);
 assert.deepEqual(validatePrivatePackage(exportSavedRevision(b).zip).files.get('media/'+b.media[0].id+'.png'),bytes);
 assert.deepEqual(inspectSavedRevision(exportSavedRevision(b).zip).draft,b);
 assert.throws(()=>inspectPNG(png({metadata:true,extra:true})),/Unsupported PNG chunk/);
});

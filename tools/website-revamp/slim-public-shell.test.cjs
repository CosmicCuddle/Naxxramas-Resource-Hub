'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {parseEmbedded,buildSlimPublicShell}=require('./slim-public-shell.cjs');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWf8AAAAASUVORK5CYII=','base64');
const avif=Buffer.from('00000018667479706176696600000000617669666d696631','hex');
const dataUrl=(mime,b)=>'data:image/'+mime+';base64,'+b.toString('base64');
const sha=b=>createHash('sha256').update(b).digest('hex');
const fixture=()=>({adminPassword:'synthetic-local-editor-only',resources:[{id:'r1',content:'<p>Preserve content</p>'},{id:'r2',section:'Optional Patches'}],classHandbookBackgrounds:{Mage:{data:dataUrl('png',png),name:'Artwork',opacity:50}},dungeonHandbookBackgrounds:{RFC:{data:dataUrl('png',png),name:'Same artwork'}},pageBackgrounds:{Home:{data:dataUrl('avif',avif),name:'AVIF'}},classIconImages:{Warrior:{data:'/assets/kept.png',name:'Original link'}},dungeonHandbookDetails:{RFC:{quests:[{name:'Quest',mapImage:{data:dataUrl('png',png),name:'Map'}}]}}});
const html=d=>'<!doctype html><html><body><script id="embedded-data">window.NAXX_DATA = '+JSON.stringify(d)+';</script><script>function openAdmin(){originalOpen();}function unlockAdmin(){originalUnlock();}function enterVisualAdminMode(){originalEnter();}</script></body></html>';
test('public shell preserves native data, deduplicates binary media and never copies editor credential',()=>{
 const d=fixture(),source=html(d),out=buildSlimPublicShell(source),next=parseEmbedded(out.shell).data;
 assert.deepEqual(parseEmbedded(source).data,d);
 assert.deepEqual(next.resources,d.resources);
 assert.equal(next.adminPassword,null);assert.ok(!out.shell.includes(d.adminPassword));
 assert.equal(out.summary.mediaReferences,4);assert.equal(out.summary.uniqueImages,2);
 assert.equal(next.classHandbookBackgrounds.Mage.data,next.dungeonHandbookBackgrounds.RFC.data);
 assert.equal(next.dungeonHandbookDetails.RFC.quests[0].mapImage.data,next.classHandbookBackgrounds.Mage.data);
 assert.equal(next.classHandbookBackgrounds.Mage.opacity,50);
 assert.deepEqual(next.classIconImages,d.classIconImages);
 for(const f of out.files){assert.equal(sha(f.bytes),f.sha256);assert.ok(f.path.includes(f.sha256));}
 assert.equal(sha(out.shell),out.summary.shellSha256);
 assert.equal(sha(source),out.summary.sourceSha256);
 assert.ok(out.shell.includes('location.assign("/Naxxramas-Resource-Hub/")'));
 assert.equal(out.canPublish,false);
});
test('invalid or mismatched image types and missing source markers are refused',()=>{
 const a=fixture();a.classHandbookBackgrounds.Mage.data='data:image/svg+xml;base64,PHN2Zz4=';
 assert.throws(()=>buildSlimPublicShell(html(a)),/Unsupported embedded image/);
 const b=fixture();b.classHandbookBackgrounds.Mage.data=dataUrl('jpeg',png);
 assert.throws(()=>buildSlimPublicShell(html(b)),/type does not match/);
 assert.throws(()=>buildSlimPublicShell(html(fixture()).replace('function openAdmin(){','function other(){')),/marker/);
});
test('credential appearing outside embedded data blocks candidate generation without reporting value',()=>{
 const d=fixture(),source=html(d)+'<!-- '+d.adminPassword+' -->';
 assert.throws(()=>buildSlimPublicShell(source),e=>/Legacy credential remains/.test(e.message)&&!e.message.includes(d.adminPassword));
});

'use strict';
// Assemble review-only modular assets from the same reconstructed baseline.
// The small manifest is embedded in preview.js; release bodies are external.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {buildEnhancedSearchPreview}=require('./enhanced-search-preview.cjs');
const {splitPayload,replacePayload}=require('../naxx-patch-manager/archive-publication-review.cjs');
const {splitPublicArchive}=require('./modular-public-archive.cjs');
const {releaseReader}=require('./release-reader.cjs');
const {mountLazyArchive}=require('./lazy-archive-mount.cjs');
const functionSource=fn=>Function.prototype.toString.call(fn).replace(/\r\n/g,'\n');
const sha=t=>createHash('sha256').update(t,'utf8').digest('hex');
function replaceOnce(text,before,after){
 assert.equal(text.split(before).length,2,'Unexpected modular loader marker');
 return text.replace(before,()=>after);
}
function buildModularPreview(state){
 const enhanced=buildEnhancedSearchPreview(state),[preview,presentation]=enhanced.files;
 const original=splitPayload(preview.text,'const inputs=','; if(typeof __naxxPatchSearchData');
 const index=splitPayload(presentation.text,'}),archive=',';const injectGlobalSearch=').value;
 const modular=splitPublicArchive(original.value.html,index);
 // The manifest is generated from reviewed public HTML only. Encode the
 // empty shell, retain the existing native presentation and search lifecycle.
 let text=replacePayload(original,{html:modular.manifest.prefix+modular.manifest.suffix,manifest:modular.manifest});
 text=replaceOnce(text,'let disconnect=()=>{},disposeSearch=()=>{},root;','let disconnect=()=>{},disposeSearch=()=>{},disposeLazy=()=>{},root;');
 text=replaceOnce(text,'disconnect=bindLinks(root);','disconnect=bindLinks(root);const win=root.ownerDocument.defaultView;const reader=('+functionSource(releaseReader)+')(inputs.manifest,new URL("/Naxxramas-Resource-Hub/",win.location.origin).href,win.fetch.bind(win),win.crypto);disposeLazy=('+functionSource(mountLazyArchive)+')(root,inputs.manifest,reader);');
 text=replaceOnce(text,'}catch(e){disposeSearch();disconnect();','}catch(e){disposeLazy();disposeSearch();disconnect();');
 text=replaceOnce(text,'disposed=true;disposeSearch();disconnect();','disposed=true;disposeLazy();disposeSearch();disconnect();');
 text=replaceOnce(text,"win.addEventListener('hashchange',revealHash);","win.addEventListener('hashchange',revealHash);win.addEventListener('naxx-patch-release-navigate',revealHash);");
 text=replaceOnce(text,"win.removeEventListener('hashchange',revealHash);","win.removeEventListener('hashchange',revealHash);win.removeEventListener('naxx-patch-release-navigate',revealHash);");
 // A new fragment's links must reflect the current namespaced search URL,
 // including when navigation follows a previously unloaded anchor.
 text=replaceOnce(text,"win.addEventListener('naxx-patch-search-state',resolve);","win.addEventListener('naxx-patch-search-state',resolve);win.addEventListener('naxx-patch-release-loaded',resolve);");
 text=replaceOnce(text,"win.removeEventListener('naxx-patch-search-state',resolve);","win.removeEventListener('naxx-patch-search-state',resolve);win.removeEventListener('naxx-patch-release-loaded',resolve);");
 assert.deepEqual(splitPayload(text,'const inputs=','; if(typeof __naxxPatchSearchData').value.manifest,JSON.parse(modular.manifestText));
 const files=[{...preview,text,candidateSha256:sha(text)},presentation,...modular.files.map(f=>({path:f.path,baselineSha256:null,candidateSha256:f.sha256,text:f.text}))];
 return {files,manifestSha256:modular.manifestSha256,canPublish:false,canAnnounce:false};
}
module.exports={buildModularPreview};

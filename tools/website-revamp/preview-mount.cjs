'use strict';
const {render}=require('./native-render.cjs');
const {payload,mount}=require('./search-controls.cjs');
const {matchRecords}=require('./display-search.cjs');
const {bindLocalLinks}=require('./local-navigation.cjs');
function mountPreview(grid,html,data,mountSearch,matcher,bindLinks){
 if(!grid||grid.id!=='resourceGrid')throw Error('Expected native resource grid');
 if(grid.querySelector('#unified-patch-preview'))throw Error('Preview already mounted');
 const original=grid.ownerDocument.createDocumentFragment();
 while(grid.firstChild)original.append(grid.firstChild);
 let disconnect=()=>{},root;
 try{
  grid.innerHTML=html;
  root=grid.querySelector('#unified-patch-preview');
  if(!root)throw Error('Preview root missing');
  mountSearch(root,data,matcher);
  disconnect=bindLinks(root);
  // The fragment may have arrived before the asynchronous native loader mounted.
  let id='';
  try{id=decodeURIComponent(grid.ownerDocument.defaultView.location.hash.slice(1));}catch{}
  const target=id&&grid.ownerDocument.getElementById(id);
  if(target&&root.contains(target))target.scrollIntoView({block:'start'});
 }catch(e){disconnect();grid.replaceChildren(original);throw e;}
 let disposed=false;
 return ()=>{
  if(disposed)return;
  disposed=true;disconnect();
  if(grid.querySelector('#unified-patch-preview')===root)grid.replaceChildren(original);
 };
}
function previewInputs(){return {html:render(),data:payload()};}
module.exports={mountPreview,previewInputs,mount,matchRecords,bindLocalLinks};

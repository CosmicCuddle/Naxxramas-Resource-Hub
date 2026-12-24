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
 let disconnect=()=>{};
 try{
  grid.innerHTML=html;
  const root=grid.querySelector('#unified-patch-preview');
  if(!root)throw Error('Preview root missing');
  mountSearch(root,data,matcher);
  disconnect=bindLinks(root);
 }catch(e){disconnect();grid.replaceChildren(original);throw e;}
 let disposed=false;
 return ()=>{
  if(disposed)return;
  disposed=true;disconnect();
  if(grid.querySelector('#unified-patch-preview'))grid.replaceChildren(original);
 };
}
function previewInputs(){return {html:render(),data:payload()};}
module.exports={mountPreview,previewInputs,mount,matchRecords,bindLocalLinks};

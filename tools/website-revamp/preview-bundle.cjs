'use strict';
const {mountPreview,previewInputs,mount,matchRecords,bindLocalLinks}=require('./preview-mount.cjs');
function bundle(inputs=previewInputs()){
 const json=JSON.stringify(inputs).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
 return '(function(){ "use strict"; const inputs='+json+'; const grid=document.getElementById("resourceGrid"); if(!grid)throw Error("Native grid unavailable"); return ('+mountPreview.toString()+')(grid,inputs.html,inputs.data,('+mount.toString()+'),('+matchRecords.toString()+'),('+bindLocalLinks.toString()+')); })()';
}
module.exports={bundle};

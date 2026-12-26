'use strict';
const assert=require('node:assert/strict');
const fields=['title','description','primaryCategoryId','updateType','changeType'];
function parseCSV(source){
 const rows=[];let row=[],value='',state='start';
 function cell(){row.push(value);assert.ok(row.length<=fields.length,'Too many CSV columns');value='';state='start';}
 function line(){cell();rows.push(row);assert.ok(rows.length<=2001,'Too many CSV rows');row=[];}
 for(let i=0;i<source.length;i++){
  const c=source[i];
  if(state==='quoted'){
   if(c==='"'){if(source[i+1]==='"'){value+='"';i++;}else state='closed';}
   else value+=c;
   continue;
  }
  if(c===','){cell();continue;}
  if(c==='\r'||c==='\n'){if(c==='\r'&&source[i+1]==='\n')i++;line();continue;}
  assert.ok(state!=='closed','Unexpected characters after closing CSV quote');
  if(c==='"'){assert.ok(state==='start','Unexpected CSV quote');state='quoted';continue;}
  value+=c;state='plain';
 }
 assert.ok(state!=='quoted','Unclosed CSV quote');
 if(row.length||state!=='start'||value.length)line();
 assert.ok(rows.length>=2,'CSV requires a header and data');
 const header=rows.shift();
 assert.ok(header.length>=2&&new Set(header).size===header.length&&header.every(k=>fields.includes(k))&&header.includes('title')&&header.includes('description'),'Unsupported CSV header');
 return rows.map(r=>{assert.equal(r.length,header.length,'CSV column count mismatch');return Object.fromEntries(header.map((k,i)=>[k,r[i]]));});
}
function parseStructured(source,format){
 assert.ok(typeof source==='string'&&source.trim().length&&source.length<=2000000,'Invalid import text');
 const input=source.replace(/^\uFEFF/,'');
 const rows=format==='json'?JSON.parse(input):format==='csv'?parseCSV(input):null;
 assert.ok(Array.isArray(rows)&&rows.length>0&&rows.length<=2000,'Expected a nonempty array of change records');
 for(const row of rows){
  assert.ok(row&&typeof row==='object'&&!Array.isArray(row),'Invalid change record');
  assert.ok(Object.keys(row).every(k=>fields.includes(k)),'Unsupported change field');
  assert.ok(typeof row.title==='string'&&typeof row.description==='string','Title and description required');
  for(const k of fields.slice(2))if(Object.hasOwn(row,k))assert.ok(typeof row[k]==='string','Invalid classification field');
 }
 return rows;
}
module.exports={parseStructured};

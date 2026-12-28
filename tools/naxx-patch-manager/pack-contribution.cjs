'use strict';
// Explicit local developer tool. Never overwrite an existing package.
const fs=require('node:fs'),{exportContributionPackage}=require('./contribution-package.cjs');
try{
 const [source,dest,...extra]=process.argv.slice(2);
 if(!source||!dest||extra.length||!dest.toLowerCase().endsWith('.zip'))throw Error('Usage: node pack-contribution.cjs input.json output.zip');
 const fd=fs.openSync(source,'r');
 let text;
 try{
  const st=fs.fstatSync(fd);if(!st.isFile()||st.size>1024*1024)throw Error('Invalid source file');
  text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(fs.readFileSync(fd));
 }finally{fs.closeSync(fd);}
 const bytes=exportContributionPackage(text);
 fs.writeFileSync(dest,bytes,{flag:'wx',mode:0o600});
 console.log('Private contribution package created. Review before sharing through approved private channels.');
}catch(e){console.error('Contribution package creation refused. Check input, format and destination.');process.exitCode=1;}

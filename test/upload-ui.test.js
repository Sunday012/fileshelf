import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {MAX_BATCH,MAX_FILE_BYTES,validateFile,uploadBatch} from '../src/upload-queue.js';

class Element {
  constructor(){this.children=[];this.listeners={};this.attrs={};this.value='';this.classList={add(){},remove(){}};}
  append(...nodes){for(const node of nodes){this.children.push(node);node.parent=this;}}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(node=>node!==this);}
  replaceChildren(){this.children=[];}
  addEventListener(event,fn){this.listeners[event]=fn;}
  setAttribute(name,value){this.attrs[name]=value;}
  toggleAttribute(name,on){this.attrs[name]=on;}
  get dataset(){return this.data??={};}
}

test('picker and drop zone can queue multiple files, including a per-file oversize warning',async()=>{
  const ids=Object.fromEntries(['uploader','file','drop-zone','upload-queue','upload-submit','upload-status','logout','manage-find','visibility-filter','manage-status','manage-list'].map(id=>[id,new Element()]));
  const document={body:{dataset:{view:'manage'}},getElementById:id=>ids[id],createElement:()=>new Element(),addEventListener(){}};
  const ops=[];
  const fetch=async(path,opts)=>{
    if(!opts)return Response.json({files:[]});
    if(opts.method==='POST'){
      const file=JSON.parse(opts.body);ops.push('reserve '+file.name);
      return Response.json({id:file.name,pathname:file.name});
    }
    ops.push('finish '+path.split('/').at(-1));
    return Response.json({ok:true});
  };
  const upload=async(path,file,opts)=>{ops.push('upload '+path);opts.onUploadProgress({percentage:45});};
  const src=readFileSync(new URL('../src/client.js',import.meta.url),'utf8').replace(/^import .*;\s*$/gm,'');
  runInNewContext(src,{document,fetch,upload,MAX_BATCH,validateFile,uploadBatch,Intl});
  assert.equal(ids['upload-submit'].disabled,true);
  ids.file.files=[{name:'one.txt',size:10},{name:'large.docx',size:MAX_FILE_BYTES+1}];
  ids.file.listeners.change();
  ids['drop-zone'].listeners.drop({preventDefault(){},dataTransfer:{files:[{name:'two.pdf',size:20}]}});
  assert.equal(ids['upload-queue'].children.length,3);
  assert.equal(ids['upload-submit'].textContent,'Upload 2 files privately');
  await ids.uploader.listeners.submit({preventDefault(){}});
  assert.deepEqual(ops,['reserve one.txt','upload one.txt','finish one.txt','reserve two.pdf','upload two.pdf','finish two.pdf']);
  assert.deepEqual(ids['upload-queue'].children.map(node=>node.dataset.state),['done','invalid','done']);
  assert.match(ids['upload-status'].textContent,/2 files uploaded privately/);
  assert.equal(ids['upload-submit'].disabled,true);
});

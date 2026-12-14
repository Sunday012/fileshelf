import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_FILE_BYTES,validateFile,uploadBatch} from '../src/upload-queue.js';
const entry=(name)=>({file:{name,size:10},state:'queued'});
test('individual validation allows up to 50 MB and gives per-file errors',()=>{
  for (const mb of [35.6,39.4,50])assert.equal(validateFile({name:'first.txt',size:Math.ceil(mb*1024*1024)}),'');
  assert.match(validateFile({name:'huge.zip',size:MAX_FILE_BYTES+1}),/50 MB/);
  assert.match(validateFile({name:'empty.txt',size:0}),/empty/);
});
test('mixed batch completes independently and retries the same upload reservation',async()=>{
  const a=entry('a.txt'),b=entry('b.txt'),bad={...entry('empty.txt'),state:'invalid'},events=[];
  let fail=true;
  const f={
    reserve:async file=>{events.push('reserve '+file.name);return {id:file.name};},
    transfer:async(file,_,progress)=>{events.push('upload '+file.name);progress(90);},
    finish:async t=>{events.push('finish '+t.id);if(fail&&t.id===a.file.name)throw Error('Network dropped');},
    changed:()=>{}
  };
  await uploadBatch([a,b,bad],f);
  assert.deepEqual([a.state,b.state,bad.state],['failed','done','invalid']);
  fail=false;
  await uploadBatch([a,b,bad],f);
  assert.deepEqual([a.state,b.state,bad.state],['done','done','invalid']);
  assert.deepEqual(events,['reserve a.txt','upload a.txt','finish a.txt','reserve b.txt','upload b.txt','finish b.txt','finish a.txt']);
});
test('retry checks for already stored data rather than creating a duplicate',async()=>{
  const a=entry('one.txt');a.ticket={id:'same'};a.attempted=true;a.state='failed';
  await uploadBatch([a],{reserve:async()=>assert.fail(),transfer:async()=>assert.fail(),finish:async t=>assert.equal(t.id,'same'),changed:()=>{}});
  assert.equal(a.state,'done');
});

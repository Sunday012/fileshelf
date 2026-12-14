import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import app from '../dist/server/index.js';
const domain='https://files.example.test', idHeaders={'oai-authenticated-user-id':'owner-test','oai-authenticated-user-email':'owner@example.test'};
function makeEnv() {
  const db=new DatabaseSync(':memory:'), blob=new Map();
  db.exec(readFileSync(new URL('../drizzle/0000_files.sql',import.meta.url),'utf8'));
  return { OWNER_EMAIL:'owner@example.test', DB:{prepare(sql) {
    const q=db.prepare(sql);
    const compose=(...p)=>({all:async()=>({results:q.all(...p)}),first:async()=>q.get(...p),run:async()=>({meta:{changes:q.run(...p).changes}})});
    return {...compose(),bind:compose};
  }},FILEs:blob,FILES:{
    async put(k,v){blob.set(k,v)},async delete(k){blob.delete(k)},
    async get(k){const v=blob.get(k);return v?{size:v.length,body:v}:null},
    async head(k){const v=blob.get(k);return v?{size:v.length}:null}
  }};
}
const request=(env,path,method='GET',owner=false,extra={},body)=>app.fetch(new Request(domain+path,{method,headers:{...(owner?idHeaders:{}),...extra},body}),env);
const mutation={Origin:domain,'x-file-shelf':'manage','x-file-name':encodeURIComponent('Review <draft>.txt')};
const manage='/api/manage/files';
test('only the signed-in owner can use the dashboard API',async()=>{
  const e=makeEnv();
  assert.match(await (await request(e,'/manage')).text(),/data-view="signin"/);
  assert.match(await (await request(e,'/manage','GET',true)).text(),/data-view="manage"/);
  assert.equal((await request(e,manage)).status,403);
  assert.equal((await request(e,manage,'POST',false,mutation,'x')).status,403);
  assert.equal((await request(e,manage,'GET',false,{...idHeaders,'oai-authenticated-user-email':'visitor@example.test'})).status,403);
  assert.equal((await request(e,manage,'POST',true,{...mutation,Origin:'https://bad.example.test'},'x')).status,403);
});
test('a file stays private until published; its same link stops working after unpublishing',async()=>{
  const e=makeEnv();
  const saved=await request(e,manage,'POST',true,mutation,'sample bytes');assert.equal(saved.status,201);
  const {id}=await saved.json(), path='/file/'+id;
  assert.equal((await request(e,path)).status,404);
  assert.equal((await request(e,path,'HEAD')).status,404);
  assert.deepEqual((await (await request(e,'/api/public')).json()).files,[]);
  assert.equal((await (await request(e,manage,'GET',true)).json()).files[0].is_public,0);
  assert.equal(await (await request(e,path,'GET',true)).text(),'sample bytes');
  assert.equal((await request(e,manage+'/'+id,'PATCH',true,{...mutation,'x-file-visibility':'public'})).status,200);
  const publicFile=await request(e,path);
  assert.equal(publicFile.status,200);
  assert.match(publicFile.headers.get('content-disposition'),/^attachment;/);
  assert.equal(publicFile.headers.get('content-type'),'application/octet-stream');
  assert.match(publicFile.headers.get('cache-control'),/no-store/);
  assert.equal(await publicFile.text(),'sample bytes');
  const feed=(await (await request(e,'/api/public')).json()).files;
  assert.equal(feed.length,1); assert.equal(feed[0].id,id);
  assert.equal((await request(e,manage+'/'+id,'PATCH',true,{...mutation,'x-file-visibility':'private'})).status,200);
  assert.equal((await request(e,path)).status,404);
  assert.deepEqual((await (await request(e,'/api/public')).json()).files,[]);
  assert.equal((await request(e,manage+'/'+id,'DELETE',true,mutation)).status,200);
  assert.equal((await request(e,path,'GET',true)).status,404);
  assert.equal(e.FILEs.size,0);
});
test('oversized and invalid uploads are rejected without storing bytes',async()=>{
  const e=makeEnv();
  assert.equal((await request(e,manage,'POST',true,{...mutation,'content-length':String(26*1024*1024)},'x')).status,413);
  assert.equal((await request(e,manage,'POST',true,{...mutation,'x-file-name':''},'x')).status,400);
  assert.equal(e.FILEs.size,0);
});

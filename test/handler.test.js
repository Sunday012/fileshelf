import test from 'node:test';
import assert from 'node:assert/strict';
import {createHandler} from '../lib/handler.js';
const base='https://shelf.example',manage='/api/manage/files',owner='owner@example.test';
function fixture(){
  const objects=new Map(),records=new Map();
  let auth=false;const requestedEmails=[];
  const data={
    list:async owner=>[...records.values()].filter(row=>owner||row.ready&&row.is_public),
    get:async id=>records.get(id),count:async()=>records.size,
    reserve:async row=>records.set(row.id,{...row,ready:false,is_public:false}),
    size:async id=>objects.get(id)?.length,
    complete:async id=>{records.get(id).ready=true;return true;},
    visibility:async(id,v)=>{if(!records.get(id)?.ready)return false;records.get(id).is_public=v;return true;},
    removeRecord:async id=>records.delete(id),removeObject:async id=>objects.delete(id),
    read:async id=>objects.has(id)?new ReadableStream({start(c){c.enqueue(objects.get(id));c.close();}}):null,
  };
  const handler=createHandler({page:'view=__VIEW__',getStore:()=>data,getAuth:async()=>({
    owner:async()=>auth,sendOwnerCode:async(e)=>{if(e===owner)requestedEmails.push(e);},
    verifyOwnerCode:async(e,otp)=>{if(e!==owner||otp!=='123456'||!requestedEmails.includes(e))return false;auth=true;return true;},
    logout:async()=>{auth=false;}
  })});
  return {objects,requestedEmails,request:(path,method='GET',headers={},body)=>handler(new Request(base+path,{method,headers,body}))};
}
const origin={'Origin':base,'x-file-shelf':'manage'};
const json={...origin,'Content-Type':'application/json'};
const login=async f=>{await f.request('/api/login','POST',json,JSON.stringify({email:owner}));return f.request('/api/login/verify','POST',json,JSON.stringify({email:owner,otp:'123456'}));};
test('management requires verified sign-in and same-site writes',async()=>{
  const f=fixture();
  assert.equal(await (await f.request('/manage')).text(),'view=signin');
  assert.equal((await f.request(manage)).status,403);
  assert.equal((await f.request(manage,'POST',json,'{}')).status,403);
  assert.equal((await f.request('/api/login','POST',{...json,Origin:'https://else.example'},'{}')).status,403);
  assert.equal((await login(f)).status,200);
  assert.equal(await (await f.request('/manage')).text(),'view=manage');
  assert.equal((await f.request(manage,'POST',{...json,Origin:'https://else.example'},'{}')).status,403);
});
test('signed direct upload is finalized privately; live access is rechecked for every download',async()=>{
  const f=fixture(),contents=new TextEncoder().encode('file data');
  await login(f);
  const response=await f.request(manage,'POST',json,JSON.stringify({name:'notes.txt',size:contents.length}));
  assert.equal(response.status,201);
  const {id,pathname}=await response.json(), record=manage+'/'+id,path='/file/'+id;
  assert.equal(pathname,'fileshelf/'+id);
  assert.equal((await f.request(record,'PUT',origin)).status,409);
  assert.equal((await f.request(record,'PATCH',{...origin,'x-file-visibility':'public'})).status,409);
  f.objects.set(id,new Uint8Array(contents.length+1));
  assert.equal((await f.request(record,'PUT',origin)).status,409);
  f.objects.set(id,contents);
  assert.equal((await f.request(record,'PUT',origin)).status,200);
  assert.deepEqual((await (await f.request('/api/public')).json()).files,[]);
  assert.equal(await (await f.request(path)).text(),'file data');
  await f.request('/api/logout','POST',origin);
  assert.equal((await f.request(path,'HEAD')).status,404);
  assert.equal((await f.request(path)).status,404);
  await login(f);
  await f.request(record,'PATCH',{...origin,'x-file-visibility':'public'});
  await f.request('/api/logout','POST',origin);
  const publicFile=await f.request(path);
  assert.equal(publicFile.status,200);
  assert.match(publicFile.headers.get('content-disposition'),/^attachment;/);
  assert.match(publicFile.headers.get('cache-control'),/no-store/);
  assert.equal(await publicFile.text(),'file data');
  assert.equal((await (await f.request('/api/public')).json()).files.length,1);
  await login(f);
  await f.request(record,'PATCH',{...origin,'x-file-visibility':'private'});
  await f.request('/api/logout','POST',origin);
  assert.equal((await f.request(path)).status,404);
  await login(f);
  assert.equal((await f.request(record,'DELETE',origin)).status,200);
  assert.equal(f.objects.has(id),false);
});
test('50 MB limit applies before signing; large JSON bodies are rejected',async()=>{
  const f=fixture();await login(f);
  const create=size=>f.request(manage,'POST',json,JSON.stringify({name:'big.zip',size}));
  assert.equal((await create(Math.ceil(35.6*1024*1024))).status,201);
  assert.equal((await create(Math.ceil(39.4*1024*1024))).status,201);
  assert.equal((await create(50*1024*1024)).status,201);
  assert.equal((await create(50*1024*1024+1)).status,413);
  assert.equal((await f.request(manage,'POST',json,JSON.stringify({name:'x'.repeat(3000),size:200}))).status,400);
});
test('legacy identity headers do not authorize the Vercel worker',async()=>{
  const f=fixture();
  assert.equal((await f.request(manage,'GET',{'oai-authenticated-user-email':'owner@example.com','oai-authenticated-user-id':owner})).status,403);
});

test('code issuance is not sign-in; wrong, malformed, and cross-origin codes are rejected',async()=>{
  const f=fixture();
  assert.equal((await f.request('/api/login','POST',json,JSON.stringify({email:'visitor@example.test'}))).status,200);
  assert.deepEqual(f.requestedEmails,[]);
  assert.equal((await f.request('/api/login','POST',json,JSON.stringify({email:owner}))).status,200);
  assert.deepEqual(f.requestedEmails,[owner]);
  assert.equal((await f.request(manage)).status,403);
  const verify=(email,otp,headers=json)=>f.request('/api/login/verify','POST',headers,JSON.stringify({email,otp}));
  assert.equal((await verify(owner,'123456',{...json,Origin:'https://else.example'})).status,403);
  assert.equal((await verify(owner,'not-a-code')).status,400);
  assert.equal((await verify('visitor@example.test','123456')).status,401);
  assert.equal((await verify(owner,'111111')).status,401);
  assert.equal((await f.request(manage)).status,403);
  assert.equal((await verify(owner,'123456')).status,200);
  assert.equal((await f.request(manage)).status,200);
  const callback=await f.request('/auth/callback');
  assert.equal(callback.status,303);
  assert.equal(callback.headers.get('location'),'/manage?login=expired');
});

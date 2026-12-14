import test from 'node:test';
import assert from 'node:assert/strict';
import {createHandler} from '../lib/handler.js';
const base='https://shelf.example',manage='/api/manage/files',owner='owner@example.test',aliceShelf='5fd725d3-27c6-4197-a4cf-3a0ed07f520e',bobShelf='8fd725d3-27c6-4197-a4cf-3a0ed07f520e';
function fixture(){
  const objects=new Map(),records=new Map();
  let auth=null;const requestedEmails=[],approved=new Map([['alice@example.test',true],['bob@example.test',true]]);
  const shelfIds={[aliceShelf]:'alice@example.test',[bobShelf]:'bob@example.test'};
  const data={
    listPublic:async (ownerId=null)=>[...records.values()].filter(row=>row.owner_id===ownerId&&row.ready&&row.is_public),
    listOwned:async ownerId=>[...records.values()].filter(row=>row.owner_id===ownerId),
    shelves:{byPublicId:async id=>shelfIds[id]&&approved.get(shelfIds[id])?{account_id:shelfIds[id]}:null},
    get:async id=>{const f=records.get(id);return f&&{...f,shelf_active:f.owner_id===null||approved.get(f.owner_id)===true};},count:async()=>records.size,
    reserve:async row=>!!records.set(row.id,{...row,owner_id:row.ownerId,ready:false,is_public:false}),
    size:async id=>objects.get(id)?.length,
    complete:async id=>{records.get(id).ready=true;return true;},
    visibility:async(id,v)=>{if(!records.get(id)?.ready)return false;records.get(id).is_public=v;return true;},
    removeRecord:async id=>records.delete(id),removeObject:async id=>objects.delete(id),
    read:async id=>objects.has(id)?new ReadableStream({start(c){c.enqueue(objects.get(id));c.close();}}):null,
  };
  const handler=createHandler({page:'view=__VIEW__',getStore:()=>data,getAuth:async()=>({
    viewer:async()=>auth===owner?{role:'owner',fileOwnerId:null,shelfPath:'/'}:approved.get(auth)?{role:'uploader',fileOwnerId:auth,shelfPath:'/s/'+Object.keys(shelfIds).find(x=>shelfIds[x]===auth)}:null,
    sendCode:async(e)=>{if(e===owner||approved.get(e))requestedEmails.push(e);},
    verifyCode:async(e,otp)=>{if((e!==owner&&!approved.get(e))||otp!=='123456'||!requestedEmails.includes(e))return false;auth=e;return true;},
    logout:async()=>{auth=null;}
  })});
  return {objects,requestedEmails,approved,request:(path,method='GET',headers={},body)=>handler(new Request(base+path,{method,headers,body}))};
}
const origin={'Origin':base,'x-file-shelf':'manage'};
const json={...origin,'Content-Type':'application/json'};
const login=async (f,email=owner)=>{await f.request('/api/login','POST',json,JSON.stringify({email}));return f.request('/api/login/verify','POST',json,JSON.stringify({email,otp:'123456'}));};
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

test('invited uploaders can publish their own files but not read or mutate other accounts',async()=>{
  const f=fixture(),alice='alice@example.test',bob='bob@example.test';
  const post=(path,body)=>f.request(path,'POST',json,JSON.stringify(body));
  const make=async name=>(await (await post(manage,{name,size:3})).json()).id;
  const become=async email=>{assert.equal((await login(f,email)).status,200);};
  await become(owner);
  const original=await make('owner.txt');
  f.objects.set(original,new Uint8Array([1,2,3]));
  assert.equal((await f.request(manage+'/'+original,'PUT',origin)).status,200);
  await become(alice);
  assert.deepEqual((await (await f.request(manage)).json()).files,[]);
  assert.deepEqual(await (await f.request('/api/manage/shelf')).json(),{path:'/s/'+aliceShelf});
  assert.equal((await f.request('/file/'+original)).status,404);
  for(const method of ['PUT','PATCH','DELETE'])assert.equal((await f.request(manage+'/'+original,method,{...origin,'x-file-visibility':'public'})).status,404);
  const aliceFile=await make('alice.txt');f.objects.set(aliceFile,new Uint8Array([1,2,3]));
  assert.equal((await f.request(manage+'/'+aliceFile,'PUT',origin)).status,200);
  assert.equal((await f.request('/file/'+aliceFile)).status,200);
  await become(bob);
  assert.equal((await f.request('/file/'+aliceFile)).status,404);
  await become(alice);
  assert.equal((await f.request(manage+'/'+aliceFile,'PATCH',{...origin,'x-file-visibility':'public'})).status,200);
  await f.request('/api/logout','POST',origin);
  assert.equal((await f.request('/s/'+aliceShelf)).status,200);
  assert.deepEqual((await (await f.request('/api/public')).json()).files,[]);
  assert.deepEqual((await (await f.request('/api/public/'+aliceShelf)).json()).files.map(x=>x.name),['alice.txt']);
  assert.deepEqual((await (await f.request('/api/public/'+bobShelf)).json()).files,[]);
  assert.equal((await f.request('/s/invalid')).status,404);
  await become(owner);
  f.approved.set(alice,false);
  assert.equal((await login(f,alice)).status,401);
  assert.equal((await f.request('/file/'+aliceFile)).status,404);
  assert.deepEqual((await (await f.request(manage)).json()).files.map(x=>x.name),['owner.txt']);
});

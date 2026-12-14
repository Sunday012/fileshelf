import test from 'node:test';
import assert from 'node:assert/strict';
import {createBlobUpload} from '../lib/blob-policy.js';
const base='https://shelf.example',id='9fd725d3-27c6-4197-a4cf-3a0ed07f520e',pathname='fileshelf/'+id;
function fixture({owner=true,ready=false,size=200,fileOwnerId=null,rowOwnerId=null}={}){
  return createBlobUpload({
    getAuth:async()=>({viewer:async()=>owner?{fileOwnerId}:null}),getStore:()=>({get:async key=>key===id?{id,ready,size,owner_id:rowOwnerId}:null}),
    token:()=> 'test-token',handleUpload:({body,onBeforeGenerateToken})=>onBeforeGenerateToken(body.payload.pathname)
  });
}
const req=origin=>new Request(base+'/api/blob/upload',{method:'POST',headers:{origin}});
const body=pathname=>({type:'blob.generate-client-token',payload:{pathname}});
test('only the same-origin owner can get a token for a reserved path',async()=>{
  assert.equal(await fixture({owner:false})(req(base),body(pathname)),null);
  assert.equal(await fixture()(req('https://other.example'),body(pathname)),null);
  assert.equal(await fixture()(req(base),body('outside/'+id)),null);
  assert.equal(await fixture({ready:true})(req(base),body(pathname)),null);
  assert.equal(await fixture()(req(base),{type:'blob.upload-completed'}),null);
});
test('reservation limits size and disallows overwrites',async()=>{
  const claimed=await fixture()(req(base),body(pathname));
  assert.equal(claimed.maximumSizeInBytes,200);
  assert.equal(claimed.allowOverwrite,false);
  assert.equal(claimed.addRandomSuffix,false);
  assert.deepEqual(claimed.allowedContentTypes,['application/octet-stream']);
  assert.ok(claimed.validUntil>Date.now());
});

test('large reservation is signed only up to the 50 MB maximum', async()=>{
  const max=50*1024*1024;
  assert.equal((await fixture({size:max})(req(base),body(pathname))).maximumSizeInBytes,max);
  assert.equal(await fixture({size:max+1})(req(base),body(pathname)),null);
});

test('a contributor can sign only their own file reservation',async()=>{
  assert.equal(await fixture({fileOwnerId:'alice',rowOwnerId:'bob'})(req(base),body(pathname)),null);
  assert.equal(await fixture({fileOwnerId:'alice',rowOwnerId:null})(req(base),body(pathname)),null);
  assert.equal((await fixture({fileOwnerId:'alice',rowOwnerId:'alice'})(req(base),body(pathname))).maximumSizeInBytes,200);
});

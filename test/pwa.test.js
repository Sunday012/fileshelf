import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createHandler} from '../lib/handler.js';
const read=name=>readFileSync(new URL('../'+name,import.meta.url));
const origin='https://shelf.example';

test('PWA starts on the public page and ships its manifest and all required icon sizes',async()=>{
  const manifest=JSON.parse(read('public/manifest.webmanifest'));
  assert.equal(manifest.start_url,'/');
  assert.equal(manifest.display,'standalone');
  for(const [src,size] of [...manifest.icons.map(icon=>[icon.src,Number(icon.sizes.split('x')[0])]),['/app-icon-180.png',180]]){
    const data=read('public'+src);
    assert.equal(data.readUInt32BE(16),size);
    assert.equal(data.readUInt32BE(20),size);
  }
  const page=read('src/page.html').toString();
  const resp=await createHandler({page})(new Request(origin));
  assert.match(resp.headers.get('content-security-policy'),/manifest-src 'self'; worker-src 'self'/);
  assert.match(await resp.text(),/rel="manifest" href="\/manifest.webmanifest"/);
});

test('worker does not handle files, API requests, owner pages, or cross-origin traffic',async()=>{
  const listeners={};
  let online=true;
  runInNewContext(read('public/shelf-worker.js').toString(),{
    URL, Response, self:{location:{origin},addEventListener:(name,fn)=>listeners[name]=fn},
    fetch: async()=>{if(!online)throw Error('offline');return new Response('live');},
  });
  const visit=(path,mode='navigate',method='GET')=>{
    let response;
    listeners.fetch({request:{url:new URL(path,origin).href,mode,method},respondWith:r=>{response=r;}});
    return response;
  };
  for(const route of ['/manage','/api/public','/file/private','/auth/callback','/?x=1','https://example.org/'])assert.equal(visit(route),undefined);
  assert.equal(visit('/','navigate','POST'),undefined);
  assert.equal(visit('/','cors'),undefined);
  assert.equal(await (await visit('/')).text(),'live');
  online=false;
  const page=await visit('/');
  assert.equal(page.status,503);
  assert.match(await page.text(),/offline/);
  assert.equal(page.headers.get('cache-control'),'no-store');
});

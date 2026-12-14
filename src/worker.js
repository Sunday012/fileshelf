const LIMIT = 25 * 1024 * 1024;
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const BASE = {
  'Cache-Control':'private, no-store',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
};
const send = (body,status=200,headers={}) => new Response(body,{status,headers:{...BASE,...headers}});
const json = (data,status=200) => send(JSON.stringify(data),status,{'Content-Type':'application/json; charset=utf-8'});
const fail = (error,status) => json({error},status);
function isOwner(req,env) {
  const id=req.headers.get('oai-authenticated-user-id');
  const email=req.headers.get('oai-authenticated-user-email');
  return Boolean(id && email && env.OWNER_EMAIL && email.trim().toLowerCase()===env.OWNER_EMAIL.trim().toLowerCase());
}
function sameOrigin(req,url) {
  const origin = req.headers.get('Origin');
  return origin===url.origin && req.headers.get('x-file-shelf')==='manage';
}
async function boundedBytes(req) {
  if (Number(req.headers.get('content-length')) > LIMIT || !req.body) return null;
  const reader=req.body.getReader();
  const parts=[];
  let total=0;
  try {
    while (true) {
      const {value,done}=await reader.read();
      if(done) break;
      total+=value.byteLength;
      if(total>LIMIT) { await reader.cancel(); return null; }
      parts.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes=new Uint8Array(total);
  let offset=0;
  for (const part of parts) { bytes.set(part,offset); offset+=part.byteLength; }
  return bytes;
}
function disposition(name) {
  const encoded=encodeURIComponent(name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
  const ascii=name.replace(/[^A-Za-z0-9._ -]/g,'_') || 'download';
  return 'attachment; filename="'+ascii+'"; filename*=UTF-8\'\''+encoded;
}
async function fetchFile(req,env,id,owner) {
  const row=await env.DB.prepare('SELECT id,name,size,is_public FROM files WHERE id=?').bind(id).first();
  if(!row || (!row.is_public && !owner)) return fail('File not found.',404);
  const key='files/'+id;
  const obj=req.method==='HEAD' ? await env.FILES.head(key) : await env.FILES.get(key);
  if(!obj) return fail('File not found.',404);
  return send(req.method==='HEAD'?null:obj.body,200,{
    'Content-Type':'application/octet-stream',
    'Content-Length':String(obj.size),
    'Content-Disposition':disposition(row.name),
  });
}
async function handle(req,env) {
  const url=new URL(req.url), path=url.pathname, method=req.method, owner=isOwner(req,env);
  if (method==='GET' && (path==='/' || path==='/manage')) {
    const view=path==='/'?'public':owner?'manage':'signin';
    return send(ASSETS['page.html'].replace('__VIEW__',view),200,{'Content-Type':'text/html; charset=utf-8'});
  }
  if (method==='GET' && (path==='/styles.css' || path==='/client.js')) {
    return send(ASSETS[path.slice(1)],200,{'Content-Type':path.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8'});
  }
  if (method==='GET' && path==='/api/public') {
    const {results}=await env.DB.prepare('SELECT id,name,size,created_at FROM files WHERE is_public=1 ORDER BY created_at DESC LIMIT 250').all();
    return json({files:results});
  }
  const download=path.match(/^\/file\/([^/]+)$/);
  if(download && ID.test(download[1]) && (method==='GET'||method==='HEAD')) return fetchFile(req,env,download[1],owner);
  if (path==='/api/manage/files' || path.startsWith('/api/manage/files/')) {
    if(!owner) return fail('Only the owner can manage files.',403);
    if(method==='GET' && path==='/api/manage/files') {
      const {results}=await env.DB.prepare('SELECT id,name,size,created_at,is_public FROM files ORDER BY created_at DESC LIMIT 250').all();
      return json({files:results});
    }
    if(!sameOrigin(req,url)) return fail('Request not allowed.',403);
    if(method==='POST' && path==='/api/manage/files') {
      let name='';
      try { name=decodeURIComponent(req.headers.get('x-file-name')||'').trim().replace(/[\u0000-\u001f\u007f/\\]/g,'_'); } catch {}
      if(!name || Array.from(name).length>180 || name==='.' || name==='..') return fail('Choose a file with a valid name (180 characters max).',400);
      const stat=await env.DB.prepare('SELECT COUNT(*) AS total FROM files').first();
      if(stat.total>=250) return fail('The shelf is full (250 files). Delete a file first.',409);
      const data=await boundedBytes(req);
      if(!data) return fail('Choose a file no larger than 25 MB.',413);
      const id=crypto.randomUUID(), key='files/'+id;
      await env.FILES.put(key,data);
      try {
        // Uploads always begin private. The owner must publish explicitly afterwards.
        await env.DB.prepare('INSERT INTO files (id,name,size,created_at,is_public) VALUES (?,?,?,?,0)')
          .bind(id,name,data.byteLength,new Date().toISOString()).run();
      } catch(error) { await env.FILES.delete(key).catch(()=>{}); throw error; }
      return json({id},201);
    }
    const id=path.slice('/api/manage/files/'.length);
    if (!ID.test(id)) return fail('File not found.',404);
    if (method==='PATCH') {
      const visibility=req.headers.get('x-file-visibility');
      if(visibility!=='public' && visibility!=='private') return fail('Choose public or private.',400);
      const result=await env.DB.prepare('UPDATE files SET is_public=? WHERE id=?').bind(visibility==='public'?1:0,id).run();
      return result.meta.changes?json({ok:true}):fail('File not found.',404);
    }
    if(method==='DELETE') {
      // Remove the shareable record before deleting bytes so access is revoked immediately.
      const result=await env.DB.prepare('DELETE FROM files WHERE id=?').bind(id).run();
      if(!result.meta.changes) return fail('File not found.',404);
      await env.FILES.delete('files/'+id);
      return json({ok:true});
    }
  }
  return fail('Not found.',404);
}
export default {
  async fetch(req,env) {
    try { return await handle(req,env); }
    catch(error) { console.error('File Shelf:',error?.name||'Error'); return fail('File Shelf couldn’t complete that request. Try again.',500); }
  }
};

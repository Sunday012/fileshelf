import {MAX_FILE_MB,MAX_FILE_BYTES} from './upload-limits.js';
const ID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const BASE={
  'Cache-Control':'private, no-store',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; manifest-src 'self'; worker-src 'self'; img-src 'self' data:; connect-src 'self' https://*.blob.vercel-storage.com https://blob.vercel-storage.com https://vercel.com; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
};
const send=(body,status=200,headers={})=>new Response(body,{status,headers:{...BASE,...headers}});
const json=(data,status=200)=>send(JSON.stringify(data),status,{'Content-Type':'application/json; charset=utf-8'});
const fail=(error,status)=>json({error},status);
const fieldName=value=>typeof value==='string'?value.trim().replace(/[\u0000-\u001f\u007f/\\]/g,'_'):'';
function disposition(name){
  const encoded=encodeURIComponent(name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
  return 'attachment; filename="'+name.replace(/[^A-Za-z0-9._ -]/g,'_')+'"; filename*=UTF-8\'\''+encoded;
}
async function smallJson(req,max=2000){
  if(!req.body || Number(req.headers.get('content-length'))>max || !req.headers.get('content-type')?.startsWith('application/json'))return null;
  const reader=req.body.getReader(),decoder=new TextDecoder();
  let bytes=0,raw='';
  try{
    for(;;){const {done,value}=await reader.read();if(done)break;
      bytes+=value.byteLength;if(bytes>max){await reader.cancel();return null;}
      raw+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(raw+decoder.decode());
  }catch{return null;}
  finally{reader.releaseLock();}
}
const mutates=(req,url)=>req.headers.get('origin')===url.origin&&req.headers.get('x-file-shelf')==='manage';
export function createHandler({page,getAuth,getStore,blobUpload}){
  return async function handle(req){
    const url=new URL(req.url),path=url.pathname,method=req.method;
    let auth, store, currentOwner;
    const getOwner=async()=>currentOwner??=(await (auth??=await getAuth()).owner());
    const getData=()=>store??=getStore();
    try{
      if(method==='GET'&&(path==='/'||path==='/manage')){
        const view=path==='/'?'public':await getOwner()?'manage':'signin';
        return send(page.replace('__VIEW__',view),200,{'Content-Type':'text/html; charset=utf-8'});
      }
      if(method==='GET'&&path==='/auth/callback')return send(null,303,{Location:'/manage?login=expired'});
      if(method==='GET'&&path==='/api/public')return json({files:await getData().list(false)});
      if(method==='POST'&&path==='/api/blob/upload'){
        const body=await smallJson(req,8192);
        const result=body&&blobUpload?await blobUpload(req,body):null;
        return result?json(result):fail('Upload not authorized.',403);
      }
      if(path==='/api/login'||path==='/api/login/verify'||path==='/api/logout'){
        if(method!=='POST'||!mutates(req,url))return fail('Request not allowed.',403);
        auth=await getAuth();
        if(path==='/api/logout'){await auth.logout();return json({ok:true});}
        const body=await smallJson(req);
        const email=typeof body?.email==='string'?body.email.trim():'';
        if(!email||email.length>254||!email.includes('@'))return fail('Enter your email address.',400);
        if(path==='/api/login/verify'){
          const otp=typeof body?.otp==='string'?body.otp.trim():'';
          if(!/^[0-9]{6}$/.test(otp))return fail('Enter the six-digit code from your email.',400);
          if(!await auth.verifyOwnerCode(email,otp))return fail('That code didn’t work. Try the newest code or request another.',401);
          return json({ok:true});
        }
        await auth.sendOwnerCode(email);
        return json({ok:true});
      }
      const download=path.match(/^\/file\/([^/]+)$/);
      if(download&&ID.test(download[1])&&(method==='GET'||method==='HEAD')){
        const row=await getData().get(download[1]);
        if(!row?.ready||(!row.is_public&&!await getOwner()))return fail('File not found.',404);
        const headers={'Content-Type':'application/octet-stream','Content-Disposition':disposition(row.name)};
        if(method==='HEAD')return send(null,200,{...headers,'Content-Length':String(row.size)});
        const file=await getData().read(row.id,req.signal);
        if(!file)return fail('File not found.',404);
        return send(file,200,headers);
      }
      if(path==='/api/manage/files'||path.startsWith('/api/manage/files/')){
        if(!await getOwner())return fail('Only the owner can manage files.',403);
        const data=getData();
        if(method==='GET'&&path==='/api/manage/files')return json({files:await data.list(true)});
        if(!mutates(req,url))return fail('Request not allowed.',403);
        if(method==='POST'&&path==='/api/manage/files'){
          const body=await smallJson(req),name=fieldName(body?.name),length=body?.size;
          if(!name||Array.from(name).length>180||name==='.'||name==='..')return fail('Choose a file with a valid name.',400);
          if(!Number.isSafeInteger(length)||length<1||length>MAX_FILE_BYTES)return fail(`Choose a non-empty file no larger than ${MAX_FILE_MB} MB.`,413);
          if(await data.count()>=250)return fail('The shelf is full. Delete a file first.',409);
          const id=crypto.randomUUID();
          await data.reserve({id,name,size:length});
          return json({id,pathname:'fileshelf/'+id},201);
        }
        const id=path.slice('/api/manage/files/'.length);
        if(!ID.test(id))return fail('File not found.',404);
        const row=await data.get(id);
        if(!row)return fail('File not found.',404);
        if(method==='PUT'){
          if(row.ready)return json({ok:true});
          const actual=await data.size(id);
          if(actual!==row.size)return fail('Could not verify the uploaded file size.',409);
          return await data.complete(id)?json({ok:true}):fail('File not found.',404);
        }
        if(method==='PATCH'){
          const visibility=req.headers.get('x-file-visibility');
          if(visibility!=='public'&&visibility!=='private')return fail('Choose public or private.',400);
          if(!row.ready)return fail('Finish uploading before publishing.',409);
          return await data.visibility(id,visibility==='public')?json({ok:true}):fail('File not found.',404);
        }
        if(method==='DELETE'){
          await data.removeRecord(id);await data.removeObject(id);
          return json({ok:true});
        }
      }
      return fail('Not found.',404);
    }catch(error){
      console.error('File Shelf request failed',error?.name||'Error');
      return fail('File Shelf couldn’t complete that request. Try again.',500);
    }
  };
}

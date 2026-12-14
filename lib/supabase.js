import {cookies} from 'next/headers';
import {createClient} from '@supabase/supabase-js';
import {createServerClient} from '@supabase/ssr';

function project(){
  const parsed=new URL(process.env.SUPABASE_URL);
  if(parsed.protocol!=='https:'||!/^[-a-z0-9]+\.supabase\.co$/.test(parsed.hostname))throw new Error('Missing Supabase project URL');
  return parsed;
}
export async function getAuth(){
  const jar=await cookies(), key=process.env.SUPABASE_PUBLISHABLE_KEY, ownerId=process.env.FILE_SHELF_OWNER_ID;
  if(!key||!ownerId)throw new Error('Missing owner auth configuration');
  const client=createServerClient(project().origin,key,{
    cookieOptions:{name:'fileshelf-auth',secure:process.env.NODE_ENV==='production',httpOnly:true,sameSite:'lax',path:'/'},
    cookies:{getAll:()=>jar.getAll(),setAll:items=>items.forEach(({name,value,options})=>jar.set(name,value,{...options,httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',path:'/'}))}
  });
  return {
    async owner(){const {data}=await client.auth.getUser();return data.user?.id===ownerId;},
    async login(email,password){
      const {data,error}=await client.auth.signInWithPassword({email,password});
      if(error||!data.user)return false;
      if(data.user.id!==ownerId){await client.auth.signOut({scope:'local'});return false;}
      return true;
    },
    async logout(){await client.auth.signOut({scope:'local'});}
  };
}
const columns='id,name,size,created_at,is_public,ready';
let singleton;
export function getStore(){
  if(singleton)return singleton;
  const origin=project(), key=process.env.SUPABASE_SECRET_KEY;
  if(!key)throw new Error('Missing server storage secret');
  const client=createClient(origin.origin,key,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}});
  const records=()=>client.from('fileshelf_files');
  const bucketName='fileshelf', bucket=client.storage.from(bucketName);
  const unwrap=async query=>{const {data,error}=await query;if(error)throw new Error('Storage operation failed');return data;};
  return singleton={
    async list(owner){
      let q=records().select(owner?columns:'id,name,size,created_at');
      if(!owner)q=q.eq('is_public',true).eq('ready',true);
      return unwrap(q.order('created_at',{ascending:false}).limit(250));
    },
    async get(id){return unwrap(records().select(columns).eq('id',id).maybeSingle());},
    async count(){const {count,error}=await records().select('id',{count:'exact',head:true});if(error)throw new Error('Count failed');return count;},
    async reserve(row){await unwrap(records().insert(row));},
    async issueUpload(id){
      const {token}=await unwrap(bucket.createSignedUploadUrl(id,{upsert:false}));
      return {token,bucket:bucketName,endpoint:'https://'+origin.hostname.replace('.supabase.co','.storage.supabase.co')+'/storage/v1/upload/resumable/sign'};
    },
    async size(id){
      const {data,error}=await bucket.info(id);
      if(error){if(String(error.status??error.statusCode)==='404')return null;throw new Error('Object info failed');}
      return Number(data?.size??data?.metadata?.size);
    },
    async complete(id){return Boolean(await unwrap(records().update({ready:true}).eq('id',id).select('id').maybeSingle()));},
    async visibility(id,is_public){return Boolean(await unwrap(records().update({is_public}).eq('id',id).eq('ready',true).select('id').maybeSingle()));},
    async removeRecord(id){await unwrap(records().delete().eq('id',id));},
    async removeObject(id){await unwrap(bucket.remove([id]));},
    async read(id,signal){
      const {data,error}=await bucket.createSignedUrl(id,60);
      if(error){if(String(error.status??error.statusCode)==='404')return null;throw new Error('Download failed');}
      // Stream the file without exposing the storage URL or access token to the visitor.
      const upstream=await fetch(data.signedUrl,{cache:'no-store',signal,redirect:'error'});
      if(upstream.status===404)return null;
      if(!upstream.ok||!upstream.body)throw new Error('Download failed');
      return upstream.body;
    }
  };
}

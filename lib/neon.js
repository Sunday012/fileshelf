import {neon} from '@neondatabase/serverless';
import {createNeonAuth} from '@neondatabase/auth/next/server';
import {del,get,head,BlobNotFoundError} from '@vercel/blob';

let neonAuth, store;
export function getNeonAuth(){
  const baseUrl=process.env.NEON_AUTH_BASE_URL;
  const secret=process.env.NEON_AUTH_COOKIE_SECRET;
  if(!baseUrl||!secret)throw new Error('Missing Neon Auth configuration');
  return neonAuth??=createNeonAuth({baseUrl,cookies:{secret,sessionDataTtl:60}});
}
export async function getAuth(){
  const auth=getNeonAuth();
  const ownerId=process.env.FILE_SHELF_OWNER_ID;
  const ownerEmail=process.env.FILE_SHELF_OWNER_EMAIL?.trim().toLowerCase();
  if(!ownerId||!ownerEmail)throw new Error('Missing owner auth configuration');
  return {
    async owner(){const {data}=await auth.getSession();return data?.user?.id===ownerId;},
    async sendOwnerCode(email){
      if(email.toLowerCase()!==ownerEmail)return;
      const {error}=await auth.emailOtp.sendVerificationOtp({email:ownerEmail,type:'sign-in'});
      if(error)throw new Error('Owner email code could not be sent');
    },
    async verifyOwnerCode(email,otp){
      if(email.toLowerCase()!==ownerEmail)return false;
      const {data,error}=await auth.signIn.emailOtp({email:ownerEmail,otp});
      if(error)return false;
      if(data?.user?.id===ownerId)return true;
      await auth.signOut();
      return false;
    },
    async logout(){await auth.signOut();}
  };
}
const objectPath=id=>'fileshelf/'+id;
export function getStore(){
  if(store)return store;
  if(!process.env.DATABASE_URL||!process.env.BLOB_READ_WRITE_TOKEN)throw new Error('Missing database or storage configuration');
  const sql=neon(process.env.DATABASE_URL);
  const opts=()=>({token:process.env.BLOB_READ_WRITE_TOKEN});
  return store={
    async list(owner){
      return owner
        ? sql`SELECT id,name,size,created_at,ready,is_public FROM fileshelf_files ORDER BY created_at DESC LIMIT 250`
        : sql`SELECT id,name,size,created_at FROM fileshelf_files WHERE ready AND is_public ORDER BY created_at DESC LIMIT 250`;
    },
    async get(id){
      return (await sql`SELECT id,name,size,created_at,ready,is_public FROM fileshelf_files WHERE id=${id}`)[0]??null;
    },
    async count(){return (await sql`SELECT count(*)::int AS total FROM fileshelf_files`)[0].total;},
    async reserve({id,name,size}){await sql`INSERT INTO fileshelf_files(id,name,size) VALUES (${id},${name},${size})`;},
    async size(id){
      try{return (await head(objectPath(id),opts())).size;}
      catch(error){if(error instanceof BlobNotFoundError)return null;throw error;}
    },
    async complete(id){return (await sql`UPDATE fileshelf_files SET ready=true WHERE id=${id} RETURNING id`).length===1;},
    async visibility(id,isPublic){return (await sql`UPDATE fileshelf_files SET is_public=${isPublic} WHERE id=${id} AND ready RETURNING id`).length===1;},
    async removeRecord(id){await sql`DELETE FROM fileshelf_files WHERE id=${id}`;},
    async removeObject(id){
      try{await del(objectPath(id),opts());}catch(error){if(!(error instanceof BlobNotFoundError))throw error;}
    },
    async read(id){
      const item=await get(objectPath(id),{...opts(),access:'private',useCache:false});
      return item?.statusCode===200?item.stream:null;
    }
  };
}

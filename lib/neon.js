import {neon} from '@neondatabase/serverless';
import {createNeonAuth} from '@neondatabase/auth/next/server';
import {del,get,head,BlobNotFoundError} from '@vercel/blob';
import {createShelfAccess} from './access.js';
import {createHmac} from 'node:crypto';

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
  return createShelfAccess({auth,ownerId,ownerEmail,shelves:getStore().shelves});
}
const objectPath=id=>'fileshelf/'+id;
export function getStore(){
  if(store)return store;
  if(!process.env.DATABASE_URL||!process.env.BLOB_READ_WRITE_TOKEN)throw new Error('Missing database or storage configuration');
  const sql=neon(process.env.DATABASE_URL);
  const opts=()=>({token:process.env.BLOB_READ_WRITE_TOKEN});
  return store={
    shelves:{
      async byAccount(id){
        return (await sql`SELECT public_id,active FROM fileshelf_shelves WHERE account_id=${id}`)[0]??null;
      },
      async byPublicId(id){
        return (await sql`SELECT account_id FROM fileshelf_shelves WHERE public_id=${id}::uuid AND active`)[0]??null;
      },
      async publicSignup(){
        return (await sql`SELECT public_signup FROM fileshelf_guard WHERE singleton`)[0]?.public_signup===true;
      },
      async isExistingInvite(email){
        return Boolean((await sql`SELECT 1 FROM fileshelf_uploaders WHERE email=${email} AND active`)[0]);
      },
      async allowCode(email){
        const digest=createHmac('sha256',process.env.NEON_AUTH_COOKIE_SECRET).update('fileshelf-email:'+email).digest('hex');
        return (await sql`SELECT fileshelf_rate_code(${digest}) AS allowed`)[0]?.allowed===true;
      },
      async createVerified(id,email){
        return (await sql`INSERT INTO fileshelf_shelves(account_id)
          SELECT ${id}::text WHERE EXISTS(SELECT 1 FROM fileshelf_guard WHERE singleton AND public_signup)
            OR EXISTS(SELECT 1 FROM fileshelf_uploaders WHERE email=${email} AND active AND (account_id IS NULL OR account_id=${id}))
          ON CONFLICT(account_id) DO NOTHING RETURNING public_id`).length===1
          || (await sql`SELECT active FROM fileshelf_shelves WHERE account_id=${id}`)[0]?.active===true;
      }
    },
    async listPublic(ownerId=null){
      return sql`SELECT id,name,size,created_at FROM fileshelf_files WHERE owner_id IS NOT DISTINCT FROM ${ownerId} AND ready AND is_public ORDER BY created_at DESC LIMIT 250`;
    },
    async listOwned(ownerId){
      return sql`SELECT id,name,size,created_at,ready,is_public FROM fileshelf_files WHERE owner_id IS NOT DISTINCT FROM ${ownerId} ORDER BY created_at DESC LIMIT 250`;
    },
    async get(id){
      return (await sql`SELECT f.id,f.name,f.size,f.created_at,f.ready,f.is_public,f.owner_id, (f.owner_id IS NULL OR coalesce(s.active,false)) AS shelf_active FROM fileshelf_files f LEFT JOIN fileshelf_shelves s ON s.account_id=f.owner_id WHERE f.id=${id}`)[0]??null;
    },
    async reserve({id,name,size,ownerId}){
      // Counters lock their rows inside Postgres; concurrent uploads cannot exceed the limits.
      const result=await sql`SELECT fileshelf_reserve(${id}::uuid,${name}::text,${size}::integer,${ownerId}::text) AS reserved`;
      return result[0]?.reserved===true;
    },
    async size(id){
      try{return (await head(objectPath(id),opts())).size;}
      catch(error){if(error instanceof BlobNotFoundError)return null;throw error;}
    },
    async complete(id,ownerId){return (await sql`UPDATE fileshelf_files SET ready=true WHERE id=${id} AND owner_id IS NOT DISTINCT FROM ${ownerId} RETURNING id`).length===1;},
    async visibility(id,isPublic,ownerId){return (await sql`UPDATE fileshelf_files SET is_public=${isPublic} WHERE id=${id} AND ready AND owner_id IS NOT DISTINCT FROM ${ownerId} RETURNING id`).length===1;},
    async removeRecord(id,ownerId){return (await sql`DELETE FROM fileshelf_files WHERE id=${id} AND owner_id IS NOT DISTINCT FROM ${ownerId} RETURNING id`).length===1;},
    async removeObject(id){
      try{await del(objectPath(id),opts());}catch(error){if(!(error instanceof BlobNotFoundError))throw error;}
    },
    async read(id){
      const item=await get(objectPath(id),{...opts(),access:'private',useCache:false});
      return item?.statusCode===200?item.stream:null;
    }
  };
}

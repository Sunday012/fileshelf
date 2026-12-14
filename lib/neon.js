import {neon} from '@neondatabase/serverless';
import {createNeonAuth} from '@neondatabase/auth/next/server';
import {del,get,head,BlobNotFoundError} from '@vercel/blob';
import {createAccess} from './access.js';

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
  return createAccess({auth,ownerId,ownerEmail,invites:getStore().invites});
}
const objectPath=id=>'fileshelf/'+id;
export function getStore(){
  if(store)return store;
  if(!process.env.DATABASE_URL||!process.env.BLOB_READ_WRITE_TOKEN)throw new Error('Missing database or storage configuration');
  const sql=neon(process.env.DATABASE_URL);
  const opts=()=>({token:process.env.BLOB_READ_WRITE_TOKEN});
  return store={
    invites:{
      async isAllowed(email){
        return Boolean((await sql`SELECT 1 FROM fileshelf_uploaders WHERE email=${email} AND active`)[0]);
      },
      async hasAccess(id,email){
        return Boolean((await sql`SELECT 1 FROM fileshelf_uploaders WHERE email=${email} AND account_id=${id} AND active`)[0]);
      },
      async bind(email,id){
        return (await sql`UPDATE fileshelf_uploaders SET account_id=${id} WHERE email=${email} AND active AND (account_id IS NULL OR account_id=${id}) RETURNING email`).length===1;
      },
      async list(){
        return sql`SELECT email, active, (account_id IS NOT NULL) AS joined FROM fileshelf_uploaders ORDER BY added_at DESC LIMIT 250`;
      },
      async add(email){
        if(email===process.env.FILE_SHELF_OWNER_EMAIL?.trim().toLowerCase())return false;
        return (await sql`INSERT INTO fileshelf_uploaders(email) VALUES (${email}) ON CONFLICT (email) DO UPDATE SET active=true RETURNING email`).length===1;
      },
      async revoke(email){
        return (await sql`UPDATE fileshelf_uploaders SET active=false WHERE email=${email} RETURNING email`).length===1;
      }
    },
    async listPublic(){
      return sql`SELECT id,name,size,created_at FROM fileshelf_files WHERE ready AND is_public ORDER BY created_at DESC LIMIT 250`;
    },
    async listOwned(ownerId){
      return sql`SELECT id,name,size,created_at,ready,is_public FROM fileshelf_files WHERE owner_id IS NOT DISTINCT FROM ${ownerId} ORDER BY created_at DESC LIMIT 250`;
    },
    async get(id){
      return (await sql`SELECT id,name,size,created_at,ready,is_public,owner_id FROM fileshelf_files WHERE id=${id}`)[0]??null;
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

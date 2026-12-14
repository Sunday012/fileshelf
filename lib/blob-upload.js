import {handleUpload} from '@vercel/blob/client';
import {getAuth,getStore} from './neon.js';
import {createBlobUpload} from './blob-policy.js';

export const blobUpload=createBlobUpload({
  getAuth,getStore,handleUpload,
  token:()=>process.env.BLOB_READ_WRITE_TOKEN
});

import {MAX_FILE_BYTES} from './upload-limits.js';
import {ownsFile} from './access.js';
const PREFIX=/^fileshelf\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
export function createBlobUpload({getAuth,getStore,handleUpload,token}){
  return async(req,body)=>{
    // Upload completion is verified by the authenticated finalize endpoint, not by a webhook.
    if(body?.type!=='blob.generate-client-token'||req.headers.get('origin')!==new URL(req.url).origin)return null;
    const viewer=await (await getAuth()).viewer();
    if(!viewer)return null;
    const pathname=body.payload?.pathname;
    const id=typeof pathname==='string'?pathname.match(PREFIX)?.[1]:undefined;
    const row=id?await getStore().get(id):null;
    if(!ownsFile(viewer,row)||row.ready||!Number.isSafeInteger(row.size)||row.size<1||row.size>MAX_FILE_BYTES)return null;
    return handleUpload({
      body,request:req,token:token(),
      onBeforeGenerateToken:async requested=>{
        if(requested!==pathname)throw new Error('Wrong upload path');
        return {allowedContentTypes:['application/octet-stream'],maximumSizeInBytes:row.size,addRandomSuffix:false,allowOverwrite:false,validUntil:Date.now()+15*60*1000};
      }
    });
  };
}

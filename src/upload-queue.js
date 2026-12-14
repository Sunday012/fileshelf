import {MAX_FILE_MB,MAX_FILE_BYTES} from '../lib/upload-limits.js';
export {MAX_FILE_BYTES};
export const MAX_BATCH=20;

export function validateFile(file){
  if(!file.size)return 'This file is empty.';
  if(file.size>MAX_FILE_BYTES)return `This file exceeds ${MAX_FILE_MB} MB.`;
  if(Array.from(file.name).length>180)return 'Use a filename of 180 characters or fewer.';
  return '';
}

export async function uploadBatch(entries,{reserve,transfer,finish,changed}){
  for(const entry of entries){
    if(entry.state!=='queued'&&entry.state!=='failed')continue;
    entry.error='';
    entry.state='uploading';
    entry.progress=0;
    changed(entry);
    try{
      entry.ticket??=await reserve(entry.file);
      if(entry.attempted&&!entry.transferred){
        try {
          await finish(entry.ticket);
          entry.transferred=true;
          entry.state='done';entry.progress=100;changed(entry);
          continue;
        } catch(err){
          if(err.status!==409)throw err;
        }
      }
      if(!entry.transferred){
        entry.attempted=true;
        await transfer(entry.file,entry.ticket,percent=>{
          entry.progress=Math.max(0,Math.min(100,Math.round(percent)));
          changed(entry);
        });
        entry.transferred=true;
      }
      entry.state='verifying';entry.progress=100;changed(entry);
      await finish(entry.ticket);
      entry.state='done';
    }catch(err){
      entry.state='failed';
      entry.error=err?.message||'Could not upload this file.';
    }
    changed(entry);
  }
}

import {upload} from "@vercel/blob/client";
import {MAX_BATCH,validateFile,uploadBatch} from "./upload-queue.js";
'use strict';
const el=id=>document.getElementById(id);
const view=document.body.dataset.view;
const date=new Intl.DateTimeFormat(undefined,{dateStyle:'medium'});
const size=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB';
let files=[];
const status=(msg,error=false)=>{const p=el(view+'-status');p.textContent=msg;p.toggleAttribute('data-error',error)};
const make=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n};
async function api(path,opts) {
  const r=await fetch(path,opts);
  const j=await r.json();
  if(!r.ok) throw Object.assign(new Error(j.error||'Try again in a moment.'),{status:r.status});
  return j;
}
const manage='/api/manage/files';
const button=(label,click,cls='')=>{const b=make('button','action '+cls,label);b.type='button';b.addEventListener('click',()=>click(b));return b};
function render() {
  const list=el(view+'-list');list.replaceChildren();
  const query=(el(view==='public'?'find':'manage-find')?.value||'').toLowerCase().trim();
  const filter=el('visibility-filter')?.value||'all';
  const kind=f=>!f.ready?'incomplete':f.is_public?'public':'private';
  const shown=files.filter(f=>f.name.toLowerCase().includes(query)&&(view==='public'||filter==='all'||kind(f)===filter));
  if(view==='public')el('public-count').textContent=files.length+' '+(files.length===1?'shared file':'shared files');
  if(view==='manage'){
    const total=el('manage-count');if(total)total.textContent=files.length+' '+(files.length===1?'file':'files');
  }
  status(shown.length?'':query||view==='manage'&&filter!=='all'?'No matching files.':view==='public'?'No public files yet. Check back when something has been shared.':'No uploads yet. Add files above to get started.');
  for(const f of shown) {
    const link='/file/'+encodeURIComponent(f.id);
    const row=make('li','row');
    let ext=(f.name.includes('.')?f.name.split('.').pop():'').slice(0,4).toUpperCase()||'FILE';
    const icon=make('span','badgeicon',ext);icon.setAttribute('aria-hidden','true');
    const info=make('div','row-main');info.append(make('div','filename',f.name),make('div','meta',size(f.size)+' · '+date.format(new Date(f.created_at))));
    const actions=make('div','actions');
    const download=make('a','action','Download');download.href=link;download.setAttribute('aria-label','Download '+f.name);
    if(view==='manage'&&!f.ready) {
      info.append(make('span','pill private','Upload incomplete'));
      actions.append(button('Finish upload',b=>change(b,()=>api(manage+'/'+f.id,{method:'PUT',headers:{'x-file-shelf':'manage'}}),'Upload verified and kept private.')));
      actions.append(button('Remove',async b=>{if(confirm('Remove this incomplete upload?'))await change(b,()=>api(manage+'/'+f.id,{method:'DELETE',headers:{'x-file-shelf':'manage'}}),'Incomplete upload removed.');},'danger'));
    } else if(view==='manage') {
      const flag=f.is_public?1:0;
      const pill=make('span','pill'+(flag?'':' private'),flag?'Public':'Private');info.append(pill);
      actions.append(button(flag?'Make private':'Publish',async b=>{
        if(!flag&&!confirm('Publish this file? Anyone visiting the shelf will be able to download it.'))return;
        await change(b,()=>api(manage+'/'+f.id,{method:'PATCH',headers:{'x-file-shelf':'manage','x-file-visibility':flag?'private':'public'}}),flag?'File is now private.':'File published.');
      }));
      if(flag)actions.append(button('Copy link',async b=>{
        try{await navigator.clipboard.writeText(new URL(link,location.origin).href);b.textContent='Copied';}
        catch{prompt('Copy this public link:',new URL(link,location.origin).href);}
      }));
      actions.append(download,button('Delete',async b=>{
        if(confirm('Permanently delete this file? Its download link will stop working.')) await change(b,()=>api(manage+'/'+f.id,{method:'DELETE',headers:{'x-file-shelf':'manage'}}),'File deleted.');
      },'danger'));
    } else actions.append(download);
    row.append(icon,info,actions);list.append(row);
  }
}
async function refresh(){
  try{files=(await api(view==='manage'?manage:'/api/public')).files;render();return true;}
  catch(e){status(e.message,true);return false;}
}
async function change(b,job,done){
  b.disabled=true;
  try{await job();if(await refresh())status(done);}
  catch(e){status(e.message,true);}
  finally{b.disabled=false;}
}
if(view==='public'){el('find').addEventListener('input',render);refresh();}
if(view==='signin'){
  const form=el('login-form'),code=el('code-form'),p=el('login-status');
  const email=form.elements.email;
  const send=(path,body)=>api(path,{method:'POST',headers:{'x-file-shelf':'manage','Content-Type':'application/json'},body:JSON.stringify(body)});
  let requestedEmail='';
  if(new URLSearchParams(location.search).get('login')==='expired'){
    p.textContent='Email links are no longer used. Request a sign-in code below.';
  }
  email.addEventListener('input',()=>{requestedEmail='';code.hidden=true;});
  async function submit(e,waiting,job){
    e.preventDefault();const b=e.submitter;b.disabled=true;p.removeAttribute('data-error');p.textContent=waiting;
    try{await job();}
    catch(err){p.textContent=err.message;p.setAttribute('data-error','');}
    finally{b.disabled=false;}
  }
  form.addEventListener('submit',e=>submit(e,'Sending code…',async()=>{
    const target=email.value.trim();
    await send('/api/login',{email:target});
    if(target!==email.value.trim())return;
    requestedEmail=target;code.reset();code.hidden=false;code.elements.otp.focus();
    p.textContent='If that email has uploader access, a six-digit code has been sent.';
  }));
  code.addEventListener('submit',e=>submit(e,'Signing in…',async()=>{
    if(!requestedEmail)throw new Error('Request a code first.');
    await send('/api/login/verify',{email:requestedEmail,otp:code.elements.otp.value});
    location.replace('/manage');
  }));
}
if(view==='manage'){
  el('logout').addEventListener('click',async e=>{
    const b=e.currentTarget;b.disabled=true;
    try{await api('/api/logout',{method:'POST',headers:{'x-file-shelf':'manage'}});location.replace('/manage');}
    catch(e){status(e.message,true);b.disabled=false;}
  });
  const invitesPanel=el('uploaders-panel');
  if(invitesPanel&&!invitesPanel.hidden){
    const endpoint='/api/manage/uploaders',list=el('invite-list'),info=el('invite-status'),inviteForm=el('invite-form');
    const setStatus=(msg,error=false)=>{info.textContent=msg;info.toggleAttribute('data-error',error);};
    const changeAccess=(method,email)=>api(endpoint,{method,headers:{'x-file-shelf':'manage','Content-Type':'application/json'},body:JSON.stringify({email})});
    async function showUploaders(){
      const {uploaders}=await api(endpoint);
      list.replaceChildren();
      for(const u of uploaders){
        const li=make('li','row'),detail=make('div','row-main');
        detail.append(make('div','filename',u.email),make('span','pill'+(u.active?'':' private'),u.active?(u.joined?'Active':'Invited'):'Access removed'));
        const toggle=button(u.active?'Remove access':'Restore access',async b=>{
          if(u.active&&!confirm('Remove upload and editing access? Any files already published will stay public.'))return;
          b.disabled=true;
          try{await changeAccess(u.active?'DELETE':'POST',u.email);await showUploaders();setStatus(u.active?'Uploader access removed.':'Uploader access restored.');}
          catch(err){setStatus(err.message,true);}
          finally{b.disabled=false;}
        });
        toggle.setAttribute('aria-label',(u.active?'Remove access for ':'Restore access for ')+u.email);
        li.append(detail,toggle);list.append(li);
      }
      if(!uploaders.length)list.append(make('li','sub','No uploaders invited yet.'));
    }
    inviteForm.addEventListener('submit',async e=>{
      e.preventDefault();e.submitter.disabled=true;
      try{
        await changeAccess('POST',inviteForm.elements.email.value);
        inviteForm.reset();
        await showUploaders();
        setStatus('Access allowed. Once their account is set up, share the sign-in link with them.');
      }catch(err){setStatus(err.message,true);}
      finally{e.submitter.disabled=false;}
    });
    el('copy-uploader-link').addEventListener('click',async()=>{
      const link=new URL('/manage',location.origin).href;
      try{await navigator.clipboard.writeText(link);setStatus('Sign-in link copied.');}
      catch{setStatus('Share this link: '+link);}
    });
    showUploaders().catch(err=>setStatus(err.message,true));
  }
  el('manage-find')?.addEventListener('input',render);
  el('visibility-filter')?.addEventListener('change',render);
  const form=el('uploader'),picker=el('file'),zone=el('drop-zone');
  const queue=el('upload-queue'),submit=el('upload-submit'),notice=el('upload-status');
  let batch=[],busy=false;
  const message=(text,error=false)=>{notice.textContent=text;notice.toggleAttribute('data-error',error);};
  const updateEntry=entry=>{
    const state={
      queued:'Ready to upload',uploading:'Uploading… '+entry.progress+'%',verifying:'Verifying upload…',
      done:'Uploaded privately',failed:entry.error,invalid:entry.error
    }[entry.state];
    entry.detail.textContent=size(entry.file.size)+' · '+state;
    entry.row.dataset.state=entry.state;
    entry.progressBar.hidden=!['uploading','verifying'].includes(entry.state);
    entry.progressBar.value=entry.progress;
    entry.remove.disabled=busy;
  };
  const updateQueue=()=>{
    const count=batch.filter(entry=>entry.state==='queued'||entry.state==='failed').length;
    queue.hidden=batch.length===0;picker.disabled=busy;submit.disabled=busy||!count;
    form.setAttribute('aria-busy',String(busy));
    submit.textContent=busy?'Uploading…':count?'Upload '+count+' '+(count===1?'file':'files')+' privately':'Upload privately';
    batch.forEach(updateEntry);
  };
  const addFiles=items=>{
    if(busy)return;
    const existing=batch.filter(x=>x.state!=='done');
    for(const x of batch)if(x.state==='done')x.row.remove();
    batch=existing;
    let overflow=false;
    for(const file of items){
      if(batch.length>=MAX_BATCH){overflow=true;break;}
      const error=validateFile(file),entry={file,error,state:error?'invalid':'queued',progress:0};
      entry.row=make('li','queue-row');
      const name=make('span','queue-name',file.name);
      entry.detail=make('span','queue-detail');
      entry.progressBar=make('progress','queue-progress');entry.progressBar.max=100;
      entry.progressBar.setAttribute('aria-label','Upload progress for '+file.name);
      entry.remove=button('Remove',()=>{
        batch=batch.filter(x=>x!==entry);entry.row.remove();updateQueue();
      });
      entry.remove.setAttribute('aria-label','Remove '+file.name+' from queue');
      const details=make('div','queue-copy');details.append(name,entry.detail,entry.progressBar);
      entry.row.append(details,entry.remove);queue.append(entry.row);batch.push(entry);
    }
    message(overflow?'You can queue up to '+MAX_BATCH+' files at a time.':'',overflow);
    updateQueue();
  };
  picker.addEventListener('change',()=>{addFiles(picker.files);picker.value='';});
  const fileDrag=e=>Array.from(e.dataTransfer?.types||[]).includes('Files');
  document.addEventListener('dragover',e=>{if(fileDrag(e))e.preventDefault();});
  document.addEventListener('drop',e=>{if(fileDrag(e))e.preventDefault();});
  zone.addEventListener('dragover',e=>{if(!fileDrag(e))return;e.preventDefault();e.dataTransfer.dropEffect=busy?'none':'copy';if(!busy)zone.classList.add('drop-active');});
  zone.addEventListener('dragleave',e=>{if(!zone.contains(e.relatedTarget))zone.classList.remove('drop-active');});
  zone.addEventListener('drop',e=>{e.preventDefault();zone.classList.remove('drop-active');if(e.dataTransfer?.files.length)addFiles(e.dataTransfer.files);});
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    if(busy||!batch.some(x=>x.state==='queued'||x.state==='failed'))return;
    busy=true;updateQueue();
    const targets=batch.filter(x=>x.state==='queued'||x.state==='failed');
    message('Uploading '+targets.length+' '+(targets.length===1?'file':'files')+' privately…');
    const headers={'x-file-shelf':'manage'};
    try{
      await uploadBatch(targets,{
        reserve:file=>api(manage,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({name:file.name,size:file.size})}),
        transfer:(file,ticket,progress)=>upload(ticket.pathname,file,{access:'private',handleUploadUrl:'/api/blob/upload',multipart:true,contentType:'application/octet-stream',onUploadProgress:({percentage})=>progress(percentage)}),
        finish:ticket=>api(manage+'/'+ticket.id,{method:'PUT',headers}),
        changed:updateEntry
      });
      const done=targets.filter(x=>x.state==='done').length,failed=targets.length-done;
      const refreshed=await refresh();
      const result=done?done+' '+(done===1?'file uploaded':'files uploaded')+' privately. ':'';
      message((result+(failed?failed+' failed. Fix the issue or retry from the queue.':!refreshed?'Refresh the page to see your files.':'Publish files when you’re ready.')).trim(),!!failed);
    }finally{busy=false;updateQueue();}
  });
  updateQueue();
  refresh();
}

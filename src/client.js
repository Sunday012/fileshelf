import {upload} from "@vercel/blob/client";
'use strict';
const el=id=>document.getElementById(id);
const view=document.body.dataset.view;
const max=25*1024*1024;
const date=new Intl.DateTimeFormat(undefined,{dateStyle:'medium'});
const size=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(1)+' MB';
let files=[];
const status=(msg,error=false)=>{const p=el(view+'-status');p.textContent=msg;p.toggleAttribute('data-error',error)};
const make=(tag,cls,label)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(label!==undefined)n.textContent=label;return n};
async function api(path,opts) {
  const r=await fetch(path,opts);
  const j=await r.json();
  if(!r.ok) throw new Error(j.error||'Try again in a moment.');
  return j;
}
const manage='/api/manage/files';
const button=(label,click,cls='')=>{const b=make('button','action '+cls,label);b.type='button';b.addEventListener('click',()=>click(b));return b};
function render() {
  const list=el(view+'-list');list.replaceChildren();
  const query=view==='public'?el('find').value.toLowerCase().trim():'';
  const shown=files.filter(f=>f.name.toLowerCase().includes(query));
  if(view==='public') el('public-count').textContent=files.length+' '+(files.length===1?'shared file':'shared files');
  status(shown.length?'':query?'No files match that search.':view==='public'?'No public files yet. Check back when something has been shared.':'No uploads yet.');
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
    p.textContent='If that is the owner email, a six-digit code has been sent.';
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
  el('uploader').addEventListener('submit',async e=>{
    e.preventDefault();
    const f=el('file').files[0];
    if(!f)return;
    if(!f.size||f.size>max){status('Choose a non-empty file no larger than 25 MB.',true);return;}
    status('Uploading privately…');
    await change(e.submitter,async()=>{
      const ticket=await api(manage,{method:'POST',headers:{'x-file-shelf':'manage','Content-Type':'application/json'},body:JSON.stringify({name:f.name,size:f.size})});
      try{
        await upload(ticket.pathname,f,{access:'private',handleUploadUrl:'/api/blob/upload',multipart:true,contentType:'application/octet-stream',
          onUploadProgress:({percentage})=>status('Uploading privately… '+Math.floor(percentage)+'%')
        });
        await api(manage+'/'+ticket.id,{method:'PUT',headers:{'x-file-shelf':'manage'}});
        el('uploader').reset();
      } catch(error) { await refresh(); throw error; }
    },'Uploaded privately. Publish it when you’re ready.');
  });
  refresh();
}

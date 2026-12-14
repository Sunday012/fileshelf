(() => {
  const panel=document.getElementById('install-panel');
  const button=document.getElementById('install-shelf');
  if(!panel || document.body.dataset.view!=='public')return;

  if(navigator.serviceWorker){
    navigator.serviceWorker.register('/shelf-worker.js').catch(()=>{});
  }
  if(matchMedia('(display-mode: standalone)').matches || navigator.standalone){
    panel.hidden=true;
    return;
  }
  let prompt;
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();
    prompt=event;
    button.hidden=false;
  });
  window.addEventListener('appinstalled',()=>{
    prompt=null;
    panel.hidden=true;
  });
  button.addEventListener('click',async()=>{
    if(!prompt)return;
    const offered=prompt;
    prompt=null;
    button.hidden=true;
    try{await offered.prompt();}catch{/* Browser menu remains available. */}
  });
})();

(()=>{
 if(!['https:','http:'].includes(location.protocol)){document.documentElement.classList.add('local-file');return;}
 const status=document.getElementById('offlineState'),expected=document.querySelector('meta[name="tierfreunde-version"]')?.content;
 if(!status)return;
 if(!('serviceWorker' in navigator)){status.textContent='Zum Offline-Spielen kannst du die Offline-Datei herunterladen.';return;}
 status.textContent='Deine Tierwelten werden fürs Offline-Spielen gespeichert …';
 const failed=()=>{status.textContent='Offline-Speicherung noch nicht vollständig. Bitte später mit Internet neu öffnen.';};
 navigator.serviceWorker.register('./service-worker.js',{scope:'./',updateViaCache:'none'}).then(reg=>{
  const check=()=>{for(const worker of [reg.waiting,reg.active])if(worker){const channel=new MessageChannel();channel.port1.onmessage=e=>{channel.port1.close();if(e.data.ready&&e.data.version===expected)status.textContent='Alle Tierwelten sind zum Offline-Spielen bereit. ✓';};worker.postMessage('OFFLINE_STATUS',[channel.port2]);}};
  const watch=worker=>{if(!worker)return;worker.addEventListener('statechange',()=>{if(worker.state==='installed'||worker.state==='activated')check();if(worker.state==='redundant')failed();});};
  watch(reg.installing);reg.addEventListener('updatefound',()=>watch(reg.installing));navigator.serviceWorker.addEventListener('controllerchange',check);navigator.serviceWorker.ready.then(check);check();
 }).catch(failed);
})();

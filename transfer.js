// Local, versioned exchange. Only progress crosses devices. PIN and audio stay local.
window.createTransfer=function({key,save,sets,cards,version,tasks,types,cosmetics,slots,milestones,allowed,persistent}){
  const backupKey=key+'_previous', setKeys=Object.keys(sets), ids=Object.keys(cards).sort();
  const dialog=document.createElement('dialog');
  dialog.id='transfer';
  dialog.setAttribute('aria-labelledby','transferTitle');
  document.body.append(dialog);
  const el=sel=>dialog.querySelector(sel);
  const check=ok=>{if(!ok)throw Error('Invalid save')};
  function num(v,max=1e9){check(Number.isSafeInteger(v)&&v>=0&&v<=max);return v}
  function one(v,choices){check(choices.includes(v));return v}
  function list(v,max,fn){check(Array.isArray(v)&&v.length<=max);return v.map(fn)}
  function matchData(m,sk,active){
    if(m==null)return null;
    const card=id=>{check(typeof id==='string'&&Object.hasOwn(cards,id)&&cards[id].set===sk&&!cards[id].young);return id};
    function task(t){
      const found=tasks.find(x=>x.field===t.field&&x.low===t.low);
      check(found);return {...found};
    }
    const results=list(m.results,5,r=>{
      const row={task:task(r.task),player:card(r.player),opponent:card(r.opponent),winner:one(r.winner,['player','computer','tie'])};
      for(const field of ['playerValue','opponentValue'])if(r[field]!=null){
        check(Number.isFinite(r[field])&&r[field]>=0);row[field]=r[field];
      }
      return row;
    });
    const data={score:num(m.score,5),computer:num(m.computer,5),ties:num(m.ties,5),results};
    if(active){
      const phase=one(m.phase,['choose','reveal']),round=num(m.round,5);
      check(round>0&&results.length===round-(phase==='choose'?1:0)&&m.hand.length);
      Object.assign(data,{phase,round,hand:list(m.hand,3,card),opponent:card(m.opponent),task:task(m.task)});
    }else if(m.legacy)data.legacy=true;
    return data;
  }
  // Rebuild every field from known types. Imported strings never become HTML or task labels.
  function clean(s){
    check(s.contentVersion===version&&Object.keys(s.sets).length===setKeys.length);
    const out={contentVersion:version,set:one(s.set,setKeys),hearts:num(s.hearts),sets:{},expert:{},duels:{},learning:{}};
    if(s.updatedAt)out.updatedAt=num(s.updatedAt,8640000000000000);
    for(const sk of setKeys){
      const a=s.sets[sk],e=s.expert[sk],d=s.duels[sk],owned={};
      for(const [id,n] of Object.entries(a.owned)){
        check(Object.hasOwn(cards,id)&&cards[id].set===sk);if(num(n))owned[id]=n;
      }
      out.sets[sk]={owned,packs:num(a.packs),milestones:list(a.milestones,milestones.length,v=>one(v,milestones))};
      out.expert[sk]={answered:num(e.answered),correct:num(e.correct)};
      out.duels[sk]={played:num(d.played),wins:num(d.wins),best:num(d.best,5),active:matchData(d.active,sk,true),last:matchData(d.last,sk,false)};
      if(typeof d.contentNotice==='boolean')out.duels[sk].contentNotice=d.contentNotice;
    }
    for(const [id,l] of Object.entries(s.learning)){
      check(Object.hasOwn(cards,id));
      out.learning[id]={known:list(l.known,types.length,v=>one(v,types)),retry:list(l.retry,types.length,v=>one(v,types))};
    }
    const g=s.gallery,c=s.cosmetics;
    check(typeof g.title==='string'&&g.title.length<=48&&typeof g.motif==='string'&&g.motif.length<=60&&g.slots.length===slots);
    out.gallery={title:g.title,motif:g.motif,slots:list(g.slots,slots,id=>id===null?null:one(id,ids))};
    out.cosmetics={unlocked:list(c.unlocked,cosmetics.length,v=>one(v,cosmetics.map(x=>x.id)))};
    for(const k of ['theme','title','back'])out.cosmetics[k]=one(c[k],cosmetics.filter(x=>x.kind===k).map(x=>x.value));
    if(s.day){
      const {date,packs,quiz,gift}=s.day;
      check(typeof date==='string'&&/^\d{4}-\d{1,2}-\d{1,2}$/.test(date)&&typeof gift==='boolean');
      out.day={date,packs:num(packs),quiz:num(quiz),gift};
    }
    return out;
  }
  const bytes=text=>new TextEncoder().encode(text);
  async function digest(text){
    const hash=await crypto.subtle.digest('SHA-256',bytes(text));
    return Array.from(new Uint8Array(hash).slice(0,12),b=>b.toString(16).padStart(2,'0')).join('');
  }
  async function pack(){
    const data=clean(save);
    // Compact the two card-indexed tables, retaining the order of learned questions.
    const index=ids.map(id=>{
      const l=data.learning[id], n=data.sets[cards[id].set].owned[id]||0;
      return l?[n,...[l.known,l.retry].map(a=>a.map(v=>types.indexOf(v)).join(''))]:n;
    });
    delete data.learning;
    for(const s of Object.values(data.sets))delete s.owned;
    // Omit empty duel and quiz records to keep typical saves within a single code.
    for(const sk of setKeys){
      const d=data.duels[sk],e=data.expert[sk];
      if(!d.played&&!d.wins&&!d.best&&!d.active&&!d.last&&d.contentNotice===undefined)delete data.duels[sk];
      if(!e.answered&&!e.correct)delete data.expert[sk];
    }
    const json=JSON.stringify([data,index]);
    let raw=bytes(json),mode='J';
    if(window.CompressionStream){
      raw=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
      mode='G';
    }
    const body=mode+btoa(Array.from(raw,v=>String.fromCharCode(v)).join(''));
    return 'TF1.'+await digest(body)+'.'+body;
  }
  async function unpack(text){
    check(text.length<=150000);
    const [,sum,body]=/^TF1\.([a-f0-9]{24})\.([GJ][A-Za-z0-9+/=]+)$/.exec(text)||[];
    check(body&&await digest(body)===sum);
    let stream=new Blob([Uint8Array.from(atob(body.slice(1)),v=>v.charCodeAt(0))]).stream();
    if(body[0]==='G')stream=stream.pipeThrough(new DecompressionStream('gzip'));
    const reader=stream.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
    let json='';
    try{
      while(true){
        const {value,done}=await reader.read();if(done)break;
        json+=decoder.decode(value,{stream:true});check(json.length<=100000);
      }
    }finally{await reader.cancel()}
    const [data,index]=JSON.parse(json+decoder.decode());
    check(Array.isArray(index)&&index.length===ids.length);
    data.learning={};
    for(const sk of setKeys){
      data.sets[sk].owned={};
      data.duels[sk]??={played:0,wins:0,best:0,active:null,last:null};
      data.expert[sk]??={answered:0,correct:0};
    }
    index.forEach((v,i)=>{
      const id=ids[i],n=Array.isArray(v)?v[0]:v;
      if(num(n))data.sets[cards[id].set].owned[id]=n;
      if(Array.isArray(v)){
        const fields=str=>Array.from(str,j=>types[num(Number(j),types.length-1)]);
        data.learning[id]={known:fields(v[1]),retry:fields(v[2])};
      }
    });
    return clean(data);
  }
  let camera,timer,epoch=0,original,parts,source;
  const valid=token=>token===epoch&&dialog.open&&allowed();
  function stop(){
    epoch++;clearTimeout(timer);
    camera?.getTracks().forEach(t=>t.stop());camera=null;
  }
  function screen(title,html,back=true){
    stop();
    dialog.innerHTML='<h3 id="transferTitle">'+title+'</h3>'+html+
      '<button class="back">'+(back?'Zurück':'Schließen')+'</button>';
    el('.back').onclick=back?menu:()=>dialog.close();
    dialog.scrollTop=0;
    return epoch;
  }
  function problem(message){
    screen('Übertragung angehalten','<p role="alert">'+message+'</p><p>Dein Spielstand bleibt erhalten.</p>');
  }
  const bad=()=>problem('Die Sicherung ist beschädigt oder passt nicht zu dieser Version von Tierfreunde. Bitte aktualisiere beide Geräte und versuche es erneut.');
  function menu(){
    if(!allowed())return dialog.close();
    let hasBackup=false;
    try{hasBackup=!!localStorage.getItem(backupKey)}catch{}
    screen('Spielstand mitnehmen',`
      <p>Auf dem zuletzt gespielten Gerät senden, auf dem anderen empfangen. Vor jedem Wechsel erneut übertragen.</p>
      <div class="actions">
        <button class="primary" id="sendSave">Spielstand senden</button>
        <button class="primary" id="receiveSave">Spielstand empfangen</button>
        <button id="saveFile">Sicherung als Datei speichern</button>
        <button id="readFile">Sicherung aus Datei öffnen</button>
        ${hasBackup?'<button id="undoSave">Letzte Übernahme rückgängig machen</button>':''}
      </div>
      <p>Die Eltern-PIN bleibt auf diesem Gerät. Zeige den Code nur der Person, die deinen Spielstand bekommen soll.</p>
      <input type="file" id="transferFile" hidden accept=".txt,text/plain">`,false);
    el('#sendSave').onclick=()=>send(false);
    el('#saveFile').onclick=()=>send(true);
    el('#receiveSave').onclick=()=>{parts=new Map();source=null;scan()};
    el('#readFile').onclick=()=>el('#transferFile').click();
    const token=epoch;
    el('#transferFile').onchange=async e=>{
      const file=e.target.files[0];if(!file)return;
      try{check(file.size<=150000);const data=await unpack((await file.text()).trim());if(valid(token))preview(data)}
      catch{if(valid(token))bad()}
    };
    if(hasBackup)el('#undoSave').onclick=()=>{
      try{preview(clean(JSON.parse(localStorage.getItem(backupKey))),true)}catch{bad()}
    };
  }
  async function send(file){
    const token=screen('Spielstand vorbereiten','<p role="status">Einen Moment …</p>');
    try{
      const payload=await pack();if(!valid(token))return;
      if(file){
        const url=URL.createObjectURL(new Blob([payload],{type:'text/plain'}));
        const link=document.createElement('a');link.href=url;
        link.download='Tierfreunde-'+new Date().toISOString().slice(0,10)+'.txt';
        dialog.append(link);link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
        menu();return;
      }
      const chunks=payload.match(/.{1,740}/g),group=payload.split('.')[1];
      if(chunks.length>20)return problem('Dieser Spielstand ist sehr groß. Bitte nutze die Dateisicherung.');
      function draw(i){
        const qr=qrcode(0,'M');
        qr.addData(['TFQR1',group,i+1,chunks.length,chunks[i]].join(':'));qr.make();
        screen('Spielstand senden',`<p>Am anderen Gerät im Elternbereich „Spielstand empfangen“ wählen und den Code scannen.</p>
          <canvas aria-label="QR-Code für den Spielstand"></canvas>
          ${chunks.length>1?`<p>Code ${i+1} von ${chunks.length} · Nach dem Scannen weiterblättern.</p>
          <div class="prow2"><button id="prevCode" ${i?'':'disabled'}>Vorheriger</button>
          <button class="primary" id="nextCode" ${i+1===chunks.length?'disabled':''}>Nächster Code</button></div>`:''}`);
        const canvas=el('canvas'),n=qr.getModuleCount(),ctx=canvas.getContext('2d');
        canvas.width=canvas.height=(n+8)*6;ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.fillStyle='black';
        for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))ctx.fillRect((x+4)*6,(y+4)*6,6,6);
        if(chunks.length>1){
          el('#prevCode').onclick=()=>draw(i-1);el('#nextCode').onclick=()=>draw(i+1);
        }
      }
      draw(0);
    }catch{if(valid(token))bad()}
  }
  function stats(s){
    const counts=Object.values(s.sets).flatMap(a=>Object.values(a.owned)).filter(n=>n>0);
    return [counts.length,counts.reduce((a,b)=>a+b,0)-counts.length,s.hearts,
      s.updatedAt?new Date(s.updatedAt).toLocaleString('de-DE',{dateStyle:'short',timeStyle:'short'}):'Unbekannt'];
  }
  function preview(data,undo=false){
    if(!persistent)return problem('Der Browser kann keine dauerhafte Sicherung speichern. Bitte erlaube lokalen Speicher.');
    const current=clean(save),a=stats(current),b=stats(data);
    const older=data.updatedAt&&current.updatedAt&&data.updatedAt<current.updatedAt;
    screen(undo?'Sicherung wiederherstellen':'Spielstände vergleichen',`
      <table><thead><tr><th></th><th>Hier</th><th>${undo?'Sicherung':'Empfangen'}</th></tr></thead><tbody>
      ${['Verschiedene Karten','Doppelte','Herzchen','Letzte Änderung'].map((label,i)=>'<tr><th>'+label+'</th><td>'+a[i]+'</td><td>'+b[i]+'</td></tr>').join('')}
      </tbody></table>
      ${older?'<p class="warn" role="alert">Dieser Spielstand ist älter als der auf diesem Gerät.</p>':''}
      <p>Der Spielstand hier wird ersetzt. Fortschritte werden nicht zusammengeführt. Der bisherige Stand wird als letzte Sicherung auf diesem Gerät gespeichert.</p>
      <button class="primary" id="applySave">${undo?'Sicherung wiederherstellen':older?'Älteren Stand trotzdem übernehmen':'Spielstand übernehmen'}</button>`);
    el('#applySave').onclick=()=>{
      if(!allowed())return;
      try{
        if(localStorage.getItem(key)!==original||JSON.stringify({...JSON.parse(original),day:undefined})!==JSON.stringify({...save,day:undefined}))return problem('Der Spielstand hat sich geändert. Bitte öffne die App neu.');
        const previous=localStorage.getItem(backupKey);
        const next=JSON.stringify({...data,pin:save.pin});
        localStorage.setItem(backupKey,JSON.stringify(current));
        try{localStorage.setItem(key,next)}
        catch(err){
          if(previous===null)localStorage.removeItem(backupKey);else localStorage.setItem(backupKey,previous);
          throw err;
        }
      }catch{return problem('Die Sicherung konnte nicht gespeichert werden. Bitte prüfe den freien Speicherplatz.')}
      dialog.close();location.reload();
    };
  }
  async function scan(){
    const token=screen('Spielstand empfangen',`<p>Richte die Kamera auf den QR-Code des anderen Geräts.</p>
      <video muted autoplay playsinline></video><p role="status">Kamera wird geöffnet …</p>`);
    const video=el('video'),status=el('[role=status]');
    try{
      const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280}},audio:false});
      if(!valid(token)){stream.getTracks().forEach(t=>t.stop());return}
      camera=stream;video.srcObject=stream;await video.play();
      if(!valid(token))return;
    }catch{
      if(valid(token))problem('Keine Kamera verfügbar. Erlaube den Kamerazugriff oder nutze „Sicherung aus Datei öffnen“.');return;
    }
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
    status.textContent='Halte den ganzen Code im Bild.';
    async function frame(){
      if(!valid(token))return;
      try{
        const side=Math.min(video.videoWidth,video.videoHeight),size=Math.min(side,960);
        if(size){
          if(canvas.width!==size)canvas.width=canvas.height=size;
          ctx.drawImage(video,(video.videoWidth-side)/2,(video.videoHeight-side)/2,side,side,0,0,size,size);
          const hit=jsQR(ctx.getImageData(0,0,size,size).data,size,size,{inversionAttempts:'dontInvert'});
          if(hit){
            const m=/^TFQR1:([a-f0-9]{24}):(\d{1,2}):(\d{1,2}):([A-Za-z0-9+/.=]{1,740})$/.exec(hit.data);
            if(!m||+m[2]<1||+m[2]>+m[3]||+m[3]>20||source&&source!==m[1]+':'+m[3]){
              status.textContent='Dieser Code gehört nicht zur aktuellen Übertragung.';
            }else{
              source=m[1]+':'+m[3];parts.set(+m[2],m[4]);
              if(parts.size===+m[3]){
                const read=screen('Spielstand prüfen','<p>Alle Codes gelesen.</p>');
                try{
                  const text=Array.from({length:parts.size},(_,i)=>parts.get(i+1)).join('');
                  check(text.split('.')[1]===m[1]);
                  const data=await unpack(text);if(valid(read))preview(data);
                }catch{if(valid(read))bad()}
                return;
              }
              let next=1;while(parts.has(next))next++;
              status.textContent=parts.size+' von '+m[3]+' gelesen. Bitte Code '+next+' anzeigen.';
            }
          }
        }
      }catch{return problem('Der Code konnte nicht gelesen werden. Bitte versuche es erneut oder nutze die Datei.')}
      timer=setTimeout(frame,180);
    }
    frame();
  }
  dialog.addEventListener('close',()=>{stop();dialog.replaceChildren();parts=null;original=null});
  function hide(){if(dialog.open){stop();dialog.close()}}
  window.addEventListener('pagehide',hide);
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&camera)hide()});
  return ()=>{
    if(!allowed())return;
    try{original=localStorage.getItem(key)}catch{original=null}
    dialog.showModal();
    menu();
  };
};


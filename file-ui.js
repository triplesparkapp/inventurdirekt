/*
 * file-ui.js - Schichtübergabe per Datei (0.1.6). Ersetzt die frühere
 * Google-Übergabe. Keine Konten, keine Cloud. Die App erzeugt eine
 * JSON-Übergabedatei und übergibt sie an die Android-Teilen-Auswahl
 * (z. B. WhatsApp). Empfang: Datei auswählen oder direkt aus einer anderen
 * App mit InvTest öffnen.
 */
'use strict';
(function(){
  const H=window.InvHandoff;
  // Katalog-Abgleich je Inventurart. Der Wochenkatalog-Text ist unverändert,
  // damit Wochendateien zwischen gleichen App-Versionen kompatibel bleiben.
  const catalogs={
    weekly:JSON.stringify({products:window.PRODUCTS,areas:AREA_DEFS}),
    weeklyDaily:JSON.stringify({products:MODES.weeklyDaily.products(),areas:MODES.weeklyDaily.areas})
  };
  function curMode(){return window.__invMode?window.__invMode():'weekly'}
  function catalog(){return catalogs[curMode()]}
  // Archivtyp der aktiven Art (Woche: keiner).
  function invType(){return MODES[curMode()].type||undefined}
  // Weekly + Daily (0.2.7): Artikelauswahl des Inventurstands prüfen bzw. übernehmen.
  function checkCurrent(){return window.__invCheckCurrent?window.__invCheckCurrent():undefined}
  function scopeOfCurrent(){return window.__invScopeOfCurrent?window.__invScopeOfCurrent():undefined}
  const WRONG_MODE='Die Übergabe ist nur in der wöchentlichen Inventur und in Weekly + Daily möglich.';
  const requests=new Map();
  let seqCounter=0;
  let preview=null;            // {raw,p}
  let pendingImportRaw=null;   // Datei, die auf einen freien Bildschirm wartet
  // Ungewisser Speicherausgang einer Übergabe gilt nur für die betroffene Art.
  const runtimeErrors={};
  function runtimeError(){return !!runtimeErrors[curMode()]}
  // Notizentwürfe je Inventurart (ein gemeinsames Eingabefeld).
  const noteDrafts={};

  function bridge(){return window.InvFile}
  function device(){
    const b=bridge();
    if(!b||typeof b.deviceId!=='function')throw new Error('Die Dateiübergabe ist nur in der Android-App verfügbar.');
    const d=b.deviceId();
    if(!H.id(d))throw new Error('Gerätekennung nicht verfügbar.');
    return d;
  }
  function deviceIdSafe(){try{return device()}catch(e){return ''}}
  function status(message){const el=$('#handoffStatus');if(el)el.textContent=message||''}

  function randId(){
    try{
      return Array.from(crypto.getRandomValues(new Uint8Array(16))).map(n=>n.toString(16).padStart(2,'0')).join('');
    }catch(e){
      return 'id'+Date.now().toString(36)+Math.random().toString(36).slice(2,12);
    }
  }
  function dateStamp(ts){
    const d=new Date(ts);
    const p=x=>String(x).padStart(2,'0');
    return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());
  }

  // Der Alt-Stand der früheren Google-Übergabe gehört nur zur Wocheninventur.
  function legacyRaw(){return curMode()==='weekly'?(window.__invLegacyTransferRaw||null):null}
  function legacyLocked(){return curMode()==='weekly'&&!!window.__invTransferLegacyLocked}
  // Übernahme/Sicherung nur bei geklärtem Speicherzustand und nicht über einen
  // nur lesbaren Alt-Stand hinweg.
  function importAllowed(){return handoffMode()&&storageStatus==='ok'&&!runtimeError()&&!legacyLocked()}
  // Die Übergabe gehört zur Wocheninventur und (seit 0.2.5) zu Weekly + Daily,
  // jeweils mit eigenem Stand. container/storageStatus zeigen immer auf die
  // aktive Art; die tägliche Inventur hat keine Übergabe.
  function handoffMode(){return curMode()==='weekly'||curMode()==='weeklyDaily'}
  // Zur Inventurart einer empfangenen Datei wechseln (andere Stände bleiben unverändert).
  function ensureMode(target){return curMode()===target||(typeof window.__invSwitchMode==='function'&&window.__invSwitchMode(target)&&curMode()===target)}
  function modeName(m){return MODES[m]?MODES[m].label:m}

  // Bruecken-Antworten (share / pick).
  window.__invFileResult=function(id,ok,payload,error){
    const r=requests.get(id);
    if(!r)return;
    requests.delete(id);
    clearTimeout(r.timer);
    r.resolve({ok:!!ok,payload:payload||null,error:error||null});
  };
  function callBridge(method,extra){
    return new Promise((resolve,reject)=>{
      const b=bridge();
      if(!b||typeof b[method]!=='function'){reject(new Error('Diese Funktion ist nur in der Android-App verfügbar.'));return}
      const id='file-'+Date.now()+'-'+(++seqCounter);
      const timer=setTimeout(()=>{requests.delete(id);resolve({ok:false,payload:null,error:'Zeitüberschreitung. Bitte erneut versuchen.'})},180000);
      requests.set(id,{resolve,reject,timer});
      try{
        if(method==='shareInventory')b.shareInventory(id,extra.filename,extra.text);
        else if(method==='shareText')b.shareText(id,extra.text);
        else b.pickInventoryFile(id);
      }catch(e){requests.delete(id);clearTimeout(timer);reject(e)}
    });
  }

  // Reine Textnachricht an die Android-Teilen-Auswahl (Meldungen fehlender Artikel).
  window.__invShareText=function(text){
    return callBridge('shareText',{text:String(text||'')}).then(r=>!!r.ok).catch(()=>false);
  };

  function render(){
    const t=container.transfer;
    const locked=transferBlocked();
    const sent=!!(t&&t.mode==='sent');
    const owned=!!(t&&t.mode==='owned');
    const canShelve=sent||legacyLocked();
    const storeOk=storageStatus==='ok'&&!runtimeError();
    $('#handoffSend').disabled=handoffBusy||locked||!container.current||!storeOk;
    $('#handoffReshare').classList.toggle('hidden',!sent);
    $('#handoffReshare').disabled=handoffBusy;
    $('#handoffTake').disabled=handoffBusy||!importAllowed();
    $('#handoffShelve').classList.toggle('hidden',!canShelve);
    $('#handoffShelve').disabled=handoffBusy||!storeOk;
    $('#handoffNote').disabled=handoffBusy||locked;
    ['newInventoryButton','archiveButton','discardButton','finishAreaButton'].forEach(id=>{
      const el=$('#'+id);if(el)el.disabled=handoffBusy||locked;
    });
    const banner=$('#handoffBanner');
    if(!handoffMode()){banner.textContent='';banner.classList.add('hidden');return}
    let text='';
    if(handoffBusy)text='Übergabe-Vorgang läuft. Änderungen sind vorübergehend gesperrt.';
    else if(legacyLocked())text='Dieser Stand stammt aus der früheren Google-Übergabe und ist hier nur lesbar. Über „Stand sichern & leer neu beginnen“ hier neu anfangen; die Daten bleiben als Sicherung im Archiv.';
    else if(sent)text='Diese Inventur wurde übergeben und ist hier nur lesbar. Dieselbe Übergabedatei kann erneut geteilt werden. Kein Nachweis für Zustellung oder Übernahme.';
    else if(owned)text='Übernommene Inventur. Offene Positionen können auf diesem Gerät weitergezählt werden.';
    if(t&&t.note)text+=(text?' ':'')+'Übergabenotiz: '+t.note;
    banner.textContent=text;
    banner.classList.toggle('hidden',!text);
  }
  window.__invRenderHandoff=render;

  function commit(next){
    if(!handoffMode())throw new Error(WRONG_MODE);
    try{H.durable(localStorage,next,MODES[curMode()].key)}
    catch(e){
      runtimeErrors[curMode()]=!e.result||!!e.result.uncertain;
      storageStatus=runtimeError()?'uncertain':'unsaved';
      storageError=e.result||{message:e.message};
      updateStorageBanner();
      throw e;
    }
    container=next;
    runtimeErrors[curMode()]=false;storageStatus='ok';storageError=null;updateStorageBanner();
    countDraft=null;saveUi();renderAll();
  }

  async function busy(fn){
    if(handoffBusy)return;
    if(!handoffMode()){status(WRONG_MODE);return}
    handoffBusy=true;render();
    try{await fn()}
    catch(e){status(e&&e.message?e.message:'Vorgang nicht möglich.')}
    finally{handoffBusy=false;renderAll()}
  }

  async function shareCurrentFile(){
    const t=container.transfer;
    if(!t||t.mode!=='sent')throw new Error('Keine Übergabedatei vorhanden.');
    const filename='Inventur-'+(curMode()==='weeklyDaily'?'WeeklyDaily-':'')+dateStamp(t.createdAt)+'-'+String(t.fileId).slice(0,6)+'.json';
    const r=await callBridge('shareInventory',{filename,text:t.payload});
    if(r.ok)status('Teilen-Auswahl geöffnet. Bitte WhatsApp wählen und selbst an die nächste zählende Person senden. Kein Zustellnachweis – im Chat bestätigen lassen.');
    else status(r.error||'Teilen nicht möglich. Die Übergabe bleibt gespeichert – „Übergabedatei erneut teilen“.');
  }

  // --- Übergeben --------------------------------------------------------
  // Prüfungen + Rückfrage laufen VOR busy(), damit handoffBusy nicht die
  // eigene writeBlocked()-Prüfung auslöst.
  $('#handoffSend').onclick=async()=>{
    if(handoffBusy||!handoffMode()||writeBlocked()||!container.current)return;
    const sendMode=curMode();
    const note=$('#handoffNote').value.trim();
    const ok=await askPrompt({
      title:'Inventur übergeben?',
      message:'InvTest erstellt jetzt eine Übergabedatei mit dem vollständigen gespeicherten Zählstand und der Notiz. Danach ist dieser Stand hier nur lesbar. Anschließend wählst du selbst WhatsApp und die Empfängerin oder den Empfänger.',
      confirmLabel:'Übergabedatei erstellen'
    });
    // Kein Wechsel der Inventurart während der Rückfrage (sonst falscher Stand).
    if(!ok||handoffBusy||curMode()!==sendMode||!handoffMode()||writeBlocked()||!container.current)return;
    busy(async()=>{
      let dev;
      try{dev=device()}catch(e){status(e.message);return}
      const next=H.prepareSend(container,{deviceId:dev,fileId:randId(),seq:H.nextSeq(container),note,now:Date.now(),catalog:catalog(),inventoryType:invType(),checkCurrent:checkCurrent()});
      commit(next);   // Sequenz + Übergabe-Log liegen jetzt atomar im Container
      $('#handoffNote').value='';
      await shareCurrentFile();
    });
  };

  $('#handoffReshare').onclick=()=>busy(async()=>{ await shareCurrentFile(); });

  // --- Übernehmen: Datei auswählen -------------------------------------
  $('#handoffTake').onclick=()=>{
    if(!handoffMode()){status(WRONG_MODE);return}
    if(handoffBusy||!importAllowed()){status('Übernahme ist gerade nicht möglich – bitte oben angezeigten Hinweis beachten.');return}
    // Die Vorschau erst nach Ende des Auswahlvorgangs öffnen: eine Datei der
    // anderen Inventurart kann nur ohne laufenden Vorgang dorthin wechseln.
    let picked=null;
    busy(async()=>{
      const r=await callBridge('pickInventoryFile',{});
      if(!r.ok||!r.payload){status(r.error||'Es wurde keine Datei ausgewählt.');return}
      picked=r.payload;
    }).then(()=>{if(picked)openPreview(picked)});
  };

  // Direkt aus einer anderen App (WhatsApp) geöffnete Datei.
  window.__invOnFileOpened=function(){
    try{
      const b=bridge();
      const text=b&&typeof b.consumePendingFile==='function'?b.consumePendingFile():'';
      if(text){pendingImportRaw=text;flushPendingImport()}
    }catch(e){status(e&&e.message?e.message:'Die Datei konnte nicht geöffnet werden.')}
  };
  // Eine wartende Datei erst anbieten, wenn kein Dialog offen ist (kein
  // Verwerfen einer laufenden Eingabe).
  function flushPendingImport(){
    if(!pendingImportRaw)return;
    if(document.querySelector('dialog[open]')){
      status('Eine empfangene Übergabedatei wartet. Bitte zuerst den offenen Dialog abschließen.');
      return;
    }
    const raw=pendingImportRaw;pendingImportRaw=null;
    openPreview(raw);
  }

  function openPreview(raw){
    if(document.querySelector('dialog[open]')){pendingImportRaw=raw;flushPendingImport();return}
    // Eine empfangene Übergabedatei betrifft genau ihre Inventurart (Woche oder
    // Weekly + Daily): vorher dorthin wechseln; die anderen Stände bleiben
    // unverändert. Unbekannte Arten werden nicht übernommen.
    const type=H.payloadType(raw);
    const target=type==null?'weekly':Object.keys(MODES).find(k=>MODES[k].type===type&&catalogs[k]);
    if(!target){status('Diese Übergabedatei gehört zu einer unbekannten Inventurart. Bitte auf beiden Geräten dieselbe InvTest-Version verwenden.');return}
    if(!ensureMode(target)){pendingImportRaw=raw;status('Eine empfangene Übergabedatei wartet. Bitte zu „'+modeName(target)+'“ wechseln.');return}
    if(!importAllowed()){
      status(legacyLocked()
        ?'Zuerst „Stand sichern & leer neu beginnen“ – danach kann eine Übergabe übernommen werden.'
        :'Übernahme erst nach Klärung des Speicherzustands (App neu starten).');
      return;
    }
    if(document.querySelector('dialog[open]')){pendingImportRaw=raw;flushPendingImport();return}
    let p;
    try{p=H.validatePayload(raw,catalog(),invType(),checkCurrent())}
    catch(e){status(e.message);return}
    const check=H.inspectIncoming(container,p,deviceIdSafe());
    if(check.level==='block'){status(check.message);return}
    preview={raw,p,mode:target};
    // Vorschau mit der Artikelauswahl der Datei (nicht mit den Einstellungen dieses Geräts).
    const view=window.__invScopedFor?window.__invScopedFor(p.data.current):{areas:areaDefs(),products:catalogProducts()};
    const snap=Core.buildHistoryEntry(p.data.current,{areas:view.areas,products:view.products,now:p.createdAt,appVersion:APP_VERSION});
    const done=snap.areas.filter(a=>a.completed).length;
    $('#handoffPreviewText').innerHTML=
      '<p><strong>'+escapeHtml(modeName(target))+'</strong></p>'+
      '<p><strong>'+escapeHtml(fmtDateTime(p.createdAt))+'</strong></p>'+
      '<p class="drive-note">'+escapeHtml(p.note||'Keine Übergabenotiz')+'</p>'+
      '<p>'+snap.itemCount+' Artikel gezählt · '+done+' von '+snap.areas.length+' Bereichen abgeschlossen</p>'+
      '<details><summary>Gespeicherte Mengen ansehen</summary>'+
      (snap.items.length?snap.items.map(it=>'<p>'+escapeHtml((Catalog.number(it)?Catalog.number(it)+' · ':'')+it.name+': '+fmtItemTotal(it))+'</p>').join(''):'<p>Noch keine Mengen.</p>')+
      '</details>';
    const warn=$('#handoffPreviewWarn');
    if(check.level==='warn'){warn.textContent=check.message;warn.classList.remove('hidden')}
    else{warn.textContent='';warn.classList.add('hidden')}
    $('#handoffAccept').disabled=false;
    if(!$('#handoffPreview').open)$('#handoffPreview').showModal();
    status('Übergabedatei geladen. Noch nichts übernommen.');
  }

  function closePreview(){preview=null;if($('#handoffPreview').open){try{$('#handoffPreview').close()}catch(e){$('#handoffPreview').removeAttribute('open')}}}
  $('#handoffPreviewClose').onclick=closePreview;
  $('#handoffPreview').addEventListener('close',()=>{preview=null});

  $('#handoffAccept').onclick=()=>{
    if(!preview||handoffBusy)return;
    if(!handoffMode()||curMode()!==preview.mode){closePreview();status('Die Inventurart wurde gewechselt. Bitte die Übergabedatei erneut öffnen.');return}
    if(!importAllowed()){status('Übernahme ist gerade nicht möglich.');return}
    const sel=preview;preview=null;
    try{$('#handoffPreview').close()}catch(e){$('#handoffPreview').removeAttribute('open')}
    busy(async()=>{
      let dev;
      try{dev=device()}catch(e){status(e.message);return}
      const next=H.prepareReceive(container,sel.raw,{deviceId:dev,now:Date.now(),catalog:catalog(),areas:areaDefs(),products:catalogProducts(),appVersion:APP_VERSION,inventoryType:invType(),packagesAt:archivePackagesAt(),checkCurrent:checkCurrent(),scope:scopeOfCurrent()});
      commit(next);   // Sequenz + Übergabe-Log liegen jetzt atomar im Container
      setView('home');
      status('Übernahme geprüft und lokal gespeichert. Du kannst offene Positionen weiterzählen.');
    });
  };

  // --- Gesperrten Stand sichern & leer neu beginnen -------------------
  $('#handoffShelve').onclick=()=>busy(async()=>{
    if(!H.blocked(container)&&!legacyRaw())return;
    if(storageStatus!=='ok'||runtimeError()){status('Erst nach Klärung des Speicherzustands möglich (App neu starten).');return}
    const ok=await askPrompt({
      title:'Stand sichern und leer neu beginnen?',
      message:'Der bisherige Stand wird als nur lesbarer Archiv-Eintrag gesichert. Er könnte auf einem anderen Gerät schon übernommen worden sein. Hier beginnt eine neue, leere Inventur.',
      confirmLabel:'Sichern & leer beginnen'
    });
    if(!ok)return;
    const wasWeekly=curMode()==='weekly';
    const next=H.shelve(container,{recoveryId:randId(),areas:areaDefs(),products:catalogProducts(),now:Date.now(),appVersion:APP_VERSION,legacyRaw:legacyRaw(),inventoryType:invType(),packagesAt:archivePackagesAt(),
      scope:scopeOfCurrent(),freshScope:window.__invNewScope?window.__invNewScope():undefined});
    commit(next);
    if(wasWeekly){window.__invTransferLegacyLocked=false;window.__invLegacyTransferRaw=null}
    setView('home');
    status('Alter Stand im Archiv gesichert. Neue, leere Inventur begonnen.');
    flushPendingImport();
  });

  // Wechsel der Inventurart: Notizentwurf der bisherigen Art merken, den der
  // neuen Art einsetzen; eine wartende Datei danach erneut anbieten.
  window.__invModeSwitched=function(prev,next){
    const n=$('#handoffNote');
    if(n){noteDrafts[prev]=n.value;n.value=noteDrafts[next]||''}
    setTimeout(flushPendingImport,0);
  };

  // Zurück-Taste: offene Vorschau zuerst schließen.
  const oldBack=window.__invHandleBack;
  window.__invHandleBack=function(){
    if($('#handoffPreview').open){closePreview();return true}
    const handled=oldBack();
    setTimeout(flushPendingImport,0);
    return handled;
  };

  // Wartende Datei anbieten, sobald ein Dialog geschlossen wird.
  ['countDialog','promptDialog','handoffPreview','missingDialog','missingOverviewDialog','articleAdminDialog'].forEach(id=>{
    const d=$('#'+id);if(d)d.addEventListener('close',()=>setTimeout(flushPendingImport,0));
  });

  // Beim Start pruefen, ob die App mit einer Datei geoeffnet wurde.
  try{window.__invOnFileOpened()}catch(e){}
  render();
})();

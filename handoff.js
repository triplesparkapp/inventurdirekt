/*
 * handoff.js - Dateiübergabe der Inventur (0.1.6). Keine Konten, keine Cloud,
 * keine Netzwerkaufrufe. Erzeugt eine vollständige, wieder einlesbare
 * JSON-Übergabedatei und verwaltet die lokale Nur-Lese-Sperre des übergebenen
 * Stands. Die Datei enthält ausschließlich die aktive Inventur; das lokale
 * Archiv bleibt auf dem jeweiligen Gerät.
 */
(function(root){
  'use strict';
  const Core=typeof module==='object'?require('./core.js'):root.InvCore;
  const MAX_BYTES=4*1024*1024;
  const FORMAT='invtest-handoff';
  const VERSION=2;
  function fail(message){throw new Error(message)}
  function id(v){return typeof v==='string'&&/^[A-Za-z0-9_-]{8,160}$/.test(v)}
  function seqOk(v){return Number.isSafeInteger(v)&&v>=1}
  function dateOk(v){return Number.isSafeInteger(v)&&v>0&&v<=8640000000000000}
  function blocked(c){return !!(c&&c.transfer&&c.transfer.mode!=='owned')}

  function validateTransfer(t){
    if(!t||typeof t!=='object'||['sent','owned'].indexOf(t.mode)===-1)return false;
    if(!id(t.deviceId)||!id(t.fileId)||!seqOk(t.seq))return false;
    if(typeof t.note!=='string'||t.note.length>2000||!dateOk(t.createdAt))return false;
    if(t.mode==='sent'&&(typeof t.payload!=='string'||!t.payload))return false;
    if(t.mode==='owned'&&t.payload!=null)return false;
    return true;
  }

  function byteLength(raw){
    try{return encodeURIComponent(raw).replace(/%[A-F\d]{2}/gi,'x').length}
    catch(e){return raw.length}
  }

  // Inventurart einer Übergabedatei (Weekly + Daily seit 0.2.5). Wochendateien
  // tragen kein Feld und bleiben im Format unverändert.
  function payloadType(raw){
    try{const p=JSON.parse(raw);return p&&typeof p==='object'&&typeof p.inventoryType==='string'?p.inventoryType:null}
    catch(e){return null}
  }

  // Prüft eine empfangene Übergabedatei streng, bevor irgendetwas Lokales
  // verändert wird. Fremde Datei-Inhalte werden nie als ausführbarer Inhalt
  // behandelt, nur als Daten. inventoryType: erwartete Inventurart (ohne = Woche).
  // checkCurrent (optional, Weekly + Daily 0.2.7): prüft die Artikelauswahl des
  // Inventurstands gegen den Katalog; Rückgabe Fehlermeldung oder null.
  function validatePayload(raw, catalog, inventoryType, checkCurrent){
    if(typeof raw!=='string'||raw.length>MAX_BYTES||byteLength(raw)>MAX_BYTES)fail('Die Übergabedatei ist zu groß.');
    let p;try{p=JSON.parse(raw)}catch(e){fail('Die Datei ist keine gültige InvTest-Übergabe (kein JSON).')}
    if(!p||typeof p!=='object'||p.format!==FORMAT)fail('Die Datei ist keine InvTest-Übergabe.');
    if(p.version!==VERSION)fail('Diese Übergabe stammt aus einer anderen App-Version. Bitte auf beiden Geräten dieselbe InvTest-Version verwenden.');
    if(!id(p.fileId)||!id(p.sourceDevice)||!seqOk(p.seq))fail('Die Übergabekennung ist ungültig.');
    if(typeof p.note!=='string'||p.note.length>2000)fail('Die Übergabenotiz ist ungültig.');
    if(!dateOk(p.createdAt))fail('Der Übergabezeitpunkt ist ungültig.');
    if((p.inventoryType===undefined?null:p.inventoryType)!==(inventoryType||null))fail('Diese Übergabedatei gehört zu einer anderen Inventurart.');
    if(typeof p.catalog!=='string'||p.catalog!==catalog)fail('Die Artikel oder Zählbereiche unterscheiden sich. Bitte auf beiden Geräten dieselbe InvTest-Version installieren.');
    if(!p.data||typeof p.data!=='object'||p.data.transfer||p.data.handoffLog!==undefined||p.data.handoffSeq!==undefined||p.data.knownDeviceIds!==undefined||!Core.validateContainer(p.data).ok||!p.data.current)fail('Der Inventurstand in der Datei ist beschädigt oder unvollständig.');
    if(!Array.isArray(p.data.history)||p.data.history.length)fail('Die Übergabedatei enthält unerwartete Archivdaten.');
    if(!dateOk(p.data.current.startedAt))fail('Ungültiger Inventurzeitpunkt in der Datei.');
    // Keine unbekannten Zählschlüssel übernehmen; kein Artikel darf beim
    // Anzeigen verschwinden.
    const definitions=JSON.parse(catalog);
    const products=new Map(definitions.products.map(x=>[x.id,x]));
    const areas=new Set(definitions.areas.map(x=>x.id));
    const MAX=Core.MAX_TOTAL;
    const finite=n=>typeof n==='number'&&isFinite(n)&&Math.abs(n)<=MAX;
    for(const k of Object.keys(p.data.current.counts)){
      const parts=k.split(':');
      if(parts.length!==2||!areas.has(parts[0])||!products.has(parts[1]))fail('Unbekannte Artikelzuordnung in der Übergabe.');
      const e=p.data.current.counts[k],product=products.get(parts[1]);
      // 0.2.8: alte Zählung vor einem Einheitenwechsel (kg -> Stk.) darf ihre
      // damaligen Verpackungsschlüssel tragen; sie wird nur als kg-Wert geführt.
      const oldUnit=Core.legacyUnitOf(product,e)!==null;
      const oldKeys=oldUnit&&product.unitChange&&Array.isArray(product.unitChange.keys)?product.unitChange.keys:[];
      const packOf=key=>product.packages.find(x=>x.key===key)||(oldKeys.indexOf(key)!==-1?{key,factor:NaN}:null);
      // Nur echte, eigene Verpackungsschlüssel; keine geerbten Eigenschaften.
      for(const field of Object.keys(e.values)){
        if(!packOf(field))fail('Unbekannte Verpackung in der Übergabe.');
        if(!finite(e.values[field])||e.values[field]<0)fail('Ungültige oder negative Zählmenge in der Übergabe.');
      }
      if(!finite(e.total)||!finite(e.rest)||e.total<0||e.rest<0)fail('Ungültige oder negative Zählmenge in der Übergabe.');
      // Verpackungsversion: 1..aktuell. Höher = unbekannt (andere App-Version).
      const currentVer=product.packageVersion||1;
      const ver=('packageVersion' in e)?e.packageVersion:null;
      if(ver!==null&&(!Number.isSafeInteger(ver)||ver<1||ver>currentVer))
        fail('Unbekannte Verpackungsversion in der Übergabe. Bitte auf beiden Geräten dieselbe InvTest-Version verwenden.');
      // Konsistenz (total == Σ values·Faktor + rest) nur prüfen, wenn die Zählung
      // mit den AKTUELLEN Faktoren erfolgte: aktuelle Version oder ein Produkt,
      // dessen Verpackung nie geändert wurde. Ältere Zählungen behalten ihre
      // gespeicherte Gesamtmenge (die App führt sie als Restmenge fort).
      if(ver===currentVer||currentVer===1){
        let expected=0;
        for(const field of Object.keys(e.values))expected+=e.values[field]*packOf(field).factor;
        expected+=e.rest;
        if(!finite(expected))fail('Zählmenge in der Übergabe außerhalb des darstellbaren Bereichs.');
        const scale=Math.max(1,Math.abs(expected),Math.abs(e.total));
        // Nur echte Gleitkomma-Rundung tolerieren (Maschinenpräzision × Terme),
        // keine erkennbaren Abweichungen.
        const tol=Math.max(scale*Number.EPSILON*(Object.keys(e.values).length+4),1e-9);
        if(Math.abs(expected-e.total)>tol)
          fail('Zählmenge und Verpackungswerte in der Übergabe passen nicht zusammen.');
      }
      // Teilzählungen (Weekly + Daily, 0.2.7): jede für sich stimmig, Summe = Eintrag.
      if(e.parts!==undefined){
        if(!Array.isArray(e.parts)||!e.parts.length)fail('Ungültige Teilzählungen in der Übergabe.');
        let sum=0;
        for(const part of e.parts){
          for(const field of Object.keys(part.values)){
            if(!packOf(field))fail('Unbekannte Verpackung in der Übergabe.');
            if(!finite(part.values[field])||part.values[field]<0)fail('Ungültige oder negative Zählmenge in der Übergabe.');
          }
          if(!finite(part.total)||!finite(part.rest)||part.total<0||part.rest<0)fail('Ungültige oder negative Zählmenge in der Übergabe.');
          let expected=part.rest;
          for(const field of Object.keys(part.values))expected+=part.values[field]*packOf(field).factor;
          const scale=Math.max(1,Math.abs(expected),Math.abs(part.total));
          // Alte Zählung als erste Teilzählung ('legacy'): wie oben nur bei aktuellen Faktoren prüfen.
          // Seit 0.2.8 ebenso Teilzählungen einer älteren Verpackungsversion
          // (z. B. kg-Zählungen vor dem Wechsel auf Stück): damalige Faktoren.
          if((ver===currentVer||currentVer===1)&&Math.abs(expected-part.total)>Math.max(scale*Number.EPSILON*(Object.keys(part.values).length+4),1e-9))
            fail('Teilzählung und Verpackungswerte in der Übergabe passen nicht zusammen.');
          sum+=part.total;
        }
        const scale=Math.max(1,Math.abs(sum),Math.abs(e.total));
        if(!finite(sum)||Math.abs(sum-e.total)>Math.max(scale*Number.EPSILON*(e.parts.length+4),1e-9))
          fail('Summe der Teilzählungen in der Übergabe passt nicht.');
      }
    }
    for(const k of Object.keys(p.data.current.completed))if(!areas.has(k))fail('Unbekannter Bereich in der Übergabe.');
    if(typeof checkCurrent==='function'){const msg=checkCurrent(p.data.current);if(msg)fail(msg)}
    return p;
  }

  // Dauerhaftes Log bereits hier verwendeter Übergaben. Eigene ausgegebene
  // Kennungen ('out') werden NICHT nach Anzahl verdrängt; übernommene ('in')
  // werden begrenzt. Je fileId genau ein Eintrag. Wird die Notgrenze von
  // Core.validateContainer erreicht, schlägt die nächste Übergabe kontrolliert
  // fehl (kein stiller Verlust von Schutzinformation).
  const LOG_IN=3000;
  function appendLog(log,entry){
    const base=(Array.isArray(log)?log:[]).filter(x=>x&&x.fileId!==entry.fileId);
    base.push({
      fileId:entry.fileId,
      seq:Number.isSafeInteger(entry.seq)?entry.seq:null,
      createdAt:Number.isSafeInteger(entry.createdAt)?entry.createdAt:null,
      dir:entry.dir
    });
    const outs=base.filter(x=>x.dir==='out');
    const ins=base.filter(x=>x.dir==='in');
    return outs.concat(ins.slice(-LOG_IN));   // 'out' bleibt vollständig
  }
  function addDevice(list,deviceId){
    const base=(Array.isArray(list)?list:[]).filter(x=>x!==deviceId);
    if(id(deviceId))base.push(deviceId);
    return base;   // nie verdrängen; die Notgrenze prüft Core.validateContainer
  }
  function knownDevice(c,deviceId){
    return Array.isArray(c&&c.knownDeviceIds)&&c.knownDeviceIds.indexOf(deviceId)!==-1;
  }
  const nextFloor=c=>Core.handoffFloor(c);

  // Baut die Übergabedatei und sperrt den lokalen Stand auf nur lesbar.
  // options: {deviceId, fileId, seq, note, now, catalog, inventoryType}
  function prepareSend(c,options){
    if(blocked(c))fail('Dieser Stand wurde bereits übergeben und ist nur lesbar.');
    if(!c.current)fail('Es gibt keine laufende Inventur zum Übergeben.');
    if(!Core.validateContainer(c).ok)fail('Der lokale Stand ist ungültig und kann nicht übergeben werden.');
    if(!id(options.deviceId)||!id(options.fileId)||!seqOk(options.seq)||!dateOk(options.now))fail('Übergabekennung fehlt.');
    const note=typeof options.note==='string'?options.note.slice(0,2000):'';
    const data=Core.clone(c);delete data.transfer;delete data.handoffLog;delete data.handoffSeq;delete data.knownDeviceIds;data.history=[];data.schema=3;
    const p={format:FORMAT,version:VERSION,fileId:options.fileId,seq:options.seq,sourceDevice:options.deviceId,createdAt:options.now,note,catalog:options.catalog,data};
    if(options.inventoryType)p.inventoryType=options.inventoryType;
    const payload=JSON.stringify(p);
    validatePayload(payload,options.catalog,options.inventoryType,options.checkCurrent);
    const out=Core.clone(c);out.schema=3;
    out.transfer={mode:'sent',deviceId:options.deviceId,fileId:p.fileId,seq:p.seq,note,createdAt:p.createdAt,payload};
    out.handoffSeq=Math.max(nextFloor(c),options.seq);
    out.handoffLog=appendLog(c.handoffLog,{fileId:p.fileId,seq:p.seq,createdAt:p.createdAt,dir:'out'});
    out.knownDeviceIds=addDevice(c.knownDeviceIds,options.deviceId);
    if(!validateTransfer(out.transfer))fail('Übergabekennung unvollständig.');
    if(!Core.validateContainer(out).ok)fail('Übergabestand ist ungültig.');
    return out;
  }
  // Nächste Sequenznummer für dieses Gerät (dauerhaft im Container).
  function nextSeq(c){return nextFloor(c)+1}

  // Text der zuletzt übergebenen Datei, damit exakt dieselbe Datei erneut
  // geteilt werden kann (abgebrochener Versand, zweiter Kanal).
  function reshareText(c){
    if(!c.transfer||c.transfer.mode!=='sent'||typeof c.transfer.payload!=='string'||!c.transfer.payload)fail('Keine übergebene Datei vorhanden.');
    return c.transfer.payload;
  }

  // Einschätzung einer empfangenen Datei gegen den lokalen Stand, ohne etwas
  // zu ändern: 'ok' | 'warn' | 'block' mit Begründung.
  // seenLog: optionales Array [{fileId,seq,createdAt,dir:'in'|'out'}] mit den
  // bisher hier verwendeten Übergaben (überlebt auch Archivieren).
  function inspectIncoming(c,p,deviceId,seenLog){
    if(p.sourceDevice===deviceId||knownDevice(c,p.sourceDevice))
      return{level:'block',message:'Diese Datei wurde von diesem Gerät übergeben. Hier bleibt der Stand nur lesbar.'};
    const log=Array.isArray(seenLog)?seenLog:(c&&Array.isArray(c.handoffLog)?c.handoffLog:[]);
    if(log.some(x=>x&&x.fileId===p.fileId&&x.dir==='out'))
      return{level:'block',message:'Diese Datei wurde von diesem Gerät übergeben und kann hier nicht übernommen werden.'};
    const t=c&&c.transfer;
    if(t&&t.mode==='owned'&&t.fileId===p.fileId)return{level:'block',message:'Diese Übergabe wurde auf diesem Gerät bereits übernommen.'};
    if(log.some(x=>x&&x.fileId===p.fileId&&x.dir==='in'))
      return{level:'warn',message:'Diese Übergabe wurde hier schon einmal übernommen. Erneutes Übernehmen ersetzt den aktuellen Stand.'};
    if(t&&t.fileId===p.fileId)return{level:'warn',message:'Diese Übergabekennung ist hier bereits bekannt. Erneutes Übernehmen ersetzt den aktuellen Stand.'};
    const older=(a,b)=>Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&a<b;
    if(t&&older(p.seq,t.seq))
      return{level:'warn',message:'Die Datei liegt in der Übergabereihenfolge vor dem zuletzt hier verwendeten Stand. Prüfe, ob es wirklich der neuere Stand ist.'};
    if(t&&!Number.isSafeInteger(t.seq)&&dateOk(t.createdAt)&&t.createdAt>p.createdAt)
      return{level:'warn',message:'Die Datei ist älter als der zuletzt hier verwendete Übergabestand. Prüfe, ob es wirklich der neuere Stand ist.'};
    const lastIn=log.filter(x=>x&&x.dir==='in'&&Number.isSafeInteger(x.seq)).reduce((m,x)=>x.seq>m?x.seq:m,-1);
    if(lastIn>=0&&Number.isSafeInteger(p.seq)&&p.seq<lastIn)
      return{level:'warn',message:'Hier wurde bereits eine spätere Übergabe übernommen. Prüfe, ob es wirklich der neuere Stand ist.'};
    if(c&&Array.isArray(c.history)&&c.history.some(h=>h&&h.handoffReference&&h.handoffReference.fileId===p.fileId))
      return{level:'warn',message:'Zu dieser Übergabekennung wurde hier schon einmal ein Stand gesichert. Erneutes Übernehmen ersetzt den aktuellen Stand.'};
    return{level:'ok',message:''};
  }

  // Dedupliziert Archiv-Einträge nach id; unterschiedliche Snapshots mit
  // derselben id bleiben erhalten.
  function mergeHistory(lists){
    const map=new Map();
    function add(entry){
      const copy=Core.clone(entry),base=copy.id;let n=0;
      while(map.has(copy.id)){
        if(JSON.stringify(map.get(copy.id))===JSON.stringify(copy))return;
        copy.id=base+'-conflict-'+(++n);
      }
      map.set(copy.id,copy);
    }
    lists.forEach(list=>{(list||[]).forEach(add)});
    return[...map.values()];
  }

  // Übernahme abschließen: erzeugt den fertigen 'owned'-Container. Eine
  // vorhandene lokale laufende Inventur wird zuvor als nur lesbarer
  // Archiv-Eintrag gesichert; das lokale Archiv bleibt vollständig erhalten.
  // options: {deviceId, now, catalog, areas, products, appVersion, seenLog, inventoryType, packagesAt, checkCurrent, scope}
  function prepareReceive(c,raw,options){
    const p=validatePayload(raw,options.catalog,options.inventoryType,options.checkCurrent);
    const check=inspectIncoming(c,p,options.deviceId,options.seenLog);
    if(check.level==='block')fail(check.message);
    const out=Core.clone(p.data);
    out.schema=3;
    const localSnapshot=[];
    if(c&&c.current){
      const h=Core.buildHistoryEntry(c.current,{areas:options.areas,products:options.products,now:options.now,appVersion:options.appVersion,inventoryType:options.inventoryType,packagesAt:options.packagesAt,scope:options.scope});
      h.id='local-before-'+p.fileId+'-'+options.now;
      h.recoveryCurrent=Core.clone(c.current);
      h.recoveryNote='Vor der Übernahme gesicherter lokaler Zählstand. Nur lesbar.';
      if(c.transfer)h.handoffReference={fileId:c.transfer.fileId,seq:c.transfer.seq,mode:c.transfer.mode};
      localSnapshot.push(h);
    }
    out.history=mergeHistory([c&&c.history,localSnapshot]);
    out.transfer={mode:'owned',deviceId:options.deviceId,fileId:p.fileId,seq:p.seq,note:p.note,createdAt:p.createdAt};
    // Übergabe-Erkennung dieses Geräts fortführen (nicht die des Absenders).
    out.handoffSeq=Math.max(nextFloor(c),Number.isSafeInteger(p.seq)?p.seq:0);
    out.handoffLog=appendLog(c&&c.handoffLog,{fileId:p.fileId,seq:p.seq,createdAt:p.createdAt,dir:'in'});
    out.knownDeviceIds=addDevice(c&&c.knownDeviceIds,options.deviceId);
    if(!validateTransfer(out.transfer))fail('Übernommene Übergabekennung ist ungültig.');
    if(!Core.validateContainer(out).ok)fail('Der übernommene Stand ist ungültig.');
    return out;
  }

  // key: Speicherschlüssel der Inventurart (Standard: Wocheninventur).
  function durable(storage,next,key){
    const r=Core.writeState(storage,next,key);
    if(!r.ok){const e=new Error(r.message||'Der lokale Stand konnte nicht bestätigt werden.');e.result=r;throw e}
    return next;
  }

  // Gesperrten Stand als Sicherung ins Archiv legen und leer neu beginnen.
  // Deckt zwei Fälle ab: einen übergebenen Datei-Stand ('sent') und einen
  // nur lesbaren Alt-Stand aus der früheren Google-Übergabe (legacyRaw).
  // options: {recoveryId, areas, products, now, appVersion, legacyRaw, inventoryType, packagesAt, scope, freshScope}
  // freshScope (Weekly + Daily, 0.2.7): Artikelauswahl der neu begonnenen Inventur.
  function shelve(c,options){
    const legacyRaw=typeof options.legacyRaw==='string'&&options.legacyRaw?options.legacyRaw:null;
    if(!blocked(c)&&!legacyRaw)fail('Kein gesperrter Übergabestand vorhanden.');
    if(!id(options.recoveryId))fail('Sicherungskennung fehlt.');
    const out=Core.clone(c);
    if(!Array.isArray(out.history))out.history=[];
    if(c&&c.current){
      const h=Core.buildHistoryEntry(c.current,{areas:options.areas,products:options.products,now:options.now,appVersion:options.appVersion,inventoryType:options.inventoryType,packagesAt:options.packagesAt,scope:options.scope});
      h.id='shelved-'+options.recoveryId+'-local';
      h.recoveryCurrent=Core.clone(c.current);
      h.recoveryNote='Gesicherter lokaler Zählstand einer beendeten Übergabe. Nur lesbar.';
      if(c&&c.transfer)h.handoffReference={fileId:c.transfer.fileId,seq:c.transfer.seq,mode:c.transfer.mode};
      out.history.push(h);
    }
    if(legacyRaw){
      out.history.push({
        id:'shelved-'+options.recoveryId+'-legacy',
        startedAt:options.now,archivedAt:options.now,complete:false,
        appVersion:options.appVersion||'',areas:[],items:[],categories:[],itemCount:0,
        recoveryNote:'Roh gesicherter Datensatz einer früheren Google-Übergabe. Nur zur Sicherung, nicht bearbeitbar.',
        legacyTransferRaw:legacyRaw
      });
    }
    delete out.transfer;
    out.schema=3;
    out.current=Core.freshCurrent(c&&c.current&&options.now===c.current.startedAt?options.now+1:options.now);
    if(options.freshScope)out.current.scope=Core.clone(options.freshScope);
    if(!Core.validateContainer(out).ok)fail('Die Sicherung konnte nicht erstellt werden.');
    return out;
  }

  const api={MAX_BYTES,FORMAT,VERSION,id,blocked,validateTransfer,payloadType,validatePayload,prepareSend,nextSeq,appendLog,reshareText,inspectIncoming,mergeHistory,prepareReceive,durable,shelve};
  if(typeof module==='object')module.exports=api;else root.InvHandoff=api;
})(typeof window!=='undefined'?window:this);

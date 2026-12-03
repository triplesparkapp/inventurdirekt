/*
 * app.js - Oberflaeche und Ablauf der Inventur-App (Version 0.2.9).
 * Reine Logik (Zahlen, Speicher, Migration, Archiv) liegt in core.js / window.InvCore.
 */
'use strict';

const APP_VERSION = '0.2.9';

const AREA_DEFS = [
  {id:'paper',name:'Papierlager',icon:'□',categories:['Papier']},
  {id:'dry',name:'Trockenlager',icon:'♨',categories:['Food','Kinderspielzeug'],excludedIds:['925'],includedIds:['2001','2199','2201','2202','2203']},
  {id:'cold',name:'Kühlhaus',icon:'❄',categories:['Food'],excludedIds:["281","1007","1011","1014","1019","1020","1022","1072","1101","1102","1104","1105","1107","1114","1132","1201","2050","11897","11984","12025","12043","12049","12086","12111","12147","12154","12163","12170"],includedIds:['2205']},
  {id:'frozen',name:'Tiefkühlhaus',icon:'❄',categories:[],disabled:true},
  {id:'kitchen',name:'Küche',icon:'♨',categories:['Food','Papier','Condiment'],excludedIds:["281","925","1007","1019","1020","1022","1050","1051","1072","1101","1102","1104","1105","1107","1114","1132","1201","1213","2050","2199","2201","2202","2203","2205","3001","3002","3003","3005","3101","3102","3103","3130","3131","3200","3201","3202","3207","3210","3213","3306","3330","3333","3401","3404","3410","3451","3500","3504","3507","3518","11562","11566","11614","11619","11621","11623","11647","11815","11984","12025","12043","12049","12085","12086","12111","12147","12154","12163","12170"]},
  {id:'counter',name:'Counter',icon:'⌂',categories:['Food','Papier'],excludedIds:["74","925","1010","1011","1014","1101","1102","1104","1105","1107","1114","1132","3317","3374","3386","11649","11693","11695","11696","11697","11897","11979","11980","11992","11993","12024","12051","12052","12089","12103","12172","12173"],includedIds:['2202','2203']},
];

const $=s=>document.querySelector(s);
const $$=s=>[...document.querySelectorAll(s)];
const Core=window.InvCore;
const Catalog=window.InvCatalog;
const Missing=window.InvMissing;
const Daily=window.InvDaily;
const WeeklyDaily=window.InvWeeklyDaily;

// Inventurarten (0.2.2). Die Wocheninventur nutzt unverändert AREA_DEFS,
// window.PRODUCTS und den bisherigen Speicher (inkl. Dateiübergabe). Die
// tägliche Inventur hat eigene Lagerorte, Artikel, Zählstände und ein eigenes
// Archiv unter einem getrennten Speicherschlüssel - ohne Dateiübergabe.
// "Weekly + Daily" (05.10.2026): Wochenkatalog (Kopie) + 48 Zusatzartikel,
// aktives Tiefkühlhaus, ebenfalls eigener Speicher und ohne Dateiübergabe.
const MODES={
  weekly:{label:'Wöchentliche Inventur',areas:AREA_DEFS,products:()=>window.PRODUCTS,key:Core.STORE_KEY,type:null},
  daily:{label:'Tägliche Inventur',areas:Daily.AREAS,products:()=>Daily.PRODUCTS,key:Core.DAILY_KEY,type:'daily'},
  weeklyDaily:{label:WeeklyDaily.LABEL,areas:WeeklyDaily.buildAreas(AREA_DEFS),products:()=>WeeklyDaily.products(window.PRODUCTS),key:Core.WEEKLY_DAILY_KEY,type:WeeklyDaily.TYPE}
};
// Archiv-Einträge: Inventurart aus dem gespeicherten Typ (ohne Typ = Woche).
function modeForType(type){
  if(type==null)return 'weekly';
  const m=Object.keys(MODES).find(k=>MODES[k].type===type);
  return m||null;
}
// Inventurarten mit Dateiübergabe: Woche und (seit 0.2.5) Weekly + Daily.
// Die tägliche Inventur hat keine Übergabe.
function hasHandoff(m){m=m||mode;return m==='weekly'||m==='weeklyDaily'}
// Verpackungs-Snapshot fürs Archiv (seit 0.2.9 für alle Inventurarten, siehe
// doArchive): damit die Aufschlüsselung im Archiv auch später die damaligen
// Verpackungsgrößen zeigt.
function archivePackagesAt(){const m=mode;return (p,areaId)=>packagesForMode(m,p,areaId)}
// Ortsgebundene Verpackungen (Tagesinventur und Zusatzartikel von Weekly + Daily).
function packagesAtMode(product,areaId){
  return mode==='daily'?Daily.packagesAt(product,areaId):WeeklyDaily.packagesAt(product,areaId);
}
let mode='weekly';
// Speicherzustand der gerade NICHT ausgewählten Inventurart. Die globalen
// container/storageStatus/storageError/recoveryConfirmed gehören immer zur
// ausgewählten Art.
const parked={};
// Weekly + Daily (0.2.7): Lagerorte und Artikel gelten so, wie sie beim Start
// der Inventur festgeschrieben wurden (current.scope; ohne Angabe der
// dokumentierte Legacy-Fallback). Ohne laufende Inventur zeigen sie die
// Auswahl, mit der die nächste Inventur starten würde.
function areaDefs(){return mode==='weeklyDaily'?wdScopedFor(container.current).areas:MODES[mode].areas}
function catalogProducts(){return mode==='weeklyDaily'?wdScopedFor(container.current).products:MODES[mode].products()}
function modeLabel(m){return MODES[m||mode].label}

// --- Laufzeit-Zustand --------------------------------------------------------
let container=Core.freshContainer();       // {schema,current,history}
let storageStatus='ok';                    // 'ok' | 'unsaved' | 'corrupt' | 'unreadable' | 'locked' | 'uncertain'
let storageError=null;
let recoveryConfirmed=false;
let currentArea=null, currentProduct=null, filter='all';
let view='home', historyId=null;
let countDraft=null;                        // {areaId,productId,invStartedAt,values:{key:raw},rest:raw}
let archiving=false;
let uiSaveTimer=null;
let handoffBusy=false;
let globalAreaFilter='all',returnToGlobal=false;
let themePref='system',systemDark=false;

// ---------------------------------------------------------------------------
// Weekly + Daily (0.2.7): Artikelauswahl (Restaurant-Einstellung HD, Artikel
// verwalten). Gerätelokal; eine laufende Inventur nutzt nur ihren Startstand.
// ---------------------------------------------------------------------------
let wdSettingsState={status:'fresh',settings:WeeklyDaily.defaultSettings()};
let wdSettingsError='';
const wdCache={ref:null,out:null};
function wdFull(){return {products:MODES.weeklyDaily.products(),areas:MODES.weeklyDaily.areas}}
// Auswahl einer neuen Inventur aus den aktuellen Geräteeinstellungen.
function wdNewScope(){const f=wdFull();return WeeklyDaily.buildScope(f.products,f.areas,wdSettingsState.settings)}
// Gültige Auswahl eines Inventurstands (gespeichert oder Legacy-Fallback).
function wdScopeOf(cur){const f=wdFull();return cur?WeeklyDaily.scopeOf(cur,f.products,f.areas):wdNewScope()}
function wdScopedFor(cur){
  const ref=cur?(cur.scope||'legacy'):wdSettingsState.settings;
  if(wdCache.ref!==ref){const f=wdFull();wdCache.ref=ref;wdCache.out=WeeklyDaily.scoped(f.products,f.areas,wdScopeOf(cur))}
  return wdCache.out;
}
function wdCheckCurrent(cur){const f=wdFull();return WeeklyDaily.checkCurrent(cur,f.products,f.areas)}
// Neuer Inventurstand; Weekly + Daily schreibt dabei die Auswahl fest.
function newCurrent(){
  const cur=Core.freshCurrent();
  if(mode==='weeklyDaily')cur.scope=wdNewScope();
  return cur;
}
// Für file-ui.js: Katalogsicht eines fremden Inventurstands und Prüfungen.
window.__invScopedFor=cur=>mode==='weeklyDaily'?wdScopedFor(cur):{areas:areaDefs(),products:catalogProducts()};
window.__invCheckCurrent=()=>mode==='weeklyDaily'?wdCheckCurrent:undefined;
window.__invNewScope=()=>mode==='weeklyDaily'?wdNewScope():undefined;
window.__invScopeOfCurrent=()=>mode==='weeklyDaily'&&container.current?wdScopeOf(container.current):undefined;

// Nur lesbar, solange eine Datei-Übergabe aktiv ist ('sent') oder ein
// nur lesbarer Alt-Stand aus der früheren Google-Übergabe vorliegt.
function transferBlocked(){
  if(!hasHandoff())return false;   // die tägliche Inventur hat keine Übergabe
  // Der Alt-Stand der früheren Google-Übergabe betrifft nur die Wocheninventur.
  if(mode==='weekly'&&window.__invTransferLegacyLocked)return true;
  const t=container.transfer;
  return !!(t&&t.mode!=='owned');
}

// Ein Schreiben ist nur im Normalzustand erlaubt. 'locked' (fremde/neuere Daten)
// und 'uncertain' (ungewisser Schreibausgang) sperren jede weitere Mutation, bis
// die App neu gestartet und der Speicher frisch gelesen wurde.
function writeBlocked(){
  return handoffBusy||transferBlocked()||storageStatus==='locked'||storageStatus==='uncertain'||
    ((storageStatus==='corrupt'||storageStatus==='unreadable')&&!recoveryConfirmed);
}

// ---------------------------------------------------------------------------
// Kurzzugriffe auf den laufenden Zustand
// ---------------------------------------------------------------------------
const counts=()=>container.current?container.current.counts:{};
function completedMap(){
  const result=Object.assign({},container.current?container.current.completed:{});
  // 0.2.8: eine alte kg-Zählung (vor dem Wechsel auf Stück) gilt als offen - auch in vorher abgeschlossenen Bereichen.
  areaDefs().filter(a=>!a.disabled).forEach(a=>{if(result[a.id]&&productsFor(a).some(p=>!isCounted(p,countFor(a.id,p.id))))result[a.id]=false});
  return result;
}
function entryKey(areaId,productId){return `${areaId}:${productId}`}
function countFor(areaId,productId){return counts()[entryKey(areaId,productId)]}
function productsFor(area){return Core.areaProducts(area,catalogProducts())}

function escapeHtml(s){return String(s).replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]))}
function escapeAttr(s){return escapeHtml(s)}
function fmt(n,unit){const v=Number(n);if(!isFinite(v))return `– ${unit||''}`.trim();return `${new Intl.NumberFormat('de-DE',{maximumFractionDigits:3}).format(v)} ${unit}`}
function fmtDate(ts){return new Intl.DateTimeFormat('de-DE',{weekday:'long',day:'2-digit',month:'long',year:'numeric'}).format(new Date(ts))}
function fmtTime(ts){return new Intl.DateTimeFormat('de-DE',{hour:'2-digit',minute:'2-digit'}).format(new Date(ts))}
function fmtDateTime(ts){return `${fmtDate(ts)}, ${fmtTime(ts)} Uhr`}
function fmtPack(pack,product){return product.baseUnit==='kg'&&pack.factor<1?fmt(pack.factor*1000,'g'):product.baseUnit==='Liter'&&pack.factor<1?fmt(pack.factor*1000,'ml'):fmt(pack.factor,product.baseUnit)}
// 0.2.8: Zählung in der früheren Einheit (z. B. kg vor dem Wechsel auf Stück)?
// Sie bleibt gespeichert und lesbar, gilt aber als "neu zählen".
function legacyUnit(product,e){return Core.legacyUnitOf(product,e)}
function isCounted(product,e){return !!(e&&e.counted)&&!legacyUnit(product,e)}
// Menge in aktueller Einheit plus alte Zählungen in ihrer früheren Einheit
// (nie zusammengerechnet). hasCurrent: es gibt (auch) Zählungen in der aktuellen Einheit.
function fmtWithLegacy(total,unit,legacyTotals,hasCurrent){
  const old=(legacyTotals||[]).map(x=>'alte Zählung '+fmt(x.total,x.unit));
  if(!old.length)return fmt(total,unit);
  return (hasCurrent?[fmt(total,unit)]:[]).concat(old).join(' · ');
}
// Archiv-/Vorschau-Eintrag eines Artikels (Snapshot von Core.buildHistoryEntry).
function fmtItemTotal(it){
  const hasCurrent=!Array.isArray(it.legacyTotals)||(it.areas||[]).some(a=>a.counted&&!a.legacyUnit);
  return fmtWithLegacy(it.total,it.baseUnit,it.legacyTotals,hasCurrent);
}

function areaStats(area){
  const products=productsFor(area), c=counts();
  const counted=products.filter(p=>isCounted(p,c[entryKey(area.id,p.id)])).length;
  return {total:products.length,counted,percent:products.length?Math.round(counted/products.length*100):0};
}
// Recup (Weekly + Daily, 0.2.7) steht im Ergebnis vor allen bisherigen Kategorien.
function categorySort(a,b){const o=['Recup','Andere','Brötchen','Condiment','Food','Kaffee','Kinderspielzeug','Papier'];return o.indexOf(a)-o.indexOf(b)}

// ---------------------------------------------------------------------------
// Speichern
// ---------------------------------------------------------------------------
function persist(){
  if(handoffBusy||transferBlocked())return false;
  if(writeBlocked()){
    if(storageStatus==='uncertain')showStorageError({message:'Der letzte Speichervorgang ist ungewiss. Bitte die App neu starten.'});
    else if(storageStatus==='locked')showStorageError(storageError||{message:'Daten sind gesperrt.'});
    else showStorageError({message:'Gespeicherte Daten sind beschädigt. Bitte oben „Neu starten“ wählen.'});
    return false;
  }
  const w=Core.writeState(localStorage,container,MODES[mode].key);
  if(!w.ok){
    // Ungewisser Ausgang klar von "nichts gespeichert" trennen: schreibsperren,
    // niemals faelschlich "nichts gespeichert" behaupten.
    storageStatus=w.uncertain?'uncertain':'unsaved';
    storageError=w;updateStorageBanner();
    return false;
  }
  storageStatus='ok';storageError=null;saveUi();updateStorageBanner();
  return true;
}

// Mutation mit Rollback: schlaegt das Speichern eindeutig fehl, wird der
// RAM-Zustand zurueckgesetzt - es wird nie etwas als gespeichert dargestellt,
// das nicht auf der Platte liegt. Bei UNGEWISSEM Ausgang bleibt der RAM-Zustand
// stehen (Platte hat ihn evtl.) und jede weitere Mutation wird gesperrt.
function mutate(fn){
  if(handoffBusy||transferBlocked())return false;
  if(writeBlocked()){
    updateStorageBanner();
    return false;
  }
  const backup=Core.clone(container);
  try{fn()}catch(e){container=backup;showStorageError({message:'Interner Fehler: '+e});return false}
  if(!persist()){
    if(storageStatus!=='uncertain')container=backup;
    return false;
  }
  return true;
}

function showStorageError(err){
  if(storageStatus==='ok')storageStatus='unsaved';
  storageError=err;updateStorageBanner();
}

function updateStorageBanner(){
  const b=$('#storageBanner'), ss=$('#saveState');
  if(storageStatus==='ok'){
    b.classList.add('hidden');b.textContent='';
    if(ss){ss.textContent='☁✓  Automatisch auf diesem Gerät gespeichert';ss.classList.remove('warn')}
    return;
  }
  let msg;
  if(storageStatus==='corrupt')msg='Gespeicherte Daten sind beschädigt und wurden NICHT überschrieben.';
  else if(storageStatus==='unreadable')msg='Der lokale Speicher ist nicht lesbar. Änderungen werden NICHT gespeichert.';
  else if(storageStatus==='locked')msg=(storageError&&storageError.message)||'Die Daten stammen aus einer neueren App-Version und sind gesperrt. Es wird nichts überschrieben.';
  else if(storageStatus==='uncertain')msg='Der Speichervorgang konnte NICHT bestätigt werden – die letzte Änderung wurde möglicherweise gespeichert, möglicherweise nicht. Bitte die App neu starten.';
  else msg='Die letzte Änderung wurde NICHT gespeichert'+(storageError&&storageError.message?' – '+storageError.message:'.');
  b.textContent=(mode==='weekly'?'':modeLabel()+': ')+msg;
  b.classList.remove('hidden');
  if(storageStatus==='uncertain'){
    const btn=document.createElement('button');
    btn.type='button';btn.textContent='Neu laden';btn.onclick=()=>{try{location.reload()}catch(e){}};
    b.appendChild(btn);
  }else if(storageStatus==='corrupt'||storageStatus==='unreadable'||storageStatus==='locked'){
    const btn=document.createElement('button');
    btn.type='button';btn.textContent='Neu starten';btn.onclick=recover;
    b.appendChild(btn);
  }
  if(ss){ss.textContent=(storageStatus==='uncertain'?'⚠  Speichern nicht bestätigt':'⚠  Nicht gespeichert');ss.classList.add('warn')}
}

function recover(){
  askPrompt({
    title:'Neu starten?',
    message:'Beschädigte, unlesbare oder gesperrte Daten werden durch einen leeren Zustand ersetzt. Nicht lesbare Archiv-Einträge gehen dabei verloren.',
    confirmLabel:'Überschreiben',danger:true
  }).then(ok=>{
    if(!ok)return;
    recoveryConfirmed=true;
    container=Core.freshContainer();
    storageStatus='ok';storageError=null;
    if(persist()){renderAll();setView('home')}
  });
}

// ---------------------------------------------------------------------------
// UI-/Entwurfsspeicher (getrennter Key, unkritisch)
// ---------------------------------------------------------------------------
function saveUi(){
  Core.writeUi(localStorage,{
    mode, view, areaId:currentArea?currentArea.id:null,
    search:$('#searchInput')?$('#searchInput').value:'',
    filter, historyId, count:countDraft, globalSearch:$('#globalSearchInput').value, globalAreaFilter, returnToGlobal
  });
}
function scheduleUiSave(){
  if(uiSaveTimer)clearTimeout(uiSaveTimer);
  uiSaveTimer=setTimeout(saveUi,300);
}
function restoreUi(){
  const ui=Core.readUi(localStorage);
  $('#globalSearchInput').value=typeof ui.globalSearch==='string'?ui.globalSearch:'';
  globalAreaFilter=areaDefs().some(a=>a.id===ui.globalAreaFilter&&!a.disabled)?ui.globalAreaFilter:'all';
  returnToGlobal=!!ui.returnToGlobal;
  filter=['all','open','counted'].includes(ui.filter)?ui.filter:'all';
  $$('.filter').forEach(b=>b.classList.toggle('active',b.dataset.filter===filter));

  if(ui.view==='area'&&ui.areaId&&container.current){
    const a=areaDefs().find(x=>x.id===ui.areaId&&!x.disabled);
    if(a){
      currentArea=a;setViewRaw('area');
      $('#backButton').classList.remove('hidden');
      $('#pageTitle').textContent=a.name;$('#pageSubtitle').textContent=areaSubtitle();
      if($('#searchInput'))$('#searchInput').value=ui.search||'';
      renderArea();
      // Entwurf nur wiederherstellen, wenn er zur SELBEN laufenden Inventur
      // (gleiche startedAt) und zum aktuellen Bereich gehoert. So wird nach
      // Archivieren/Verwerfen kein alter Entwurf in eine neue Inventur getragen.
      if(ui.count&&(ui.count.mode||'weekly')===mode&&ui.count.areaId===a.id&&
         container.current&&ui.count.invStartedAt===container.current.startedAt){
        const p=productsFor(a).find(x=>x.id===ui.count.productId);
        if(p)openCount(p,ui.count);
      }
      return;
    }
  }
  if(ui.view==='globalSearch'){setView('globalSearch');return}
  if(ui.view==='history'){setView('history');return}
  if(ui.view==='historyDetail'&&ui.historyId&&openHistoryDetail(ui.historyId))return;
  if(ui.view==='results'){setView('results');return}
  if(ui.view==='options'){setView('options');return}
  setView('home');
}

// ---------------------------------------------------------------------------
// Ansichten
// ---------------------------------------------------------------------------
function setView(name){
  view=name;
  $$('.view').forEach(v=>v.classList.remove('active'));
  $(`#${name}View`).classList.add('active');
  $$('.nav-button').forEach(b=>b.classList.toggle('active',b.dataset.view===name));
  $('#backButton').classList.toggle('hidden',name!=='area'&&name!=='globalSearch');
  const daily=mode!=='weekly', prefix=daily?modeLabel()+' · ':'';
  if(name==='home'){returnToGlobal=false;currentArea=null;historyId=null;$('#pageTitle').textContent='Inventur';$('#pageSubtitle').textContent=modeLabel();renderHome()}
  if(name==='results'){currentArea=null;historyId=null;$('#pageTitle').textContent='Gesamtergebnis';$('#pageSubtitle').textContent=daily?modeLabel():'PC-Übertragung';renderResults()}
  if(name==='history'){currentArea=null;historyId=null;$('#pageTitle').textContent='Archiv';$('#pageSubtitle').textContent=`${prefix}${container.history.length} ${container.history.length===1?'Eintrag':'Einträge'}`;renderHistory()}
  if(name==='globalSearch'){currentArea=null;historyId=null;$('#pageTitle').textContent='Alle Artikel';$('#pageSubtitle').textContent=daily?modeLabel()+' · alle Bereiche':'Suche in allen Bereichen';renderGlobalSearch()}
  if(name==='options'){currentArea=null;historyId=null;$('#pageTitle').textContent='Optionen';$('#pageSubtitle').textContent='Einstellungen & Hilfe';syncThemeButtons();renderRestaurantOptions()}
  if(name==='area'&&currentArea){$('#pageTitle').textContent=currentArea.name;$('#pageSubtitle').textContent=areaSubtitle()}
  renderModeSwitch();
  scheduleUiSave();
}
function areaSubtitle(){return mode==='weekly'?'Artikel suchen und zählen':modeLabel()+' · Artikel zählen'}
function setViewRaw(name){
  view=name;
  renderModeSwitch();
  $$('.view').forEach(v=>v.classList.remove('active'));
  $(`#${name}View`).classList.add('active');
  $$('.nav-button').forEach(b=>b.classList.remove('active'));
}

// ---------------------------------------------------------------------------
// Inventurart: Auswahl im Kopf der Startseite (Dropdown)
// ---------------------------------------------------------------------------
function modeMenuOpen(){return !$('#modeMenu').classList.contains('hidden')}
function renderModeSwitch(){
  const home=view==='home';
  $('#modeSwitch').classList.toggle('hidden',!home);
  $('#pageSubtitle').classList.toggle('hidden',home);
  $('#modeLabel').textContent=modeLabel();
  $('#modeToggle').setAttribute('aria-label','Inventurart: '+modeLabel()+'. Zum Wechseln antippen.');
  $('#modeToggle').setAttribute('aria-expanded',home&&modeMenuOpen()?'true':'false');
  $$('.mode-option').forEach(o=>{
    const on=o.dataset.mode===mode;
    o.classList.toggle('active',on);
    o.setAttribute('aria-selected',on?'true':'false');
  });
  if(!home)closeModeMenu();
}
function openModeMenu(){
  if(view!=='home')return;
  renderModeSwitch();
  $('#modeMenu').classList.remove('hidden');
  $('#modeToggle').setAttribute('aria-expanded','true');
  const sel=$$('.mode-option').find(o=>o.dataset.mode===mode);
  if(sel)sel.focus();
}
function closeModeMenu(refocus){
  $('#modeMenu').classList.add('hidden');
  $('#modeToggle').setAttribute('aria-expanded','false');
  if(refocus)$('#modeToggle').focus();
}

// Tauscht nur die aktiven Zustandsvariablen. Beide Zählstände bleiben
// unverändert: es wird nichts gestartet, archiviert, verworfen oder geschrieben.
function activateMode(next){
  if(next===mode||!MODES[next]||!parked[next])return false;
  parked[mode]={container,storageStatus,storageError,recoveryConfirmed};
  const s=parked[next];delete parked[next];
  container=s.container;storageStatus=s.storageStatus;storageError=s.storageError;recoveryConfirmed=s.recoveryConfirmed;
  mode=next;
  return true;
}
function switchMode(next){
  closeModeMenu();
  if(next===mode)return true;
  // Kein Wechsel während eines Übergabe-/Archivvorgangs oder offenen Dialogs.
  if(handoffBusy||archiving||document.querySelector('dialog[open]'))return false;
  const prev=mode;
  if(!activateMode(next))return false;
  if(uiSaveTimer){clearTimeout(uiSaveTimer);uiSaveTimer=null}
  countDraft=null;currentArea=null;currentProduct=null;historyId=null;returnToGlobal=false;
  $('#searchInput').value='';filter='all';
  $$('.filter').forEach(b=>b.classList.toggle('active',b.dataset.filter==='all'));
  $('#globalSearchInput').value='';globalAreaFilter='all';
  setView('home');
  saveUi();                    // Auswahl sofort merken (Neustart öffnet dieselbe Art)
  if(window.__invModeSwitched)window.__invModeSwitched(prev,next);   // Übergabe: Notiz je Art, wartende Datei
  renderAll();updateStorageBanner();
  return true;
}
window.__invMode=()=>mode;
window.__invSwitchMode=switchMode;

function renderAll(){
  renderHome();
  if(view==='options')renderRestaurantOptions();
  if(view==='area'&&currentArea)renderArea();
  if(view==='results')renderResults();
  if(view==='globalSearch')renderGlobalSearch();
  if(view==='history')renderHistory();
  if(window.__invRenderHandoff)window.__invRenderHandoff();
}

function renderHome(){
  const prog=Core.overallProgress(areaDefs(),completedMap());
  $('#overallPercent').textContent=`${prog.percent}%`;
  $('#overallText').textContent=`${prog.done} von ${prog.total} Bereichen abgeschlossen`;
  $('#overallBar').style.width=`${prog.percent}%`;
  const c=completedMap();
  $('#areaGrid').innerHTML=areaDefs().map(area=>{
    const s=areaStats(area), done=!!c[area.id], empty=area.disabled;
    return `<button class="area-card ${done?'done':''} ${empty?'disabled':''}" data-area="${area.id}" ${empty?'disabled':''}><div class="area-card-top"><span class="area-card-icon icon-${area.id}" aria-hidden="true">${Catalog.icon(area.id)}</span><h3>${escapeHtml(area.name)}</h3></div><p class="count">${empty?'Keine Artikel':`${s.total} Artikel`}</p><div class="area-status">${empty?'⊖ Derzeit leer':done?'✓ Abgeschlossen':s.counted?`◷ ${s.counted} von ${s.total} gezählt`:'◷ Noch nicht begonnen'}</div></button>`;
  }).join('');
  $$('.area-card:not(.disabled)').forEach(b=>b.onclick=()=>openArea(b.dataset.area));
  $('#startButton').textContent=container.current?'Inventur fortsetzen':'▶  Inventur starten';
  $('#newInventoryButton').classList.toggle('hidden',!container.current);
  $('#handoffPanel').classList.toggle('hidden',!hasHandoff());   // keine Übergabe für die Tagesinventur
  if(window.__invRenderHandoff)window.__invRenderHandoff();
}

function firstOpenArea(){
  const c=completedMap();
  return areaDefs().find(a=>!a.disabled&&!c[a.id])||areaDefs().find(a=>!a.disabled);
}

function openArea(id,fromGlobal){
  returnToGlobal=!!fromGlobal;
  const area=areaDefs().find(a=>a.id===id);
  if(!area||area.disabled)return;
  currentArea=area;
  if(!container.current){
    if(!mutate(()=>{container.current=newCurrent()})){currentArea=null;return}
  }
  $('#searchInput').value=''; filter='all';
  $$('.filter').forEach(b=>b.classList.toggle('active',b.dataset.filter==='all'));
  setViewRaw('area');
  $('#backButton').classList.remove('hidden');
  $('#pageTitle').textContent=area.name;$('#pageSubtitle').textContent=areaSubtitle();
  renderArea();
  scheduleUiSave();
}

function renderArea(){
  const stats=areaStats(currentArea);
  $('#areaProgressText').textContent=`${stats.counted} / ${stats.total} gezählt`;
  $('#areaPercent').textContent=`${stats.percent}%`;
  $('#areaBar').style.width=`${stats.percent}%`;
  const query=$('#searchInput').value.trim().toLowerCase();
  let products=productsFor(currentArea).filter(p=>!query||Catalog.matches(p,query));
  products=products.filter(p=>{const e=countFor(currentArea.id,p.id);return filter==='all'||(filter==='counted')===isCounted(p,e)});
  products=products.slice().sort(Catalog.compare);
  $('#productList').innerHTML=products.length?products.map(p=>{
    const e=countFor(currentArea.id,p.id), old=legacyUnit(p,e);
    const value=old?`Alte Zählung ${fmt(e.total,old)} – neu zählen ›`:e&&e.counted?`✓ ${fmt(e.total,p.baseUnit)}${Array.isArray(e.parts)&&e.parts.length>1?` (${e.parts.length}×)`:''}`:'Noch offen ›';
    return `<button class="product-row ${isCounted(p,e)?'counted':''}${old?' legacy-unit':''}" data-product="${p.id}"><span class="product-image"></span><span><h3>${escapeHtml(p.name)}</h3><p>${Catalog.number(p)?'Nr. '+escapeHtml(Catalog.number(p))+' · ':''}${escapeHtml(p.category)}</p></span><span class="row-value">${escapeHtml(value)}</span></button>`;
  }).join(''):'<p class="empty-state">Keine passenden Artikel gefunden.</p>';
  $$('.product-row').forEach(b=>b.onclick=()=>openCountTapped(catalogProducts().find(p=>p.id===b.dataset.product)));
  $('#finishAreaButton').textContent=completedMap()[currentArea.id]?'Bereich erneut abschließen':'Bereich abschließen';
  $('#areaView').classList.toggle('daily-mode',mode!=='weekly');   // Scrollraum unter dem Abschlussbutton (ohne Fehlmeldungen)
  renderMissingSection();
}


function renderGlobalSearch(){
  const rows=Catalog.search(catalogProducts(),areaDefs(),$('#globalSearchInput').value,globalAreaFilter);
  $('#globalSearchCount').textContent=rows.length+' Artikel gefunden';
  $('#globalAreaFilters').innerHTML=[{id:'all',name:'Alle Bereiche'}].concat(areaDefs().filter(a=>!a.disabled)).map(a=>'<button type="button" class="global-filter '+(a.id===globalAreaFilter?'active':'')+'" data-global-area="'+a.id+'" aria-pressed="'+(a.id===globalAreaFilter)+'">'+escapeHtml(a.name)+'</button>').join('');
  $('#globalSearchResults').innerHTML=rows.length?rows.map(row=>{
    const p=row.product,num=Catalog.number(p);
    const pack=p.packages[p.packages.length-1];
    // Tagesinventur: Verpackungen je Lagerort (z. B. TK-Karton nur Tiefkühlhaus, Korb nur Küche).
    // Weekly + Daily: Zusatzartikel ebenso je Lagerort, übernommene Wochenartikel wie bisher.
    const packText=mode==='daily'||(mode==='weeklyDaily'&&WeeklyDaily.isExtra(p))?dailyPackText(p,row.areas):(pack?' · '+escapeHtml(pack.label)+' '+fmtPack(pack,p):'');
    return '<article class="global-result"><h2>'+escapeHtml(p.name)+'</h2><p>'+(num?'Nr. '+escapeHtml(num)+' · ':'')+escapeHtml(p.category)+packText+'</p><div class="global-targets">'+(row.areas.length?row.areas.map(a=>'<button type="button" data-global-product="'+escapeAttr(p.id)+'" data-target-area="'+a.id+'" aria-label="'+escapeAttr(p.name+' im Bereich '+a.name+' öffnen')+'">'+escapeHtml(a.name)+' ›</button>').join(''):'<span>Keinem Zählbereich zugeordnet</span>')+'</div></article>';
  }).join(''):'<p class="empty-state">Keine passenden Artikel gefunden.</p>';
  $$('#globalAreaFilters button').forEach(b=>b.onclick=()=>{globalAreaFilter=b.dataset.globalArea;renderGlobalSearch();scheduleUiSave()});
  $$('#globalSearchResults button').forEach(b=>b.onclick=()=>{
    const a=areaDefs().find(x=>x.id===b.dataset.targetArea),p=a&&productsFor(a).find(x=>x.id===b.dataset.globalProduct);
    if(!p)return;
    openArea(a.id,true);
    if(view==='area'&&currentArea&&currentArea.id===a.id)openCountTapped(p);
  });
}

// Suchanzeige der Tagesinventur: ortsgebundene Verpackungen mit ihrem Lagerort
// kennzeichnen; bei gesetztem Bereichsfilter nur die dort geltenden zeigen.
function dailyPackText(p,areas){
  const shown=globalAreaFilter==='all'?areas:areas.filter(a=>a.id===globalAreaFilter);
  const seen=new Set(),parts=[];
  shown.forEach(a=>packagesAtMode(p,a.id).forEach(pk=>{
    if(seen.has(pk.key))return;seen.add(pk.key);
    const where=Array.isArray(pk.areas)&&globalAreaFilter==='all'?' ('+pk.areas.map(id=>(areaDefs().find(x=>x.id===id)||{name:id}).name).join(', ')+')':'';
    parts.push(escapeHtml(pk.label)+' '+fmtPack(pk,p)+escapeHtml(where));
  }));
  return parts.length?' · '+parts.join(' · '):'';
}
function packagesForLocation(product,areaId){
  return packagesForMode(mode,product,areaId||currentArea.id);
}
// Zählbare Verpackungen eines Artikels an einem Lagerort in der Inventurart m.
function packagesForMode(m,product,areaId){
  if(m==='daily')return Daily.packagesAt(product,areaId);
  // Weekly + Daily: ortsgebundene Verpackungen der Zusatzartikel (Küchenregel);
  // übernommene Wochenartikel behalten die bisherigen Regeln (Papier unten).
  const packs=m==='weeklyDaily'?WeeklyDaily.packagesAt(product,areaId):product.packages;
  if(product.category==='Papier'&&(areaId==='kitchen'||areaId==='counter'))
    return packs.filter(p=>p.key!=='carton'&&!p.key.toLowerCase().includes('carton'));
  return packs;
}

// ---------------------------------------------------------------------------
// Fehlende Artikel melden (getrennt von der Inventur, gerätelokal)
// ---------------------------------------------------------------------------
let missingEditId=null;

function renderMissingSection(){
  if(!currentArea)return;
  // Fehlmeldungen gibt es nur in der Wocheninventur.
  $('#missingPanel').classList.toggle('hidden',mode!=='weekly');
  if(mode!=='weekly')return;
  const loaded=Missing.load(localStorage);
  const items=loaded.items.filter(it=>it.areaId===currentArea.id);
  const box=$('#missingList'), overview=$('#missingOverviewButton');
  const broken=loaded.status==='corrupt'||loaded.status==='unreadable';
  overview.classList.toggle('hidden',!items.length);
  let html='';
  if(broken)html+='<p class="missing-count warn">'+(loaded.status==='unreadable'
    ?'Speicher nicht lesbar – neue Meldungen können nicht gespeichert werden.'
    :'Gespeicherte Meldungen sind beschädigt und werden nicht überschrieben. App neu starten.')+'</p>';
  if(items.length)html+='<p class="missing-count">Gemeldete Artikel · '+items.length+'</p>'+
    items.map(it=>'<button type="button" class="missing-row" data-missing="'+escapeAttr(it.id)+'"><span>'+escapeHtml(it.name)+'</span><small>'+escapeHtml(it.qty)+(it.articleNumber?' · Nr. '+escapeHtml(it.articleNumber):'')+'</small></button>').join('');
  box.innerHTML=html;
  $('#reportMissingButton').disabled=loaded.status==='unreadable';
  $$('#missingList .missing-row').forEach(b=>b.onclick=()=>openReportMissing(b.dataset.missing));
}

function openReportMissing(id){
  if(!currentArea||mode!=='weekly')return;
  missingEditId=id||null;
  const existing=missingEditId?Missing.list(localStorage,currentArea.id).find(x=>x.id===missingEditId):null;
  $('#missingArea').textContent=currentArea.name;
  $('#missingHeading').textContent=existing?'Meldung bearbeiten':'Fehlenden Artikel melden';
  $('#missingName').value=existing?existing.name:'';
  $('#missingQty').value=existing?existing.qty:'';
  $('#missingNumber').value=existing?existing.articleNumber:'';
  $('#missingError').textContent='';$('#missingError').classList.add('hidden');
  $('#missingDelete').classList.toggle('hidden',!existing);
  $('#missingSaveMore').classList.toggle('hidden',!!existing);
  $('#missingDone').textContent=existing?'Speichern':'Fertig';
  if(!$('#missingDialog').open)$('#missingDialog').showModal();
  setTimeout(()=>{const f=$('#missingName');if(f)f.focus()},80);
}

function saveMissing(closeAfter){
  const e=$('#missingError');
  const r=Missing.upsert(localStorage,{
    id:missingEditId||undefined,areaId:currentArea.id,
    name:$('#missingName').value,qty:$('#missingQty').value,articleNumber:$('#missingNumber').value
  });
  if(!r.ok){
    e.textContent=r.error;e.classList.remove('hidden');
    // Bei ungewissem Ausgang die begonnene Meldung weiterbearbeiten, damit ein
    // erneuter Versuch kein Duplikat erzeugt.
    if(r.uncertain&&r.id){missingEditId=r.id;$('#missingSaveMore').classList.add('hidden');$('#missingDone').textContent='Speichern';}
    renderMissingSection();
    return false;
  }
  missingEditId=null;
  renderMissingSection();
  if(closeAfter){
    $('#missingDialog').close();
    if(Missing.list(localStorage,currentArea.id).length)openMissingOverview();
  }else{
    openReportMissing(null);
    $('#missingName').focus();
  }
  return true;
}

function deleteMissing(){
  if(!missingEditId)return;
  askPrompt({title:'Meldung löschen?',message:'Diese Meldung wird entfernt. Andere Meldungen bleiben erhalten.',confirmLabel:'Löschen',danger:true}).then(ok=>{
    if(!ok)return;
    const r=Missing.remove(localStorage,missingEditId);
    if(!r.ok){const e=$('#missingError');e.textContent=r.error||'Löschen fehlgeschlagen.';e.classList.remove('hidden');return}
    missingEditId=null;
    if($('#missingDialog').open)$('#missingDialog').close();
    renderMissingSection();
  });
}

function closeMissingDialog(){
  missingEditId=null;
  if($('#missingDialog').open)$('#missingDialog').close();
}

function openMissingOverview(){
  if(!currentArea||mode!=='weekly')return;
  const items=Missing.list(localStorage,currentArea.id);
  if(!items.length)return;
  $('#missingOverviewText').innerHTML='<p class="drive-note">'+escapeHtml(Missing.formatMessage(currentArea.name,items))+'</p>';
  $('#missingShareStatus').textContent='';
  $('#missingShare').disabled=false;
  if(!$('#missingOverviewDialog').open)$('#missingOverviewDialog').showModal();
}

function shareMissing(){
  if(!currentArea)return;
  const items=Missing.list(localStorage,currentArea.id);
  if(!items.length)return;
  const text=Missing.formatMessage(currentArea.name,items);
  if(window.__invShareText){
    window.__invShareText(text).then(ok=>{
      $('#missingShareStatus').textContent=ok?'Zum Teilen geöffnet. Bitte in WhatsApp Denis wählen und selbst senden.':'Teilen nicht möglich. Die Meldungen bleiben gespeichert und können erneut geteilt werden.';
    });
  }else{
    $('#missingShareStatus').textContent='Teilen ist nur in der Android-App verfügbar. Die Meldungen bleiben gespeichert.';
  }
}

// ---------------------------------------------------------------------------
// 0.2.9 (Weekly + Daily): Artikel, die bei der letzten archivierten Inventur an
// allen Lagerorten zusammen 0 hatten, fragen beim Antippen einmal pro Inventur,
// ob sie künftig nicht mehr gezählt werden. "Ja" setzt sie in "Artikel
// verwalten" auf "Wird bei uns nicht mehr gezählt" (gilt ab der nächsten neuen
// Inventur, nichts wird gelöscht). Danach öffnet sich der Zähldialog wie gewohnt.
// ---------------------------------------------------------------------------
// Zusätzlich im Arbeitsspeicher gemerkt, falls der dauerhafte Merker nicht
// geschrieben werden kann (dann gilt "einmal pro Inventur" bis zum Neustart).
const zeroAskedMem={startedAt:null,ids:new Set()};
function openCountTapped(product){
  if(!product)return;
  const cur=container.current;
  if(mode!=='weeklyDaily'||!cur){openCount(product);return}
  // Merker nur in Weekly + Daily führen (andere Inventurarten setzen ihn nicht zurück).
  if(zeroAskedMem.startedAt!==cur.startedAt){zeroAskedMem.startedAt=cur.startedAt;zeroAskedMem.ids=new Set()}
  const last=!writeBlocked()&&!zeroAskedMem.ids.has(product.id)?WeeklyDaily.shouldAskZero({history:container.history,current:cur,
    productId:product.id,settings:wdSettingsState.settings,storage:localStorage}):null;
  if(!last){openCount(product);return}
  zeroAskedMem.ids.add(product.id);
  WeeklyDaily.markAsked(localStorage,cur.startedAt,product.id);
  const areaId=currentArea&&currentArea.id;
  askPrompt({
    title:'Artikel nicht mehr zählen?',
    message:'„'+product.name+'“ hatte bei der letzten Inventur ('+fmtDate(last.archivedAt)+') an allen Lagerorten zusammen 0. '+
      'Soll er bei euch künftig nicht mehr gezählt werden? In dieser Inventur bleibt er; ab der nächsten neuen Inventur steht er unter '+
      '„Artikel verwalten“ als „Wird bei uns nicht mehr gezählt“ und kann dort wieder aktiviert werden.',
    confirmLabel:'Ja, nicht mehr zählen',cancelLabel:'Nein, weiter zählen'
  }).then(ok=>{
    if(ok&&!updateWdSettings(x=>{x.off[product.id]=true})){
      // Speichern fehlgeschlagen: deutlich melden, Zählen bleibt möglich.
      return askPrompt({title:'Nicht gespeichert',message:wdSettingsError||'Die Einstellung konnte nicht gespeichert werden.',confirmLabel:'OK'}).then(()=>true);
    }
    return true;
  }).then(()=>{
    // Nur öffnen, wenn der Nutzer noch im selben Lagerort derselben Inventurart ist.
    if(mode==='weeklyDaily'&&view==='area'&&currentArea&&currentArea.id===areaId)openCount(product);
  });
}

// ---------------------------------------------------------------------------
// Zaehl-Dialog
// ---------------------------------------------------------------------------
function openCount(product,draft){
  // Weekly + Daily (0.2.7): Teilzählungen ("Menge hinzufügen" / "Bisherige Zählung korrigieren").
  if(mode==='weeklyDaily'){openCountMulti(product,draft);return}
  currentProduct=product;
  let existing=countFor(currentArea.id,product.id)||{values:{},rest:''};
  const packageChanged=product.packageVersion&&existing.packageVersion!==product.packageVersion&&Number.isFinite(existing.total);
  if(packageChanged)existing={...existing,values:{},rest:existing.total};
  // Entwurf einer frueheren Caramel-Verpackungsversion mit DEREN Flaschenfaktor
  // (v1: 1,2 kg, v2: 900 g) als unveraenderte Gesamtmenge in die Restmenge uebernehmen.
  if(mode==='weekly'&&product.id==='11984'&&draft&&draft.packageVersion!==3&&draft.areaId===currentArea.id&&draft.productId===product.id&&container.current&&draft.invStartedAt===container.current.startedAt){
    const bagFactor=draft.packageVersion===2?0.9:1.2;
    const old=Core.computeTotal([{key:'carton',factor:9.6,value:(draft.values||{}).carton||'',label:'Karton'},{key:'bag',factor:bagFactor,value:(draft.values||{}).bag||'',label:'Flasche'},{key:'rest',factor:1,value:draft.rest||'',label:'Restmenge'}]);
    draft={...draft,packageVersion:3,values:{},rest:old.ok?Core.formatForInput(old.total):'Bitte neu eingeben'};
  }
  const packs=packagesForLocation(product);
  countOp=null;
  if($('#partsPanel')){$('#partsPanel').innerHTML='';$('#partsPanel').classList.add('hidden')}
  $('#saveCountButton').textContent='Speichern';
  $('#dialogId').textContent=`${Catalog.number(product)?'Rohmaterial '+Catalog.number(product)+' · ':''}${currentArea.name}`;
  $('#dialogName').textContent=product.name;
  $('#dialogHint').textContent=packs.length?'Verpackungen und Restmenge können gemeinsam eingetragen werden.':'Direkte Menge eingeben.';

  // Ein passender Entwurf wird nur uebernommen, wenn er zur selben laufenden
  // Inventur gehoert; sonst zaehlen ausschliesslich die gespeicherten Werte.
  if(packageChanged)$('#dialogHint').textContent='Flasche jetzt 1,2 kg. Die bisher gespeicherte Gesamtmenge bleibt als Restmenge erhalten. Für eine neue Zählung Restmenge leeren und Flaschen neu eintragen.';
  let useDraft=draft&&(draft.mode||'weekly')===mode&&(!product.packageVersion||draft.packageVersion===product.packageVersion)&&draft.areaId===currentArea.id&&draft.productId===product.id&&
    (draft.invStartedAt==null||!container.current||draft.invStartedAt===container.current.startedAt);
  // Tagesinventur 0.2.3: Verpackungen, die hier nicht mehr angeboten werden
  // (Kartons in der Küche), mit ihrem Faktor in die Restmenge übernehmen,
  // damit gespeicherte Mengen und offene Entwürfe nicht verloren gehen.
  const dropped=mode==='daily'?product.packages.filter(p=>packs.indexOf(p)===-1):[];
  const oldDropped=dropped.filter(p=>existing.values&&Number(existing.values[p.key]));
  const draftDropped=useDraft&&draft.values?dropped.filter(p=>String(draft.values[p.key]==null?'':draft.values[p.key]).trim()!==''):[];
  if(oldDropped.length){
    existing={...existing,rest:oldDropped.reduce((s,p)=>s+existing.values[p.key]*p.factor,Number(existing.rest)||0)};
  }
  let draftRejected=false;
  if(draftDropped.length){
    const old=Core.computeTotal(draftDropped.map(p=>({key:p.key,factor:p.factor,value:draft.values[p.key],label:p.label})).concat([{key:'rest',factor:1,value:draft.rest==null?'':draft.rest,label:'Restmenge'}]));
    // Nicht sicher umrechenbar (ungültige Eingabe): Entwurf nicht übernehmen statt
    // die Kartonmenge stillschweigend zu verlieren; es gelten die gespeicherten Werte.
    if(old.ok)draft={...draft,rest:Core.formatForInput(old.total)};
    else{useDraft=false;draftRejected=true}
  }
  if(draftRejected)$('#dialogHint').textContent='Kartons werden hier nicht mehr gezählt. Die ungespeicherte Eingabe enthielt Kartons und einen ungültigen Wert und konnte nicht übernommen werden – angezeigt sind die gespeicherten Werte. Bitte bei Bedarf neu zählen.';
  else if(oldDropped.length||draftDropped.length)$('#dialogHint').textContent='Kartons werden hier nicht mehr gezählt. Die bisher gezählte Kartonmenge ist in der Restmenge enthalten.';
  const draftVal=(key,fallback)=>{
    if(useDraft&&draft.values&&Object.prototype.hasOwnProperty.call(draft.values,key))return draft.values[key];
    if(key==='rest'&&useDraft&&draft.rest!=null)return draft.rest;
    return Core.formatForInput(fallback);   // verlustfrei umkehrbar durch parseGermanNumber
  };

  let inputs=packs.map(p=>`<div class="input-row"><label><strong>${escapeHtml(p.label)}</strong><small>1 × = ${fmtPack(p,product)}</small></label><input inputmode="decimal" autocomplete="off" data-key="${escapeAttr(p.key)}" data-factor="${p.factor}" value="${escapeAttr(draftVal(p.key,existing.values?existing.values[p.key]:''))}" placeholder="0"></div>`).join('');
  const restLabel=mode==='daily'?'Restmenge':product.id==='2101'?'Anzahl':product.id==='2102'?'Gewicht':'Restmenge';
  if(mode==='daily'||product.id!=='3451')
    inputs+=`<div class="input-row"><label><strong>${restLabel}</strong><small>${escapeHtml(product.baseUnit)}</small></label><input inputmode="decimal" autocomplete="off" data-key="rest" data-factor="1" value="${escapeAttr(draftVal('rest',existing.rest))}" placeholder="0"></div>`;

  $('#countInputs').innerHTML=inputs;
  $$('#countInputs input').forEach(i=>{
    i.addEventListener('input',onCountInput);
    i.addEventListener('focus',onCountFocus);
    i.addEventListener('blur',onCountBlur);
    i.addEventListener('keydown',onCountKeydown);
  });
  // Entwurf aus den TATSAECHLICHEN Feldwerten aufbauen (die bereits die
  // gespeicherten Mengen enthalten) - kein Ueberschreiben mit rest:''.
  countDraft=readCountDraft();
  saveUi();                     // Dialogoeffnung + aktuellen Feldstand sichern
  updateCalculated();
  if(writeBlocked()){
    $$('#countInputs input').forEach(i=>i.disabled=true);
    $('#dialogHint').textContent='Dieser Inventurstand ist nur lesbar.';
  }
  if(!$('#countDialog').open)$('#countDialog').showModal();
  // Nur automatisch fokussieren, wenn der Nutzer in der Zwischenzeit nicht
  // schon selbst ein Feld aktiviert hat - sonst wuerde der verzoegerte Fokus
  // ein bereits bearbeitetes Feld erneut leeren (Race Condition).
  setTimeout(()=>{const c=$('#countInputs'),f=c&&c.querySelector('input');if(f&&!c.contains(document.activeElement))f.focus()},80);
}

// ---------------------------------------------------------------------------
// Weekly + Daily (0.2.7): Mehrfachzählung
// ---------------------------------------------------------------------------
// countOp: {kind:'add'|'edit', partId, addId, armDelete}. addId wird beim Öffnen
// vergeben und mit der Teilzählung gespeichert: ein zweites Speichern derselben
// Eingabe (Doppeltippen, wiederhergestellter Entwurf) bucht nichts doppelt.
let countOp=null;
// 0.2.8: nicht gespeicherter Entwurf aus der Zeit vor einem Einheitenwechsel
// ({unit, values, rest} als Eingabetext). Wird nie als aktuelle Menge übernommen.
let countOldDraft=null;
function oldDraftText(product,od){
  const old=(product.unitChange&&product.unitChange.packages)||[];
  const values=od.values||{}, filled=v=>v!=null&&String(v).trim()!=='';
  const unitProduct={baseUnit:od.unit};
  const bits=old.filter(p=>filled(values[p.key])).map(p=>String(values[p.key])+' × '+p.label+' ('+fmtPack(p,unitProduct)+')');
  if(filled(od.rest))bits.push(String(od.rest)+' '+od.unit+' Restmenge');
  const r=Core.computeTotal(old.map(p=>({key:p.key,factor:p.factor,value:filled(values[p.key])?values[p.key]:'',label:p.label})).concat([{key:'rest',factor:1,value:filled(od.rest)?od.rest:'',label:'Restmenge'}]));
  return 'Nicht gespeicherte Eingabe aus der '+od.unit+'-Zählung (nicht übernommen, keine Umrechnung): '+(bits.length?bits.join(' + ')+(r.ok?' = '+fmt(r.total,od.unit):''):'keine Werte')+'.';
}
function newPartId(){
  try{return 'p'+Array.from(crypto.getRandomValues(new Uint8Array(8))).map(n=>n.toString(16).padStart(2,'0')).join('')}
  catch(e){return 'p'+Date.now().toString(36)+Math.random().toString(36).slice(2,10)}
}
function partDetail(part,product,packs){
  const bits=packs.filter(p=>Number(part.values[p.key])).map(p=>Core.formatGermanNumber(part.values[p.key])+(p.detailUnit?' '+p.detailUnit:' × '+p.label));
  if(Number(part.rest))bits.push(Core.formatGermanNumber(part.rest)+' '+product.baseUnit+(packs.length?' einzeln':''));
  return bits.join(' + ');
}
function openCountMulti(product,draft,op){
  currentProduct=product;
  const area=currentArea, entry=countFor(area.id,product.id);
  const parts=WeeklyDaily.partsOf(entry,product,area.id);
  const packs=packagesForLocation(product);
  let useDraft=!!(draft&&(draft.mode||'weekly')===mode&&draft.areaId===area.id&&draft.productId===product.id&&
    container.current&&draft.invStartedAt===container.current.startedAt);
  // 0.2.8: nicht gespeicherte Eingabe aus der Zeit vor dem Einheitenwechsel
  // (kg) nie als Stück übernehmen.
  // Ihre Werte bleiben lesbar (Hinweis mit kg-Ergebnis) und werden im Entwurf als
  // oldUnitDraft mitgeführt, bis der Nutzer speichert oder abbricht.
  const oldDraft=useDraft&&!!product.unitChange&&(Number(draft.packageVersion)||1)<product.unitChange.version;
  if(!op)countOldDraft=oldDraft?{unit:String(product.unitChange.unit),values:{...(draft.values||{})},rest:draft.rest==null?'':String(draft.rest)}
    :useDraft&&draft.oldUnitDraft&&typeof draft.oldUnitDraft==='object'&&product.unitChange?draft.oldUnitDraft:null;
  if(oldDraft)useDraft=false;
  const oldUnit=legacyUnit(product,entry);
  // Entwurf ohne Teilzählungsangabe (vor 0.2.7): gehört zur ersten bzw. alten Zählung.
  if(useDraft&&!draft.op){
    if(!parts.length)draft={...draft,op:{kind:'add',addId:newPartId()}};
    else if(parts.length===1&&parts[0].id==='legacy')draft={...draft,op:{kind:'edit',partId:'legacy'}};
    else useDraft=false;
  }
  let o=op||(useDraft?draft.op:null)||{kind:'add'};
  if(o.kind==='edit'&&!parts.some(p=>p.id===o.partId))o=parts.length?{kind:'edit',partId:parts[parts.length-1].id}:{kind:'add'};
  if(o.kind==='add'&&!o.addId)o={kind:'add',addId:newPartId()};
  // Bereits gebuchte Eingabe (z. B. Neustart direkt nach dem Speichern) nicht erneut anbieten.
  if(o.kind==='add'&&parts.some(p=>p.id===o.addId)){o={kind:'add',addId:newPartId()};useDraft=false}
  const draftFits=useDraft&&!op&&draft.op&&draft.op.kind===o.kind&&(o.kind==='edit'?draft.op.partId===o.partId:draft.op.addId===o.addId);
  countOp={kind:o.kind,partId:o.kind==='edit'?o.partId:null,addId:o.kind==='add'?o.addId:null,armDelete:false};
  const src=o.kind==='edit'?parts.find(p=>p.id===o.partId):{values:{},rest:''};
  const val=key=>{
    if(draftFits&&key==='rest'&&draft.rest!=null)return draft.rest;
    if(draftFits&&key!=='rest'&&draft.values&&Object.prototype.hasOwnProperty.call(draft.values,key))return draft.values[key];
    return Core.formatForInput(key==='rest'?src.rest:(src.values||{})[key]);
  };
  $('#dialogId').textContent=`${Catalog.number(product)?'Rohmaterial '+Catalog.number(product)+' · ':''}${area.name}`;
  $('#dialogName').textContent=product.name;
  $('#dialogHint').textContent=o.kind==='edit'
    ?'Teilzählung korrigieren: die eingetragenen Werte ersetzen diese Teilzählung. Die übrigen Teilzählungen bleiben unverändert.'
    :parts.length?'Weitere Menge zählen: sie wird zur bisherigen Zählung an diesem Lagerort addiert.'
    :packs.length?'Verpackungen und Restmenge können gemeinsam eingetragen werden.':'Direkte Menge eingeben.';
  // 0.2.8: alte kg-Zählung lesbar halten; die Stückzählung ersetzt sie beim Speichern.
  if(oldUnit)$('#dialogHint').textContent='Alte Zählung vor dem Update: '+fmt(entry.total,oldUnit)+'. Dieser Artikel wird jetzt in '+product.baseUnit+' gezählt – bitte neu zählen. Beim Speichern ersetzt die neue Zählung die alte '+oldUnit+'-Zählung (keine Umrechnung).';
  if(countOldDraft)$('#dialogHint').textContent+=' '+oldDraftText(product,countOldDraft);
  if(product.info)$('#dialogHint').textContent+=' '+product.info;
  let inputs=packs.map(p=>`<div class="input-row"><label><strong>${escapeHtml(p.label)}</strong><small>${p.unitHint?escapeHtml(p.unitHint):'1 × = '+fmtPack(p,product)}</small></label><input inputmode="decimal" autocomplete="off" data-key="${escapeAttr(p.key)}" data-factor="${p.factor}" value="${escapeAttr(val(p.key))}" placeholder="0"></div>`).join('');
  const restLabel=product.restLabel||(product.category==='Recup'||product.id==='2101'?'Anzahl':product.id==='2102'?'Gewicht':'Restmenge');
  if(product.id!=='3451'&&!product.noRest)
    inputs+=`<div class="input-row"><label><strong>${restLabel}</strong><small>${escapeHtml(product.baseUnit)}</small></label><input inputmode="decimal" autocomplete="off" data-key="rest" data-factor="1" value="${escapeAttr(val('rest'))}" placeholder="0"></div>`;
  $('#countInputs').innerHTML=inputs;
  $$('#countInputs input').forEach(i=>{
    i.addEventListener('input',onCountInput);
    i.addEventListener('focus',onCountFocus);
    i.addEventListener('blur',onCountBlur);
    i.addEventListener('keydown',onCountKeydown);
  });
  renderPartsPanel(product,entry,parts,packs);
  $('#saveCountButton').textContent=o.kind==='edit'?'Korrektur speichern':parts.length?'Menge hinzufügen':'Speichern';
  countDraft=readCountDraft();
  saveUi();
  updateCalculated();
  if(writeBlocked()){
    $$('#countInputs input').forEach(i=>i.disabled=true);
    $$('#partsPanel button').forEach(b=>b.disabled=true);
    $('#dialogHint').textContent='Dieser Inventurstand ist nur lesbar.';
  }
  if(!$('#countDialog').open)$('#countDialog').showModal();
  setTimeout(()=>{const c=$('#countInputs'),f=c&&c.querySelector('input');if(f&&!c.contains(document.activeElement))f.focus()},80);
}
function renderPartsPanel(product,entry,parts,packs){
  const el=$('#partsPanel');
  if(!el)return;
  if(!parts.length){
    const auto=!!(entry&&entry.counted&&!entry.manual);
    el.innerHTML=auto?'<p class="parts-sum">Bisher: '+escapeHtml(fmt(0,product.baseUnit))+' (beim Abschließen des Bereichs automatisch gesetzt)</p>':'';
    el.classList.toggle('hidden',!auto);
    return;
  }
  const op=countOp;
  let html='<p class="parts-sum">Bisher gezählt: <strong>'+escapeHtml(fmt(entry.total,product.baseUnit))+'</strong> · '+parts.length+' '+(parts.length===1?'Teilzählung':'Teilzählungen')+'</p>';
  html+='<ol class="parts-list">'+parts.map((p,i)=>{
    const sel=op.kind==='edit'&&op.partId===p.id, d=partDetail(p,product,packs);
    return '<li class="'+(sel?'selected':'')+'"><span><strong>'+(i+1)+'. '+escapeHtml(fmt(p.total,product.baseUnit))+'</strong>'+(d?'<small>'+escapeHtml(d)+'</small>':'')+'</span>'+
      '<button type="button" class="part-edit" data-part="'+escapeAttr(p.id)+'" aria-pressed="'+sel+'">'+(sel?'Wird korrigiert':'Korrigieren')+'</button></li>';
  }).join('')+'</ol>';
  html+='<div class="parts-ops" role="group" aria-label="Aktion">'+
    '<button type="button" class="parts-op'+(op.kind==='add'?' active':'')+'" data-op="add" aria-pressed="'+(op.kind==='add')+'">Menge hinzufügen</button>'+
    '<button type="button" class="parts-op'+(op.kind==='edit'?' active':'')+'" data-op="edit" aria-pressed="'+(op.kind==='edit')+'">Bisherige Zählung korrigieren</button></div>';
  if(op.kind==='edit')html+='<button type="button" class="danger-link part-delete" data-partdel="'+escapeAttr(op.partId)+'">'+(op.armDelete?'Wirklich löschen? Zum Bestätigen erneut tippen':'Diese Teilzählung löschen')+'</button>';
  el.innerHTML=html;
  el.classList.remove('hidden');
  $$('#partsPanel button').forEach(b=>b.onclick=()=>{
    if(writeBlocked())return;
    if(b.dataset.part)openCountMulti(product,null,{kind:'edit',partId:b.dataset.part});
    else if(b.dataset.op==='add'){if(countOp.kind!=='add')openCountMulti(product,null,{kind:'add'})}
    else if(b.dataset.op==='edit'){if(countOp.kind!=='edit')openCountMulti(product,null,{kind:'edit',partId:parts[parts.length-1].id})}
    else if(b.dataset.partdel){
      if(!countOp.armDelete){countOp.armDelete=true;renderPartsPanel(product,entry,parts,packs);return}
      deletePart(b.dataset.partdel);
    }
  });
}
function wdCountFailed(){
  const err=$('#countError');
  err.textContent=storageStatus==='uncertain'
    ?'Speicherausgang ungewiss – die Menge wurde möglicherweise gespeichert. Bitte die App neu starten und die Menge prüfen.'
    :'Speichern fehlgeschlagen – es wurde NICHTS gespeichert.';
  err.classList.remove('hidden');
}
function wdFinishCount(){
  countDraft=null;countOp=null;countOldDraft=null;saveUi();
  if($('#countDialog').open)$('#countDialog').close();
  renderArea();
}
// Neue Teilzählungsliste speichern (leer = Artikel an diesem Lagerort wieder offen).
function storeParts(parts){
  const key=entryKey(currentArea.id,currentProduct.id),product=currentProduct;
  return mutate(()=>{
    const next=WeeklyDaily.entryFromParts(parts,product,Date.now());
    if(next)container.current.counts[key]=next;else delete container.current.counts[key];
    if(container.current.autoZero)delete container.current.autoZero[key];
  });
}
function saveCountMulti(){
  const op=countOp;
  if(!op||!container.current)return;
  const r=Core.computeTotal(countFields());
  if(!r.ok){updateCalculated();return}
  let parts=WeeklyDaily.partsOf(countFor(currentArea.id,currentProduct.id),currentProduct,currentArea.id);
  if(op.kind==='add'){
    if(parts.some(p=>p.id===op.addId)){wdFinishCount();return}   // schon gebucht: nicht doppelt
    if(parts.length&&r.total===0){
      const err=$('#countError');err.textContent='Bitte eine Menge zum Hinzufügen eintragen.';err.classList.remove('hidden');return;
    }
    parts=parts.concat([{id:op.addId,values:r.values,rest:r.rest,total:r.total,at:Date.now()}]);
  }else{
    const i=parts.findIndex(p=>p.id===op.partId);
    if(i<0){updateCalculated();return}
    parts[i]={id:op.partId,values:r.values,rest:r.rest,total:r.total,at:Date.now()};
  }
  if(!storeParts(parts)){wdCountFailed();return}
  wdFinishCount();
}
function deletePart(partId){
  if(!container.current||!countOp||countOp.kind!=='edit'||countOp.partId!==partId)return;
  const parts=WeeklyDaily.partsOf(countFor(currentArea.id,currentProduct.id),currentProduct,currentArea.id);
  if(!parts.some(p=>p.id===partId))return;
  if(!storeParts(parts.filter(p=>p.id!==partId))){wdCountFailed();return}
  wdFinishCount();
}

function currentInvId(){return container.current?container.current.startedAt:null}

// Solange ein Feld beim Aktivieren geleert und noch nicht neu getippt wurde,
// zaehlt weiterhin der bisherige (im dataset.stash gesicherte) Wert. So kann eine
// vorhandene Menge nicht durch die Cursorposition halb ueberschrieben werden.
function fieldValue(i){
  return (i.value===''&&i.dataset&&i.dataset.stash)?i.dataset.stash:i.value;
}

function readCountDraft(){
  const d={mode,areaId:currentArea.id,productId:currentProduct.id,invStartedAt:currentInvId(),packageVersion:currentProduct.packageVersion||1,values:{},rest:''};
  if(mode==='weeklyDaily'&&countOp)d.op={kind:countOp.kind,partId:countOp.partId,addId:countOp.addId};
  if(mode==='weeklyDaily'&&countOldDraft)d.oldUnitDraft=countOldDraft;
  $$('#countInputs input').forEach(i=>{if(i.dataset.key==='rest')d.rest=fieldValue(i);else d.values[i.dataset.key]=fieldValue(i)});
  return d;
}

function countFields(){
  return $$('#countInputs input').map(i=>{
    const lbl=i.closest('.input-row').querySelector('strong');
    return {key:i.dataset.key,factor:i.dataset.factor,value:fieldValue(i),label:lbl?lbl.textContent:i.dataset.key};
  });
}

// Beim Aktivieren den gesamten vorhandenen Wert "markieren": Feld leeren, alten
// Wert als Platzhalter zeigen. Die erste Zahleneingabe ersetzt ihn damit
// vollstaendig; mehrstellige Eingaben bleiben normal moeglich.
function onCountFocus(e){
  const i=e.target;
  if(i.disabled)return;
  i.dataset.stash=i.value;
  if(i.value!==''){i.value='';i.placeholder=i.dataset.stash}
}
// Beendet die "unberuehrt"-Phase: ab jetzt gilt der Feldwert (auch leer).
// Rueckgabe true, wenn dadurch tatsaechlich etwas geaendert wurde.
function markCountTouched(i){
  if(i&&i.dataset&&'stash'in i.dataset){delete i.dataset.stash;i.placeholder='0';return true}
  return false;
}
// Feldwert -> Entwurf + Anzeige. Bei "commit" (Verlassen, bewusstes Loeschen)
// wird der Entwurf SOFORT gespeichert, nicht nur verzoegert.
function refreshCount(commit){
  countDraft=readCountDraft();
  if(commit)saveUi();else scheduleUiSave();
  updateCalculated();
}
// Bewusstes Loeschen (auch im bereits leeren Feld) beendet die Ersetzungs-Phase,
// damit eine Menge gezielt auf leer/0 gesetzt werden kann. Entwurf, Speicherung
// und Anzeige werden sofort angeglichen - auch ohne folgendes input/blur.
function onCountKeydown(e){
  const i=e.target,k=e.key;
  if((k==='Backspace'||k==='Delete'||e.keyCode===8||e.keyCode===46)&&markCountTouched(i))refreshCount(true);
}
// Ohne neue Eingabe bleibt der bisherige Wert erhalten, auch beim Verlassen.
function onCountBlur(e){
  const i=e.target;
  if(i.value===''&&i.dataset.stash)i.value=i.dataset.stash;
  delete i.dataset.stash;
  i.placeholder='0';
  if($('#countDialog').open)refreshCount(true);   // nicht mehr, wenn der Dialog gerade schliesst
}
function onCountInput(e){
  if(e&&e.target)markCountTouched(e.target);   // jedes echte Eingabe-Event beendet die Ersetzungs-Phase
  refreshCount(false);
}
function updateCalculated(){
  const r=Core.computeTotal(countFields());
  $('#calculatedTotal').textContent=r.ok?fmt(r.total,currentProduct.baseUnit)+wdCalculatedSuffix(r.total):'—';
  const err=$('#countError');
  if(r.errors.length){err.textContent=r.errors.join(' · ');err.classList.remove('hidden')}
  else{err.textContent='';err.classList.add('hidden')}
  $('#saveCountButton').disabled=!r.ok||writeBlocked();
}
// Weekly + Daily: neue Gesamtmenge an diesem Lagerort nach Hinzufügen/Korrektur.
function wdCalculatedSuffix(total){
  if(mode!=='weeklyDaily'||!countOp||!currentArea||!currentProduct)return '';
  const parts=WeeklyDaily.partsOf(countFor(currentArea.id,currentProduct.id),currentProduct,currentArea.id);
  if(!parts.length||countOp.kind==='edit'&&parts.length===1)return '';
  const others=parts.filter(p=>countOp.kind!=='edit'||p.id!==countOp.partId).reduce((s,p)=>s+p.total,0);
  return ' · neu gesamt '+fmt(others+total,currentProduct.baseUnit);
}
function saveCount(event){
  if(event)event.preventDefault();
  if(mode==='weeklyDaily'){saveCountMulti();return}
  const r=Core.computeTotal(countFields());
  if(!r.ok){updateCalculated();return}
  const key=entryKey(currentArea.id,currentProduct.id);
  const ok=mutate(()=>{
    container.current.counts[key]={counted:true,total:r.total,values:r.values,rest:r.rest,manual:true,updatedAt:Date.now(),packageVersion:currentProduct.packageVersion||1};
    if(container.current.autoZero)delete container.current.autoZero[key];
  });
  if(!ok){
    const err=$('#countError');
    // Ungewisser Ausgang (Schreiben ok, Rückprüfung nicht möglich) ist kein "nichts gespeichert".
    err.textContent=storageStatus==='uncertain'
      ?'Speicherausgang ungewiss – die Menge wurde möglicherweise gespeichert. Bitte die App neu starten und die Menge prüfen.'
      :'Speichern fehlgeschlagen – es wurde NICHTS gespeichert.';
    err.classList.remove('hidden');
    return;
  }
  countDraft=null;saveUi();
  $('#countDialog').close();
  renderArea();
}
function closeCountDialog(){
  countDraft=null;countOp=null;countOldDraft=null;saveUi();
  if($('#countDialog').open)$('#countDialog').close();
}

// ---------------------------------------------------------------------------
// Bereich abschliessen
// ---------------------------------------------------------------------------
function requestFinish(){
  const stats=areaStats(currentArea);
  // 0.2.8: alte kg-Zählungen werden beim Abschluss nicht auf 0 gesetzt, sondern bleiben als kg-Wert erhalten.
  const old=productsFor(currentArea).filter(p=>legacyUnit(p,countFor(currentArea.id,p.id))).length;
  const missing=stats.total-stats.counted-old;
  const oldText=old?` ${old} Artikel mit alter kg-Zählung ${old===1?'bleibt':'bleiben'} unverändert in kg erhalten (nicht in Stück umgerechnet).`:'';
  askPrompt({
    title:'Bereich abschließen?',
    message:(missing?`${missing} Artikel wurden nicht gezählt und werden mit Bestand 0 gespeichert.`:old?'Alle übrigen Artikel wurden gezählt.':'Alle Artikel wurden gezählt.')+oldText,
    confirmLabel:'Abschließen'
  }).then(ok=>{if(ok)finishArea()});
}
function finishArea(){
  const ok=mutate(()=>{
    for(const p of productsFor(currentArea)){
      const key=entryKey(currentArea.id,p.id);
      const e=container.current.counts[key];
      if(!e||!e.counted){
        container.current.counts[key]={counted:true,total:0,values:{},rest:0,manual:false,updatedAt:Date.now()};
        container.current.autoZero[key]=true;
      }
    }
    container.current.completed[currentArea.id]=true;
  });
  if(ok)setView('home');
}

// ---------------------------------------------------------------------------
// Gesamtergebnis
// ---------------------------------------------------------------------------
function renderResults(){
  const hasCur=!!container.current;
  const complete=hasCur&&Core.overallProgress(areaDefs(),completedMap()).percent===100;
  $('#archiveButton').classList.toggle('hidden',!hasCur);
  $('#discardButton').classList.toggle('hidden',!hasCur);
  $('#archiveButton').textContent=complete?'Abgeschlossene Inventur archivieren':'Inventur ins Archiv legen';

  const totals=new Map();
  for(const p of catalogProducts())totals.set(p.id,{...p,total:0,counted:false,overflow:false,current:false,legacy:null});
  let anyOverflow=false,anyLegacy=false;
  for(const [key,e] of Object.entries(counts())){
    const id=key.split(':')[1], row=totals.get(id);
    if(!row)continue;
    row.counted=row.counted||e.counted;
    // 0.2.8: alte kg-Zählung getrennt führen, nie in die Stückmenge einrechnen.
    const old=legacyUnit(row,e);
    if(old){
      anyLegacy=true;
      row.legacy=row.legacy||{};
      row.legacy[old]=(row.legacy[old]||0)+(Number(e.total)||0);
      continue;
    }
    if(e.counted)row.current=true;
    const sum=row.total+(Number(e.total)||0);
    if(!isFinite(sum)||Math.abs(sum)>Core.MAX_TOTAL){row.overflow=true;anyOverflow=true}
    else row.total=sum;
  }
  const active=[...totals.values()].filter(x=>x.counted).sort((a,b)=>categorySort(a.category,b.category)||Catalog.compare(a,b));
  if(!active.length){$('#resultsList').innerHTML='<p class="empty-state">Noch keine Artikel gezählt.</p>';return}
  const legacyList=p=>p.legacy?Object.keys(p.legacy).map(u=>({unit:u,total:p.legacy[u]})):null;
  const row=p=>`<div class="result-row"><span><strong>${escapeHtml(p.name)}</strong><br><small>${Catalog.number(p)?'Nr. '+escapeHtml(Catalog.number(p)):''}</small></span><strong>${p.overflow?`– ${escapeHtml(p.baseUnit)}`:escapeHtml(fmtWithLegacy(p.total,p.baseUnit,legacyList(p),p.current||!p.legacy))}</strong></div>`;
  const overflowNote=(anyOverflow?'<p class="count-error">Einzelne Summen liegen außerhalb des darstellbaren Bereichs und sind mit „–“ markiert.</p>':'')+
    (anyLegacy?'<p class="count-error">Alte kg-Zählungen aus der Zeit vor dem Wechsel auf Stück sind als „alte Zählung“ markiert und nicht in den Stückmengen enthalten. Bitte diese Artikel in Stück neu zählen.</p>':'');
  // Tagesinventur (0.2.3): eine gemeinsame Liste ohne Kategorien, aufsteigend nach Artikelnummer.
  if(mode==='daily'){
    $('#resultsList').innerHTML=overflowNote+'<div class="result-list">'+active.slice().sort(Catalog.compare).map(row).join('')+'</div>';
    return;
  }
  const groups=active.reduce((all,p)=>{(all[p.category]||(all[p.category]=[])).push(p);return all},{});
  $('#resultsList').innerHTML=overflowNote+
    Object.keys(groups).sort(categorySort).map(category=>
    `<h2 class="result-category">${escapeHtml(category)}</h2>`+
    groups[category].map(row).join('')
  ).join('');
}

// ---------------------------------------------------------------------------
// Archivieren
// ---------------------------------------------------------------------------
function doArchive(after){
  if(writeBlocked())return;
  if(archiving)return;
  if(!container.current){if(after)after();return}
  archiving=true;
  $('#archiveButton').disabled=true;$('#newInventoryButton').disabled=true;
  const backup=Core.clone(container);
  let r;
  try{
    // Weekly + Daily: damalige Verpackungen je Artikel und Lagerort mit archivieren.
    r=Core.archiveCurrent(container,{areas:areaDefs(),products:catalogProducts(),now:Date.now(),appVersion:APP_VERSION,inventoryType:MODES[mode].type||undefined,
      packagesAt:archivePackagesAt(),scope:window.__invScopeOfCurrent()});
  }catch(e){r={ok:false,message:'Archivieren fehlgeschlagen: '+e};}
  if(!r.ok){
    // Fehler beim Archivaufbau (z. B. Summe zu gross): Zustand und Buttons erhalten.
    container=backup;
    archiving=false;$('#archiveButton').disabled=false;$('#newInventoryButton').disabled=false;
    showStorageError({message:r.message||'Archivieren nicht möglich: keine laufende Inventur.'});
    return;
  }
  if(r.duplicate){
    archiving=false;$('#archiveButton').disabled=false;$('#newInventoryButton').disabled=false;
    if(after)after();else setView('history');
    return;
  }
  container=r.container;
  const saved=persist();
  archiving=false;$('#archiveButton').disabled=false;$('#newInventoryButton').disabled=false;
  if(!saved){if(storageStatus!=='uncertain')container=backup;renderAll();return}
  countDraft=null;saveUi();          // kein alter Entwurf in die naechste Inventur
  if(after)after();
  else{historyId=r.entry.id;renderAll();setView('history')}
}

function requestArchive(){
  const complete=Core.overallProgress(areaDefs(),completedMap()).percent===100;
  askPrompt({
    title:'Inventur ins Archiv legen?',
    message:(complete?'Alle Bereiche sind abgeschlossen. ':'Noch nicht alle Bereiche sind abgeschlossen. ')+
      'Die Inventur wird als unveränderlicher Eintrag archiviert und die laufende Erfassung geleert.',
    confirmLabel:'Archivieren'
  }).then(ok=>{if(ok)doArchive()});
}

function requestNewInventory(){
  const complete=Core.overallProgress(areaDefs(),completedMap()).percent===100;
  askPrompt({
    title:'Neue Inventur beginnen?',
    message:complete
      ?'Die aktuelle Inventur wird archiviert und eine neue gestartet.'
      :'Die aktuelle Inventur ist noch nicht abgeschlossen. Sie wird jetzt archiviert und eine neue gestartet.',
    confirmLabel:'Archivieren & starten'
  }).then(ok=>{
    if(!ok)return;
    doArchive(()=>{
      if(!mutate(()=>{container.current=newCurrent()}))return;
      const a=firstOpenArea();
      if(a)openArea(a.id);else setView('home');
    });
  });
}

function requestDiscard(){
  askPrompt({
    title:'Laufende Inventur verwerfen?',
    message:'Nicht archivierte Zählungen gehen dabei verloren. Zum dauerhaften Aufheben stattdessen „Archivieren“ wählen.',
    confirmLabel:'Endgültig verwerfen',danger:true
  }).then(ok=>{
    if(!ok)return;
    if(mutate(()=>{container.current=null})){countDraft=null;saveUi();setView('home')}
  });
}

// ---------------------------------------------------------------------------
// Archiv-Ansicht
// ---------------------------------------------------------------------------
function renderHistory(){
  const list=container.history.slice().sort((a,b)=>b.archivedAt-a.archivedAt);
  if(!list.length){$('#historyList').innerHTML='<p class="empty-state">Noch keine archivierten Inventuren.</p>';return}
  $('#historyList').innerHTML=list.map(h=>{
    const doneAreas=h.areas.filter(a=>a.completed).length;
    return `<button class="history-row" data-id="${escapeAttr(h.id)}"><h3>${escapeHtml(fmtDate(h.archivedAt))}</h3><p>Beginn ${escapeHtml(fmtDateTime(h.startedAt))}</p><p>Archiviert ${escapeHtml(fmtTime(h.archivedAt))} Uhr · ${h.itemCount} Artikel · ${doneAreas}/${h.areas.length} Bereiche</p><span class="badge ${h.complete?'full':'partial'}">${h.complete?'Vollständig':'Teilweise'}</span></button>`;
  }).join('');
  $$('#historyList .history-row').forEach(b=>b.onclick=()=>openHistoryDetail(b.dataset.id));
}

function metaRow(k,v){return `<div><span>${escapeHtml(k)}</span><strong>${escapeHtml(v)}</strong></div>`}

// ---------------------------------------------------------------------------
// 0.2.9: Aufschlüsselung je Artikel im Archiv-Detail (antippen = aufklappen).
// Ältere Einträge ohne gespeicherte Lagerorte/Verpackungen nutzen den heutigen
// Katalog derselben Inventurart und weisen darauf hin.
// ---------------------------------------------------------------------------
let historyOpen=new Set();
function historyCatalogProduct(m,itemId){
  const list=m==='weeklyDaily'?wdFull().products:MODES[m].products();
  return list.find(p=>p.id===itemId)||null;
}
function historyFallbackAreas(h,it){
  const m=modeForType(h.inventoryType);
  if(!m)return null;
  if(m==='weeklyDaily'){
    // Weekly + Daily: gespeicherte Artikelauswahl der Inventur (exakt), sonst Legacy-Umfang.
    const f=wdFull(),exact=!!(h.scope&&h.scope.items);
    const sc=exact?h.scope:WeeklyDaily.legacyScope(f.products,f.areas);
    const ids=sc.items[it.id];
    return {ids:Array.isArray(ids)?ids.slice():[],exact};
  }
  const p=historyCatalogProduct(m,it.id);
  if(!p)return {ids:[],exact:false};
  return {ids:MODES[m].areas.filter(a=>!a.disabled&&Core.areaProducts(a,[p]).length).map(a=>a.id),exact:false};
}
function historyFallbackPackages(h,it,areaId){
  const m=modeForType(h.inventoryType),p=m&&historyCatalogProduct(m,it.id);
  if(!p)return null;
  // Erst die heute an diesem Lagerort angebotenen Verpackungen, dann alle übrigen
  // des Artikels: alte Zählungen können Verpackungen enthalten, die dort heute
  // nicht mehr angeboten werden (z. B. Küchenkartons der Tagesinventur vor 0.2.3).
  const here=packagesForMode(m,p,areaId),keys=new Set(here.map(k=>k.key));
  return here.concat((p.packages||[]).filter(k=>!keys.has(k.key)));
}
function fmtCount(n){return new Intl.NumberFormat('de-DE',{maximumFractionDigits:3}).format(Number(n)||0)}
function historyBreakdownHtml(h,it){
  const b=Core.historyBreakdown(h,it,{fallbackAreas:x=>historyFallbackAreas(h,x),fallbackPackages:(x,a)=>historyFallbackPackages(h,x,a)});
  const unit=it.baseUnit;
  const rows=b.rows.map(r=>{
    let detail,total;
    if(r.state==='open'){detail='nicht gezählt';total='–'}
    else if(r.state==='legacy'){detail='alte Zählung in früherer Einheit';total=fmt(r.total,r.unit)}
    else if(r.state==='auto'){detail='beim Abschließen automatisch 0';total=fmt(0,unit)}
    else{
      const parts=r.packs.map(pk=>fmtCount(pk.count)+' × '+pk.label+(pk.factor!=null?' ('+fmtPack({factor:pk.factor},{baseUnit:unit})+')':''));
      if(r.rest)parts.push('Rest '+fmt(r.rest,unit));
      detail=parts.length?parts.join(' + '):'gezählt: 0';
      total=fmt(r.total,unit);
    }
    return '<div class="hb-row'+(r.state==='open'?' hb-open':'')+'"><span><strong>'+escapeHtml(r.areaName)+'</strong><br><small>'+escapeHtml(detail)+'</small></span><strong>'+escapeHtml(total)+'</strong></div>';
  }).join('');
  const hints=[];
  if(b.olderPackages)hints.push('Mit einer früheren Verpackungsgröße gezählt – maßgeblich ist die gespeicherte Summe.');
  if(b.packagesFromCatalog)hints.push('Verpackungsgrößen nach heutigem Katalog (damals nicht gespeichert).');
  if(b.areasFromCatalog)hints.push('Nicht gezählte Lagerorte nach heutiger Zuordnung (damals nicht gespeichert).');
  return '<div class="history-breakdown">'+(rows||'<p class="hb-hint">Keine Lagerortangaben gespeichert.</p>')+hints.map(t=>'<p class="hb-hint">'+escapeHtml(t)+'</p>').join('')+'</div>';
}

function openHistoryDetail(id,keepOpen){
  const h=container.history.find(x=>x.id===id);
  if(!h)return false;
  if(!keepOpen||historyId!==id)historyOpen=new Set();
  historyId=id;
  const byCat={};
  h.items.forEach(it=>{(byCat[it.category]||(byCat[it.category]=[])).push(it)});
  let html=`<div class="history-actions"><button type="button" id="historyBackButton" class="secondary-button">‹ Zur Liste</button><button type="button" id="historyDeleteButton" class="danger-link">Eintrag löschen</button></div>`;
  html+=`<div class="detail-meta">${metaRow('Datum',fmtDate(h.archivedAt))}${metaRow('Beginn',fmtDateTime(h.startedAt))}${metaRow('Archiviert',fmtDateTime(h.archivedAt))}${metaRow('Inventurart',modeForType(h.inventoryType)?modeLabel(modeForType(h.inventoryType)):String(h.inventoryType))}${metaRow('Status',h.complete?'Vollständig':'Teilweise')}${metaRow('Artikel gezählt',String(h.itemCount))}${h.appVersion?metaRow('App-Version',h.appVersion):''}${h.inventoryType==='weeklyDaily'&&h.scope?metaRow('Artikelauswahl',h.scope.legacy?'Umfang vor 0.2.7':h.scope.hd?'Lieferservice (HD) an':'Lieferservice (HD) aus'):''}</div>`;
  html+=`<h2 class="result-category">Bereiche</h2><div class="detail-meta">${h.areas.map(a=>metaRow(a.name,`${a.completed?'✓':'–'} ${a.counted}/${a.total} gezählt`)).join('')}</div>`;
  if(h.recoveryNote)html+='<p>'+escapeHtml(h.recoveryNote)+'</p>';
  const daily=h.inventoryType==='daily';
  // Tagesarchiv: aktuelle Artikelbezeichnung aus dem Tageskatalog anzeigen (z. B. 11947), gespeicherte Daten bleiben unverändert.
  const itemName=it=>{const p=daily&&Daily.PRODUCTS.find(x=>x.id===it.id);return p?p.name:it.name};
  // Weekly + Daily (0.2.7): Teilzählungen je Lagerort nachvollziehbar anzeigen.
  const partsTrace=it=>(it.areas||[]).filter(a=>a.counted&&Array.isArray(a.parts)&&a.parts.length>1).map(a=>'<br><small class="parts-trace">'+escapeHtml(a.areaName+': '+a.parts.map(p=>Core.formatGermanNumber(p.total)).join(' + ')+' = '+fmt(a.total,a.unit||it.baseUnit))+'</small>').join('');
  // 0.2.9: Zeile antippen klappt die Aufschlüsselung je Lagerort auf/zu.
  const itemRow=it=>{const open=historyOpen.has(it.id);
    return `<div class="result-row history-item${open?' open':''}"><button type="button" class="history-toggle" data-histitem="${escapeAttr(it.id)}" aria-expanded="${open}"><span><strong>${escapeHtml(itemName(it))}</strong><br><small>${Catalog.number(it)?'Nr. '+escapeHtml(Catalog.number(it)):''}</small>${partsTrace(it)}</span><strong>${escapeHtml(fmtItemTotal(it))}</strong></button>${open?historyBreakdownHtml(h,it):''}</div>`;};
  if(daily){
    // Tagesarchiv (0.2.3): eine gemeinsame Liste ohne Kategorien, aufsteigend nach Artikelnummer.
    html+=`<h2 class="result-category">Artikel</h2><div class="result-list">`+h.items.slice().sort(Catalog.compare).map(itemRow).join('')+'</div>';
  }else Object.keys(byCat).sort(categorySort).forEach(cat=>{
    html+=`<h2 class="result-category">${escapeHtml(cat)}</h2>`;
    html+=byCat[cat].map(itemRow).join('');
  });
  $('#historyDetail').innerHTML=html;
  $('#historyBackButton').onclick=()=>setView('history');
  $('#historyDeleteButton').onclick=()=>requestDeleteHistory(id);
  $('#historyDetail').querySelectorAll('.history-toggle').forEach(b=>b.onclick=()=>{
    const k=b.dataset.histitem;
    if(historyOpen.has(k))historyOpen.delete(k);else historyOpen.add(k);
    openHistoryDetail(id,true);
  });
  setViewRaw('historyDetail');
  $('#backButton').classList.remove('hidden');
  $('#pageTitle').textContent='Archiv-Detail';
  $('#pageSubtitle').textContent=fmtDate(h.archivedAt);
  scheduleUiSave();
  return true;
}

function requestDeleteHistory(id){
  askPrompt({
    title:'Eintrag löschen?',
    message:'Dieser Archiv-Eintrag wird dauerhaft entfernt. Andere Einträge und die laufende Inventur bleiben erhalten.',
    confirmLabel:'Löschen',danger:true
  }).then(ok=>{
    if(!ok)return;
    if(mutate(()=>{container.history=container.history.filter(x=>x.id!==id)})){
      historyId=null;setView('history');
    }
  });
}

// ---------------------------------------------------------------------------
// Bestaetigungs-Dialog
// ---------------------------------------------------------------------------
let promptDismiss=null;   // aktiver Abbruch-Handler des offenen promptDialog (oder null)

function askPrompt(opts){
  return new Promise(resolve=>{
    const dlg=$('#promptDialog'), confirm=$('#promptConfirm'), cancel=$('#promptCancel');
    $('#promptTitle').textContent=opts.title||'';
    $('#promptMessage').textContent=opts.message||'';
    confirm.textContent=opts.confirmLabel||'OK';
    cancel.textContent=opts.cancelLabel||'Abbrechen';   // 0.2.9: eigene Beschriftung möglich
    confirm.classList.toggle('danger-confirm',!!opts.danger);
    let settled=false;
    function done(val){
      if(settled)return;settled=true;
      promptDismiss=null;
      confirm.onclick=null;cancel.onclick=null;
      dlg.removeEventListener('cancel',onCancel);
      dlg.removeEventListener('close',onCancel);
      if(dlg.open){try{dlg.close()}catch(e){dlg.removeAttribute('open')}}
      resolve(val);
    }
    function onCancel(){done(false)}
    // Android-Zuruecktaste: dieser Handler beendet das Promise garantiert als
    // false und raeumt auf - auch wenn ein Roh-.close() kein Event ausloest.
    promptDismiss=onCancel;
    confirm.onclick=()=>done(true);
    cancel.onclick=()=>done(false);
    dlg.addEventListener('cancel',onCancel);
    dlg.addEventListener('close',onCancel); // z. B. Schliessen ueber die Android-Zuruecktaste
    if(!dlg.open)dlg.showModal();
  });
}

// ---------------------------------------------------------------------------
// Android-Bruecke: Zuruecknavigation und System-Insets
// ---------------------------------------------------------------------------
window.__invHandleBack=function(){
  if(modeMenuOpen()){closeModeMenu(true);return true}
  const open=document.querySelector('dialog[open]');
  if(open){
    if(open.id==='countDialog')closeCountDialog();
    else if(open.id==='missingDialog')closeMissingDialog();
    else if(open.id==='promptDialog'&&promptDismiss)promptDismiss(); // Promise als false abschliessen + aufraeumen
    else{try{open.close()}catch(e){open.removeAttribute('open')}}
    return true;
  }
  if(view==='historyDetail'){setView('history');return true}
  if(view==='area'){setView(returnToGlobal?'globalSearch':'home');return true}
  if(view==='globalSearch'){setView('home');return true}
  if(view==='results'||view==='history'||view==='options'){setView('home');return true}
  return false; // home -> App darf beendet werden
};
window.__invSetInsets=function(t,r,b,l){
  const s=document.documentElement.style;
  s.setProperty('--inset-top',(Number(t)||0)+'px');
  s.setProperty('--inset-right',(Number(r)||0)+'px');
  s.setProperty('--inset-bottom',(Number(b)||0)+'px');
  s.setProperty('--inset-left',(Number(l)||0)+'px');
};

// ---------------------------------------------------------------------------
// Farbmodus (Optionen)
// ---------------------------------------------------------------------------
function resolvedTheme(){
  const T=window.InvTheme;
  return T?T.resolveTheme(themePref,systemDark):(themePref==='dark'?'dark':'light');
}
function applyTheme(){
  const r=resolvedTheme(), el=document.documentElement;
  el.setAttribute('data-theme',r);
  el.setAttribute('data-theme-pref',themePref);
  const mc=document.querySelector('meta[name=theme-color]');
  if(mc)mc.setAttribute('content',r==='dark'?'#0b1a33':'#082a63');
  syncThemeButtons();
}
function syncThemeButtons(){
  $$('#themeChoice .theme-option').forEach(b=>{
    const on=b.dataset.themePref===themePref;
    b.classList.toggle('active',on);
    b.setAttribute('aria-checked',on?'true':'false');
  });
}
function setThemePref(pref,save){
  const T=window.InvTheme;
  themePref=(T&&T.VALID.indexOf(pref)!==-1)?pref:'system';
  if(save&&T)T.writePref(localStorage,themePref);
  applyTheme();
}
// Von der Android-App gemeldeter System-Dunkelmodus (fuer die Einstellung "System").
window.__invSetSystemDark=function(v){
  systemDark=!!v;
  if(themePref==='system')applyTheme();
};

// ---------------------------------------------------------------------------
// Weekly + Daily (0.2.7): Restaurant-Einstellungen (HD) und Artikel verwalten.
// Nur eine Einstellung für künftige Inventuren auf diesem Gerät; nichts wird
// aus dem Katalog gelöscht, keine gezählten Daten werden verändert.
// ---------------------------------------------------------------------------
let adminFilter='active';
function loadWdSettings(){
  const r=WeeklyDaily.readSettings(localStorage);
  wdSettingsState={status:r.status,settings:r.settings};
  // Beschädigte Auswahl sichern; sie wird erst bei der nächsten Änderung ersetzt.
  if(r.status==='corrupt'&&r.raw!=null){try{localStorage.setItem(WeeklyDaily.SETTINGS_KEY+'-corrupt-'+Date.now(),r.raw)}catch(e){}}
}
function wdContainer(){return mode==='weeklyDaily'?container:(parked.weeklyDaily&&parked.weeklyDaily.container)}
function updateWdSettings(fn){
  if(wdSettingsState.status==='unreadable')wdSettingsError='Der lokale Speicher ist nicht lesbar. Die Einstellung wurde NICHT gespeichert.';
  else{
    const next=Core.clone(wdSettingsState.settings);fn(next);
    const w=WeeklyDaily.writeSettings(localStorage,next);
    if(w.ok){wdSettingsState={status:'ok',settings:w.settings};wdSettingsError=''}
    else wdSettingsError=w.message+' Die bisherige Auswahl gilt weiter.';
  }
  renderRestaurantOptions();renderArticleAdmin();
  if(mode==='weeklyDaily')renderHome();   // ohne laufende Inventur zeigt die Startseite die neue Auswahl
  return !wdSettingsError;
}
function renderRestaurantOptions(){
  const t=$('#hdToggle');
  if(!t)return;
  const on=wdSettingsState.settings.hd;
  t.setAttribute('aria-checked',on?'true':'false');
  t.classList.toggle('on',on);
  if($('#hdToggleState'))$('#hdToggleState').textContent=on?'An':'Aus';
  const c=wdContainer(),cur=c&&c.current;
  let msg;
  if(cur){
    const sc=wdScopeOf(cur);
    msg='Eine Weekly-+-Daily-Inventur läuft. Sie behält die beim Start festgelegte Artikelauswahl'+
      (sc.hd===true?' (Lieferservice an)':sc.hd===false?' (Lieferservice aus)':' (Umfang wie vor dem Update)')+
      '. Änderungen gelten ab der nächsten neuen Inventur.';
  }else msg='Die nächste Weekly-+-Daily-Inventur startet mit dieser Auswahl.';
  if(wdSettingsState.status==='corrupt')msg='Die gespeicherte Artikelauswahl war beschädigt und wurde gesichert. Es gelten die Standardwerte (Lieferservice aus, alle Artikel aktiv). '+msg;
  else if(wdSettingsState.status==='unreadable')msg='Der lokale Speicher ist nicht lesbar. Es gelten die Standardwerte. '+msg;
  const st=$('#restaurantStatus');
  if(st){st.textContent=(wdSettingsError?wdSettingsError+' ':'')+msg;st.classList.toggle('warn',!!wdSettingsError||wdSettingsState.status!=='ok'&&wdSettingsState.status!=='fresh')}
}
// Deaktiviert = für das ganze Restaurant aus oder an keinem Lagerort mehr aktiv.
function adminDisabled(p,s,base){const off=s.offAreas[p.id]||[];return !!s.off[p.id]||base.every(a=>off.indexOf(a)!==-1)}
function openArticleAdmin(){
  adminFilter='active';
  $('#articleAdminSearch').value='';
  if(!$('#articleAdminDialog').open)$('#articleAdminDialog').showModal();
  renderArticleAdmin();
}
function renderArticleAdmin(){
  const dlg=$('#articleAdminDialog');
  if(!dlg||!dlg.open)return;
  const f=wdFull(),s=wdSettingsState.settings,q=$('#articleAdminSearch').value.trim();
  const areaName=id=>(f.areas.find(a=>a.id===id)||{name:id}).name;
  const rows=f.products.filter(p=>!q||Catalog.matches(p,q)).map(p=>({p,base:WeeklyDaily.baseAreas(p,f.areas)}))
    .filter(r=>r.base.length&&(adminFilter==='disabled')===adminDisabled(r.p,s,r.base))
    .sort((a,b)=>Catalog.compare(a.p,b.p));
  $('#articleAdminFilters').innerHTML=[['active','Aktive Artikel'],['disabled','Deaktivierte Artikel']].map(([k,l])=>
    '<button type="button" class="admin-filter'+(adminFilter===k?' active':'')+'" data-adminfilter="'+k+'" aria-pressed="'+(adminFilter===k)+'">'+l+'</button>').join('');
  $('#articleAdminCount').textContent=rows.length+' Artikel';
  $('#articleAdminList').innerHTML=rows.length?rows.map(({p,base})=>{
    const id=escapeAttr(p.id),num=Catalog.number(p),off=s.offAreas[p.id]||[];
    const head='<div class="admin-head"><strong>'+escapeHtml(p.name)+'</strong><small>'+(num?'Nr. '+escapeHtml(num)+' · ':'')+escapeHtml(p.category)+
      (p.hd?' · HD-Artikel'+(s.hd?'':' (Lieferservice aus: wird derzeit nicht angeboten)'):'')+'</small></div>';
    if(adminFilter==='disabled')
      return '<div class="admin-row">'+head+'<div class="admin-actions"><button type="button" class="secondary-button admin-on" data-adminon="'+id+'">Wieder aktivieren</button></div></div>';
    const locs=base.length>1
      ?'<div class="admin-locs" role="group" aria-label="Lagerorte">'+base.map(a=>{const on=off.indexOf(a)===-1;
        return '<button type="button" class="admin-loc'+(on?' on':'')+'" data-adminloc="'+escapeAttr(a)+'" data-adminproduct="'+id+'" aria-pressed="'+on+'">'+(on?'✓ ':'')+escapeHtml(areaName(a))+'</button>'}).join('')+'</div>'
      :'<p class="admin-single">Lagerort: '+escapeHtml(areaName(base[0]))+'</p>';
    return '<div class="admin-row">'+head+locs+'<div class="admin-actions"><button type="button" class="danger-link admin-off" data-adminoff="'+id+'">Wird bei uns nicht mehr gezählt</button></div></div>';
  }).join(''):'<p class="empty-state">'+(adminFilter==='disabled'?'Keine deaktivierten Artikel.':'Keine passenden Artikel gefunden.')+'</p>';
  $$('#articleAdminFilters button').forEach(b=>b.onclick=()=>{adminFilter=b.dataset.adminfilter;renderArticleAdmin()});
  $$('#articleAdminList button').forEach(b=>b.onclick=()=>{
    const d=b.dataset;
    if(d.adminoff)updateWdSettings(x=>{x.off[d.adminoff]=true});
    else if(d.adminon)updateWdSettings(x=>{delete x.off[d.adminon];delete x.offAreas[d.adminon]});
    else if(d.adminloc&&d.adminproduct)updateWdSettings(x=>{
      const cur=x.offAreas[d.adminproduct]||[];
      x.offAreas[d.adminproduct]=cur.indexOf(d.adminloc)===-1?cur.concat([d.adminloc]):cur.filter(a=>a!==d.adminloc);
    });
  });
}
function wireRestaurantOptions(){
  if(!$('#hdToggle'))return;
  $('#hdToggle').onclick=()=>updateWdSettings(x=>{x.hd=!x.hd});
  $('#articleAdminButton').onclick=openArticleAdmin;
  $('#articleAdminClose').onclick=()=>{if($('#articleAdminDialog').open)$('#articleAdminDialog').close()};
  $('#articleAdminSearch').oninput=renderArticleAdmin;
}

// ---------------------------------------------------------------------------
// App-Update (Optionen): nur die Google-Play-Seite oeffnen, keine Daten aendern
// ---------------------------------------------------------------------------
const STORE_OPEN_ERROR='Google Play oder ein Browser konnte nicht geöffnet werden. Bitte später erneut versuchen oder die App im Play Store selbst suchen.';
function openStoreUpdate(e){
  const status=$('#updateStatus');
  if(status)status.textContent='';
  const b=window.InvFile;
  // Ohne Android-Anbindung (Browser/PWA): normale Navigation über den Link.
  if(!b||typeof b.openStoreUpdate!=='function')return true;
  if(e&&e.preventDefault)e.preventDefault();
  try{b.openStoreUpdate()}catch(err){window.__invStoreOpenFailed()}
  return false;
}
window.__invStoreOpenFailed=function(){
  const status=$('#updateStatus');
  if(status)status.textContent=STORE_OPEN_ERROR;
};

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
function wireEvents(){
  $('#todayLabel').textContent=fmtDate(Date.now());
  $('#startButton').onclick=()=>{const a=firstOpenArea();if(a)openArea(a.id)};
  $('#newInventoryButton').onclick=requestNewInventory;
  $('#backButton').onclick=()=>window.__invHandleBack();
  $('#globalSearchLaunch').onclick=()=>{setView('globalSearch');$('#globalSearchInput').focus()};
  $('#globalSearchInput').oninput=()=>{renderGlobalSearch();scheduleUiSave()};
  $('#globalSearchClear').onclick=()=>{$('#globalSearchInput').value='';renderGlobalSearch();scheduleUiSave();$('#globalSearchInput').focus()};
  $('#searchInput').oninput=()=>{renderArea();scheduleUiSave()};
  $('#countForm').onsubmit=saveCount;
  $('#finishAreaButton').onclick=requestFinish;
  $('#archiveButton').onclick=requestArchive;
  $('#discardButton').onclick=requestDiscard;
  $('#closeCountButton').onclick=$('#cancelCountButton').onclick=closeCountDialog;
  $('#countDialog').addEventListener('cancel',e=>{e.preventDefault();closeCountDialog()});
  $$('.filter').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;$$('.filter').forEach(x=>x.classList.toggle('active',x===b));renderArea();scheduleUiSave()});
  $$('.nav-button').forEach(b=>b.onclick=()=>setView(b.dataset.view));
  $$('#themeChoice .theme-option').forEach(b=>b.onclick=()=>setThemePref(b.dataset.themePref,true));
  $('#updateButton').onclick=openStoreUpdate;
  wireRestaurantOptions();
  $('#modeToggle').onclick=()=>{if(modeMenuOpen())closeModeMenu(true);else openModeMenu()};
  $$('.mode-option').forEach(o=>o.onclick=()=>{if(!switchMode(o.dataset.mode))renderModeSwitch()});
  document.addEventListener('click',e=>{
    if(!modeMenuOpen())return;
    const sw=$('#modeSwitch');
    if(sw&&e&&e.target&&!sw.contains(e.target))closeModeMenu();
  });
  document.addEventListener('keydown',e=>{if(e&&e.key==='Escape'&&modeMenuOpen())closeModeMenu(true)});

  $('#reportMissingButton').onclick=()=>openReportMissing(null);
  $('#missingOverviewButton').onclick=openMissingOverview;
  $('#missingForm').onsubmit=e=>{e.preventDefault();saveMissing(true)};
  $('#missingSaveMore').onclick=()=>saveMissing(false);
  $('#missingDelete').onclick=deleteMissing;
  $('#missingClose').onclick=$('#missingCancel').onclick=closeMissingDialog;
  $('#missingDialog').addEventListener('cancel',e=>{e.preventDefault();closeMissingDialog()});
  $('#missingOverviewClose').onclick=()=>{if($('#missingOverviewDialog').open)$('#missingOverviewDialog').close()};
  $('#missingShare').onclick=shareMissing;

  document.addEventListener('visibilitychange',()=>{if(document.hidden)saveUi()});
  window.addEventListener('pagehide',saveUi);

  if(location.protocol!=='file:'&&'serviceWorker'in navigator){
    try{navigator.serviceWorker.register('sw.js').catch(()=>{})}catch(e){}
  }
}

// Eigenständiger Speicher einer weiteren Inventurart (Tagesinventur bzw. Weekly + Daily).
function loadDailyState(){return loadSideState(Core.DAILY_KEY,'invtest-daily-corrupt-','Unerwarteter Übergabestand im Speicher der täglichen Inventur. Es wird nichts überschrieben.')}
// 0.2.7: Artikelauswahl und Zählungen des laufenden Stands wie beim Import gegen
// den Katalog prüfen; unpassende Daten gelten als beschädigt (gesichert, nicht überschrieben).
function loadWeeklyDailyState(){return loadSideState(Core.WEEKLY_DAILY_KEY,'invtest-weekly-daily-corrupt-','Unerwarteter Übergabestand im Speicher von Weekly + Daily. Es wird nichts überschrieben.',
  c=>c&&c.current?wdCheckCurrent(c.current):null)}
function loadSideState(key,corruptPrefix,legacyMessage,check){
  let res=Core.readState(localStorage,undefined,{key});
  if(check&&res.status==='ok'&&check(res.container)){
    let raw=null;try{raw=localStorage.getItem(key)}catch(e){}
    res={status:'corrupt',raw,container:null};
  }
  const st={container:Core.freshContainer(),storageStatus:'ok',storageError:null,recoveryConfirmed:false};
  if(res.status==='ok'||res.status==='fresh'){
    st.container=res.container;
    if(res.needsWrite){
      const w=Core.writeState(localStorage,st.container,key);
      if(!w.ok){st.storageStatus=w.uncertain?'uncertain':'unsaved';st.storageError=w}
    }
    return st;
  }
  // Beschädigt/unlesbar/gesperrt: Rohdaten sichern, nichts überschreiben.
  let raw=res.raw;
  if(raw==null&&res.status==='transfer-legacy'){try{raw=localStorage.getItem(key)}catch(e){}}
  if(raw!=null&&(res.status==='corrupt'||res.status==='transfer-legacy')){try{localStorage.setItem(corruptPrefix+Date.now(),raw)}catch(e){}}
  if(res.status==='locked'){st.storageStatus='locked';st.storageError={message:res.message}}
  else if(res.status==='unreadable'){st.storageStatus='unreadable';st.storageError={message:res.error}}
  else if(res.status==='transfer-legacy'){st.storageStatus='locked';st.storageError={message:legacyMessage}}
  else st.storageStatus='corrupt';
  return st;
}

function init(){
  if(window.__INV_UNSUPPORTED)return; // compat.js zeigt bereits den Hinweis

  const res=Core.readState(localStorage);
  if(res.status==='corrupt'){
    try{localStorage.setItem('invtest-store-corrupt-'+Date.now(),res.raw)}catch(e){}
    container=Core.freshContainer();storageStatus='corrupt';
  }else if(res.status==='locked'){
    // Daten einer neueren App-Version: nicht anfassen, jede Mutation gesperrt.
    container=Core.freshContainer();storageStatus='locked';storageError={message:res.message};
  }else if(res.status==='unreadable'){
    container=Core.freshContainer();storageStatus='unreadable';storageError={message:res.error};
  }else if(res.status==='transfer-legacy'){
    // Nur lesbarer Alt-Stand aus der frueheren Google-Uebergabe. Die gespeicherten
    // Bytes bleiben unangetastet, bis der Nutzer bewusst sichert und neu beginnt
    // ("Stand sichern & leer neu beginnen" in der Schichtuebergabe).
    container=res.container;
    window.__invTransferLegacyLocked=true;
    window.__invLegacyTransferRaw=res.legacyTransferRaw||'';
  }else{
    container=res.container;
    if(res.needsWrite){
      // Alt-Key bleibt als Sicherung erhalten; Umstellung erst nach Erfolg.
      const w=Core.writeState(localStorage,container);
      if(!w.ok){storageStatus=w.uncertain?'uncertain':'unsaved';storageError=w}
    }
  }

  // Tägliche Inventur: eigener Speicher, eigener Status. Ein Fehler dort sperrt
  // nur die Tagesinventur, nie die Wocheninventur (und umgekehrt).
  parked.daily=loadDailyState();
  // Weekly + Daily: ebenso eigener Speicher und Status.
  parked.weeklyDaily=loadWeeklyDailyState();
  loadWdSettings();
  const savedMode=Core.readUi(localStorage).mode;
  if(savedMode==='daily'||savedMode==='weeklyDaily')activateMode(savedMode);

  // Farbmodus vor dem ersten Rendern setzen (theme.js hat bereits vorbelegt).
  if(window.InvTheme){
    themePref=window.InvTheme.readPref(localStorage);
    try{systemDark=!!(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches)}catch(e){}
    applyTheme();
  }

  wireEvents();
  restoreUi();
  renderAll();
  updateStorageBanner();
  window.__INV_BOOTED = true; // Signal fuer die Boot-Absicherung in compat.js
}

init();

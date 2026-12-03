/*
 * weekly-daily.js - Inventurart "Weekly + Daily" (Auftrag 05.10.2026).
 *
 * Gesamtkatalog = alle aktuellen Artikel der Wocheninventur (als Kopie, mit
 * ihren bisherigen Lagerorten und Eingaberegeln) + genau die 48 bestaetigten
 * Zusatzartikel unten. Der Tageskatalog (daily.js) wird NICHT uebernommen.
 * Eigener Speicherschluessel, eigene Entwuerfe, eigenes Archiv, eigene
 * Dateiuebergabe (seit 0.2.5).
 *
 * 0.2.7 (Auftrag 03.11.2026): weitere Zusatzartikel inkl. HD-Artikel (hd:true)
 * und RECUP (Lagerort/Kategorie "Recup"), 70 Kaesescheiben auch im Kuehlhaus,
 * geraetelokale Artikelauswahl (HD-Schalter, Artikel verwalten), die beim
 * Start jeder Inventur als current.scope festgeschrieben wird, sowie
 * Mehrfachzaehlung mit Teilzaehlungen (parts).
 *
 * 0.2.8 (Auftrag 03.12.2026): 16 weitere Artikel (ADDED_0_2_8, u. a. Papier,
 * Bag Sealer HD, Sprühsahne in Litern), 12216 Milchreis Bites und 12220
 * Zimtschnecke (vorher Cinnamon Rolls) in Stueck statt kg (unitChange).
 *
 * Zusatzartikel: Kategorie immer Food, Lagerorte ausdruecklich ueber "areas".
 * Verpackungen mit "areas" gelten nur an diesen Lagerorten. Kuechenregel: in
 * der Kueche keine Kartons (alle carton*-Schluessel) ausser bei Brot/Broetchen;
 * Broetchen 10/20/39: TK-Karton im Tiefkuehlhaus und (seit 0.2.9) in der Kueche,
 * Korb nur in der Kueche.
 * Alternative Kartongroessen sind getrennte Verpackungen mit eigenem Schluessel.
 */
(function(root){
  'use strict';
  const Core=typeof module==='object'?require('./core.js'):root.InvCore;
  const Catalog=typeof module==='object'?require('./catalog.js'):root.InvCatalog;

  const MODE='weeklyDaily';
  const LABEL='Weekly + Daily';

  const F='frozen',K='kitchen',C='cold',D='dry',CO='counter';
  const pk=(key,label,factor)=>({key,label,factor});
  const cb=(carton,bag)=>{
    const p=[pk('carton','Karton',carton)];
    if(bag!=null)p.push(pk('bag','Beutel',bag));
    return p;
  };
  // In der Kueche keine Kartons: Kartons gelten dort nur an den uebrigen Lagerorten.
  const noKitchenCarton=(packages,areas)=>areas.indexOf(K)===-1?packages:
    packages.map(p=>/^carton/.test(p.key)?{...p,areas:areas.filter(a=>a!==K)}:p);
  // Zusatzartikel (nicht Brot): Kuechenregel anwenden.
  const item=(id,name,baseUnit,packages,areas)=>({id,name,category:'Food',baseUnit,packages:noKitchenCarton(packages,areas),areas:areas.slice()});
  // Broetchen mit ortsgebundenem TK-Karton / Kuechenkorb (wie in der taeglichen Inventur).
  // 0.2.9: TK-Karton auch in der Kueche.
  const bun=(id,name,tk,basket)=>({id,name,category:'Food',baseUnit:'Stk.',packages:[
    {key:'tkCarton',label:'TK-Karton',factor:tk,areas:[F,K]},
    {key:'basket',label:'Korb',factor:basket,areas:[K]}
  ],areas:[F,K]});
  // Brot/Broetchen ohne eigene Korbgroesse: Kuechenregel gilt nicht (Ausnahme Brot).
  const bread=(id,name,packages,areas)=>({id,name,category:'Food',baseUnit:'Stk.',packages,areas:areas.slice()});
  // HD-Artikel (0.2.7): ueber die Restaurant-Einstellung "Lieferservice (HD) vorhanden" steuerbar.
  const hd=p=>({...p,hd:true});
  // RECUP (0.2.7): nur einzelne Stueck, keine Verpackungen, eigene Ergebniskategorie.
  const R='recup';
  const recup=(id,name)=>({id,name,category:'Recup',baseUnit:'Stk.',packages:[],areas:[R]});
  // 0.2.8: Zusatzartikel mit anderer Kategorie (z. B. Papier); Kuechenregel wie item().
  const cat=(category,p)=>({...p,category});
  // 0.2.8: Einheitenwechsel kg -> Stk. packageVersion 2 kennzeichnet Zaehlungen
  // in Stueck; Eintraege mit aelterer Version sind kg-Zaehlungen (unitChange.unit)
  // und behalten ihre Bedeutung. packages = damalige Verpackungen (nur zum Lesen
  // alter Entwuerfe), keys = deren Schluessel (Pruefung uebergebener Alt-Eintraege).
  // restLabel = Beschriftung der Stueckeingabe.
  const toStk=(p,restLabel,oldPackages)=>({...p,restLabel,packageVersion:2,
    unitChange:{version:2,unit:'kg',keys:oldPackages.map(x=>x.key),packages:oldPackages}});

  const EXTRA_PRODUCTS=[
    bun('10','Whopper Bun 5er',30,20),
    bun('20','Burger Bun 4er',48,60),
    bun('39','7" Long Bun',32,48),
    item('43','Long Chicken Patty','Stk.',cb(112,14),[F,K]),
    item('50','Whopper Patty','Stk.',[pk('carton132','Karton 132',132),pk('carton120','Karton 120',120),pk('carton144','Karton 144',144)],[F,K]),
    item('53','Crispy Chicken Patty','Stk.',cb(136,17),[F,K]),
    item('55','Hamburger Patty','Stk.',[pk('carton312','Karton 312',312),pk('carton284','Karton 284',284),pk('carton331','Karton 331',331)],[F,K]),
    item('56','King Wings','Stk.',cb(325,65),[F,K]),
    item('57','Chicken Nuggets','Stk.',cb(568,71),[F,K]),
    item('60','Bacon','Stk.',[pk('carton1020','Karton 1020',1020),pk('carton930','Karton 930',930),pk('bag170','Beutel 170',170),pk('bag155','Beutel 155',155)],[C,F,K]),
    // Seit 0.2.7 auch im Kuehlhaus: dort Karton 1056, "Beutel" (176) und
    // "Stück" (44, Denis' Bezeichnung). Schluessel und Kuechenlabels bleiben.
    item('70','Käsescheiben','Stk.',[pk('carton','Karton',1056),{...pk('pack176','Packung 176',176),areaLabels:{[C]:'Beutel'}},{...pk('pack44','Packung 44',44),areaLabels:{[C]:'Stück'}}],[C,K]),
    item('100','King Pommes','kg',cb(12.5,2.5),[F,K]),
    item('103','Curly Fries','kg',cb(10,2.5),[F,K]),
    item('107','Zwiebelringe','Stk.',cb(630,63),[F,K]),
    item('122','Hot Brownie','Stk.',cb(18),[F]),
    item('129','Hot Blondie','Stk.',cb(18),[F]),
    item('133','Filled Donut Choco','Stk.',cb(36),[F,CO]),
    item('282','Coffe Forte Intenso (Forza)','kg',cb(6,1),[D,CO]),
    item('284','Coffe Forte Laus (Amabile)','kg',cb(6,1),[D,CO]),
    item('295','H-Milch','Liter',[pk('carton','Karton',12),pk('single','Einzelpackung',1)],[C,CO]),
    item('321','Kakaopulver','kg',cb(10,1),[D,CO]),
    item('606','Chili Cheese Nuggets','Stk.',cb(450,50),[F,K]),
    item('636','Crispy Onions','kg',cb(6,1),[D,K]),
    // Einzige Verpackung (kein Karton im Namen, aber Liefereinheit): ohne kleinere
    // Verpackungsgroesse bleibt in der Kueche nur die Restmenge.
    item('910','Tomaten','kg',[{key:'pack',label:'Verpackung',factor:5,areas:[C]}],[C,K]),
    item('912','Zwiebeln','kg',[pk('carton20','Karton 20',20),pk('carton10','Karton 10',10)],[C,K]),
    item('916','Eisbergsalat','kg',[pk('carton','Karton',8),pk('pack','Packung',1)],[C,K]),
    item('1166','Vio Medium PET','Stk.',cb(18),[C,CO]),
    item('1175','Vio Still PET','Stk.',cb(18),[C,CO]),
    item('1178','Monster Green Drink','Stk.',[pk('carton','Karton',12),pk('can','Dose',1)],[C,CO]),
    item('11816','Tender Chicken','Stk.',cb(216,27),[F,K]),
    item('11866','Gitterpommes','kg',cb(10,2.5),[F,K]),
    item('11869','Tortilla Wrap','Stk.',cb(144,18),[C,F,K]),
    bread('11900','Potato Bun',[pk('carton','Karton',48)],[F,K]),
    item('11947','Plant-based Whopper','Stk.',cb(100),[F,K]),
    item('11956','Smarties Mix','kg',cb(8,0.5),[D,CO]),
    item('11973','Plant Based Nuggets','Stk.',cb(426,71),[F,K]),
    item('12009','Apfel Bananen Quetschie','Stk.',cb(24),[C,CO]),
    item('12010','Plant-based HB Patty','Stk.',cb(200),[F,K]),
    item('12029','Plant-based Long Patty','Stk.',cb(68,17),[F,K]),
    // 0.2.9: auch in der Kueche (Brot-Ausnahme: Karton dort zaehlbar).
    bread('12055','Brioche bun 4,5 (Vegan)',[pk('carton','Karton',30)],[F,K]),
    item('12064','OAT-Milch','Liter',[pk('carton','Karton',6),pk('single','Einzelpackung',1)],[C,CO]),
    item('12105','Hohes C Apfel','Stk.',cb(24),[C,CO]),
    item('12110','Mini Churros','Stk.',cb(500,100),[F,K]),
    item('12114','Monster Mango Loco','Stk.',[pk('carton','Karton',12),pk('can','Dose',1)],[C,CO]),
    item('12115','Monster Ultra White','Stk.',[pk('carton','Karton',12),pk('can','Dose',1)],[C,CO]),
    item('12130','Valensina rot','Stk.',cb(6),[C,CO]),
    item('12131','Valensina gelb','Stk.',cb(6),[C,CO]),
    bread('12182','Baby Brioche Bun',[pk('carton','Karton',56),pk('pack','Packung',8)],[F,K]),
    // --- 0.2.7 (Auftrag 03.11.2026): immer verfuegbare Lebensmittel/Getraenke ---
    item('240','Milk Shake Vanille','Liter',cb(10),[C,CO]),
    item('245','Vanillemix (Eis)','Liter',cb(10),[C,CO]),
    item('1121','Hohes C Orange','Stk.',cb(24),[C,CO]),
    item('12118','Monster Guave','Stk.',[pk('carton','Karton',12),pk('can','Dose',1)],[C,CO]),
    item('12180','Falafel Bites','Stk.',cb(249,83),[F,K]),
    item('12195','Kids Drink Multi','Stk.',cb(70),[C,CO]),
    item('12196','Kids Drink Bubblegum','Stk.',cb(70),[C,CO]),
    item('12197','Kids Drink Apfel Kirsch','Stk.',cb(70),[C,CO]),
    bread('12210','Croissant Bun Curry',[pk('carton','Karton',40),pk('pack','Packung',4)],[F,K]),
    item('12212','Plantbased Crispy','Stk.',cb(152,19),[F,K]),
    // 0.2.8 (Auftrag 03.12.2026): Zaehlung in Stueck statt kg, Identitaet (ID,
    // Nummer) bleibt. Alte kg-Zaehlungen werden NICHT umgerechnet (Denis:
    // "Neu zaehlen"), sondern bleiben als kg-Wert lesbar (siehe unitChange).
    toStk(item('12216','Milchreis Bites','Stk.',cb(620,62),[F,K]),'Lose Stücke',cb(10,1)),
    toStk(item('12220','Zimtschnecke','Stk.',[pk('carton','Karton',30)],[F,K]),'Einzelne Zimtschnecken',[pk('carton','Karton',3),pk('roll','Rolle',0.1)]),
    bread('12157','Orange Bun',[pk('carton','Karton',30),pk('pack','Packung',15)],[F,K]),
    item('12214','Cauli Wings','kg',cb(6,1),[F,K]),
    // --- 0.2.7: HD-Artikel (nur mit "Lieferservice (HD) vorhanden") ---
    hd(item('1128','Coca-Cola 0,5 PET','Stk.',cb(12),[D,CO])),
    hd(item('1129','Coke Zero PET','Stk.',cb(12),[D,CO])),
    hd(item('1167','Fanta PET','Stk.',cb(12),[D,CO])),
    hd(item('1168','Sprite PET','Stk.',cb(12),[D,CO])),
    hd(item('1179','Fuze Tea Zitrone PET','Stk.',cb(12),[D,CO])),
    hd(item('1180','Fuze Tea Pfirsich PET','Stk.',cb(12),[D,CO])),
    hd(item('11935','Heineken 0,33','Stk.',cb(24),[C,CO])),
    hd(item('11996','B&J Cookie Dough','Stk.',cb(8),[F])),
    hd(item('11997','B&J Chocolate Fudge','Stk.',cb(8),[F])),
    hd(item('11998','B&J Peanut Butter','Stk.',cb(8),[F])),
    hd(item('11999','B&J Strawberry Cheesecake','Stk.',cb(8),[F])),
    // Keine Artikelnummer vorhanden: stabile interne ID, immer ganz unten
    // (auch in der Katalogreihenfolge zuletzt, z. B. fuer die Archivansicht).
    {...item('roesti-ecken','Rösti Ecken','Stk.',cb(524),[F,K]),articleNumber:'',sortLast:true},
    // --- 0.2.7: RECUP (eigener Lagerort und eigene Kategorie, nur Stueckeingabe) ---
    recup('22011','RECUP Deckel'),
    recup('22012','RECUP 0,2 Cup'),
    recup('22013','RECUP 0,3 Cup'),
    recup('22014','RECUP 0,4 Cup'),
    recup('22015','RECUP 0,5 Cup')
  ];
  // Seit 0.2.7 neu: Artikel und zusaetzliche Lagerorte. Grundlage des
  // dokumentierten Legacy-Fallbacks (legacyScope): eine Inventur ohne
  // gespeicherte Auswahl behaelt genau den Umfang von 0.2.6.
  const ADDED_0_2_7_IDS=EXTRA_PRODUCTS.slice(EXTRA_PRODUCTS.findIndex(p=>p.id==='240')).map(p=>p.id);
  const ADDED_0_2_7_AREAS={'70':[C]};

  // --- 0.2.8 (Auftrag 03.12.2026): 16 weitere Artikel, nur Weekly + Daily ---
  // Gebinde = Inhalt einer vollen Verpackung; Kuechen- und Papierregel gelten
  // wie bei den uebrigen Artikeln (Kueche/Counter ohne Kartons bei Papier).
  // Laufende Inventuren behalten ihre gespeicherte Auswahl (current.scope).
  const P='paper';
  const ADDED_0_2_8=[
    cat('Papier',item('3453','Erfrischungstücher','Stk.',cb(2000),[P,CO])),
    item('12070','Plant Based Bacon','Stk.',cb(400,50),[F,C,K]),
    item('12116','Saure Pommes Weingummi','Stk.',cb(200),[CO]),
    cat('Papier',item('12166','Dip Deckel','Stk.',cb(598),[P,CO])),
    item('12174','Honig Senf Dressing','Stk.',cb(14),[C,CO]),
    item('12186','Egg Patty','Stk.',cb(120),[F,K]),
    cat('Papier',item('12187','Breakfast Tortilla Bag','Stk.',cb(500),[P,K])),
    item('12188','Essig Öl Dressing','Stk.',cb(14),[C,CO]),
    // Eigenstaendiger HD-Artikel (nicht 50080 Sticker Labels): nur Stueckeingabe,
    // die 1.000 Stueck sind reine Gebindeinformation.
    hd({...cat('Papier',item('12193','Bag Sealer HD','Stk.',[],[P,CO])),restLabel:'Anzahl',info:'Liefergebinde 1.000 Stück. Eingabe nur in Stück.'}),
    item('12204','Popping Candy Sauce','kg',[pk('carton','Karton',6),pk('bottle','Flasche',1)],[D,CO]),
    item('12217','Cinnamon Sauce','kg',[pk('carton','Karton',6),pk('bottle','Flasche',1)],[D,CO]),
    item('12218','Cinnamon Cookie Dough','kg',cb(5,0.5),[D,CO]),
    cat('Papier',item('12219','Dessert Box Sally Winter','Stk.',[pk('carton','Karton',500),pk('inner','Innenpackung',125)],[P,CO])),
    // Ohne Artikelnummer: stabile interne ID, sichtbare Nummer leer.
    {...item('bananen-sirup','Bananen Sirup','kg',cb(18,2),[D,CO]),articleNumber:''},
    // Sprühsahne: volle Dosen (700 ml) + geschaetzte Restmenge in ml, Ergebnis in
    // Litern: (Dosen x 700 + ml) / 1000. Keine weitere Restmengen-Eingabe.
    {...item('spruehsahne','Sprühsahne','Liter',[pk('can','Volle Dosen',0.7),{...pk('ml','Restmenge in ml (geschätzt)',0.001),unitHint:'ml',detailUnit:'ml'}],[C,CO]),
      articleNumber:'',noRest:true,info:'Liefergebinde 6 Dosen à 700 ml.'},
    {...cat('Papier',item('wrap-x-mas','Wrap X-Mas','Stk.',cb(1000),[P,K])),articleNumber:''}
  ];
  const ADDED_0_2_8_IDS=ADDED_0_2_8.map(p=>p.id);
  EXTRA_PRODUCTS.push(...ADDED_0_2_8);

  // --- 0.2.9 (Auftrag 03.12.2026) ---
  // Neu im Wochenkatalog (wirkt hier ueber die Kopie): 12199 Whopper Sauce.
  // Neue Lagerorte: 12055 Brioche Bun (Vegan) auch in der Kueche, 2202 Salz
  // Portionen und 2203 Pfeffer Portion auch am Counter.
  // Entfallener Lagerort: 2203 Pfeffer Portion nicht mehr in der Kueche. Bereits
  // gespeicherte Auswahlen (current.scope, Uebergabedateien) mit diesem Ort
  // bleiben gueltig, damit laufende Inventuren und ihre Zaehlungen erhalten bleiben.
  const ADDED_0_2_9_IDS=['12199'];
  const ADDED_0_2_9_AREAS={'12055':[K],'2202':[CO],'2203':[CO]};
  const RETIRED_0_2_9_AREAS={'2203':[K]};
  const EXTRA_IDS=EXTRA_PRODUCTS.map(p=>p.id);
  const HD_IDS=EXTRA_PRODUCTS.filter(p=>p.hd).map(p=>p.id);

  // Lagerorte = Wochenbereiche (Kopie) mit aktivem Tiefkuehlhaus und (seit
  // 0.2.7) dem Lagerort Recup. Die Bereiche der Wocheninventur bleiben unveraendert.
  function buildAreas(weeklyAreas){
    return Core.clone(weeklyAreas).map(a=>{delete a.disabled;return a}).concat([{id:R,name:'Recup',icon:'◎',categories:[]}]);
  }

  // Wochenartikel als tiefe Kopie (keine gemeinsamen Referenzen). Ein
  // Tabellenartikel mit gleicher sichtbarer Nummer oder ID ersetzt den
  // Wochenartikel nur in dieser Inventurart (derzeit keine Ueberschneidung).
  function buildProducts(weeklyProducts){
    const extraNums=new Set(EXTRA_PRODUCTS.map(Catalog.number));
    const weekly=Core.clone(weeklyProducts||[]).filter(p=>!extraNums.has(Catalog.number(p))&&EXTRA_IDS.indexOf(p.id)===-1);
    return weekly.concat(Core.clone(EXTRA_PRODUCTS));
  }
  let cacheSrc=null,cacheOut=null;
  function products(weeklyProducts){
    if(weeklyProducts!==cacheSrc){cacheSrc=weeklyProducts;cacheOut=buildProducts(weeklyProducts)}
    return cacheOut;
  }

  function isExtra(product){return !!product&&EXTRA_IDS.indexOf(product.id)!==-1}

  // Verpackungen, die an diesem Lagerort angeboten und verrechnet werden.
  // areaLabels: abweichende Bezeichnung nur an diesem Lagerort (Faktor und
  // Schluessel bleiben gleich, z. B. 70 Kaesescheiben im Kuehlhaus).
  function packagesAt(product,areaId){
    return (product.packages||[]).filter(p=>!Array.isArray(p.areas)||p.areas.indexOf(areaId)!==-1)
      .map(p=>p.areaLabels&&p.areaLabels[areaId]?{...p,label:p.areaLabels[areaId]}:p);
  }

  // ---------------------------------------------------------------------------
  // Artikelauswahl (0.2.7): Restaurant-Einstellung HD + Artikel verwalten.
  // Geraetelokal unter eigenem Schluessel; gilt nur fuer kuenftige Inventuren.
  // ---------------------------------------------------------------------------
  const SETTINGS_KEY='invtest-weekly-daily-settings-v1';
  const isObj=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
  function defaultSettings(){return {v:1,hd:false,off:{},offAreas:{}}}
  // Strenge Pruefung; unbekannte Strukturen ergeben null (nie still umdeuten).
  function normalizeSettings(raw){
    if(!isObj(raw)||raw.v!==1||typeof raw.hd!=='boolean'||!isObj(raw.off)||!isObj(raw.offAreas))return null;
    const out=defaultSettings();out.hd=raw.hd;
    for(const id of Object.keys(raw.off)){if(raw.off[id]!==true)return null;out.off[id]=true}
    for(const id of Object.keys(raw.offAreas)){
      const a=raw.offAreas[id];
      if(!Array.isArray(a)||a.some(x=>typeof x!=='string'))return null;
      if(a.length)out.offAreas[id]=a.slice();
    }
    return out;
  }
  // status: 'fresh' | 'ok' | 'corrupt' | 'unreadable'. Beschaedigte Daten
  // werden nicht ueberschrieben, solange der Nutzer nichts aendert.
  function readSettings(storage){
    let raw;
    try{raw=storage.getItem(SETTINGS_KEY)}catch(e){return {status:'unreadable',settings:defaultSettings()}}
    if(raw==null||raw==='')return {status:'fresh',settings:defaultSettings()};
    let parsed;try{parsed=JSON.parse(raw)}catch(e){return {status:'corrupt',settings:defaultSettings(),raw}}
    const s=normalizeSettings(parsed);
    return s?{status:'ok',settings:s}:{status:'corrupt',settings:defaultSettings(),raw};
  }
  function writeSettings(storage,settings){
    const s=normalizeSettings(settings);
    if(!s)return {ok:false,message:'Einstellung ungültig – nicht gespeichert.'};
    const json=JSON.stringify(s);
    try{storage.setItem(SETTINGS_KEY,json)}catch(e){return {ok:false,message:'Einstellung konnte nicht gespeichert werden.'}}
    let back;try{back=storage.getItem(SETTINGS_KEY)}catch(e){back=null}
    if(back!==json)return {ok:false,message:'Speichern der Einstellung nicht bestätigt.'};
    return {ok:true,settings:s};
  }

  // Im zentralen Katalog vorgesehene Lagerorte eines Artikels (Reihenfolge der Bereiche).
  function baseAreas(product,areas){
    return areas.filter(a=>Core.areaProducts({...a,disabled:false},[product]).length).map(a=>a.id);
  }
  function sortAreas(ids,areas){return areas.map(a=>a.id).filter(id=>ids.indexOf(id)!==-1)}
  // Lagerorte, die eine gespeicherte Auswahl enthalten darf: aktuelle Zuordnung
  // plus seit 0.2.9 entfallene Orte (nur fuer bereits festgeschriebene Auswahlen).
  function allowedAreas(product,areas){
    return sortAreas(baseAreas(product,areas).concat(RETIRED_0_2_9_AREAS[product.id]||[]),areas);
  }

  // Effektive Auswahl aus den Geraeteeinstellungen: Grundlage einer NEUEN Inventur.
  // Ein individuell deaktivierter HD-Artikel bleibt auch bei HD an deaktiviert.
  function buildScope(full,areas,settings){
    const s=normalizeSettings(settings)||defaultSettings();
    const items={};
    full.forEach(p=>{
      if(p.hd&&!s.hd)return;
      if(s.off[p.id])return;
      const off=s.offAreas[p.id]||[];
      const act=baseAreas(p,areas).filter(a=>off.indexOf(a)===-1);
      if(act.length)items[p.id]=act;
    });
    return {v:1,hd:s.hd,items};
  }
  // Legacy-Fallback (dokumentiert in AENDERUNGEN-0.2.7.md): Inventuren und
  // Uebergabedateien ohne gespeicherte Auswahl behalten den Umfang von 0.2.6 -
  // alle damaligen Artikel an ihren damaligen Lagerorten, ohne Geraetefilter.
  function legacyScope(full,areas){
    const items={};
    full.forEach(p=>{
      if(ADDED_0_2_7_IDS.indexOf(p.id)!==-1||ADDED_0_2_8_IDS.indexOf(p.id)!==-1||ADDED_0_2_9_IDS.indexOf(p.id)!==-1)return;
      const added=(ADDED_0_2_7_AREAS[p.id]||[]).concat(ADDED_0_2_9_AREAS[p.id]||[]);
      // 0.2.9: der damalige Umfang enthaelt auch seither entfallene Lagerorte.
      const act=allowedAreas(p,areas).filter(a=>added.indexOf(a)===-1);
      if(act.length)items[p.id]=act;
    });
    return {v:1,hd:null,legacy:true,items};
  }
  // Gespeicherte Auswahl einer Inventur (oder der Legacy-Fallback).
  function scopeOf(current,full,areas){
    return current&&isObj(current.scope)?current.scope:legacyScope(full,areas);
  }
  // Katalog und Lagerorte, wie sie fuer genau diese Auswahl gelten. Artikel
  // erhalten ihre aktiven Lagerorte als explizite "areas"; Lagerorte ohne
  // Artikel gelten in dieser Inventur als leer (zaehlen nicht zum Fortschritt).
  function scoped(full,areas,scope){
    const items=scope&&isObj(scope.items)?scope.items:{};
    const products=full.filter(p=>Array.isArray(items[p.id])&&items[p.id].length).map(p=>({...p,areas:sortAreas(items[p.id],areas)}));
    const used=new Set();products.forEach(p=>p.areas.forEach(a=>used.add(a)));
    return {products,areas:areas.map(a=>used.has(a.id)?a:{...a,disabled:true})};
  }
  // Prueft eine fremde/gespeicherte Auswahl gegen den Katalog und die Zaehlungen.
  // Rueckgabe: Fehlermeldung oder null.
  function checkCurrent(current,full,areas){
    if(!current)return null;
    if(current.scope!=null){
      const sc=current.scope;
      if(!isObj(sc)||sc.v!==1||!isObj(sc.items)||!(sc.hd===null||typeof sc.hd==='boolean'))return 'Die Artikelauswahl in der Datei ist unbekannt. Bitte auf beiden Geräten dieselbe InvTest-Version installieren.';
      const byId=new Map(full.map(p=>[p.id,p]));
      for(const id of Object.keys(sc.items)){
        const p=byId.get(id),a=sc.items[id];
        if(!p||!Array.isArray(a)||!a.length)return 'Die Artikelauswahl enthält unbekannte Artikel. Bitte auf beiden Geräten dieselbe InvTest-Version installieren.';
        const base=allowedAreas(p,areas);
        if(a.some(x=>base.indexOf(x)===-1)||new Set(a).size!==a.length)return 'Die Artikelauswahl enthält nicht vorgesehene Lagerorte. Bitte auf beiden Geräten dieselbe InvTest-Version installieren.';
      }
    }
    // Keine Zaehlung ausserhalb der Auswahl: es darf kein Artikel verschwinden.
    const items=scopeOf(current,full,areas).items;
    for(const k of Object.keys(current.counts||{})){
      const [areaId,id]=k.split(':');
      if(!Array.isArray(items[id])||items[id].indexOf(areaId)===-1)return 'Gezählte Artikel liegen außerhalb der gespeicherten Artikelauswahl. Bitte auf beiden Geräten dieselbe InvTest-Version installieren.';
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Mehrfachzaehlung (0.2.7): Teilzaehlungen je Artikel und Lagerort.
  // Eintrag: {counted,total,values,rest,manual,updatedAt,packageVersion,parts:[
  //   {id,values,rest,total,at}]}; total/values/rest sind die Summe der parts.
  // ---------------------------------------------------------------------------
  // Teilzaehlungen eines gespeicherten Eintrags. Alte Eintraege ohne parts
  // werden verlustfrei zu genau einer Teilzaehlung (id 'legacy'); automatische
  // Nullen beim Bereichsabschluss sind keine Teilzaehlung.
  function partsOf(entry,product,areaId){
    if(!entry||!entry.counted)return [];
    // 0.2.8: Zaehlung in der frueheren Einheit (kg) ist keine Teilzaehlung in
    // Stueck; die naechste gespeicherte Stueckzaehlung ersetzt sie.
    if(Core.legacyUnitOf(product,entry))return [];
    if(Array.isArray(entry.parts))return Core.clone(entry.parts);
    if(!entry.manual)return [];
    const offered=new Set(packagesAt(product,areaId).map(p=>p.key));
    const values=entry.values||{};
    const stale=Object.keys(values).some(k=>Number(values[k])&&!offered.has(k));
    const verChanged=!!product.packageVersion&&entry.packageVersion!==product.packageVersion;
    // Nicht mehr angebotene Verpackung oder geaenderte Verpackungsversion: die
    // gespeicherte Gesamtmenge bleibt unveraendert als Restmenge erhalten.
    const keep=!stale&&!verChanged;
    const clean={};
    if(keep)Object.keys(values).forEach(k=>{if(offered.has(k))clean[k]=Number(values[k])||0});
    return [{id:'legacy',values:clean,rest:keep?Number(entry.rest)||0:Number(entry.total)||0,total:Number(entry.total)||0,at:Number(entry.updatedAt)||0}];
  }
  // Gespeicherter Eintrag aus Teilzaehlungen; null = keine Teilzaehlung mehr.
  function entryFromParts(parts,product,now){
    if(!parts.length)return null;
    let total=0,rest=0;const values={};
    parts.forEach(p=>{
      total=safe(total+p.total);rest=safe(rest+p.rest);
      Object.keys(p.values).forEach(k=>{values[k]=safe((values[k]||0)+p.values[k])});
    });
    return {counted:true,total,values,rest,manual:true,updatedAt:now,packageVersion:product.packageVersion||1,parts:Core.clone(parts)};
  }
  function safe(n){if(!isFinite(n)||Math.abs(n)>Core.MAX_TOTAL)throw new RangeError('Summe ausserhalb des sicher darstellbaren Bereichs');return n}

  // ---------------------------------------------------------------------------
  // 0.2.9: Abfrage "nicht mehr zaehlen" fuer Artikel, die in der zuletzt
  // archivierten Weekly-+-Daily-Inventur an allen Lagerorten zusammen 0 hatten.
  // Die Abfrage erscheint nur beim Antippen genau dieses Artikels und je
  // Inventur hoechstens einmal (geraetelokal, eigener Schluessel).
  // ---------------------------------------------------------------------------
  const ZERO_ASKED_KEY='invtest-weekly-daily-zero-asked-v1';
  // Zuletzt archivierte Inventur (hoechstes archivedAt).
  function lastArchived(history){
    let last=null;
    (history||[]).forEach(h=>{if(isObj(h)&&isFinite(h.archivedAt)&&(!last||h.archivedAt>last.archivedAt))last=h});
    return last;
  }
  // Eintrag der letzten Inventur, wenn der Artikel dort gezaehlt wurde und die
  // Summe aller Lagerorte 0 ist (auch keine alte Zaehlung in frueherer Einheit).
  function zeroInLast(history,productId){
    const h=lastArchived(history);
    if(!h||!Array.isArray(h.items))return null;
    const it=h.items.find(x=>isObj(x)&&x.id===productId);
    if(!it||Number(it.total)!==0)return null;
    // Eine alte Zaehlung in frueherer Einheit (auch eine alte 0) ist keine 0 im
    // Sinne dieser Abfrage: der Artikel wurde in der aktuellen Einheit nie gezaehlt.
    if(Array.isArray(it.legacyTotals)&&it.legacyTotals.length)return null;
    if(Array.isArray(it.areas)&&it.areas.some(a=>a&&a.legacyUnit&&a.counted))return null;
    return h;
  }
  // Bereits gefragte Artikel dieser Inventur (startedAt); fremde Inventur = leer.
  function askedIds(storage,startedAt){
    let raw;try{raw=JSON.parse(storage.getItem(ZERO_ASKED_KEY)||'null')}catch(e){raw=null}
    if(!isObj(raw)||raw.startedAt!==startedAt||!Array.isArray(raw.ids))return [];
    return raw.ids.filter(x=>typeof x==='string');
  }
  function markAsked(storage,startedAt,productId){
    const ids=askedIds(storage,startedAt);
    if(ids.indexOf(productId)===-1)ids.push(productId);
    try{storage.setItem(ZERO_ASKED_KEY,JSON.stringify({startedAt,ids}));return true}catch(e){return false}
  }
  // Soll beim Antippen gefragt werden? settings = Geraeteeinstellungen (Artikel verwalten).
  function shouldAskZero(opts){
    const {history,current,productId,settings,storage}=opts;
    if(!current||!productId)return null;
    const s=normalizeSettings(settings)||defaultSettings();
    if(s.off[productId])return null;                       // ist bereits deaktiviert
    if(askedIds(storage,current.startedAt).indexOf(productId)!==-1)return null;
    return zeroInLast(history,productId);
  }

  const api={MODE,LABEL,TYPE:MODE,STORE_KEY:Core.WEEKLY_DAILY_KEY,SETTINGS_KEY,EXTRA_PRODUCTS,EXTRA_IDS,HD_IDS,ADDED_0_2_7_IDS,ADDED_0_2_7_AREAS,ADDED_0_2_8_IDS,
    ADDED_0_2_9_IDS,ADDED_0_2_9_AREAS,RETIRED_0_2_9_AREAS,
    buildAreas,buildProducts,products,isExtra,packagesAt,
    defaultSettings,normalizeSettings,readSettings,writeSettings,baseAreas,allowedAreas,buildScope,legacyScope,scopeOf,scoped,checkCurrent,
    partsOf,entryFromParts,ZERO_ASKED_KEY,lastArchived,zeroInLast,askedIds,markAsked,shouldAskZero};
  if(typeof module==='object')module.exports=api;else root.InvWeeklyDaily=api;
})(typeof window!=='undefined'?window:this);

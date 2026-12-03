/*
 * daily.js - Taegliche Inventur (0.2.2): eigene Lagerorte und eigener
 * Artikelkatalog. Vollstaendig getrennt von der Wocheninventur
 * (window.PRODUCTS / AREA_DEFS): eigene Zaehlstaende, eigenes Archiv, keine
 * Dateiuebergabe.
 *
 * Verpackungen mit "areas" gelten nur an diesen Lagerorten (Broetchen:
 * TK-Karton im Tiefkuehlhaus und seit 0.2.9 auch in der Kueche, Korb nur in
 * der Kueche). Alternative
 * Kartongroessen sind getrennte Verpackungen mit eigenem Schluessel, damit
 * gespeicherte Mengen nie still mit einem anderen Faktor verrechnet werden.
 */
(function(root){
  'use strict';
  const Core=typeof module==='object'?require('./core.js'):root.InvCore;

  const AREAS=[
    {id:'frozen',name:'Tiefkühlhaus',icon:'❄',categories:[]},
    {id:'kitchen',name:'Küche',icon:'♨',categories:[]},
    {id:'dry',name:'Trockenlager',icon:'♨',categories:[]},
    {id:'counter',name:'Counter',icon:'⌂',categories:[]}
  ];

  const FK=['frozen','kitchen'];
  const bun=(id,name,tk,basket)=>({id,name,category:'Brötchen',baseUnit:'Stk.',packages:[
    {key:'tkCarton',label:'TK-Karton',factor:tk,areas:['frozen','kitchen']},   // 0.2.9: auch Kueche
    {key:'basket',label:'Korb',factor:basket,areas:['kitchen']}
  ],areas:FK.slice()});
  const cb=(carton,bag)=>{
    const p=[{key:'carton',label:'Karton',factor:carton}];
    if(bag!=null)p.push({key:'bag',label:'Beutel',factor:bag});
    return p;
  };
  // 0.2.3: In der Kueche keine Kartons (alle Kartonvarianten) - ausser Brot/
  // Broetchen (bun()). Kartons gelten dort nur noch an den uebrigen Lagerorten.
  const noKitchenCarton=(packages,areas)=>areas.indexOf('kitchen')===-1?packages:
    packages.map(p=>/^carton/.test(p.key)?{...p,areas:areas.filter(a=>a!=='kitchen')}:p);
  const item=(id,name,baseUnit,packages,areas,category)=>{
    const at=areas||FK.slice();
    return {id,name,category:category||'Food',baseUnit,packages:noKitchenCarton(packages,at),areas:at};
  };

  const PRODUCTS=[
    bun('10','Whopper Bun 5er',30,20),
    bun('20','Burger Bun 4er',48,60),
    bun('39','7" Long Bun',32,48),
    item('43','Long Chicken Patty','Stk.',cb(112,14)),
    item('50','Whopper Patty','Stk.',[
      {key:'carton132',label:'Karton 132',factor:132},
      {key:'carton120',label:'Karton 120',factor:120}
    ]),
    item('53','Crispy Chicken Patty','Stk.',cb(136,17)),
    item('55','Hamburger Patty','Stk.',[
      {key:'carton312',label:'Karton 312',factor:312},
      {key:'carton284',label:'Karton 284',factor:284}
    ]),
    item('56','King Wings','Stk.',cb(325,65)),
    item('57','Chicken Nuggets','Stk.',cb(568,71)),
    item('100','King Pommes','kg',cb(12.5,2.5)),
    item('282','Coffe Forte Intenso (Forza)','kg',cb(6,1),['dry','counter'],'Kaffee'),
    item('284','Coffe Forte Laus (Amabile)','kg',cb(6,1),['dry','counter'],'Kaffee'),
    item('606','Chili Cheese Nuggets NEU','Stk.',cb(450,50)),
    item('11947','Plant-based Whopper','Stk.',cb(100)),   // 0.2.3: vorher "Rebel WH Patty"
    item('12010','Plant-based HB Patty','Stk.',cb(200)),
    item('11973','Plant Based Nuggets','Stk.',cb(426,71)),
    item('12029','Plant-based Long Patty','Stk.',cb(68,17)),
    item('12061','Gourmet Chicken','Stk.',cb(96,12))
  ];

  // Verpackungen, die an diesem Lagerort angeboten und verrechnet werden.
  function packagesAt(product,areaId){
    return (product.packages||[]).filter(p=>!Array.isArray(p.areas)||p.areas.indexOf(areaId)!==-1);
  }

  const api={STORE_KEY:Core.DAILY_KEY,TYPE:'daily',LABEL:'Tägliche Inventur',AREAS,PRODUCTS,packagesAt};
  if(typeof module==='object')module.exports=api;else root.InvDaily=api;
})(typeof window!=='undefined'?window:this);

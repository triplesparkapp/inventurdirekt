/* Catalog search and UI symbols. Internal IDs never substitute missing article numbers. */
(function(root){
  'use strict';
  const Core=typeof module==='object'?require('./core.js'):root.InvCore;
  function number(p){return typeof p.articleNumber==='string'?p.articleNumber:p.id}
  function normalize(s){return String(s||'').toLocaleLowerCase('de').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ß/g,'ss').trim()}
  function matches(p,query){const haystack=normalize(p.name+' '+number(p));return normalize(query).split(/\s+/).every(q=>haystack.includes(q))}
  function search(products,areas,query,areaId){
    return products.filter(p=>matches(p,query)).map(product=>({product,areas:areas.filter(a=>!a.disabled&&Core.areaProducts(a,[product]).length)})).filter(row=>areaId==='all'||!areaId||row.areas.some(a=>a.id===areaId));
  }
  // Sortierung nach sichtbarer Artikelnummer (numerisch), Name als Tiebreak.
  // Artikel ohne Nummer (leere number()) immer ans Ende, dort nach Name.
  // sortLast (z. B. Rösti Ecken in Weekly + Daily): ganz unten, auch nach anderen Artikeln ohne Nummer.
  function compare(a,b){
    if(!!a.sortLast!==!!b.sortLast)return a.sortLast?1:-1;
    const na=number(a),nb=number(b);
    if(na&&!nb)return -1;
    if(!na&&nb)return 1;
    if(na&&nb)return na.localeCompare(nb,'de',{numeric:true})||a.name.localeCompare(b.name,'de');
    return a.name.localeCompare(b.name,'de');
  }
  const paths={
    paper:'<path d="M9 4h10l6 6v21H9z"/><path d="M19 4v7h6M13 17h8M13 22h8M13 27h5"/>',
    dry:'<path d="M5 5v27M31 5v27M5 13h26M5 23h26M5 31h26"/><path d="M9 6h8v7H9zM20 6h7v7h-7zM9 16h8v7H9zM21 17h6v6h-6zM10 26h8v5h-8zM22 26h5v5h-5z"/>',
    cold:'<path d="M18 3v30M5 10l26 16M5 26l26-16M14 6l4 4 4-4M14 30l4-4 4 4M5 15l6-1-1-6M26 28l-1-6 6-1M10 28l1-6-6-1M31 15l-6-1 1-6"/>',
    kitchen:'<path d="M10 23C2 23 2 10 10 10c0-9 16-9 16 0 8 0 8 13 0 13v8H10zM10 26h16M14 15v7M22 15v7"/>',
    counter:'<path d="M6 10h20v11a8 8 0 0 1-8 8h-4a8 8 0 0 1-8-8zM26 12h3a5 5 0 0 1 0 10h-3M5 32h25"/>',
    recup:'<path d="M8 9h20M10 9l2 22h12l2-22M11 5h14v4H11zM12 19h12"/>'
  };
  function icon(area){return '<svg viewBox="0 0 36 36" width="32" height="32" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+(paths[area]||paths.cold)+'</svg>'}
  const api={number,matches,search,compare,icon};
  if(typeof module==='object')module.exports=api;else root.InvCatalog=api;
})(typeof window!=='undefined'?window:this);

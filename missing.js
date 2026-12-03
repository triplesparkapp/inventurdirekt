/*
 * missing.js - "Fehlende Artikel melden" (0.1.7).
 *
 * Reine Logik ohne DOM. Meldungen werden GETRENNT von der Inventur geführt
 * (eigener localStorage-Schlüssel, gerätelokal): sie fließen nicht in die
 * Inventursummen, reisen nicht in der Schichtübergabe-Datei mit und bleiben
 * bei Bereichsabschluss, Archivieren und Start einer neuen Inventur erhalten.
 * Eine Meldung legt KEINEN regulären Artikel an.
 *
 * Speicher: unterscheidet leer / beschädigt / nicht lesbar / ungewisser
 * Schreibausgang (wie core.js). Ein ungeklärter Speicherzustand blockiert das
 * Schreiben und überschreibt vorhandene Rohdaten nicht.
 */
(function (root) {
  'use strict';

  var KEY = 'invtest-missing-v1';
  var MAX_ITEMS = 500;
  var LIM = { name: 200, qty: 200, articleNumber: 40 };
  var own = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  function str(v) { return typeof v === 'string' ? v : ''; }
  function trimTo(v, n) { return str(v).replace(/\s+/g, ' ').trim().slice(0, n); }

  function validItem(it) {
    if (!it || typeof it !== 'object') return false;
    if (!own(it, 'id') || !own(it, 'areaId') || !own(it, 'name') || !own(it, 'qty') || !own(it, 'articleNumber')) return false;
    return typeof it.id === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(it.id) &&
      typeof it.areaId === 'string' && /^[a-z]{2,20}$/.test(it.areaId) &&
      typeof it.name === 'string' && it.name.replace(/\s+/g, '').length > 0 && it.name.length <= LIM.name &&
      typeof it.qty === 'string' && it.qty.replace(/\s+/g, '').length > 0 && it.qty.length <= LIM.qty &&
      typeof it.articleNumber === 'string' && it.articleNumber.length <= LIM.articleNumber;
  }

  // status: 'ok' (Liste vorhanden) | 'empty' | 'corrupt' | 'unreadable'
  // 'corrupt' deckt auch ab: ungültige Einträge oder mehr als MAX_ITEMS Einträge.
  // Bei 'corrupt'/'unreadable' wird NICHT geschrieben; die Anzeige nutzt nur die
  // gültige Teilmenge.
  function load(storage) {
    var raw;
    try { raw = storage.getItem(KEY); }
    catch (e) { return { status: 'unreadable', items: [] }; }
    if (raw == null || raw === '') return { status: 'empty', items: [] };
    var parsed;
    try { parsed = JSON.parse(raw); }
    catch (e) { return { status: 'corrupt', items: [], raw: raw }; }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items)) {
      return { status: 'corrupt', items: [], raw: raw };
    }
    var clean = parsed.items.filter(validItem);
    if (clean.length !== parsed.items.length || clean.length > MAX_ITEMS) {
      return { status: 'corrupt', items: clean.slice(0, MAX_ITEMS), raw: raw };
    }
    return { status: 'ok', items: clean };
  }

  // Anzeige: liefert immer eine (ggf. leere) Liste, wirft nie.
  function read(storage) {
    var r = load(storage);
    return { v: 1, items: r.items };
  }
  function list(storage, areaId) {
    return read(storage).items.filter(function (it) { return it.areaId === areaId; });
  }

  // Schreibt genau einen Schlüssel und liest ihn zur Bestätigung zurück.
  // { ok:true } | { ok:false, uncertain:true } | { ok:false }
  function write(storage, items) {
    var payload = JSON.stringify({ v: 1, items: (items || []).slice(0, MAX_ITEMS) });
    try { storage.setItem(KEY, payload); }
    catch (e) { return { ok: false, uncertain: false }; }
    var back;
    try { back = storage.getItem(KEY); }
    catch (e) { return { ok: false, uncertain: true }; }   // gesetzt, aber nicht bestätigbar
    return back === payload ? { ok: true } : { ok: false, uncertain: false };
  }

  function newId() {
    try {
      return Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(12)),
        function (n) { return (n % 36).toString(36); }).join('');
    } catch (e) {
      return 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    }
  }

  function writeBlockedMessage(status) {
    if (status === 'unreadable') return 'Der lokale Speicher ist nicht lesbar. Es wird nichts gespeichert.';
    return 'Gespeicherte Meldungen sind beschädigt und wurden NICHT überschrieben. Bitte die App neu starten.';
  }

  function field(input, k) { return input && own(input, k) ? input[k] : undefined; }

  // input: { id?, areaId, name, qty, articleNumber? } - nur eigene Eigenschaften.
  // { ok, item?, state? } | { ok:false, error, uncertain?, id? }
  function upsert(storage, input) {
    var areaId = str(field(input, 'areaId'));
    if (!/^[a-z]{2,20}$/.test(areaId)) return { ok: false, error: 'Bereich fehlt.' };
    var name = trimTo(field(input, 'name'), LIM.name);
    if (!name) return { ok: false, error: 'Bitte einen Artikelnamen eingeben.' };
    var qty = trimTo(field(input, 'qty'), LIM.qty);
    if (!qty) return { ok: false, error: 'Bitte Menge und Verpackung eingeben.' };
    var articleNumber = trimTo(field(input, 'articleNumber'), LIM.articleNumber);

    var loaded = load(storage);
    if (loaded.status === 'corrupt' || loaded.status === 'unreadable') {
      return { ok: false, error: writeBlockedMessage(loaded.status) };
    }
    var items = loaded.items.slice();
    var inId = field(input, 'id');
    var id = (typeof inId === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(inId)) ? inId : null;
    var idx = id ? indexOfId(items, id) : -1;
    if (idx === -1) {
      if (items.length >= MAX_ITEMS) return { ok: false, error: 'Zu viele gespeicherte Meldungen.' };
      id = id || newId();
      items.push({ id: id, areaId: areaId, name: name, qty: qty, articleNumber: articleNumber });
    } else {
      items[idx] = { id: items[idx].id, areaId: items[idx].areaId, name: name, qty: qty, articleNumber: articleNumber };
    }
    var w = write(storage, items);
    if (!w.ok) {
      // Bei ungewissem Ausgang die begonnene ID zurückgeben, damit ein
      // bewusster erneuter Versuch denselben Eintrag aktualisiert (kein Duplikat).
      return { ok: false, uncertain: !!w.uncertain, id: id,
        error: w.uncertain
          ? 'Speichern konnte nicht bestätigt werden. Bitte die App neu starten und prüfen.'
          : 'Speichern nicht bestätigt - nichts gespeichert.' };
    }
    var item = items[idx === -1 ? items.length - 1 : idx];
    return { ok: true, item: item, state: { v: 1, items: items } };
  }

  function indexOfId(items, id) {
    for (var i = 0; i < items.length; i++) if (items[i].id === id) return i;
    return -1;
  }

  function remove(storage, id) {
    var loaded = load(storage);
    if (loaded.status === 'corrupt' || loaded.status === 'unreadable') {
      return { ok: false, error: writeBlockedMessage(loaded.status) };
    }
    var next = loaded.items.filter(function (it) { return it.id !== id; });
    if (next.length === loaded.items.length) return { ok: true, state: { v: 1, items: next } };
    var w = write(storage, next);
    if (!w.ok) return { ok: false, uncertain: !!w.uncertain, error: w.uncertain ? 'Löschen konnte nicht bestätigt werden. Bitte die App neu starten.' : 'Löschen nicht bestätigt.' };
    return { ok: true, state: { v: 1, items: next } };
  }

  // Textnachricht für WhatsApp. Format wie im besprochenen Beispiel.
  function formatMessage(areaName, items) {
    var lines = ['Fehlende Artikel – ' + str(areaName), ''];
    items.forEach(function (it, i) {
      lines.push((i + 1) + '. ' + it.name);
      if (it.qty) lines.push('   ' + it.qty);
      if (it.articleNumber) lines.push('   Artikelnummer: ' + it.articleNumber);
      lines.push('');
    });
    return lines.join('\n').replace(/\s+$/, '') + '\n';
  }

  var api = {
    KEY: KEY, MAX_ITEMS: MAX_ITEMS, LIMITS: LIM,
    load: load, read: read, write: write, list: list, upsert: upsert, remove: remove,
    formatMessage: formatMessage, validItem: validItem
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.InvMissing = api;
})(typeof window !== 'undefined' ? window : this);

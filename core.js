/*
 * core.js - reine Inventur-Logik (ohne DOM), nutzbar in der WebView und in Node.
 *
 * Enthaelt: deutsche Zahlen-Validierung, versionierte + atomar gepruefte
 * Speicherung, Migration des Alt-Keys, Aufbau unveraenderlicher Archiv-Snapshots
 * und die Fortschrittsberechnung.
 */
(function (global) {
  'use strict';

  var LEGACY_KEY = 'invtest-0.1.0-state';   // alter Zustand aus 0.1.0
  var STORE_KEY = 'invtest-store-v1';        // neuer versionierter Container
  var UI_KEY = 'invtest-ui-v1';              // getrennter, unkritischer UI-/Entwurfsspeicher
  // Taegliche Inventur (0.2.2): eigener, vollstaendig getrennter Container
  // (laufender Stand + Archiv). Nie Teil der Dateiuebergabe der Wocheninventur.
  var DAILY_KEY = 'invtest-daily-v1';
  // Inventurart "Weekly + Daily" (05.10.2026): ebenfalls eigener, getrennter
  // Container (laufender Stand + Archiv), nie Teil der Dateiuebergabe.
  var WEEKLY_DAILY_KEY = 'invtest-weekly-daily-v1';
  var SCHEMA = 3; // 3 = Dateiübergabe (0.1.6). 2 = alte Google-Übergabe. Ältere Apps dürfen eine Übergabesperre nicht ignorieren.
  var DAY_MS = 86400000;
  // Dokumentierte, sicher darstellbare Obergrenze fuer Einzelwerte und Summen.
  // Oberhalb davon verliert IEEE-754 die ganzzahlige Genauigkeit (2^53).
  var MAX_TOTAL = 9007199254740991; // Number.MAX_SAFE_INTEGER

  function clone(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
  }

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }
  function isFiniteNumber(v) {
    return typeof v === 'number' && isFinite(v);
  }
  // Addition mit harter Grenze: nie Infinity/NaN/ausserhalb MAX_TOTAL durchlassen.
  function safeAdd(a, b) {
    var s = a + b;
    if (!isFinite(s) || Math.abs(s) > MAX_TOTAL) {
      throw new RangeError('Summe ausserhalb des sicher darstellbaren Bereichs');
    }
    return s;
  }

  function freshCurrent(now) {
    return { startedAt: now || Date.now(), counts: {}, completed: {}, autoZero: {} };
  }

  function freshContainer() {
    return { schema: SCHEMA, current: null, history: [] };
  }

  // Höchste Übergabesequenz, die dieser Container schon verwendet hat - auch aus
  // älteren Containern ohne handoffSeq (transfer.seq, handoffLog) abgeleitet.
  function handoffFloor(c) {
    if (!isPlainObject(c)) return 0;
    var n = (isFiniteNumber(c.handoffSeq) && c.handoffSeq >= 0) ? c.handoffSeq : 0;
    if (c.transfer && isFiniteNumber(c.transfer.seq) && c.transfer.seq > n) n = c.transfer.seq;
    if (Array.isArray(c.handoffLog)) {
      for (var i = 0; i < c.handoffLog.length; i++) {
        var e = c.handoffLog[i];
        if (e && isFiniteNumber(e.seq) && e.seq > n) n = e.seq;
      }
    }
    return n;
  }

  // ---------------------------------------------------------------------------
  // Deutsche Zahlen-Eingabe
  // ---------------------------------------------------------------------------
  // Regeln:
  //  - Komma ist das Dezimaltrennzeichen (1,5).
  //  - Punkt ist ausschliesslich Tausendertrennzeichen und muss korrekt in
  //    3er-Gruppen stehen (1.250 / 1.234.567).
  //  - Eine einzelne Punkt-Eingabe mit genau 3 Nachstellen (z. B. "1.234") ist
  //    mehrdeutig und wird als Fehler gemeldet, nicht still interpretiert.
  //  - Leerer Text ergibt 0.
  function parseGermanNumber(raw) {
    if (raw == null) return { ok: true, value: 0, empty: true };
    // Nur aeussere Leerzeichen entfernen. Innenliegende Leerzeichen werden NICHT
    // still als Tausendertrenner gedeutet ("1 2" ergibt einen Fehler, nicht 12).
    var s = String(raw).replace(/^\s+/, '').replace(/\s+$/, '');
    if (s === '') return { ok: true, value: 0, empty: true };
    if (/\s/.test(s)) return { ok: false, error: 'Leerzeichen nicht erlaubt' };

    var negative = false;
    if (s.charAt(0) === '-') { negative = true; s = s.slice(1); }
    else if (s.charAt(0) === '+') { s = s.slice(1); }

    if (s === '' || !/^[0-9.,]+$/.test(s)) return { ok: false, error: 'ungueltige Eingabe' };

    var commaCount = (s.match(/,/g) || []).length;
    var dotCount = (s.match(/\./g) || []).length;
    var digits;

    if (commaCount > 1) return { ok: false, error: 'mehrere Kommas' };

    if (commaCount === 1) {
      var parts = s.split(',');
      var intPart = parts[0];
      var fracPart = parts[1];
      if (fracPart === '') return { ok: false, error: 'fehlende Nachkommastellen' };
      if (!isValidIntGroup(intPart)) return { ok: false, error: 'Tausenderpunkte falsch gruppiert' };
      digits = intPart.replace(/\./g, '') + '.' + fracPart;
    } else if (dotCount === 0) {
      digits = s;
    } else if (dotCount === 1) {
      var dp = s.split('.');
      var before = dp[0];
      var after = dp[1];
      if (after.length === 0) return { ok: false, error: 'Zahl endet mit Punkt' };
      if (after.length === 3 && before.length >= 1 && before.length <= 3) {
        return { ok: false, error: 'mehrdeutig - Dezimalstellen bitte mit Komma' };
      }
      digits = (before === '' ? '0' : before) + '.' + after;
    } else {
      if (!isValidIntGroup(s)) return { ok: false, error: 'Tausenderpunkte falsch gruppiert' };
      digits = s.replace(/\./g, '');
    }

    var n = Number(digits);
    if (!isFinite(n)) return { ok: false, error: 'Zahl zu gross' };
    if (Math.abs(n) > MAX_TOTAL) return { ok: false, error: 'Zahl zu gross (max. 9.007.199.254.740.991)' };
    return { ok: true, value: negative ? -n : n };
  }

  // Ganzzahlteil: entweder reine Ziffern oder korrekt gruppierte Tausender.
  function isValidIntGroup(intPart) {
    if (/^[0-9]+$/.test(intPart)) return true;
    return /^[0-9]{1,3}(\.[0-9]{3})+$/.test(intPart);
  }

  // Fuer Anzeige und zum Vorbefuellen von Eingabefeldern (deutsches Format).
  function formatGermanNumber(value, useGrouping) {
    if (value == null || value === '') return '';
    var num = Number(value);
    if (!isFinite(num)) return '';
    try {
      return new Intl.NumberFormat('de-DE', {
        maximumFractionDigits: 6,
        useGrouping: !!useGrouping
      }).format(num);
    } catch (e) {
      return String(num).replace('.', ',');
    }
  }

  // Fuellt Eingabefelder mit einem bereits gespeicherten Wert vor - verlustfrei
  // umkehrbar durch parseGermanNumber. Werte, die sich nicht exakt darstellen
  // lassen (Exponentialschreibweise), werden sichtbar so belassen, dass ein
  // unveraendertes Speichern als Fehler auffaellt statt still zu runden.
  function formatForInput(value) {
    if (value == null || value === '') return '';
    var num = Number(value);
    if (!isFinite(num)) return '';
    var s = String(num);
    if (s.indexOf('e') !== -1 || s.indexOf('E') !== -1) {
      // Exponentialschreibweise vermeiden (parseGermanNumber akzeptiert kein "e").
      // Fixe Notation bis zur dokumentierten Grenze von 20 Nachkommastellen.
      s = num.toFixed(20).replace(/\.?0+$/, '');
    }
    return s.replace('.', ',');
  }

  // Summe aus Eingabewerten * Faktor; blockiert bei Fehlern / negativ / nicht endlich.
  function computeTotal(fields) {
    var values = {};
    var rest = 0;
    var total = 0;
    var errors = [];
    for (var i = 0; i < fields.length; i++) {
      var f = fields[i];
      var parsed = parseGermanNumber(f.value);
      if (!parsed.ok) { errors.push((f.label || f.key) + ': ' + parsed.error); continue; }
      if (parsed.value < 0) { errors.push((f.label || f.key) + ': keine negativen Werte'); continue; }
      var factor = Number(f.factor);
      if (!isFinite(factor)) { errors.push((f.label || f.key) + ': ungueltiger Faktor'); continue; }
      var part = parsed.value * factor;
      try { total = safeAdd(total, part); }
      catch (e) { errors.push((f.label || f.key) + ': Ergebnis zu gross'); }
      if (f.key === 'rest') rest = parsed.value;
      else values[f.key] = parsed.value;
    }
    var finiteOk = isFinite(total) && total >= 0 && total <= MAX_TOTAL;
    if (!finiteOk && errors.length === 0) errors.push('Ergebnis ist keine gueltige Zahl');
    return { values: values, rest: rest, total: total, errors: errors, ok: errors.length === 0 && finiteOk };
  }

  // ---------------------------------------------------------------------------
  // Speicher: Lesen (mit Migration) und atomar geprueftes Schreiben
  // ---------------------------------------------------------------------------
  function tryGet(storage, key) {
    try { return { ok: true, value: storage.getItem(key) }; }
    catch (e) { return { ok: false, error: String(e) }; }
  }

  function isQuota(e) {
    return !!e && (e.name === 'QuotaExceededError' ||
      e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);
  }

  // Migriert den alten 0.1.0-Zustand. Zaehlungen bleiben erhalten - auch aelter als 24h.
  // Gibt null zurueck, wenn die Alt-Struktur falsche Typen enthaelt (Array/String
  // statt Objekt) - dann wird 'corrupt' gemeldet statt still zu leeren.
  function migrateLegacy(legacy, now) {
    if (!isPlainObject(legacy)) return null;
    var container = freshContainer();
    var startedAt = isFiniteNumber(legacy.startedAt) ? legacy.startedAt : (now || Date.now());
    var cur = freshCurrent(startedAt);
    if (legacy.counts != null) {
      if (!isPlainObject(legacy.counts)) return null;
      // Jeder Alt-Eintrag wird einzeln geprueft. null oder falsche Typen ->
      // 'corrupt' (return null), damit keine defekte Zaehlung still als 0
      // weiterlaeuft. Gueltige 0.1.0-Eintraege bleiben unveraendert erhalten.
      var counts = {};
      for (var nk in legacy.counts) {
        if (!Object.prototype.hasOwnProperty.call(legacy.counts, nk)) continue;
        if (!validateCountEntry(legacy.counts[nk])) return null;
        counts[nk] = clone(legacy.counts[nk]);
      }
      cur.counts = counts;
    }
    if (legacy.completed != null) {
      if (!isPlainObject(legacy.completed)) return null;
      var comp = {};
      for (var ck in legacy.completed) {
        if (Object.prototype.hasOwnProperty.call(legacy.completed, ck)) comp[ck] = !!legacy.completed[ck];
      }
      cur.completed = comp;
    }
    if (legacy.autoZero != null) {
      if (!isPlainObject(legacy.autoZero)) return null;
      cur.autoZero = clone(legacy.autoZero);
    }
    var hasData = Object.keys(cur.counts).length > 0 ||
      Object.keys(cur.completed).length > 0 || isFiniteNumber(legacy.startedAt);
    container.current = hasData ? cur : null;
    return container;
  }

  // Strenge Integritaetspruefung fuer den versionierten Container. Wird von
  // readState UND writeState genutzt (gleiche Regeln beim Lesen und Schreiben).
  // Rueckgabe: { ok:true, container } | { ok:false, future:true, schema } | { ok:false }
  // Ein gespeicherter Zaehl-Eintrag muss VOLLSTAENDIG sein. Sowohl das
  // 0.1.0-Format als auch das aktuelle Format schreiben immer counted, total,
  // values, rest und manual - fehlt eines davon oder hat es den falschen Typ,
  // ist der Eintrag defekt und darf niemals still als 0/leer weiterlaufen.
  // updatedAt ist das einzige optionale Feld (aeltere Zwischenstaende koennen es
  // weglassen); wenn vorhanden, muss es ein positiver Zeitstempel sein.
  function validateCountEntry(e) {
    if (!isPlainObject(e)) return false;
    if (typeof e.counted !== 'boolean') return false;
    if (!isFiniteNumber(e.total) || Math.abs(e.total) > MAX_TOTAL) return false;
    if (!isFiniteNumber(e.rest)) return false;
    if (typeof e.manual !== 'boolean') return false;
    if (!isPlainObject(e.values)) return false;
    for (var k in e.values) {
      if (Object.prototype.hasOwnProperty.call(e.values, k) && !isFiniteNumber(e.values[k])) return false;
    }
    if ('updatedAt' in e && (!isFiniteNumber(e.updatedAt) || e.updatedAt <= 0)) return false;
    // Optional (Weekly + Daily, 0.2.7): einzelne Teilzaehlungen.
    if ('parts' in e) {
      if (!Array.isArray(e.parts) || !e.parts.length || e.parts.length > 500) return false;
      var ids = {}, sum = 0;
      for (var i = 0; i < e.parts.length; i++) {
        var p = e.parts[i];
        if (!isPlainObject(p) || typeof p.id !== 'string' || !p.id || p.id.length > 160 || ids[p.id]) return false;
        ids[p.id] = true;
        if (!isFiniteNumber(p.total) || Math.abs(p.total) > MAX_TOTAL || !isFiniteNumber(p.rest)) return false;
        if (!isPlainObject(p.values)) return false;
        for (var pk in p.values) {
          if (Object.prototype.hasOwnProperty.call(p.values, pk) && !isFiniteNumber(p.values[pk])) return false;
        }
        if ('at' in p && !isFiniteNumber(p.at)) return false;
        sum += p.total;
      }
      // Summe der Teilzaehlungen = gespeicherte Menge (nur Gleitkomma-Rundung toleriert).
      var scale = Math.max(1, Math.abs(sum), Math.abs(e.total));
      if (!isFinite(sum) || Math.abs(sum - e.total) > Math.max(scale * 2.220446049250313e-16 * (e.parts.length + 4), 1e-9)) return false;
    }
    return true;
  }
  // Optional (Weekly + Daily, 0.2.7): beim Inventurstart festgeschriebene
  // Artikelauswahl {v:1, hd:true|false|null, items:{id:[Lagerorte]}}.
  function validateScope(s) {
    if (!isPlainObject(s) || s.v !== 1 || !isPlainObject(s.items)) return false;
    if (!(s.hd === null || typeof s.hd === 'boolean')) return false;
    if ('legacy' in s && s.legacy !== true) return false;
    for (var id in s.items) {
      if (!Object.prototype.hasOwnProperty.call(s.items, id)) continue;
      var a = s.items[id];
      if (!Array.isArray(a) || !a.length) return false;
      for (var j = 0; j < a.length; j++) if (typeof a[j] !== 'string' || !a[j]) return false;
    }
    return true;
  }
  function validateCurrent(cur) {
    if (!isPlainObject(cur)) return false;
    if (!isFiniteNumber(cur.startedAt) || cur.startedAt <= 0) return false;
    if (!isPlainObject(cur.counts)) return false;
    for (var key in cur.counts) {
      if (Object.prototype.hasOwnProperty.call(cur.counts, key) && !validateCountEntry(cur.counts[key])) return false;
    }
    if (!isPlainObject(cur.completed)) return false;
    for (var c in cur.completed) {
      if (Object.prototype.hasOwnProperty.call(cur.completed, c) && typeof cur.completed[c] !== 'boolean') return false;
    }
    if (cur.autoZero != null && !isPlainObject(cur.autoZero)) return false;
    if (cur.scope != null && !validateScope(cur.scope)) return false;
    return true;
  }
  function validateHistoryEntry(h) {
    if (!isPlainObject(h)) return false;
    if (typeof h.id !== 'string' || !h.id) return false;
    if (!isFiniteNumber(h.startedAt) || !isFiniteNumber(h.archivedAt)) return false;
    if (!Array.isArray(h.areas) || !Array.isArray(h.items)) return false;
    if ('complete' in h && typeof h.complete !== 'boolean') return false;
    for (var i = 0; i < h.areas.length; i++) {
      if (!isPlainObject(h.areas[i])) return false;
    }
    for (var j = 0; j < h.items.length; j++) {
      var it = h.items[j];
      if (!isPlainObject(it)) return false;
      if (typeof it.id !== 'string') return false;
      if (!isFiniteNumber(it.total) || Math.abs(it.total) > MAX_TOTAL) return false;
      if ('areas' in it && !Array.isArray(it.areas)) return false;
      // Optional (0.2.8): alte Zaehlungen in der frueheren Einheit.
      if ('legacyTotals' in it) {
        if (!Array.isArray(it.legacyTotals)) return false;
        for (var lt = 0; lt < it.legacyTotals.length; lt++) {
          var x = it.legacyTotals[lt];
          if (!isPlainObject(x) || typeof x.unit !== 'string' || !isFiniteNumber(x.total) || Math.abs(x.total) > MAX_TOTAL) return false;
        }
      }
    }
    return true;
  }
  function validateContainer(raw) {
    if (!isPlainObject(raw)) return { ok: false };
    if (!isFiniteNumber(raw.schema) || Math.floor(raw.schema) !== raw.schema || raw.schema < 1) {
      return { ok: false };
    }
    if (raw.schema > SCHEMA) return { ok: false, future: true, schema: raw.schema };
    if (raw.current !== null && raw.current !== undefined && !validateCurrent(raw.current)) return { ok: false };
    if (!Array.isArray(raw.history)) return { ok: false };
    for (var i = 0; i < raw.history.length; i++) {
      if (!validateHistoryEntry(raw.history[i])) return { ok: false };
    }
    if (raw.transfer != null) {
      var t = raw.transfer;
      var ident = function(v) { return typeof v === 'string' && /^[A-Za-z0-9_-]{8,160}$/.test(v); };
      // Dateiübergabe (Schema 3): 'sent' = auf diesem Gerät übergeben, nur lesbar;
      // 'owned' = aus einer Datei übernommener Arbeitsstand. 'sent' behält die
      // payload, damit dieselbe Datei jederzeit erneut geteilt werden kann.
      if (raw.schema < 3 || !isPlainObject(t) || ['sent','owned'].indexOf(t.mode) === -1 ||
          !ident(t.deviceId) || !ident(t.fileId) ||
          !isFiniteNumber(t.seq) || Math.floor(t.seq) !== t.seq || t.seq < 1 ||
          typeof t.note !== 'string' || t.note.length > 2000 ||
          !isFiniteNumber(t.createdAt) || t.createdAt <= 0) return {ok:false};
      if (t.mode === 'sent' && (typeof t.payload !== 'string' || !t.payload)) return {ok:false};
      if (t.mode === 'owned' && t.payload != null) return {ok:false};
    }
    // Dateiübergabe-Erkennung (Schema 3): fortlaufende Sequenz und ein dauerhaftes
    // Log bereits hier verwendeter Übergaben (überlebt Archivieren). Atomar mit
    // dem Inventurzustand geschrieben und rückverifiziert.
    if (raw.handoffSeq != null &&
        (!isFiniteNumber(raw.handoffSeq) || Math.floor(raw.handoffSeq) !== raw.handoffSeq || raw.handoffSeq < 0)) return {ok:false};
    var identH = function(v) { return typeof v === 'string' && /^[A-Za-z0-9_-]{8,160}$/.test(v); };
    if (raw.handoffLog != null) {
      if (raw.schema < 3 || !Array.isArray(raw.handoffLog) || raw.handoffLog.length > 25000) return {ok:false};
      for (var li = 0; li < raw.handoffLog.length; li++) {
        var le = raw.handoffLog[li];
        if (!isPlainObject(le) || !identH(le.fileId) || ['in','out'].indexOf(le.dir) === -1) return {ok:false};
        if (le.seq != null && (!isFiniteNumber(le.seq) || Math.floor(le.seq) !== le.seq || le.seq < 1)) return {ok:false};
        if (le.createdAt != null && (!isFiniteNumber(le.createdAt) || le.createdAt <= 0)) return {ok:false};
      }
    }
    // Alle Geraetekennungen, unter denen dieser Container schon uebergeben/
    // uebernommen hat - hartes Merkmal gegen die Uebernahme eigener Dateien,
    // auch wenn die aktuelle Geraetekennung wechselt. Wird nie still verdraengt;
    // die Obergrenze ist eine Notgrenze (dann schlaegt die naechste Uebergabe
    // kontrolliert fehl statt Schutzinformation zu verlieren).
    if (raw.knownDeviceIds != null) {
      if (raw.schema < 3 || !Array.isArray(raw.knownDeviceIds) || raw.knownDeviceIds.length > 1000) return {ok:false};
      for (var di = 0; di < raw.knownDeviceIds.length; di++) {
        if (!identH(raw.knownDeviceIds[di])) return {ok:false};
      }
    }
    if ((raw.handoffSeq != null || raw.handoffLog != null || raw.knownDeviceIds != null) && raw.schema < 3) return {ok:false};
    var out = { schema: raw.schema, current: null, history: raw.history.slice() };
    if (raw.transfer != null) out.transfer = clone(raw.transfer);
    if (raw.handoffSeq != null) out.handoffSeq = raw.handoffSeq;
    if (raw.handoffLog != null) out.handoffLog = clone(raw.handoffLog);
    if (raw.knownDeviceIds != null) out.knownDeviceIds = raw.knownDeviceIds.slice();
    if (raw.current) {
      out.current = {
        startedAt: raw.current.startedAt,
        counts: raw.current.counts,
        completed: raw.current.completed,
        autoZero: isPlainObject(raw.current.autoZero) ? raw.current.autoZero : {}
      };
      if (raw.current.scope != null) out.current.scope = raw.current.scope;
    }
    return { ok: true, container: out };
  }

  // Rueckwaertskompatibler Name: Container oder null (verworfen bei Verletzung
  // der Integritaetsregeln oder unbekannter zukuenftiger Schema-Version).
  function normalizeContainer(raw) {
    var v = validateContainer(raw);
    return v.ok ? v.container : null;
  }

  // Erkennt einen Übergabe-Datensatz der alten Google-Fassung (Schema < 3).
  // 'owned' war schon vorher bearbeitbar -> Marker entfernen, als normaler
  // Arbeitsstand weiterführen. Jede andere Betriebsart ('sent'/'sending'/
  // 'receiving') bleibt nur lesbar: der rohe Alt-Datensatz wird zurückgegeben,
  // damit die App eine Sicherung mit verständlichem Hinweis anbieten kann.
  // Gibt { changed, legacy } zurück und mutiert parsed nur bei changed.
  function migrateLegacyTransfer(parsed) {
    if (!isPlainObject(parsed) || parsed.transfer == null) return { changed: false, legacy: null };
    if (!isFiniteNumber(parsed.schema) || parsed.schema >= 3) return { changed: false, legacy: null };
    var legacy = parsed.transfer;
    var owned = isPlainObject(legacy) && legacy.mode === 'owned';
    delete parsed.transfer;
    parsed.schema = 3;
    return { changed: true, legacy: owned ? null : legacy };
  }

  // status: 'ok' | 'migrated' | 'fresh' | 'corrupt' | 'unreadable' | 'locked' | 'transfer-legacy'
  // opts.key: anderer Speicherschluessel (z. B. DAILY_KEY). Nur der Standard-
  // Schluessel (Wocheninventur) liest und migriert den 0.1.0-Alt-Key.
  function readState(storage, now, opts) {
    now = now || Date.now();
    var key = (opts && opts.key) || STORE_KEY;

    var g2 = tryGet(storage, key);
    if (!g2.ok) return { status: 'unreadable', error: g2.error, container: null };
    if (g2.value != null && g2.value !== '') {
      var parsed;
      try { parsed = JSON.parse(g2.value); }
      catch (e) { return { status: 'corrupt', key: key, raw: g2.value, container: null }; }
      var legacyMig = migrateLegacyTransfer(parsed);
      var v = validateContainer(parsed);
      if (v.future) {
        return {
          status: 'locked', key: key, raw: g2.value, schema: v.schema, container: null,
          message: 'Die Daten wurden mit einer neueren App-Version (Schema ' + v.schema +
            ') geschrieben. Bitte die App aktualisieren. Es wird nichts ueberschrieben.'
        };
      }
      if (!v.ok) return { status: 'corrupt', key: key, raw: g2.value, container: null };
      if (legacyMig.legacy != null) {
        // Nur-lesbarer Alt-Übergabestand: die gespeicherten Bytes bleiben
        // unangetastet, bis der Nutzer bewusst sichert und neu beginnt.
        var rawLegacy;
        try { rawLegacy = JSON.stringify(legacyMig.legacy); } catch (e) { rawLegacy = ''; }
        return { status: 'transfer-legacy', container: v.container, legacyTransfer: legacyMig.legacy, legacyTransferRaw: rawLegacy, needsWrite: false };
      }
      // Ältere Container ohne handoffSeq heilen (Sequenz aus transfer/Log ableiten).
      var floor = handoffFloor(v.container);
      var needsWrite = legacyMig.changed;
      if (floor > ((isFiniteNumber(v.container.handoffSeq) && v.container.handoffSeq >= 0) ? v.container.handoffSeq : 0)) {
        v.container.handoffSeq = floor;
        needsWrite = true;
      }
      return { status: 'ok', container: v.container, needsWrite: needsWrite };
    }

    if (key !== STORE_KEY) return { status: 'fresh', container: freshContainer(), needsWrite: false };

    var gl = tryGet(storage, LEGACY_KEY);
    if (!gl.ok) return { status: 'unreadable', error: gl.error, container: null };
    if (gl.value != null && gl.value !== '') {
      var lp;
      try { lp = JSON.parse(gl.value); }
      catch (e) { return { status: 'corrupt', key: LEGACY_KEY, raw: gl.value, container: null }; }
      var mig = migrateLegacy(lp, now);
      if (!mig) return { status: 'corrupt', key: LEGACY_KEY, raw: gl.value, container: null };
      return { status: 'migrated', container: mig, needsWrite: true };
    }

    return { status: 'fresh', container: freshContainer(), needsWrite: false };
  }

  // Schreibt genau einen Schluessel (atomar) und liest ihn zur Bestaetigung zurueck.
  // Der Alt-Key wird nie geloescht: er bleibt als Sicherung bestehen.
  // error-Werte: 'invalid' | 'serialize' | 'quota' | 'write' | 'verify' | 'uncertain'
  //   'verify'    = Ergebnis eindeutig: es wurde NICHTS gespeichert.
  //   'uncertain' = setItem war erfolgreich, die Rueckverifikation aber nicht
  //                 durchfuehrbar -> Ausgang UNGEWISS (moeglicherweise gespeichert).
  // key: optionaler Speicherschluessel (Standard: Wocheninventur STORE_KEY).
  function writeState(storage, container, key) {
    key = key || STORE_KEY;
    var check = validateContainer(container);
    if (!check.ok) {
      return { ok: false, error: 'invalid', message: 'Interner Zustand ungueltig - nicht gespeichert.' };
    }
    var json;
    try { json = JSON.stringify(container); }
    catch (e) { return { ok: false, error: 'serialize', message: 'Daten konnten nicht gespeichert werden.' }; }
    try {
      storage.setItem(key, json);
    } catch (e) {
      return {
        ok: false,
        error: isQuota(e) ? 'quota' : 'write',
        message: isQuota(e) ? 'Speicher voll - nichts gespeichert.' : 'Speichern fehlgeschlagen - nichts gespeichert.'
      };
    }
    var back;
    try { back = storage.getItem(key); }
    catch (e) {
      return {
        ok: false, error: 'uncertain', uncertain: true,
        message: 'Speicherausgang ungewiss - bitte App neu starten. Die Aenderung ist moeglicherweise gespeichert.'
      };
    }
    if (back !== json) {
      return { ok: false, error: 'verify', message: 'Speichern nicht bestaetigt - nichts gespeichert.' };
    }
    return { ok: true, bytes: json.length };
  }

  function writeUi(storage, ui) {
    try { storage.setItem(UI_KEY, JSON.stringify(ui || {})); return { ok: true }; }
    catch (e) { return { ok: false, error: String(e) }; }
  }

  function readUi(storage) {
    try {
      var raw = storage.getItem(UI_KEY);
      if (!raw) return {};
      var v = JSON.parse(raw);
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch (e) { return {}; }
  }

  // ---------------------------------------------------------------------------
  // Fortschritt und Archiv-Snapshots
  // ---------------------------------------------------------------------------
  function areaProducts(area, products) {
    var cats = area.categories || [];
    return products.filter(function (p) {
      if (Array.isArray(p.areas)) return !area.disabled && p.areas.indexOf(area.id) !== -1;
      return (area.excludedIds || []).indexOf(p.id) === -1 &&
        (cats.indexOf(p.category) !== -1 || (area.includedIds || []).indexOf(p.id) !== -1);
    });
  }

  // Zaehlt nur aktive Bereiche: 5 von 5 abgeschlossen = 100 %.
  function overallProgress(areas, completed) {
    completed = completed || {};
    var active = areas.filter(function (a) { return !a.disabled; });
    var done = active.filter(function (a) { return !!completed[a.id]; }).length;
    return { done: done, total: active.length, percent: active.length ? Math.round(done / active.length * 100) : 0 };
  }

  // 0.2.8: Einheitenwechsel eines Artikels (product.unitChange, z. B. kg -> Stk.).
  // Eine von Hand gespeicherte Zaehlung mit aelterer Verpackungsversion wurde in
  // der frueheren Einheit erfasst. Rueckgabe: diese Einheit (z. B. 'kg') oder null.
  // Automatische Nullen (manual:false) sind in jeder Einheit 0 und gelten normal.
  function legacyUnitOf(product, entry) {
    var u = product && product.unitChange;
    if (!u || !isPlainObject(entry) || !entry.counted || !entry.manual) return null;
    var v = isFiniteNumber(entry.packageVersion) ? entry.packageVersion : 1;
    return v < u.version ? String(u.unit) : null;
  }

  // Baut einen unveraenderlichen Snapshot: reine Primitivwerte, keine Referenz
  // auf den laufenden Zustand.
  function buildHistoryEntry(current, opts) {
    var areas = opts.areas;
    var products = opts.products;
    var now = opts.now || Date.now();
    var counts = (current && current.counts) || {};
    var completed = (current && current.completed) || {};
    var activeAreas = areas.filter(function (a) { return !a.disabled; });

    var areaStatus = activeAreas.map(function (a) {
      var ps = areaProducts(a, products);
      // 0.2.8: alte Zaehlung in der frueheren Einheit gilt als offen ("neu zaehlen").
      var counted = ps.filter(function (p) {
        var e = counts[a.id + ':' + p.id];
        return e && e.counted && !legacyUnitOf(p, e);
      }).length;
      return { id: a.id, name: a.name, completed: !!completed[a.id] && counted === ps.length, total: ps.length, counted: counted };
    });
    var complete = areaStatus.length > 0 && areaStatus.every(function (s) { return s.completed; });

    var items = [];
    products.forEach(function (p) {
      var perArea = [];
      var total = 0;
      var anyCounted = false;
      var legacy = {};
      activeAreas.forEach(function (a) {
        // Preserve existing counts even when an update removes this area assignment.
        var e = counts[a.id + ':' + p.id];
        if (!e) return;
        var t = Number(e.total) || 0;
        var row = {
          areaId: a.id, areaName: a.name, total: t, counted: !!e.counted,
          manual: !!e.manual, values: clone(e.values || {}), rest: Number(e.rest) || 0
        };
        // Optional (Weekly + Daily): die damals an diesem Lagerort angebotenen
        // Verpackungen (Schluessel, Label, Faktor) als unabhaengige Kopie.
        if (opts.packagesAt) row.packages = clone(opts.packagesAt(p, a.id) || []);
        // Optional (Weekly + Daily, 0.2.7): nachvollziehbare Teilzaehlungen.
        if (Array.isArray(e.parts)) row.parts = clone(e.parts);
        // 0.2.8: alte Zaehlung in der frueheren Einheit - mit dieser Einheit
        // archivieren und NICHT in die Summe der aktuellen Einheit einrechnen.
        var lu = legacyUnitOf(p, e);
        if (lu) { row.unit = lu; row.legacyUnit = true; }
        // 0.2.9: Verpackungsversion der Zaehlung (nur bei versionierten Artikeln),
        // damit die Archiv-Aufschluesselung aeltere Verpackungsgroessen erkennt.
        if (p.packageVersion) row.packageVersion = isFiniteNumber(e.packageVersion) ? e.packageVersion : null;
        perArea.push(row);
        if (e.counted) {
          anyCounted = true;
          if (lu) legacy[lu] = safeAdd(legacy[lu] || 0, t);
          else total = safeAdd(total, t);
        }
      });
      if (anyCounted) {
        var item = {
          id: p.id, articleNumber: typeof p.articleNumber === 'string' ? p.articleNumber : p.id, name: p.name, category: p.category, baseUnit: p.baseUnit,
          total: total, areas: perArea
        };
        // Optional: vollstaendige damalige Verpackungsdefinition inkl. Ortsbindung.
        if (opts.packagesAt) item.packages = clone(p.packages || []);
        // 0.2.9: Lagerorte, an denen der Artikel in dieser Inventur vorgesehen war
        // (auch ungezaehlte) - fuer die Aufschluesselung im Archiv.
        item.areaIds = activeAreas.filter(function (a) { return areaProducts(a, [p]).length; }).map(function (a) { return a.id; });
        if (p.packageVersion) item.packageVersion = p.packageVersion;
        var lus = Object.keys(legacy);
        if (lus.length) item.legacyTotals = lus.map(function (u) { return { unit: u, total: legacy[u] }; });
        items.push(item);
      }
    });

    var categories = {};
    items.forEach(function (it) {
      if (!categories[it.category]) categories[it.category] = { category: it.category, itemCount: 0 };
      categories[it.category].itemCount++;
    });

    var entry = {
      id: 'inv_' + ((current && current.startedAt) || now) + '_' + now,
      startedAt: (current && current.startedAt) || now,
      archivedAt: now,
      complete: complete,
      appVersion: opts.appVersion || '',
      areas: areaStatus,
      items: items,
      categories: Object.keys(categories).map(function (k) { return categories[k]; }),
      itemCount: items.length
    };
    // Nur die taegliche Inventur markiert ihre Eintraege; Eintraege ohne Art
    // gelten wie bisher als Wocheninventur.
    if (opts.inventoryType) entry.inventoryType = opts.inventoryType;
    // Optional (Weekly + Daily, 0.2.7): Artikelauswahl dieser Inventur.
    var scope = (current && current.scope) || opts.scope;
    if (scope) entry.scope = clone(scope);
    return entry;
  }

  // ---------------------------------------------------------------------------
  // 0.2.9: Aufschluesselung eines archivierten Artikels je Lagerort (nur Lesen).
  // entry/item: Archiv-Snapshot (buildHistoryEntry). opts (optional, fuer aeltere
  // Eintraege ohne gespeicherte Angaben):
  //   fallbackAreas(item) -> {ids:[...], exact:boolean} | null
  //   fallbackPackages(item, areaId) -> [{key,label,factor}] | null (heutiger Katalog)
  // Ergebnis: {rows:[{areaId, areaName, state, packs:[{key,label,factor,count}],
  //   rest, total, unit, olderPackages?}], areasFromCatalog, packagesFromCatalog,
  //   olderPackages}  (olderPackages: Zaehlung mit aelterer Verpackungsversion,
  //   Groessen werden dann nicht angegeben)
  // state: 'counted' | 'auto' (beim Abschliessen automatisch 0) | 'legacy'
  //   (alte Zaehlung in frueherer Einheit) | 'open' (nicht gezaehlt).
  // Mehrfachzaehlungen erscheinen zusammengefasst (values/rest sind die Summe).
  // ---------------------------------------------------------------------------
  function historyBreakdown(entry, item, opts) {
    opts = opts || {};
    var areaList = (entry && Array.isArray(entry.areas)) ? entry.areas : [];
    var rowsById = {};
    (item.areas || []).forEach(function (r) { if (r && typeof r.areaId === 'string') rowsById[r.areaId] = r; });
    var assigned = null, areasFromCatalog = false;
    if (Array.isArray(item.areaIds)) assigned = item.areaIds.slice();
    else if (typeof opts.fallbackAreas === 'function') {
      var fb = opts.fallbackAreas(item);
      if (fb && Array.isArray(fb.ids)) { assigned = fb.ids.slice(); areasFromCatalog = !fb.exact; }
    }
    var wanted = {};
    (assigned || []).forEach(function (id) { wanted[id] = true; });
    Object.keys(rowsById).forEach(function (id) { wanted[id] = true; });
    // Reihenfolge: Lagerorte der Inventur, danach evtl. weitere gespeicherte Zeilen.
    var order = [];
    areaList.forEach(function (a) { if (a && wanted[a.id] && order.indexOf(a.id) === -1) order.push(a.id); });
    (item.areas || []).forEach(function (r) { if (r && wanted[r.areaId] && order.indexOf(r.areaId) === -1) order.push(r.areaId); });
    // Lagerorte nur aus dem heutigen Katalog, die diese Inventur gar nicht hatte, entfallen.
    var nameOf = function (id) {
      var a = areaList.filter(function (x) { return x && x.id === id; })[0];
      if (a && typeof a.name === 'string') return a.name;
      var r = rowsById[id];
      return r && typeof r.areaName === 'string' ? r.areaName : id;
    };
    var packagesFromCatalog = false, olderPackages = false;
    var rows = order.map(function (areaId) {
      var r = rowsById[areaId];
      var base = { areaId: areaId, areaName: nameOf(areaId), packs: [], rest: 0, total: 0, unit: item.baseUnit };
      if (!r || !r.counted) { base.state = 'open'; return base; }
      base.total = Number(r.total) || 0;
      if (r.legacyUnit) { base.state = 'legacy'; base.unit = r.unit || item.baseUnit; return base; }
      if (!r.manual && !base.total) { base.state = 'auto'; return base; }
      base.state = 'counted';
      base.rest = Number(r.rest) || 0;
      var list = null;
      if (Array.isArray(r.packages)) list = r.packages;
      else if (Array.isArray(item.packages)) list = item.packages.filter(function (pk) { return !Array.isArray(pk.areas) || pk.areas.indexOf(areaId) !== -1; });
      var values = isPlainObject(r.values) ? r.values : {};
      var keys = Object.keys(values).filter(function (k) { return Number(values[k]); });
      var findIn = function (arr, k) { return (arr || []).filter(function (pk) { return pk && pk.key === k; })[0]; };
      var catalog = null;
      if (keys.some(function (k) { return !findIn(list, k) && !findIn(item.packages, k); }) && typeof opts.fallbackPackages === 'function') {
        catalog = opts.fallbackPackages(item, areaId);
      }
      var ordered = [];
      [list, item.packages, catalog].forEach(function (arr) {
        (arr || []).forEach(function (pk) { if (pk && keys.indexOf(pk.key) !== -1 && ordered.indexOf(pk.key) === -1) ordered.push(pk.key); });
      });
      keys.forEach(function (k) { if (ordered.indexOf(k) === -1) ordered.push(k); });
      // Zaehlung mit einer aelteren Verpackungsversion (z. B. 11984 Flasche 1,2 kg
      // statt heute 900 g): Anzahl und Bezeichnung zeigen, aber keine (heutige)
      // Groesse; maszgeblich ist die gespeicherte Summe.
      var older = isFiniteNumber(item.packageVersion) && r.packageVersion !== item.packageVersion;
      if (older && keys.length) { base.olderPackages = true; olderPackages = true; }
      base.packs = ordered.map(function (k) {
        var pk = findIn(list, k) || findIn(item.packages, k);
        if (!pk && catalog) { pk = findIn(catalog, k); if (pk) packagesFromCatalog = true; }
        return { key: k, label: pk && typeof pk.label === 'string' ? pk.label : k, factor: !older && pk && isFiniteNumber(pk.factor) ? pk.factor : null, count: Number(values[k]) };
      });
      return base;
    });
    return { rows: rows, areasFromCatalog: areasFromCatalog, packagesFromCatalog: packagesFromCatalog, olderPackages: olderPackages };
  }

  // Gibt einen NEUEN Container zurueck (current = null, Eintrag angehaengt).
  // Schuetzt gegen versehentliches Doppel-Archivieren (Doppelklick).
  function archiveCurrent(container, opts) {
    var c = normalizeContainer(container) || freshContainer();
    if (!c.current) return { ok: false, error: 'empty', container: c };
    var now = (opts && opts.now) || Date.now();

    var last = c.history[c.history.length - 1];
    if (last && last.startedAt === c.current.startedAt && (now - last.archivedAt) < 4000) {
      return { ok: true, duplicate: true, container: c, entry: last };
    }

    var entry;
    try {
      entry = buildHistoryEntry(c.current, {
        areas: opts.areas, products: opts.products, now: now, appVersion: opts.appVersion,
        inventoryType: opts.inventoryType, packagesAt: opts.packagesAt, scope: opts.scope
      });
    } catch (e) {
      return {
        ok: false, error: 'overflow', container: c,
        message: 'Archiv konnte nicht berechnet werden: ' + (e && e.message ? e.message : e)
      };
    }
    var nextContainer = { schema: c.schema, current: null, history: c.history.concat([entry]) };
    // Sequenz vor dem Entfernen von transfer sichern (auch bei älteren Containern).
    var floor = handoffFloor(c);
    if (floor > 0) nextContainer.handoffSeq = floor;
    if (c.handoffLog != null) nextContainer.handoffLog = c.handoffLog;
    if (c.knownDeviceIds != null) nextContainer.knownDeviceIds = c.knownDeviceIds;
    return { ok: true, entry: entry, container: nextContainer };
  }

  var Core = {
    LEGACY_KEY: LEGACY_KEY,
    STORE_KEY: STORE_KEY,
    UI_KEY: UI_KEY,
    DAILY_KEY: DAILY_KEY,
    WEEKLY_DAILY_KEY: WEEKLY_DAILY_KEY,
    SCHEMA: SCHEMA,
    DAY_MS: DAY_MS,
    clone: clone,
    freshCurrent: freshCurrent,
    freshContainer: freshContainer,
    handoffFloor: handoffFloor,
    MAX_TOTAL: MAX_TOTAL,
    parseGermanNumber: parseGermanNumber,
    formatGermanNumber: formatGermanNumber,
    formatForInput: formatForInput,
    computeTotal: computeTotal,
    migrateLegacy: migrateLegacy,
    migrateLegacyTransfer: migrateLegacyTransfer,
    normalizeContainer: normalizeContainer,
    validateContainer: validateContainer,
    readState: readState,
    writeState: writeState,
    readUi: readUi,
    writeUi: writeUi,
    validateScope: validateScope,
    areaProducts: areaProducts,
    legacyUnitOf: legacyUnitOf,
    overallProgress: overallProgress,
    buildHistoryEntry: buildHistoryEntry,
    historyBreakdown: historyBreakdown,
    archiveCurrent: archiveCurrent
  };

  if (typeof module === 'object' && module.exports) module.exports = Core;
  else global.InvCore = Core;
})(typeof self !== 'undefined' ? self : this);

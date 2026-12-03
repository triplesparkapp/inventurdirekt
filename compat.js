/*
 * compat.js - bewusst in ES5 gehalten. Laeuft als erstes Skript und prueft, ob
 * die (ggf. sehr alte) Android-System-WebView die noetigen Kernfunktionen bietet.
 * Fehlt etwas Essenzielles, zeigt diese Datei einen verstaendlichen Hinweis statt
 * einer still zerbrochenen Oberflaeche.
 */
(function () {
  'use strict';
  var missing = [];

  function isQuotaLike(e) {
    return !!e && (e.name === 'QuotaExceededError' ||
      e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);
  }

  // Der localStorage-Accessor selbst kann werfen (z. B. Speicher gesperrt).
  // Sichere Referenz besorgen, dann pruefen, ob die API ueberhaupt vorhanden ist.
  var ls = null;
  try { ls = window.localStorage; } catch (e) { ls = null; }
  if (!ls || typeof ls.getItem !== 'function' || typeof ls.setItem !== 'function' ||
      typeof ls.removeItem !== 'function') {
    missing.push('lokaler Speicher');
  } else {
    try {
      ls.setItem('__inv_probe', '1');
      ls.removeItem('__inv_probe');
    } catch (e) {
      // Speicher vorhanden, aber Schreiben scheitert (voll oder gesperrt). Das ist
      // KEIN WebView-Kompatibilitaetsfehler: bestehende Daten bleiben lesbar,
      // die App meldet den Zustand separat ueber ihren Speicher-Banner.
      window.__INV_STORAGE_WRITE_BLOCKED = isQuotaLike(e) ? 'quota' : 'denied';
    }
  }

  if (!window.JSON || typeof JSON.parse !== 'function') missing.push('JSON');
  if (typeof window.Promise !== 'function') missing.push('Promise');
  if (!window.Intl || typeof Intl.NumberFormat !== 'function') missing.push('Zahlen-/Datumsformat (Intl)');
  if (typeof Object.keys !== 'function' || typeof Object.assign !== 'function') missing.push('Object-Grundfunktionen');
  if (!Array.prototype.forEach || !Array.prototype.filter || !Array.prototype.map || !Array.prototype.indexOf) missing.push('Array-Grundfunktionen');

  try {
    var d = document.createElement('dialog');
    if (typeof d.showModal !== 'function' || typeof d.close !== 'function') missing.push('Dialogfenster (<dialog>)');
  } catch (e) { missing.push('Dialogfenster (<dialog>)'); }

  // Ganz alte Chromium-Versionen haben zwar Promise/<dialog>, koennen aber die
  // Syntax von app.js/core.js nicht parsen. Geprueft wird genau das, was diese
  // Dateien tatsaechlich verwenden: Pfeilfunktionen, Template-Strings, const/let,
  // Destructuring mit Default, Objekt-/Array-Spread, for..of, Kurzschreibweisen.
  // (Optional Chaining / ?? / ??= werden vom App-Code nicht benutzt und daher
  // bewusst nicht verlangt, um keinen falschen Hinweis auszuloesen.)
  var syntaxOk = !!window.__INV_SYNTAX_OK;
  if (!syntaxOk) missing.push('neuere JavaScript-Sprachfunktionen');

  if (!missing.length) return;

  window.__INV_UNSUPPORTED = missing;

  function render() {
    var box = document.createElement('div');
    box.setAttribute('style',
      'position:fixed;left:0;top:0;right:0;bottom:0;z-index:99999;overflow:auto;' +
      'background:#f5f7fb;color:#102a56;padding:28px 22px;' +
      'font:16px/1.5 Arial,Helvetica,sans-serif;');
    if (missing.length === 1 && missing[0] === 'lokaler Speicher') {
      box.innerHTML = '<h1 style="font-size:22px;margin:0 0 12px">Lokaler Speicher nicht verfügbar</h1>' +
        '<p>Der Zugriff auf den Gerätespeicher ist gesperrt oder deaktiviert. Die Inventur kann deshalb nicht geladen oder gespeichert werden.</p>' +
        '<p>Bitte den Speicherzugriff in den Geräte- oder Browsereinstellungen prüfen. Vorhandene Inventurdaten wurden nicht überschrieben.</p>';
      var retry = document.createElement('button');
      retry.type = 'button';retry.textContent = 'Erneut prüfen';
      retry.addEventListener('click', function () { window.location.reload(); });
      box.appendChild(retry);
      if (document.body) document.body.appendChild(box);
      return;
    }
    box.innerHTML =
      '<h1 style="font-size:22px;margin:0 0 12px">Aktualisierung noetig</h1>' +
      '<p style="margin:0 0 12px">Diese Version der <strong>Android System WebView</strong> ist zu alt ' +
      'fuer die Inventur-App. Es fehlen folgende Funktionen:</p>' +
      '<ul style="margin:0 0 12px 18px;padding:0"><li>' + missing.join('</li><li>') + '</li></ul>' +
      '<p style="margin:0 0 12px">Bitte im Play Store <strong>&bdquo;Android System WebView&ldquo;</strong> und ' +
      '<strong>&bdquo;Google Chrome&ldquo;</strong> aktualisieren und die App neu starten.</p>' +
      '<p style="margin:0;color:#667085">Bereits erfasste Daten bleiben auf dem Geraet gespeichert.</p>';
    if (document.body) document.body.appendChild(box);
  }

  if (document.body) render();
  else if (document.addEventListener) document.addEventListener('DOMContentLoaded', render, false);
  else window.onload = render;
})();

/*
 * Boot-Absicherung: Faellt app.js/core.js wegen zu neuer Syntax o. ae. beim
 * Laden aus, wuerde die Oberflaeche still leer bleiben. Dieser Wachhund zeigt
 * dann denselben verstaendlichen Hinweis.
 */
(function () {
  'use strict';
  var shown = false;
  function booted() { return !!window.__INV_BOOTED || !!window.__INV_UNSUPPORTED; }
  function showBootHint() {
    if (shown || booted()) return;
    shown = true;
    var box = document.createElement('div');
    box.setAttribute('style',
      'position:fixed;left:0;top:0;right:0;bottom:0;z-index:99999;overflow:auto;' +
      'background:#f5f7fb;color:#102a56;padding:28px 22px;font:16px/1.5 Arial,Helvetica,sans-serif;');
    box.innerHTML =
      '<h1 style="font-size:22px;margin:0 0 12px">App konnte nicht geladen werden</h1>' +
      '<p style="margin:0 0 12px">Vermutlich ist die <strong>Android System WebView</strong> zu alt. ' +
      'Bitte im Play Store &bdquo;Android System WebView&ldquo; und &bdquo;Google Chrome&ldquo; ' +
      'aktualisieren und die App neu starten.</p>' +
      '<p style="margin:0;color:#667085">Bereits erfasste Daten bleiben auf dem Geraet gespeichert.</p>';
    if (document.body) document.body.appendChild(box);
  }
  if (window.addEventListener) {
    window.addEventListener('error', function () { setTimeout(showBootHint, 0); }, false);
  }
  setTimeout(showBootHint, 4000);
})();

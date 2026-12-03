/*
 * theme.js - laeuft als erstes Skript, damit die Farbwahl vor dem ersten
 * Zeichnen steht (kein Aufblitzen). Bewusst ES5.
 *
 * Gespeicherte Auswahl (invtest-theme-v1): 'system' | 'light' | 'dark'.
 * 'system' folgt der Android-/Browser-Einstellung; die Android-App meldet den
 * Systemzustand spaeter zusaetzlich ueber window.__invSetSystemDark().
 */
(function (root) {
  'use strict';

  var KEY = 'invtest-theme-v1';
  var VALID = ['system', 'light', 'dark'];

  function readPref(storage) {
    try {
      var v = storage.getItem(KEY);
      return VALID.indexOf(v) !== -1 ? v : 'system';
    } catch (e) {
      return 'system';
    }
  }

  function writePref(storage, pref) {
    if (VALID.indexOf(pref) === -1) pref = 'system';
    try { storage.setItem(KEY, pref); return true; } catch (e) { return false; }
  }

  // Loest die konkrete Darstellung auf: 'light' | 'dark'.
  function resolveTheme(pref, systemDark) {
    if (pref === 'light') return 'light';
    if (pref === 'dark') return 'dark';
    return systemDark ? 'dark' : 'light';
  }

  var api = { KEY: KEY, VALID: VALID, readPref: readPref, writePref: writePref, resolveTheme: resolveTheme };

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
    return;
  }

  root.InvTheme = api;

  // Sofort anwenden (Browser/WebView).
  try {
    var storage = null;
    try { storage = root.localStorage; } catch (e) { storage = null; }
    var pref = storage ? readPref(storage) : 'system';
    var systemDark = false;
    try {
      systemDark = !!(root.matchMedia && root.matchMedia('(prefers-color-scheme: dark)').matches);
    } catch (e) {}
    var resolved = resolveTheme(pref, systemDark);
    var el = document.documentElement;
    el.setAttribute('data-theme', resolved);
    el.setAttribute('data-theme-pref', pref);
  } catch (e) {}
})(typeof window !== 'undefined' ? window : this);

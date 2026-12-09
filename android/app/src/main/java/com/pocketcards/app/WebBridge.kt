package com.pocketcards.app

/**
 * Script the app runs in every Pocket Cards page before the page's own code. It gives the
 * page `window.PocketCardsNative` (see src/lib/client/native.ts in the web app) and makes the
 * browser features a WebView lacks (share sheet, printing) work through the app.
 * `__pcHost` is the message channel the app registers for the site's origin only.
 */
internal const val BRIDGE_SCRIPT = """
(function () {
  if (window.PocketCardsNative || !window.__pcHost) return;
  var host = window.__pcHost;
  function send(o) { try { host.postMessage(JSON.stringify(o)); } catch (e) {} }
  window.PocketCardsNative = {
    share: function (title, text, url) { send({ t: "share", title: String(title || ""), text: String(text || ""), url: String(url || "") }); },
    print: function () { send({ t: "print" }); },
    haptic: function (kind) { send({ t: "haptic", kind: String(kind || "light") }); },
    setTilt: function (on) { send({ t: "tilt", on: !!on }); },
    unreachable: function () { send({ t: "unreachable" }); }
  };
  try {
    Object.defineProperty(navigator, "share", { configurable: true, value: function (d) {
      d = d || {};
      send({ t: "share", title: String(d.title || ""), text: String(d.text || ""), url: String(d.url || "") });
      return Promise.resolve();
    } });
  } catch (e) {}
  window.print = function () { send({ t: "print" }); };
  if (document.documentElement) document.documentElement.setAttribute("data-native", "android");
})();
"""

/**
 * Back gesture, step one: if a sheet or dialog is open, close it the way Escape does.
 * Returns how many were open (0 means: nothing to close, go back in history instead).
 */
internal const val CLOSE_OVERLAY_SCRIPT = """
(function () {
  var open = [].slice.call(document.querySelectorAll('[role="dialog"],[aria-modal="true"]')).filter(function (e) { return e.getClientRects().length > 0; });
  if (!open.length) return 0;
  var target = document.activeElement && document.activeElement !== document.body ? document.activeElement : open[open.length - 1];
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true, cancelable: true }));
  return open.length;
})()
"""

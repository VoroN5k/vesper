// Inline <head> script (compile-time constant, nonce'd in app/layout.tsx) that applies the stored
// appearance before first paint, so a non-default theme does not flash. It mirrors
// parseAppearance() with literal allowlists; anything else keeps the defaults set on <html>.
export const APPEARANCE_BOOT_SCRIPT = `(function () {
  try {
    var a = JSON.parse(localStorage.getItem('vesper-appearance') || '{}');
    if (!a || typeof a !== 'object') return;
    var h = document.documentElement;
    var bg = { dusk: '#0d0a1c', midnight: '#070b18', afterglow: '#140a16' };
    if (typeof a.theme === 'string' && Object.prototype.hasOwnProperty.call(bg, a.theme)) {
      h.setAttribute('data-theme', a.theme);
      var m = document.querySelector('meta[name="theme-color"]');
      if (m) m.setAttribute('content', bg[a.theme]);
    }
    if (a.wallpaper === 'pattern' || a.wallpaper === 'sky' || a.wallpaper === 'plain') {
      h.setAttribute('data-wallpaper', a.wallpaper);
    }
    if (a.twinkle === false) h.setAttribute('data-twinkle', 'off');
  } catch (e) {}
})();`;

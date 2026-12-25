/* SPDX-License-Identifier: Apache-2.0
 * Metadata/launcher only. No service worker, RPC, session or telemetry cache.
 * Increment the PWA asset revision (v=1 in app.html, manifest, templates and
 * this file) together when changing static app assets in a future release. */
'use strict';
(() => {
 const base = '/luci-static/nightfall-relay/';
 const entry = '/cgi-bin/luci/admin/status/nightfall-relay';
 const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
 const root = document.documentElement;
 if (root.classList.contains('nr-pwa-initialized')) return;
 root.classList.add('nr-pwa-initialized');
 const launcher = root.classList.contains('nr-pwa-launcher');
 const ru = /^ru(?:-|$)/i.test(launcher ? navigator.language : root.lang);
 function meta(name, content) {
  const q = document.head.querySelectorAll('meta[name="' + name + '"]');
  const tag = q[0] || document.createElement('meta');
  tag.name = name; tag.content = content;
  if (!tag.parentNode) document.head.append(tag);
  for (const other of Array.from(q).slice(1)) other.remove();
 }
 function link(rel, href, sizes) {
  const q = document.head.querySelectorAll('link[rel="' + rel + '"]');
  const tag = q[0] || document.createElement('link');
  tag.rel = rel; tag.href = href;
  if (sizes) tag.setAttribute('sizes', sizes);
  else tag.removeAttribute('sizes');
  if (!tag.parentNode) document.head.append(tag);
  for (const other of Array.from(q).slice(1)) other.remove();
 }
 if (launcher) {
  root.lang = ru ? 'ru' : 'en';
  document.getElementById('nr-app-ru').hidden = !ru;
  document.getElementById('nr-app-en').hidden = ru;
  // Older iOS can remember the launcher rather than manifest start_url.
  // Only an installed standalone window auto-opens the fixed, authorized LuCI route.
  if (standalone) { location.replace(entry); return; }
  let pending = null;
  const button = document.getElementById(ru ? 'nr-install-ru' : 'nr-install-en');
  addEventListener('beforeinstallprompt', e => {
   e.preventDefault(); pending = e; button.hidden = false;
  });
  button.addEventListener('click', async () => {
   if (!pending) return;
   const event = pending; pending = null; button.hidden = true;
   try { await event.prompt(); } catch (_) { /* browser menu remains available */ }
  });
  addEventListener('appinstalled', () => { pending = null; button.hidden = true; });
  return;
 }
 // Runs only in the Relay view or the explicitly selected Relay theme. Do not
 // replace auth, cookies, navigation or native LuCI login behavior.
 const dashboard = document.querySelector('[data-nr-web-app]');
 link('manifest', base + 'manifest.json?v=1');
 link('apple-touch-icon', base + 'relay_180.png?v=1', '180x180');
 meta('theme-color', '#0067c0');
 meta('mobile-web-app-capable', 'yes');
 meta('apple-mobile-web-app-capable', 'yes');
 meta('apple-mobile-web-app-title', 'Nightfall Relay');
 // Native login/other LuCI pages retain their viewport; the dashboard already
 // pads its full-screen dialogs for notches and the home indicator.
 if (dashboard) {
  meta('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
  meta('apple-mobile-web-app-status-bar-style', 'black-translucent');
  root.classList.add('nr-pwa-dashboard');
  const p = document.createElement('link');
  p.rel = 'stylesheet'; p.href = base + 'pwa.css?v=1'; document.head.append(p);
  dashboard.hidden = standalone;
 }
})();

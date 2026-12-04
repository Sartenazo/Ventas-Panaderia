// Service worker: la app funciona sin cobertura y recibe archivos compartidos (listas de la panadería).
const VERSION = 'ventas-panaderia-v2';
const ARCHIVOS = ['./', 'index.html', 'styles.css', 'db.js', 'app.js', 'manifest.webmanifest',
  'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
importScripts('db.js');

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== VERSION).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Gmail / WhatsApp > Compartir > Ventas: se guarda el archivo y se abre la app
  if (e.request.method === 'POST' && url.origin === self.location.origin && url.pathname.endsWith('/compartir')) {
    e.respondWith((async () => {
      try {
        const fd = await e.request.formData();
        const f = fd.get('archivo');
        if (f && typeof f.text === 'function') await BD.guardar('archivoCompartido', { nombre: f.name || '', texto: await f.text() });
      } catch (err) {}
      return Response.redirect('./index.html?compartido=1', 303);
    })());
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request.url, { cache: 'no-cache' }).then(r => {
      if (r.ok) { const copia = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copia)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});

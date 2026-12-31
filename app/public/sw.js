// Keeps a copy of the site for offline use. The network always wins, so a new release shows at the next visit.
// Other projects share this origin: only touch caches that carry this prefix.
const PREFIX = 'salaire-maroc-';
const CACHE = PREFIX + 'v1';
const FILES = [
  './', './app.js', './pension.js', './pension-rules.js', './profiles.js', './profiles-store.js',
  './style.css', './catalog.json', './icon.svg', './chevron.svg', './manifest.webmanifest',
  './icon-192.png', './icon-512.png', './icon-maskable.png',
];

self.addEventListener('install',event => {
  event.waitUntil(caches.open(CACHE)
    .then(cache => cache.addAll(FILES.map(file => new Request(file,{cache:'reload'}))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate',event => {
  event.waitUntil(caches.keys()
    .then(names => Promise.all(names.filter(name => name.startsWith(PREFIX) && name !== CACHE).map(name => caches.delete(name))))
    .then(() => self.clients.claim()));
});

async function answer(request, key) {
  const cache = await caches.open(CACHE);
  try {
    // "no-cache" asks the server whether the file changed, so old and new files never mix.
    const response = await fetch(request.url,{cache:'no-cache',credentials:'same-origin'});
    if (response.ok) await cache.put(key,response.clone());
    return response;
  } catch (error) {
    const saved = await cache.match(key);
    if (saved) return saved;
    throw error;
  }
}

const known = new Set(FILES.map(file => new URL(file,self.registration.scope).href));

self.addEventListener('fetch',event => {
  const {request} = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  url.search = '';
  url.hash = '';
  if (url.href === self.registration.scope + 'index.html') url.pathname = url.pathname.replace(/index\.html$/,'');
  if (known.has(url.href)) event.respondWith(answer(request,url.href));
});

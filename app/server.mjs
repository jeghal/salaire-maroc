import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { execFile } from 'node:child_process';

const publicFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/pension.js', ['pension.js', 'text/javascript; charset=utf-8']],
  ['/pension-rules.js', ['pension-rules.js', 'text/javascript; charset=utf-8']],
  ['/profiles.js', ['profiles.js', 'text/javascript; charset=utf-8']],
  ['/profiles-store.js', ['profiles-store.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/catalog.json', ['catalog.json', 'application/json; charset=utf-8']],
  ['/icon.svg', ['icon.svg', 'image/svg+xml']],
  ['/sw.js', ['sw.js', 'text/javascript; charset=utf-8']],
  ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json; charset=utf-8']],
  ['/icon-192.png', ['icon-192.png', 'image/png']],
  ['/icon-512.png', ['icon-512.png', 'image/png']],
  ['/icon-maskable.png', ['icon-maskable.png', 'image/png']],
  ['/apple-touch-icon.png', ['apple-touch-icon.png', 'image/png']],
  ['/chevron.svg', ['chevron.svg', 'image/svg+xml']],
]);
const lanMode = process.argv.includes('--lan');
const address = lanMode ? '0.0.0.0' : '127.0.0.1';
const port = Number(process.env.PORT ?? 8096);

function json(res, code, payload) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(payload));
}

const server = createServer(async (req,res) => {
  try {
    const route = new URL(req.url,'http://localhost').pathname;
    if (req.method !== 'GET') return json(res, 405, {error:'طريقة طلب غير مدعومة.'});
    if (route === '/health') return json(res, 200, {application:'salaire-maroc-web'});
    const file = publicFiles.get(route);
    if (!file) return json(res, 404, {error:'الصفحة غير موجودة.'});
    const [name,type] = file;
    const bytes = await readFile(new URL('public/' + name, import.meta.url));
    res.writeHead(200, {
      'Content-Type':type,
      'Cache-Control':'no-cache',
      'X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self' https://salaire.e-tice.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    });
    res.end(bytes);
  } catch {
    if (!res.headersSent && !res.destroyed) json(res, 500, {error:'حدث خطأ أثناء تحميل التطبيق.'});
    else if (!res.destroyed) res.end();
  }
});

server.on('error', error => {
  console.error('Could not start the application: ' + error.message);
  process.exitCode = 1;
});
server.listen(port,address,() => {
  const url = 'http://127.0.0.1:' + server.address().port + '/';
  console.log('Salary simulator: ' + url);
  if (lanMode) {
    for (const group of Object.values(networkInterfaces())) {
      for (const entry of group) {
        if (entry.family === 'IPv4' && !entry.internal) {
          console.log('Local network: http://' + entry.address + ':' + server.address().port + '/');
        }
      }
    }
  }
  if (process.argv.includes('--open') && process.platform === 'win32') {
    execFile('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true},()=>{});
  }
});

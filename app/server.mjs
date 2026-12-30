import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { execFile } from 'node:child_process';

const upstream = process.env.ETICE_URL ?? 'https://salaire.e-tice.com/api/simulate';
const publicFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/pension.js', ['pension.js', 'text/javascript; charset=utf-8']],
  ['/pension-rules.js', ['pension-rules.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/icon.svg', ['icon.svg', 'image/svg+xml']],
]);
const directory = JSON.parse(await readFile(new URL('data/catalog.json', import.meta.url), 'utf8'));
const slugs = new Set(directory.map(({slug}) => slug));
const lanMode = process.argv.includes('--lan');
const address = lanMode ? '0.0.0.0' : '127.0.0.1';
const port = Number(process.env.PORT ?? 8096);
const defaults = new Map();

function json(res, code, payload) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(payload));
}

async function body(req) {
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 4096) return null;
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

function normalizeInput(data) {
  if (!data || !slugs.has(data.slug) || !data.input ||
      typeof data.input !== 'object' || Array.isArray(data.input)) return null;
  const entries = Object.entries(data.input);
  if (entries.length > 24 || entries.some(([key, value]) =>
    !/^[a-z][a-z0-9]{0,29}$/i.test(key) ||
    !['number', 'string'].includes(typeof value) ||
    !/^\d{1,6}$/.test(String(value)))) return null;
  return { slug: data.slug, lang: 'ar', input: Object.fromEntries(entries.map(([k,v])=>[k,String(v)])) };
}

async function simulate(req, res) {
  if (!req.headers['content-type']?.startsWith('application/json') ||
      Number(req.headers['content-length']) > 4096) {
    return json(res, 400, {error:'طلب المحاكاة غير صالح.'});
  }
  const request = normalizeInput(await body(req));
  if (!request) return json(res, 400, {error:'اختيارات المحاكاة غير صالحة.'});

  const cacheable = !Object.keys(request.input).length;
  const cached = defaults.get(request.slug);
  if (cacheable && cached?.until > Date.now()) return json(res, 200, cached.result);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  res.once('close', () => controller.abort());
  try {
    const response = await fetch(upstream, {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify(request),
      signal:controller.signal,
    });
    if (!response.ok) throw new Error('Upstream status ' + response.status);
    const {slug, state, payslip, formHtml} = await response.json();
    if (slug !== request.slug || !state || !Number.isFinite(payslip?.net) ||
        !Array.isArray(payslip.gains) || !Array.isArray(payslip.deductions) ||
        typeof formHtml !== 'string') throw new Error('Invalid upstream response');
    const result = {state, payslip, formHtml};
    if (cacheable) defaults.set(slug, {until:Date.now() + 120000, result});
    if (!res.destroyed) return json(res, 200, result);
  } catch {
    if (res.destroyed) return;
  } finally {
    clearTimeout(timer);
  }
  return json(res, 503, {error:'تعذر الاتصال بمصدر المحاكاة. تحقق من اتصالك بالإنترنت ثم أعد المحاولة.'});
}

const server = createServer(async (req,res) => {
  try {
    const route = new URL(req.url,'http://localhost').pathname;
    if (req.method === 'POST' && route === '/api/simulate') return await simulate(req,res);
    if (req.method !== 'GET') return json(res, 405, {error:'طريقة طلب غير مدعومة.'});
    if (route === '/api/directory') return json(res, 200, directory);
    if (route === '/health') return json(res, 200, {application:'salaire-maroc-web'});
    const file = publicFiles.get(route);
    if (!file) return json(res, 404, {error:'الصفحة غير موجودة.'});
    const [name,type] = file;
    const bytes = await readFile(new URL('public/' + name, import.meta.url));
    res.writeHead(200, {
      'Content-Type':type,
      'X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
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

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { execFile } from 'node:child_process';

const upstream = 'https://salaire.e-tice.com/api/simulate';
const publicFiles = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/pension.js', ['pension.js', 'text/javascript; charset=utf-8']],
  ['/pension-rules.js', ['pension-rules.js', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/icon.svg', ['icon.svg', 'image/svg+xml']],
]);
const dataFile = name => readFile(new URL('data/' + name, import.meta.url), 'utf8').then(JSON.parse);
const [catalog, teacher] = await Promise.all([dataFile('catalog.json'), dataFile('teacher.json')]);
const bySlug = new Map(catalog.map(item => [item.slug, item]));
const directory = catalog.map(({title, slug}) => ({title, slug}));
const teacherOptions = catalog.find(item => item.slug === 'enseignants').options;
const teacherGrades = teacherOptions.Grade;
const teacherScenarios = new Map(teacher.map(row => {
  const query = new URLSearchParams(row.query);
  return [query.get('Grade') + ':' + query.get('Echelon'), row];
}));
const offlineControls = {
  Cadre: '0', Fonction: '0', Academie: '0', Direction: '0',
  Marie: '0', Enfant: '0', Mutualiste: '0',
};
const fieldLabels = {
  Cadre: 'الإطار', Grade: 'الدرجة', Echelon: 'الرتبة والرقم الاستدلالي',
  Fonction: 'المهمة', Academie: 'الجهة', Direction: 'الإقليم',
  Marie: 'الحالة العائلية', Enfant: 'عدد الأطفال', Mutualiste: 'التعاضدية',
};
const lanMode = process.argv.includes('--lan');
const address = lanMode ? '0.0.0.0' : '127.0.0.1';
const port = Number(process.env.PORT ?? 8096);
const isOffline = process.env.ETICE_OFFLINE === '1';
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
  if (!data || !bySlug.has(data.slug) || !data.input ||
      typeof data.input !== 'object' || Array.isArray(data.input)) return null;
  const entries = Object.entries(data.input);
  if (entries.length > 24 || entries.some(([key, value]) =>
    !/^[a-z][a-z0-9]{0,29}$/i.test(key) ||
    !['number', 'string'].includes(typeof value) ||
    !/^\d{1,6}$/.test(String(value)))) return null;
  return { slug: data.slug, lang: 'ar', input: Object.fromEntries(entries.map(([k,v])=>[k,String(v)])) };
}

function localTeacher({slug,input}) {
  if (slug !== 'enseignants' ||
      Object.entries(offlineControls).some(([key, value]) => (input[key] ?? value) !== value) ||
      Object.keys(input).some(key => !Object.hasOwn(offlineControls,key) && key !== 'Grade' && key !== 'Echelon')) return null;
  const grade = input.Grade ?? '0';
  const rank = input.Echelon ?? '0';
  const record = teacherScenarios.get(grade + ':' + rank);
  if (!record) return null;
  const state = {...offlineControls, Grade: grade, Echelon: rank};
  const ranks = [...teacherScenarios.entries()]
    .filter(([key]) => key.startsWith(grade + ':'))
    .map(([key, row]) => [key.split(':')[1], row.rank + ' (الرقم الاستدلالي: ' + row.index + ')']);
  const options = {
    Cadre: teacherOptions.Cadre.slice(0,1),
    Grade: teacherGrades,
    Echelon: ranks,
    Fonction: teacherOptions.Fonction.slice(0,1),
    Academie: teacherOptions.Academie.slice(0,1),
    Direction: teacherOptions.Direction.slice(0,1),
    Marie: [['0','غير متزوج']],
    Enfant: teacherOptions.Enfant.slice(0,1),
    Mutualiste: teacherOptions.Mutualiste.slice(0,1),
  };
  const group = (title, keys) => ({title, fields:keys.map(name => ({
    name, label:fieldLabels[name], options:options[name], value:state[name],
  }))});
  return {
    state, payslip: record.payslip, mode:'offline',
    groups: [
      group('الوضعية الإدارية',['Cadre','Grade','Echelon','Fonction']),
      group('مقر العمل',['Academie','Direction']),
      group('الأسرة والتغطية',['Marie','Enfant','Mutualiste']),
    ],
  };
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
  if (!isOffline) {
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
      const result = {state, payslip, formHtml, mode:'live'};
      if (cacheable) defaults.set(slug, {until:Date.now() + 120000, result});
      if (!res.destroyed) return json(res, 200, result);
    } catch {
      if (res.destroyed) return;
    } finally {
      clearTimeout(timer);
    }
  }
  const saved = localTeacher(request);
  if (saved) return json(res, 200, saved);
  return json(res, 503, {error:'تعذر الاتصال بمصدر المحاكاة. أعد المحاولة، أو اختر أستاذ التعليم الابتدائي بالوضعية الافتراضية.'});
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

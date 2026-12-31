import { openPensionWithSalary, setPensionSalary } from './pension.js';
import { forgetCurrentProfile, refreshProfiles, startProfiles } from './profiles.js';

const source = 'https://salaire.e-tice.com/api/simulate';
const $ = selector => document.querySelector(selector);
const form = $('#form');
const agency = $('#agency');
const options = $('#options');
const result = $('#result');
const submit = $('#submit');
const reset = $('#reset');
const print = $('#print');
const pensionShortcut = $('#salary-to-pension');
const status = $('#status');
const netBar = $('#net-bar');
const desktopLayout = matchMedia('(min-width: 801px)');
const number = new Intl.NumberFormat('fr-MA', {minimumFractionDigits:2, maximumFractionDigits:2});
const text = element => element?.textContent.trim() ?? '';
let active = null;
let displayed = false;
let settled = false; // the form and the payslip on screen describe the same situation
let directoryLoaded = false;

function el(tag, value, className) {
  const element = document.createElement(tag);
  if (value) element.textContent = value;
  if (className) element.className = className;
  return element;
}

function showStatus(message = '', error = false) {
  status.textContent = message;
  status.classList.toggle('error',error);
}

function showEmpty(message) {
  displayed = false;
  print.hidden = true;
  pensionShortcut.hidden = true;
  netBar.hidden = true;
  result.replaceChildren(el('p',message,'empty'));
}

function parseGroups(html, state) {
  const template = document.createElement('template');
  template.innerHTML = html;
  return [...template.content.querySelectorAll('section.form-group')].map(section => {
    const fields = [...section.querySelectorAll('[data-key]')].flatMap(field => {
      const select = field.querySelector('select');
      const inputs = [...field.querySelectorAll('input[name]')];
      const control = select ?? inputs[0];
      if (!control?.name) return [];
      const name = control.name;
      const rawLabel = text(field.querySelector('legend')) ||
        text([...field.querySelectorAll('label')].find(label => label.htmlFor === control.id && control.id)) ||
        name;
      const label = name === 'Echelon' ? 'الرتبة والرقم الاستدلالي' : rawLabel;
      const value = state[name] ?? control.value;
      if (select) {
        return [{name,label,value,options:[...select.options].map(option => [option.value,text(option)])}];
      }
      if (control.type === 'radio') {
        return [{
          name,label,value,
          options:inputs.map(input => [input.value,text(input.closest('label')) || input.value]),
        }];
      }
      if (control.type === 'checkbox') {
        return [{name,label,value,options:[['0','لا'],[control.value,'نعم']]}];
      }
      return [{name,label,value,min:control.min,max:control.max}];
    });
    return {title:text(section.querySelector('h3')),fields};
  }).filter(group => group.fields.length);
}

function drawForm(groups) {
  const focused = options.contains(document.activeElement) ? document.activeElement.name : '';
  const fragment = document.createDocumentFragment();
  for (const group of groups) {
    const section = el('fieldset',null,'field-group');
    section.append(el('legend',group.title));
    const grid = el('div',null,'fields');
    for (const field of group.fields) {
      const wrapper = el('div',null,'field');
      const label = el('label',field.label);
      const control = document.createElement(field.options ? 'select' : 'input');
      control.name = field.name;
      control.id = 'field-' + field.name;
      label.htmlFor = control.id;
      if (field.options) {
        for (const [value,name] of field.options) {
          const option = field.name === 'Echelon' ? name.replace(/\(الرقم الاستدلالي:\s*(\d+)\)/,'($1)').replace(/^الرتبة\s+/,'') : name;
          control.add(new Option(option,value));
        }
        control.value = String(field.value);
        if (control.selectedIndex < 0 && control.options.length) control.selectedIndex = 0;
      } else {
        control.type = 'number';
        control.min = field.min || '0';
        if (field.max) control.max = field.max;
        control.value = String(field.value);
      }
      wrapper.append(label,control);
      grid.append(wrapper);
    }
    section.append(grid);
    fragment.append(section);
  }
  options.replaceChildren(fragment);
  if (focused) document.getElementById('field-' + focused)?.focus({preventScroll:true});
}

function entries(target, items, formatLabel = value => value) {
  for (const {label,amount} of items) {
    if (!Number.isFinite(amount)) continue;
    const row = el('div',null,'amount-row');
    row.append(el('dt',formatLabel(label)),el('dd',number.format(amount),'money'));
    target.append(row);
  }
}

function difference(to, from) {
  const change = Math.round((to - from) * 100) / 100;
  const sign = change > 0 ? '+' : '\u2212';
  return change ? el('dd',sign + number.format(Math.abs(change)),'change money') : el('dd','دون تغيير','change');
}

// Each year is compared with the one before it; the first with the current net.
function drawForecast(target, total, years, currentNet) {
  let previous = currentNet;
  let lastYear;
  for (const {year,net} of years) {
    if (!Number.isFinite(net)) continue;
    const row = el('div',null,'amount-row');
    row.append(
      el('dt',String(year)),
      difference(net,previous),
      el('dd',number.format(net),'money'),
    );
    target.append(row);
    previous = net;
    lastYear = year;
  }
  if (lastYear) total.append(el('dt','مجموع الزيادة الشهرية حتى ' + lastYear),difference(previous,currentNet));
}

function drawResult(payslip) {
  const deductionState = result.querySelector('.deduction-details')?.open;
  const forecastState = result.querySelector('.forecast')?.open;
  const view = $('#slip').content.cloneNode(true);
  const fill = (className,value) => { view.querySelector('.' + className).textContent = value; };
  fill('description',(payslip.summary ?? []).join('، '));
  fill('year',String(payslip.year ?? ''));
  fill('net',number.format(payslip.net));
  fill('gross',number.format(payslip.gross));
  fill('deductions-total',number.format(payslip.totalDeductions));
  const share = payslip.gross > 0 ? Math.min(100,Math.max(0,payslip.net / payslip.gross * 100)) : 0;
  view.querySelector('.share').hidden = !share;
  view.querySelector('.share-net').style.width = share + '%';
  entries(view.querySelector('.gains'),payslip.gains);
  entries(view.querySelector('.deductions'),payslip.deductions);
  if (payslip.reform?.length) {
    view.querySelector('.forecast').hidden = false;
    drawForecast(view.querySelector('.projection'),view.querySelector('.forecast-total'),payslip.reform,payslip.net);
  }
  view.querySelector('.deduction-details').open = deductionState ?? desktopLayout.matches;
  view.querySelector('.forecast').open = forecastState ?? false;
  result.replaceChildren(view);
  displayed = true;
  print.hidden = false;
  netBar.querySelector('strong').textContent = number.format(payslip.net);
  netBar.hidden = false;
}

function readInput(changed) {
  const input = Object.fromEntries(new FormData(form));
  const resets = {
    Cadre:['Grade','Echelon','Fonction'],
    Grade:['Echelon'],
    Academie:['Direction','Cercle','Commune'],
    Direction:['Cercle','Commune'],
  };
  for (const key of resets[changed] ?? []) delete input[key];
  return input;
}

// The browser calls E-TICE directly, so the site needs no server of its own.
async function requestPayslip(slug, input, signal) {
  const unreachable = new Error('تعذر الاتصال بمصدر المحاكاة. تحقق من اتصالك بالإنترنت ثم أعد المحاولة.');
  // A plain timer instead of AbortSignal.any, which browsers older than 2023-2024 lack.
  const request = new AbortController();
  const cancel = () => request.abort();
  const timer = setTimeout(cancel,10000);
  signal.addEventListener('abort',cancel,{once:true});
  try {
    const response = await fetch(source, {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({slug,lang:'ar',input}),
      signal:request.signal,
      credentials:'omit',
      referrerPolicy:'no-referrer',
    });
    if (!response.ok) throw unreachable;
    const data = await response.json();
    const {state,payslip,formHtml} = data;
    if (data.slug !== slug || !state || !Number.isFinite(payslip?.net) || !Array.isArray(payslip.gains) ||
        !Array.isArray(payslip.deductions) || typeof formHtml !== 'string') throw unreachable;
    return {state,payslip,formHtml};
  } catch (error) {
    throw signal.aborted ? error : unreachable;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort',cancel);
  }
}

async function calculate(input = {}, clear = false) {
  active?.abort();
  const controller = new AbortController();
  active = controller;
  settled = false;
  refreshProfiles();
  if (clear) {
    options.replaceChildren();
    showEmpty('جارٍ تحميل المحاكاة…');
    setPensionSalary(null);
  }
  submit.disabled = true;
  pensionShortcut.disabled = true;
  reset.disabled = !directoryLoaded;
  result.setAttribute('aria-busy','true');
  showStatus('جارٍ حساب الأجرة…');
  try {
    const data = await requestPayslip(agency.value,input,controller.signal);
    if (active !== controller) return;
    const groups = parseGroups(data.formHtml,data.state);
    drawForm(groups);
    drawResult(data.payslip);
    pensionShortcut.hidden = !setPensionSalary(data.payslip);
    showStatus();
    settled = true;
    return true;
  } catch (error) {
    if (active !== controller || error.name === 'AbortError') return;
    if (!displayed) showEmpty('لم تُحمّل نتيجة المحاكاة.');
    showStatus(error.message +
      (displayed ? ' البيان الحالي يخص آخر محاكاة ناجحة.' : ''),true);
  } finally {
    if (active === controller) {
      submit.disabled = false;
      pensionShortcut.disabled = false;
      reset.disabled = false;
      result.setAttribute('aria-busy','false');
      refreshProfiles();
    }
  }
}

function snapshot() {
  if (!settled) return null;
  const labels = {};
  for (const control of options.querySelectorAll('select')) labels[control.name] = text(control.selectedOptions[0]);
  return {agency:agency.value,input:readInput(),labels};
}

async function openSituation({agency:slug,input}) {
  if (![...agency.options].some(option => option.value === slug)) {
    showStatus('لم تعد هيئة هذه الوضعية متاحة.',true);
    return false;
  }
  agency.value = slug;
  return Boolean(await calculate(input,true));
}

function rejectSituation(message) {
  settled = false;
  setPensionSalary(null);
  showEmpty(message);
}

async function boot() {
  try {
    const response = await fetch('./catalog.json');
    if (!response.ok) throw new Error('تعذر تحميل دليل الهيئات.');
    const directory = await response.json();
    agency.replaceChildren(...directory.map(({slug,title})=>new Option(title,slug)));
    agency.value = 'enseignants';
    agency.disabled = false;
    directoryLoaded = true;
    await calculate();
  } catch {
    showEmpty('تعذر تحميل دليل الهيئات. أعد تحميل الصفحة للمحاولة من جديد.');
    result.setAttribute('aria-busy','false');
  }
}

form.addEventListener('submit',async event => {
  event.preventDefault();
  const success = await calculate(readInput());
  if (success && matchMedia('(max-width: 800px)').matches) {
    $('#output-title').scrollIntoView({block:'start'});
    $('#output-title').focus({preventScroll:true});
  }
});
options.addEventListener('change',event => {
  if (!event.target.name) return;
  calculate(readInput(event.target.name));
});
agency.addEventListener('change',()=>calculate({},true));
reset.addEventListener('click',()=>{
  forgetCurrentProfile();
  calculate({},true);
});
pensionShortcut.addEventListener('click',openPensionWithSalary);
desktopLayout.addEventListener('change',event=>{
  const details = result.querySelector('.deduction-details');
  if (details) details.open = event.matches;
});
// On phones the net stays in view while choosing; it steps aside once the payslip itself is visible.
netBar.addEventListener('click',event=>{
  event.preventDefault();
  $('#output-title').scrollIntoView({block:'start'});
  $('#output-title').focus({preventScroll:true});
});
if ('IntersectionObserver' in window) {
  new IntersectionObserver(entries=>{
    const last = entries[entries.length - 1];
    netBar.classList.toggle('away',last.isIntersecting || last.boundingClientRect.top < 0);
  }).observe(result);
}
let printDetails = [];
window.addEventListener('beforeprint',()=>{
  printDetails = [...result.querySelectorAll('details')].map(detail=>[detail,detail.open]);
  printDetails.forEach(([detail])=>{ detail.open = true; });
});
window.addEventListener('afterprint',()=>{
  printDetails.forEach(([detail,wasOpen])=>{ detail.open = wasOpen; });
  printDetails = [];
});
print.addEventListener('click',()=>window.print());
startProfiles({snapshot,open:openSituation,reject:rejectSituation,ready:()=>directoryLoaded});
boot();
// A failed registration only means no offline copy.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(()=>{});

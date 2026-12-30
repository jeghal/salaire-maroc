import { comparePensions, pensionableSalary, statutoryPayCap } from './pension-rules.js';

const $ = selector => document.querySelector(selector);
const pensionForm = $('#pension-form');
const pensionResult = $('#pension-result');
const datesPrompt = pensionResult.textContent.trim();
const pensionStatus = $('#pension-status');
const referenceInput = $('#pension-reference');
const referenceHint = $('#pension-reference-hint');
const useSalary = $('#pension-use-salary');
const money = new Intl.NumberFormat('fr-MA',{minimumFractionDigits:2,maximumFractionDigits:2});
const shortNumber = new Intl.NumberFormat('fr-MA',{maximumFractionDigits:2});
const date = new Intl.DateTimeFormat('ar-MA',{
  day:'numeric',month:'short',year:'numeric',numberingSystem:'latn',timeZone:'UTC',
});
let comparisonTimer;
let salaryReference = null;
let referenceEdited = false;
let hasSalarySlip = false;
let personShown = false;

function node(tag,text,className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function switchView() {
  const pension = location.hash === '#pension';
  $('#pension').hidden = !pension;
  $('#salary-view').hidden = pension;
  $('#salary-source').hidden = pension;
  $('#skip-main').href = pension ? '#pension' : '#calculator';
  const current = pension ? '#pension-link' : '#salary-link';
  const other = pension ? '#salary-link' : '#pension-link';
  $(current).setAttribute('aria-current','page');
  $(other).removeAttribute('aria-current');
  if (pension || location.hash === '#salary-view') window.scrollTo(0,0);
}

function currency(value) {
  return value == null ? '—' : money.format(value);
}

function badge(value, css) {
  return node('p',value,css);
}

function duration(months) {
  const wholeMonths = Math.floor(months + 1e-8);
  return Math.floor(wholeMonths / 12) + ' سنة و' + wholeMonths % 12 + ' شهر';
}

function showComparison(comparison, usesEstimatedSalary) {
  const {early,normal,earlyDate,earlyUnavailable,difference} = comparison;
  const content = document.createDocumentFragment();
  const table = node('table',undefined,'pension-table');
  const headers = table.createTHead().insertRow();
  for (const title of ['البيان','النسبي، 30 سنة','عند حد السن']) {
    const header = node('th',title);
    header.scope = 'col';
    headers.append(header);
  }
  const body = table.createTBody();
  const row = (label,earlyValue,normalValue,className = '') => {
    const line = body.insertRow();
    if (className) line.className = className;
    const heading = node('th',label);
    heading.scope = 'row';
    line.append(heading,node('td',earlyValue),node('td',normalValue));
  };
  const period = (value,rate) => shortNumber.format(value / 12) + ' سنة × ' + shortNumber.format(rate) + '٪';
  row('تاريخ الإحالة',date.format(earlyDate),date.format(normal.finish));
  row('الخدمة الفعلية',early ? duration(early.effective) : '—',duration(normal.effective));
  row('قبل 2017',early ? period(early.before,early.beforeRate) : '—',period(normal.before,normal.beforeRate));
  row('من 2017',early ? period(early.after,early.afterRate) : '—',period(normal.after,normal.afterRate));
  row('نسبة التصفية',early ? shortNumber.format(early.rate) + '٪' : '—',shortNumber.format(normal.rate) + '٪');
  row('الأجر المرجعي',currency(early?.reference),currency(normal.reference),'money-row');
  row('السقف القانوني',currency(early?.cap),currency(normal.cap),'money-row');
  row('المعاش الإجمالي',currency(early?.gross),currency(normal.gross),'money-row pension-total');
  row('التأمين عن المرض',currency(early?.amo),currency(normal.amo),'money-row');
  row('ضريبة الدخل',early?.incomeTax === 0 ? 'معفى' : '—',normal.incomeTax === 0 ? 'معفى' : '—');
  row('المعاش الصافي',currency(early?.net),currency(normal.net),'money-row pension-net');
  content.append(table);
  if (difference) {
    const net = difference.net;
    const signed = value => (value > 0 ? '+' : '') + money.format(value);
    const summary = node('dl',undefined,'pension-difference');
    for (const [label,value] of [['فرق الإجمالي الشهري',difference.gross],['فرق الصافي الشهري',net]]) {
      if (value === null) continue;
      const item = node('div');
      item.append(node('dt',label),node('dd',signed(value),'money'));
      summary.append(item);
    }
    content.append(badge('معاش حد السن مطروح منه المعاش النسبي، بالدرهم.', 'pension-hint'),summary);
  }
  if (earlyUnavailable) content.append(badge(earlyUnavailable,'pension-notice'));
  const cases = [early,normal].filter(Boolean);
  const likelyCaps = [[early,'المعاش النسبي'],[normal,'معاش حد السن']].filter(([item])=>item?.likelyCap != null);
  if (likelyCaps.length) {
    content.append(badge('المبلغ المعروض قد يفوق السقف القانوني: لا يتجاوز المعاش آخر أجرة نظامية بعد طرح ضريبة الدخل. ' +
      'إذا كانت آخر أجرة تساوي الأجر المرجعي، فالسقف التقريبي هو ' +
      likelyCaps.map(([item,name])=>money.format(item.likelyCap) + ' درهم (' + name + ')').join('، ') +
      '. أدخل آخر أجرة نظامية في الخيارات المتقدمة لتطبيقه.','pension-notice'));
  }
  const notes = [];
  if (usesEstimatedSalary) notes.push('استُخدم أساس اقتطاع التقاعد في آخر محاكاة للأجرة كتقدير. الحساب الأدق يعتمد متوسط 96 شهرًا لكل حالة.');
  if (cases.some(item=>item.capSource === 'salary')) notes.push('حُسب السقف القانوني من محاكاة الأجرة: الأجرة الإجمالية دون التعويضات العائلية والحصص الإضافية، بعد طرح ضريبة الدخل.');
  if (cases.some(item=>item.capApplied)) notes.push('خُفّض المعاش إلى السقف القانوني حيث لزم.');
  if (cases.some(item=>item.net === null)) notes.push('يُحسب الصافي ويطبّق سقف الأجرة في هذه الأداة للإحالات ابتداء من 2026، عند سريان الإعفاء الضريبي للمعاش الأساسي.');
  if (cases.some(item=>item.unifiedFloorApplied)) {
    notes.push('طُبّق الحد الأدنى للمعاش: 1700 درهم ابتداء من فاتح يناير 2027 لمن له 5 سنوات من الخدمة على الأقل، حسب مشروع القانون 067.26 كما أوردته الصحافة.');
  }
  if (cases.some(item=>item.raisedIn2027)) {
    notes.push('يُرتقب رفع هذا المعاش إلى 1700 درهم ابتداء من فاتح يناير 2027، حسب مشروع القانون 067.26 كما أوردته الصحافة.');
  }
  notes.push('مبالغ شهرية تقديرية لمعاش مدني واحد، دون التعويضات العائلية. تُجبر مدة التصفية إلى نصف سنة.');
  content.append(badge(notes.join(' '),'pension-hint'));
  pensionResult.replaceChildren(content);
}

function showPrompt(message) {
  const current = pensionResult.firstElementChild;
  if (current?.classList.contains('empty') && current.textContent === message) return;
  pensionResult.replaceChildren(badge(message,'empty'));
}

function runComparison() {
  clearTimeout(comparisonTimer);
  pensionStatus.textContent = '';
  pensionStatus.classList.remove('error');
  const input = Object.fromEntries(new FormData(pensionForm));
  if (!input.birth || !input.serviceStart) {
    showPrompt(datesPrompt);
    return;
  }
  if (!input.reference && !input.limitReference) {
    showPrompt('أدخل الأجر المرجعي الشهري لتظهر المقارنة.');
    return;
  }
  if (salaryReference && !referenceEdited) input.salaryCap = salaryReference.cap;
  try {
    const comparison = comparePensions(input);
    const usesEstimatedSalary = salaryReference && !referenceEdited &&
      (!input.limitReference || (comparison.early && !input.earlyReference));
    showComparison(comparison,usesEstimatedSalary);
  } catch (error) {
    showPrompt('تظهر المقارنة بعد تصحيح المعطيات.');
    pensionStatus.classList.add('error');
    pensionStatus.textContent = error.message;
  }
}

function scheduleComparison() {
  clearTimeout(comparisonTimer);
  comparisonTimer = setTimeout(runComparison,100);
}

function updateReferenceHint() {
  useSalary.hidden = !salaryReference || !referenceEdited;
  if (salaryReference && !referenceEdited) {
    referenceHint.textContent = 'تقدير من اقتطاع CMR في محاكاة الأجرة الحالية (' +
      salaryReference.profile + '). يمكنك تعديله أو تحديد متوسط مستقل لكل حالة في الخيارات المتقدمة.';
    return;
  }
  if (referenceEdited) {
    referenceHint.textContent = 'يُستخدم المبلغ للحالتين. لتحديد متوسط مستقل لكل حالة، افتح الخيارات المتقدمة.';
  } else if (hasSalarySlip) {
    referenceHint.textContent = 'محاكاة الأجرة الحالية لا تعرض اقتطاع CMR. أدخل أجرًا مرجعيًا للنظام المدني لاستخدام المقارنة.';
  } else {
    referenceHint.textContent = 'أدخل مبلغًا واحدًا للحالتين، أو احسب أجرتك أولًا ليُعبّأ تقديريًا عند توفر اقتطاع CMR.';
  }
}

function applySalaryReference() {
  referenceInput.value = salaryReference ? salaryReference.amount.toFixed(2) : '';
  scheduleComparison();
}

export function setPensionSalary(payslip) {
  const amount = pensionableSalary(payslip);
  hasSalarySlip = Boolean(payslip);
  salaryReference = amount === null ? null : {
    amount,
    cap:statutoryPayCap(payslip),
    profile:payslip.summary?.slice(0,2).join('، ') || 'الوضعية المختارة',
  };
  if (!referenceEdited) applySalaryReference();
  updateReferenceHint();
  return salaryReference !== null;
}

function chooseSalaryReference() {
  referenceEdited = false;
  applySalaryReference();
  updateReferenceHint();
}

export function openPensionWithSalary() {
  if (!salaryReference) return;
  for (const name of ['earlyReference','limitReference','earlyCap','limitCap']) {
    pensionForm.elements.namedItem(name).value = '';
  }
  chooseSalaryReference();
  history.pushState(null,'','#pension');
  switchView();
  $('#pension-title').focus({preventScroll:true});
}

function showPerson(name) {
  personShown = Boolean(name);
  $('#pension-person').hidden = !name;
  $('#pension-person').textContent = name ? 'التاريخان محفوظان مع وضعية «' + name + '».' : '';
}

// Fills the dates of a saved situation. "fresh" also drops whatever was typed for someone else.
export function setPensionPerson(person, fresh = false) {
  const hasDates = Boolean(person?.birth || person?.serviceStart);
  if (!fresh && !hasDates && !personShown) return;
  if (fresh) {
    pensionForm.reset();
    chooseSalaryReference();
  }
  $('#pension-birth').value = person?.birth ?? '';
  $('#pension-start').value = person?.serviceStart ?? '';
  showPerson(hasDates ? person.name : '');
  scheduleComparison();
}

for (const id of ['#pension-birth','#pension-start']) $(id).addEventListener('input',()=>showPerson(''));
referenceInput.addEventListener('input',()=>{
  referenceEdited = true;
  updateReferenceHint();
});
useSalary.addEventListener('click',()=>{
  chooseSalaryReference();
  referenceInput.focus();
});
pensionForm.addEventListener('input',scheduleComparison);
pensionForm.addEventListener('change',scheduleComparison);
pensionForm.addEventListener('submit',event=>{
  event.preventDefault();
  runComparison();
});
$('#pension-example').addEventListener('click',()=>{
  pensionForm.reset();
  showPerson('');
  for (const [name,value] of Object.entries({
    birth:'1970-01-01',serviceStart:'1998-01-01',reference:'10000',
  })) pensionForm.elements.namedItem(name).value = value;
  referenceEdited = true;
  updateReferenceHint();
  runComparison();
});
window.addEventListener('hashchange',switchView);
switchView();

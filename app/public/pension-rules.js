const reformDate = Date.UTC(2017,0,1);
const reference96Date = Date.UTC(2020,0,1);
const incomeTaxExemptionDate = Date.UTC(2026,0,1);
const unifiedFloorDate = Date.UTC(2027,0,1);
const minimumServiceAge = 18 * 12;

function readDate(value, label) {
  const date = Date.parse(value + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date) ||
      new Date(date).toISOString().slice(0,10) !== value) {
    throw new Error('أدخل تاريخًا صحيحًا في خانة «' + label + '».');
  }
  return date;
}

function addMonths(date, offset) {
  const from = new Date(date);
  const year = from.getUTCFullYear();
  const month = from.getUTCMonth() + offset;
  const lastDay = new Date(Date.UTC(year,month + 1,0)).getUTCDate();
  return Date.UTC(year,month,Math.min(from.getUTCDate(),lastDay));
}

export function legalAgeInMonths(birthDate, ageCategory) {
  if (ageCategory === 'special65') return 65 * 12;
  const year = new Date(birthDate).getUTCFullYear();
  if (year < 1957) return 60 * 12;
  if (year >= 1962) return 63 * 12;
  return 60 * 12 + (year - 1956) * 6;
}

function calendarMonths(from, end) {
  if (end <= from) return 0;
  const first = new Date(from);
  const last = new Date(end);
  let months = (last.getUTCFullYear() - first.getUTCFullYear()) * 12 +
    last.getUTCMonth() - first.getUTCMonth();
  if (addMonths(from,months) > end) months--;
  const anniversary = addMonths(from,months);
  return months + (end - anniversary) / (addMonths(from,months + 1) - anniversary);
}

function readMoney(value,label,optional = false) {
  if (optional && (value === '' || value == null)) return null;
  const amount = value === '' || value == null ? NaN : Number(value);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
    throw new Error('أدخل مبلغًا صحيحًا في خانة «' + label + '».');
  }
  return amount;
}

function referenceAmount(specific,shared,label) {
  return readMoney(specific === '' || specific == null ? shared : specific,label);
}

export function pensionableSalary(payslip) {
  const deductions = payslip?.deductions ?? [];
  const cmr = deductions.filter(({label,amount}) =>
    /^(?:الصندوق المغربي للتقاعد(?:\s*\(cmr\))?|cmr)$/i.test(String(label).trim()) &&
    Number.isFinite(amount) && amount > 0);
  return cmr.length === 1 ? Math.round(cmr[0].amount / .14 * 100) / 100 : null;
}

// Monthly income tax on a civil servant's pay without dependants (scale in force since 2025).
export function monthlyIncomeTax(gross,pensionBase = gross) {
  const annual = gross * 12;
  const expenses = Math.min(35000,annual * (annual <= 78000 ? .35 : .25));
  const health = Math.max(70,Math.min(400,gross * .025)) * 12;
  const taxable = annual - expenses - pensionBase * .14 * 12 - health;
  const steps = [[40000,.1],[60000,.1],[80000,.1],[100000,.04],[180000,.03]];
  return steps.reduce((tax,[from,rate]) => tax + Math.max(0,taxable - from) * rate,0) / 12;
}

// Last statutory pay net of income tax only: the legal ceiling of the pension (law 011-71, article 12).
export function statutoryPayCap(payslip) {
  const base = pensionableSalary(payslip);
  if (base === null) return null;
  const sum = (items,pattern) => (items ?? []).reduce((total,{label,amount}) =>
    pattern.test(String(label)) && Number.isFinite(amount) ? total + amount : total,0);
  const family = sum(payslip.gains,/عائلية/);
  const overtime = sum(payslip.gains,/حصص التعليم الإضافية/);
  const statutory = payslip.gross - family - overtime;
  const tax = overtime ? monthlyIncomeTax(statutory,base) : sum(payslip.deductions,/الضريبة على الدخل/);
  const cap = Math.round((statutory - tax) * 100) / 100;
  return Number.isFinite(cap) && cap > 0 ? cap : null;
}

function minimumPension(finish,effective) {
  if (effective < 60) return 0;
  if (finish >= unifiedFloorDate) return 1700;
  return effective >= 120 ? 1500 : 1000;
}

function chooseCap(entered,label,specificReference,salaryCap) {
  const cap = readMoney(entered,label,true);
  if (cap !== null) return {cap,capSource:'entered'};
  const usesSalary = specificReference === '' || specificReference == null;
  return usesSalary && salaryCap != null ? {cap:salaryCap,capSource:'salary'} : {cap:null,capSource:null};
}

function pensionAt({start,finish,early,reference,cap,capSource}) {
  const effective = calendarMonths(start,finish);
  const credited = Math.floor((effective + 3 + 1e-8) / 6) * 6;
  const before = finish <= reformDate ? credited : Math.min(credited,calendarMonths(start,reformDate));
  const after = credited - before;
  const normalRates = !early || effective >= 41 * 12;
  const beforeRate = normalRates ? 2.5 : 2;
  const afterRate = normalRates ? 2 : 1.5;
  const rate = (before * beforeRate + after * afterRate) / 12;
  const calculated = reference * rate / 100;
  const floor = minimumPension(finish,effective);
  const rounded = Math.ceil(Math.max(floor,calculated) - 1e-8);
  const hasCurrentIncomeTax = finish >= incomeTaxExemptionDate;
  const applicableCap = hasCurrentIncomeTax ? cap : null;
  const likelyCap = reference - monthlyIncomeTax(reference);
  const grossCents = Math.round(Math.min(rounded,applicableCap ?? rounded) * 100);
  const amoCents = grossCents ? Math.max(7000,Math.min(40000,Math.round(grossCents * 25 / 1000))) : 0;
  return {
    finish,effective,credited,before,after,beforeRate,afterRate,rate,reference,
    gross:grossCents / 100,amo:amoCents / 100,
    net:hasCurrentIncomeTax ? (grossCents - amoCents) / 100 : null,
    incomeTax:hasCurrentIncomeTax ? 0 : null,
    cap:applicableCap,
    capSource:applicableCap === null ? null : capSource,
    capApplied:applicableCap !== null && applicableCap < rounded,
    likelyCap:hasCurrentIncomeTax && cap === null && rounded > likelyCap ? likelyCap : null,
    unifiedFloorApplied:finish >= unifiedFloorDate && floor > calculated,
    raisedIn2027:finish < unifiedFloorDate && effective >= 60 && grossCents < 170000,
  };
}

export function comparePensions(input) {
  const birth = readDate(input.birth,'تاريخ الازدياد');
  const start = readDate(input.serviceStart,'تاريخ بدء الخدمة');
  if (start <= birth) throw new Error('يجب أن يكون تاريخ بدء الخدمة بعد تاريخ الازدياد.');
  if (start < addMonths(birth,minimumServiceAge)) {
    throw new Error('لا تُحتسب الخدمة قبل سن 18. صحّح التاريخين، أو أدخل تاريخ بلوغ 18 سنة إذا بدأت الخدمة قبله.');
  }
  const statutoryAge = legalAgeInMonths(birth,input.ageCategory);
  const limit = input.limitDate ? readDate(input.limitDate,'تاريخ الإحالة المعتمد') : addMonths(birth,statutoryAge);
  if (limit < addMonths(birth,Math.min(statutoryAge,63 * 12)) || limit > addMonths(birth,80 * 12)) {
    throw new Error('تاريخ الإحالة حسب القرار الإداري لا يوافق حد السن القانوني. راجع التاريخ.');
  }
  if (start >= limit) throw new Error('يجب أن يسبق تاريخ بدء الخدمة تاريخ الإحالة عند حد السن.');
  if (limit < reference96Date) {
    throw new Error('تعتمد هذه المماثلة نافذة الأجر المرجعي من 96 شهرًا للإحالات ابتداء من سنة 2020.');
  }
  const earlyDate = addMonths(start,30 * 12);
  const limitReference = referenceAmount(input.limitReference,input.reference,'الأجر المرجعي عند حد السن');
  const limitCap = chooseCap(input.limitCap,'سقف أجرة حد السن',input.limitReference,input.salaryCap);
  const normal = pensionAt({start,finish:limit,early:false,reference:limitReference,...limitCap});
  let early = null;
  let earlyUnavailable = '';
  if (earlyDate >= limit) {
    earlyUnavailable = earlyDate === limit
      ? 'يوافق إكمال 30 سنة تاريخ الإحالة عند حد السن.'
      : 'يأتي إكمال 30 سنة بعد الإحالة عند حد السن.';
  } else if (earlyDate < reference96Date) {
    earlyUnavailable = 'تاريخ إكمال 30 سنة يسبق فترة اعتماد متوسط 96 شهرًا في المحاكاة.';
  } else {
    early = pensionAt({
      start,finish:earlyDate,early:true,
      reference:referenceAmount(input.earlyReference,input.reference,'الأجر المرجعي للتقاعد النسبي'),
      ...chooseCap(input.earlyCap,'سقف أجرة التقاعد النسبي',input.earlyReference,input.salaryCap),
    });
  }
  const difference = early ? {
    gross:(Math.round(normal.gross * 100) - Math.round(early.gross * 100)) / 100,
    net:early.net !== null && normal.net !== null
      ? (Math.round(normal.net * 100) - Math.round(early.net * 100)) / 100 : null,
  } : null;
  return {early,normal,earlyDate,earlyUnavailable,difference};
}

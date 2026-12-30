const reformDate = Date.UTC(2017,0,1);
const reference96Date = Date.UTC(2020,0,1);
const incomeTaxExemptionDate = Date.UTC(2026,0,1);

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

function pensionAt({start,finish,early,reference,cap}) {
  const effective = calendarMonths(start,finish);
  const credited = Math.floor((effective + 3 + 1e-8) / 6) * 6;
  const before = finish <= reformDate ? credited : Math.min(credited,calendarMonths(start,reformDate));
  const after = credited - before;
  const normalRates = !early || effective >= 41 * 12;
  const beforeRate = normalRates ? 2.5 : 2;
  const afterRate = normalRates ? 2 : 1.5;
  const rate = (before * beforeRate + after * afterRate) / 12;
  const calculated = reference * rate / 100;
  const floor = effective >= 120 ? 1500 : effective >= 60 ? 1000 : 0;
  const rounded = Math.ceil(Math.max(floor,calculated) - 1e-8);
  const hasCurrentIncomeTax = finish >= incomeTaxExemptionDate;
  const applicableCap = hasCurrentIncomeTax ? cap : null;
  const grossCents = Math.round(Math.min(rounded,applicableCap ?? rounded) * 100);
  const amoCents = grossCents ? Math.max(7000,Math.min(40000,Math.round(grossCents * 25 / 1000))) : 0;
  return {
    finish,effective,credited,before,after,beforeRate,afterRate,rate,reference,
    gross:grossCents / 100,amo:amoCents / 100,
    net:hasCurrentIncomeTax ? (grossCents - amoCents) / 100 : null,
    incomeTax:hasCurrentIncomeTax ? 0 : null,
    capProvided:cap !== null, capApplied:applicableCap !== null && applicableCap < rounded,
    futureFloorUnconfirmed:new Date(finish).getUTCFullYear() >= 2027 && calculated < 1700,
  };
}

export function comparePensions(input) {
  const birth = readDate(input.birth,'تاريخ الازدياد');
  const start = readDate(input.serviceStart,'تاريخ بدء الخدمة');
  if (start <= birth) throw new Error('يجب أن يكون تاريخ بدء الخدمة بعد تاريخ الازدياد.');
  const statutoryAge = legalAgeInMonths(birth,input.ageCategory);
  const limit = input.limitDate ? readDate(input.limitDate,'تاريخ الإحالة المعتمد') : addMonths(birth,statutoryAge);
  if (start >= limit) throw new Error('يجب أن يسبق تاريخ بدء الخدمة تاريخ الإحالة عند حد السن.');
  if (limit < reference96Date) {
    throw new Error('تعتمد هذه المماثلة نافذة الأجر المرجعي من 96 شهرًا للإحالات ابتداء من سنة 2020.');
  }
  const earlyDate = addMonths(start,30 * 12);
  const limitReference = referenceAmount(input.limitReference,input.reference,'الأجر المرجعي عند حد السن');
  const limitCap = readMoney(input.limitCap,'سقف أجرة حد السن',true);
  const normal = pensionAt({start,finish:limit,early:false,reference:limitReference,cap:limitCap});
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
      cap:readMoney(input.earlyCap,'سقف أجرة التقاعد النسبي',true),
    });
  }
  const difference = early ? {
    gross:(Math.round(normal.gross * 100) - Math.round(early.gross * 100)) / 100,
    net:early.net !== null && normal.net !== null
      ? (Math.round(normal.net * 100) - Math.round(early.net * 100)) / 100 : null,
  } : null;
  return {early,normal,earlyDate,earlyUnavailable,difference};
}

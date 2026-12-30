// Named situations, kept in this browser only. Nothing here touches the page, so it can be tested in Node.
export const STORAGE_KEY = 'salaire-maroc.profiles';
export const NAME_LIMIT = 40;

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isTextMap = value => isRecord(value) && Object.values(value).every(item => typeof item === 'string');

export function cleanName(name) {
  return String(name ?? '').replace(/\s+/g,' ').trim().slice(0,NAME_LIMIT);
}

export function readProfiles(storage) {
  let saved;
  try {
    saved = JSON.parse(storage.getItem(STORAGE_KEY) ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(saved)) return [];
  return saved.filter(item => isRecord(item) && typeof item.id === 'string' && cleanName(item.name) &&
    typeof item.agency === 'string' && isTextMap(item.input) && isTextMap(item.labels));
}

export function writeProfiles(storage, profiles) {
  try {
    storage.setItem(STORAGE_KEY,JSON.stringify(profiles));
  } catch {
    throw new Error('تعذر الحفظ في هذا المتصفح. قد يكون التخزين ممتلئًا أو ممنوعًا.');
  }
}

export function checkName(profiles, name, ownId) {
  const clean = cleanName(name);
  if (!clean) throw new Error('اكتب اسمًا للوضعية.');
  if (profiles.some(item => item.id !== ownId && cleanName(item.name) === clean)) {
    throw new Error('هذا الاسم محفوظ من قبل. اختر اسمًا آخر.');
  }
  return clean;
}

// Both dates are optional; they only feed the pension comparison.
export function checkDates(birth, serviceStart) {
  const dates = {birth:birth || '',serviceStart:serviceStart || ''};
  if (dates.birth && dates.serviceStart && dates.serviceStart <= dates.birth) {
    throw new Error('يجب أن يكون تاريخ التوظيف بعد تاريخ الازدياد.');
  }
  return dates;
}

function sameMap(first, second) {
  const keys = Object.keys(first);
  return keys.length === Object.keys(second).length && keys.every(key => first[key] === second[key]);
}

export function sameSituation(first, second) {
  return first.agency === second.agency && sameMap(first.input,second.input);
}

// The source identifies choices by position, so the same value may later mean another rank.
export function stillMatches(profile, situation) {
  return sameSituation(profile,situation) && sameMap(profile.labels,situation.labels);
}

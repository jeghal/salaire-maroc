import { setPensionPerson } from './pension.js';
import {
  checkDates, checkName, readProfiles, sameSituation, STORAGE_KEY, stillMatches, writeProfiles,
} from './profiles-store.js';

const $ = selector => document.querySelector(selector);
const section = $('#profiles');
const list = $('#profile-list');
const tools = $('#profile-tools');
const update = $('#profile-update');
const save = $('#profile-save');
const nameForm = $('#profile-form');
const nameInput = $('#profile-name');
const birthInput = $('#profile-birth');
const startInput = $('#profile-start');
const nameError = $('#profile-error');
const message = $('#profile-status');
const undo = $('#profile-undo');
const saveSlot = nameForm.parentElement;
let page = null;
let currentId = null;
let renaming = false;
let deleted = null;

// Reading the property itself throws when the browser blocks storage.
const storage = {
  getItem:key => window.localStorage.getItem(key),
  setItem:(key,value) => window.localStorage.setItem(key,value),
};

function say(text = '', error = false) {
  deleted = null;
  undo.hidden = true;
  message.textContent = text;
  message.classList.toggle('error',error);
}

function closeName() {
  nameForm.hidden = true;
  nameError.textContent = '';
}

function askName(rename) {
  const current = readProfiles(storage).find(item => item.id === currentId);
  renaming = rename;
  (rename ? tools : saveSlot).append(nameForm);
  nameInput.value = rename && current ? current.name : '';
  birthInput.value = rename && current ? current.birth ?? '' : '';
  startInput.value = rename && current ? current.serviceStart ?? '' : '';
  nameError.textContent = '';
  nameForm.hidden = false;
  nameInput.focus();
}

export function refreshProfiles() {
  if (!page) return;
  const profiles = readProfiles(storage);
  const current = profiles.find(item => item.id === currentId);
  if (!current) {
    currentId = null;
    if (renaming) closeName();
  }
  const situation = page.snapshot();
  const focused = list.contains(document.activeElement) ? document.activeElement.dataset.id : null;
  list.replaceChildren(...profiles.map(profile => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'profile';
    button.dataset.id = profile.id;
    button.textContent = profile.name;
    button.disabled = !page.ready();
    button.setAttribute('aria-pressed',String(profile.id === currentId));
    return button;
  }));
  if (focused) [...list.children].find(button => button.dataset.id === focused)?.focus({preventScroll:true});
  section.hidden = !profiles.length && !message.textContent;
  list.hidden = !profiles.length;
  tools.hidden = !current;
  update.hidden = !current || !situation || sameSituation(current,situation);
  save.disabled = !situation;
}

export function forgetCurrentProfile() {
  currentId = null;
  setPensionPerson(null);
  say();
  refreshProfiles();
}

async function openProfile(id) {
  const profile = readProfiles(storage).find(item => item.id === id);
  if (!profile) return refreshProfiles();
  currentId = null;
  closeName();
  say();
  // Stays unselected unless its own choices were really restored.
  if (!await page.open(profile)) return;
  if (!stillMatches(profile,page.snapshot())) {
    page.reject('تغيرت قوائم المصدر منذ حفظ هذه الوضعية. راجع الاختيارات ثم اضغط «احسب الأجرة».');
    say('لم تعد وضعية «' + profile.name + '» مطابقة لقوائم المصدر. راجع اختياراتها.',true);
  }
  currentId = id;
  setPensionPerson(profile,true);
  refreshProfiles();
}

function change(edit, text) {
  try {
    const profiles = readProfiles(storage);
    const next = edit(profiles);
    writeProfiles(storage,next);
    say(text);
    return true;
  } catch (error) {
    say(error.message,true);
    return false;
  } finally {
    refreshProfiles();
  }
}

nameForm.addEventListener('submit',event => {
  event.preventDefault();
  const situation = page.snapshot();
  try {
    const profiles = readProfiles(storage);
    const name = checkName(profiles,nameInput.value,renaming ? currentId : null);
    if (!birthInput.validity.valid || !startInput.validity.valid) throw new Error('أكمل التاريخ أو امسحه.');
    const dates = checkDates(birthInput.value,startInput.value);
    if (renaming) {
      writeProfiles(storage,profiles.map(item => item.id === currentId ? {...item,name,...dates} : item));
    } else {
      if (!situation) throw new Error('انتظر اكتمال حساب الأجرة ثم احفظ.');
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2,8);
      writeProfiles(storage,[...profiles,{id,name,...dates,...situation}]);
      currentId = id;
    }
    setPensionPerson({name,...dates});
    closeName();
    say('حُفظت وضعية «' + name + '» في هذا المتصفح.');
    refreshProfiles();
    (renaming ? $('#profile-rename') : save).focus({preventScroll:true});
  } catch (error) {
    nameError.textContent = error.message;
  }
});
$('#profile-cancel').addEventListener('click',() => {
  closeName();
  (renaming ? $('#profile-rename') : save).focus({preventScroll:true});
});
nameForm.addEventListener('input',() => { nameError.textContent = ''; });
save.addEventListener('click',() => askName(false));
$('#profile-rename').addEventListener('click',() => askName(true));
list.addEventListener('click',event => {
  const button = event.target.closest('button');
  if (button) openProfile(button.dataset.id);
});
update.addEventListener('click',() => {
  const situation = page.snapshot();
  if (situation) {
    change(profiles => profiles.map(item => item.id === currentId ? {...item,...situation} : item),'حُفظت التعديلات.');
  }
});
$('#profile-delete').addEventListener('click',() => {
  const index = readProfiles(storage).findIndex(item => item.id === currentId);
  if (index < 0) return refreshProfiles();
  const profile = readProfiles(storage)[index];
  closeName();
  if (change(profiles => profiles.filter(item => item.id !== profile.id),'حُذفت وضعية «' + profile.name + '».')) {
    setPensionPerson(null);
    deleted = {profile,index};
    undo.hidden = false;
    undo.focus({preventScroll:true});
  }
});
undo.addEventListener('click',() => {
  if (!deleted) return;
  const {profile,index} = deleted;
  change(profiles => {
    checkName(profiles,profile.name,profile.id);
    return [...profiles.slice(0,index),profile,...profiles.slice(index)];
  },'أُعيدت وضعية «' + profile.name + '».');
});
window.addEventListener('storage',event => {
  if (event.key === STORAGE_KEY || event.key === null) refreshProfiles();
});

export function startProfiles(actions) {
  page = actions;
  refreshProfiles();
}

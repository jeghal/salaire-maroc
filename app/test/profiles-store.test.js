import test from 'node:test';
import assert from 'node:assert/strict';
import { checkDates, checkName, readProfiles, sameSituation, STORAGE_KEY, stillMatches, writeProfiles } from '../public/profiles-store.js';

const memory = value => {
  const data = new Map(value === undefined ? [] : [[STORAGE_KEY,value]]);
  return {getItem:key => data.get(key) ?? null,setItem:(key,item) => data.set(key,item)};
};
const profile = {id:'a',name:'أحمد',agency:'enseignants',input:{Grade:'1',Echelon:'6'},labels:{Grade:'الأولى',Echelon:'السابعة (542)'}};

test('saved situations are read back unchanged',() => {
  const storage = memory();
  assert.deepEqual(readProfiles(storage),[]);
  writeProfiles(storage,[profile]);
  assert.deepEqual(readProfiles(storage),[profile]);
});

test('damaged or blocked storage never breaks the page',() => {
  assert.deepEqual(readProfiles(memory('{oops')),[]);
  assert.deepEqual(readProfiles(memory('{"a":1}')),[]);
  assert.deepEqual(readProfiles(memory(JSON.stringify([null,{id:'x'},{...profile,input:null},profile]))),[profile]);
  const blocked = {getItem() { throw new Error('blocked'); },setItem() { throw new Error('blocked'); }};
  assert.deepEqual(readProfiles(blocked),[]);
  assert.throws(() => writeProfiles(blocked,[profile]),/تعذر الحفظ/);
});

test('names are trimmed, required and unique',() => {
  assert.equal(checkName([profile],'  سعاد   ب '),'سعاد ب');
  assert.throws(() => checkName([profile],'   '),/اكتب اسمًا/);
  assert.throws(() => checkName([profile],' أحمد '),/محفوظ من قبل/);
  assert.equal(checkName([profile],'أحمد','a'),'أحمد');
});

test('dates are optional but must be in order',() => {
  assert.deepEqual(checkDates('',undefined),{birth:'',serviceStart:''});
  assert.deepEqual(checkDates('1980-05-01',''),{birth:'1980-05-01',serviceStart:''});
  assert.deepEqual(checkDates('1980-05-01','2005-09-16'),{birth:'1980-05-01',serviceStart:'2005-09-16'});
  assert.throws(() => checkDates('2005-09-16','1980-05-01'),/بعد تاريخ الازدياد/);
});

test('a changed source list is detected even when the values are the same',() => {
  const {agency,input,labels} = profile;
  const now = {agency,input:{Echelon:'6',Grade:'1'},labels};
  assert.equal(sameSituation(profile,now),true);
  assert.equal(stillMatches(profile,now),true);
  assert.equal(stillMatches(profile,{...now,labels:{...labels,Echelon:'الثامنة (574)'}}),false);
  assert.equal(stillMatches(profile,{...now,input:{...input,Echelon:'5'}}),false);
  assert.equal(stillMatches(profile,{...now,input:{...input,Marie:'0'}}),false);
});

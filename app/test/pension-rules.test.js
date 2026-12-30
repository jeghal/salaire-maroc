import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  comparePensions, legalAgeInMonths, monthlyIncomeTax, pensionableSalary, statutoryPayCap,
} from '../public/pension-rules.js';

const teachers = JSON.parse(readFileSync(new URL('../data/teacher.json',import.meta.url),'utf8'));
const taxOf = payslip => payslip.deductions.find(({label}) => label === 'الضريبة على الدخل')?.amount ?? 0;
const compare = options => comparePensions({
  birth:'1970-01-01',serviceStart:'1998-01-01',reference:'10000',ageCategory:'general',...options,
});

test('rates before and after 2017, early and at the age limit',()=>{
  const {early,normal} = compare();
  assert.equal(early.rate,54.5);
  assert.equal(early.gross,5450);
  assert.equal(normal.rate,79.5);
  assert.equal(normal.gross,7950);
  assert.equal(normal.net,7751.25);
});

test('legal age by year of birth',()=>{
  const age = (year,category = 'general') => legalAgeInMonths(Date.UTC(year,5,1),category) / 12;
  assert.deepEqual([1956,1957,1959,1961,1962].map(year => age(year)),[60,60.5,61.5,62.5,63]);
  assert.equal(age(1970,'special65'),65);
});

test('income tax matches every saved payslip',()=>{
  for (const {payslip} of teachers) {
    const tax = monthlyIncomeTax(payslip.gross,pensionableSalary(payslip));
    assert.ok(Math.abs(tax - taxOf(payslip)) < .05,payslip.summary.join());
  }
});

test('cap from the payslip leaves out family allowances and extra lessons',()=>{
  const payslip = teachers.at(-1).payslip;
  const cap = statutoryPayCap(payslip);
  assert.equal(cap,Math.round((payslip.gross - taxOf(payslip)) * 100) / 100);
  const family = {...payslip,gross:payslip.gross + 900,
    gains:[...payslip.gains,{label:'تعويضات عائلية',amount:900}]};
  assert.equal(statutoryPayCap(family),cap);
  const extra = {...payslip,gross:payslip.gross + 1500,
    gains:[...payslip.gains,{label:'تعويضات عن حصص التعليم الإضافية',amount:1500}]};
  assert.ok(Math.abs(statutoryPayCap(extra) - cap) < .05);
  assert.equal(statutoryPayCap({gross:5000,gains:[],deductions:[]}),null);
});

test('pension never exceeds the salary cap for any saved teacher',()=>{
  for (const {payslip} of teachers) {
    const cap = statutoryPayCap(payslip);
    const {normal} = compare({birth:'1965-01-01',serviceStart:'1986-09-01',
      reference:pensionableSalary(payslip),salaryCap:cap});
    assert.ok(normal.gross <= cap);
    assert.equal(normal.capSource,'salary');
    assert.equal(normal.likelyCap,null);
  }
});

test('an entered cap wins, and a specific reference does not take the salary cap',()=>{
  const long = {birth:'1965-01-01',serviceStart:'1986-09-01',reference:'20000',salaryCap:15000};
  assert.equal(compare(long).normal.gross,15000);
  assert.equal(compare({...long,limitCap:'16000'}).normal.gross,16000);
  const specific = compare({...long,limitReference:'20000'}).normal;
  assert.equal(specific.capSource,null);
  assert.ok(specific.likelyCap > 0 && specific.likelyCap < specific.gross);
});

test('no warning when a manual pension stays under the likely cap',()=>{
  assert.equal(compare().normal.likelyCap,null);
});

test('minimum pension before and from 2027',()=>{
  const at = (serviceStart,limitDate) =>
    compare({birth:'1963-01-01',serviceStart,limitDate,reference:'2000'}).normal;
  assert.equal(at('2010-01-01','2026-12-31').gross,1500);
  assert.equal(at('2019-01-01','2026-12-31').gross,1000);
  assert.equal(at('2019-01-01','2026-12-31').raisedIn2027,true);
  assert.equal(at('2010-01-01','2027-01-01').gross,1700);
  assert.equal(at('2021-01-01','2027-01-01').gross,1700);
  assert.ok(at('2023-01-01','2027-01-01').gross < 1000);
});

test('impossible dates are refused',()=>{
  assert.throws(()=>compare({birth:'1995-01-01'}),/18/);
  assert.throws(()=>compare({birth:'1980-01-02'}),/18/);
  assert.doesNotThrow(()=>compare({birth:'1980-01-01'}));
  assert.throws(()=>compare({limitDate:'2126-01-01'}),/حد السن/);
  assert.throws(()=>compare({limitDate:'2032-12-31'}),/حد السن/);
  assert.doesNotThrow(()=>compare({limitDate:'2035-01-01'}));
  assert.throws(()=>compare({serviceStart:'1998-02-30'}),/تاريخ/);
});

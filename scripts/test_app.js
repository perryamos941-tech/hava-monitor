'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('app.js','utf8').split('\ndocument.querySelectorAll')[0];
const ctx=vm.createContext({console,Intl,Date});
vm.runInContext(source,ctx);
vm.runInContext(String.raw`
const a={id:'a',source:'HyD XP',category:'road',distance_m:80,details:{PLAN_ID:'42'},valid_from:'2026-12-13',valid_to:'2027-01-02'};
const b={...a,id:'b',distance_m:900};
const c={...a,id:'c',details:{PLAN_ID:'43'}};
const test={groups:groups([a,b,c]).length,parts:groups([a,b])[0].parts.length,nearest:groups([a,b])[0].distance,key:projectKey(a),cnp:projectKey({id:'x',category:'cnp',details:{'許可證':'C1'}}),badDate:dateISO('20260230'),range:period(a),health:health({error:'TLS'}),today:hkToday(),limit:futureLimit(7)};
`,ctx);
const r=vm.runInContext('test',ctx);
assert.equal(r.groups,2);assert.equal(r.parts,2);assert.equal(r.nearest,80);
assert.equal(r.key,'HyD XP:42');assert.equal(r.cnp,'EPD CNP:C1');
assert.equal(r.badDate,null);assert.equal(r.range[0],'2026-12-13');assert.equal(r.range[1],'2027-01-02');
assert.equal(r.health,'失敗／無可用資料');assert.equal((Date.parse(r.limit)-Date.parse(r.today))/86400000,7);
const html=fs.readFileSync('index.html','utf8');for(const id of ['health','forecast','layers','moreRecords','map','permitFilter','sourceErrors'])assert.ok(html.includes('id="'+id+'"'),id);
assert.equal(vm.runInContext("errorSources({a:{error:'TLS'},b:{count:0}}).length",ctx),1);
console.log('V0.3.1 frontend regression assertions passed');

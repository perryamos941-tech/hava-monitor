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

for(const [iso,n] of [['2026-12-26T15:59:59Z',0],['2026-12-26T16:00:00Z',2],['2026-12-27T15:59:59Z',2],['2026-12-27T16:00:00Z',0]]){
 ctx.Date=class extends Date{constructor(...args){super(...(args.length?args:[iso]))}}
 assert.equal(vm.runInContext(`(()=>{
 const r={...a,valid_from:'2026-12-28'}
 return eveGroups([r,{...r,id:'segment'},{...r,id:'noise',source:'EPD CNP',category:'cnp',details:{}},{...c,valid_from:r.valid_from,distance_m:1001},{...c,valid_from:r.valid_from,distance_m:null},{...c,valid_from:r.valid_from,source:'TD'}],1).length
 })()`,ctx),n,iso)
}
ctx.Date=Date

ctx.Date=class extends Date{constructor(...args){super(...(args.length?args:['2026-12-13T01:00:00Z']))}}
assert.equal(vm.runInContext(`(()=>{
 const entries=[a,b,{...c,category:'cnp',source:'EPD CNP'},
 {...c,valid_from:'2026-12-14'},{...a,id:'unlocated',distance_m:null,valid_from:'2026-12-14',details:{}},
 {...a,id:'late',valid_from:'2026-12-20',details:{}},{...a,id:'outside',valid_from:'2026-12-21',details:{}}]
 return permitTotals(entries,1).join(',')
})()`,ctx),'1,1,1,2')
ctx.Date=Date
console.log('V0.8.2 permit window and radius OK')

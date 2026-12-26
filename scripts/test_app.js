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
console.log('V0.9.3 permit window and radius OK')

assert.equal(vm.runInContext(`(()=>{
 const h=3600000, now=Date.parse('2026-12-13T03:45:00Z')
 const row=(event,n)=>({event,at:new Date(now-h*n).toISOString()})
 const sample=coverage([row('push',1),row('schedule',2),row('workflow_dispatch',1.5),row('watchdog',.25)],now)
 if(sample.full||sample.n!==2||sample.longest!==105||sample.gaps!==1)return false
 const good=coverage(Array.from({length:145},(_,i)=>row('watchdog',i/2)),now)
 if(!good.full||good.gaps||coverage([],now).n)return false
 const p={category:'plan',distance_m:null,details:{程序:'申請',地點:'新界元朗大旗嶺丈量約份第116約'}}
 const w={category:'wsd',distance_m:null,details:{DISTRICT_ZHT:'元朗區',LONG_ADDRESS_ZHT:'元朗鳳池村 , 元朗水田村一帶'}}
 return referenceGroups([p,w],1).length===0&&referenceGroups([p,w],3).length===2&&
 !placeMatches({...p,distance_m:50},'大旗嶺')&&!placeMatches({...w,details:{...w.details,DISTRICT_ZHT:'屯門區'}},'鳳池村')&&
 !placeMatches({...p,details:{程序:'申請',地點:'元朗大旗嶺路丈量約份'}},'大旗嶺')
})()`,ctx),true)
console.log('V0.9.3 coverage and village grouping passed')

assert(vm.runInContext("modeMatch({title:'MTR Long Ping Station',category:'cnp'},'traffic')",ctx))
assert(vm.runInContext("Math.abs(metres91(22.444933,114.035964)-998.77)<.1",ctx))

assert(vm.runInContext("upcomingBus(['朗天苑 → 高鐵西九龍站']) && !upcomingBus(['朗天苑 → 屯門公路轉車站'])",ctx))

assert(vm.runInContext(`(()=>{
 const [first,south,north]=schemes.green.parts
 const joins=(p,pt)=>p.path.some(x=>x[0]===pt[0]&&x[1]===pt[1])
 return joins(first,north.path[0])&&joins(north,south.path[0])&&south.branches.length===1&&
 [south,north].every(p=>p.branches.every(b=>joins(p,b[0])&&!joins(p,b.at(-1))))&&
 first.path[0][0]<22.425&&south.path.at(-1)[1]>114.018
})()`,ctx))

assert(vm.runInContext(`(()=>{
 const line={id:'1',source:'HyD XP',details:{REF_ID_1:'7_1_2',PLAN_ID:'7'},geometry:{type:'LineString',coordinates:[[114,22.43],[114.03,22.437]]}}
 const area={...line,id:'2',geometry:{type:'Polygon',coordinates:[[[114,22],[114.1,22],[114.1,22.4],[114,22]]]}}
 const rows=[line,area]
 return sectionCount(rows)===1&&shareKey(line)!==shareKey(area)&&sharedMatches(rows,shareKey(area))[0]===area&&
 sharedMatches(rows,'HyD XP:7|7_1_2').length===2&&sourceVertex(line)[1]===114.03&&sourceVertex(area)[0]===22.4&&
 dateLine({category:'wsd',details:{DISTRICT_ZHT:'屯門區',WATER_TYPE_DESCRIPTION_ZHT:'鹹水'}}).includes('屯門區 · 鹹水')
})()`,ctx))
console.log('Section count, legacy links, geometry and water districts OK')

assert(vm.runInContext(`(()=>{
 const rows=['823','827','829'].map(n=>({source:'城規會 · 處理中的規劃申請',category:'plan',details:{程序:'規劃許可申請',申請編號:'A/YL-TT/'+n,地點:'元朗大旗嶺丈量約份第116約多個地段'+(n==='823'?'及毗連政府土地':'')}}))
 const [south,north]=referenceGroups(rows,1)
 return !referenceGroups(rows,.5).length&&referenceGroups(rows,5).length===2&&south.lat<north.lat&&north.lat<22.434&&
 south.records.length===1&&north.records.length===1&&!placeMatches(rows[2],'大旗嶺')&&!tpbSite({...rows[1],details:{...rows[1].details,地點:'元朗'}})
})()`,ctx))

assert(vm.runInContext(`(()=>{
 const backup=new Date(Date.now()-61*60000).toISOString()
 data.last_schedule='invalid';data.last_backup=backup;data.trigger='push';data.generated_at=new Date().toISOString()
 return lastAuto()===backup&&syncLabel().includes('逾時')&&trigger94()==='程式提交'&&
 hkGrid94(22.43104,114.03276).includes('821430')&&!hkGrid94(22,114)&&
 planClass94({details:{}})==='未定位'&&planClass94({parcel_ref:{}})==='地段界線參考'
})()`,ctx))

assert(vm.runInContext(`(()=>{
 const item={at:'2026-12-08T16:00:00Z',project_id:'A',action:'新增'}
 const index=recentIndex11([item,{...item,project_id:'B',at:'2026-12-08T15:59:59Z'},
  {...item,project_id:'C',action:'來源不再列出（非完工證明）'},
  {...item,project_id:'D',action:'延期',tracking_id:'house'}],'2026-12-15')
 return index.size===3&&index.get('A').fresh&&!index.get('house').fresh&&
  !index.has('B')&&!index.has('C')&&staleHours({interval_minutes:360})>6
})()`,ctx))

assert(vm.runInContext(`(()=>{
 const now=Date.now(),a=new Date(now-7200000).toISOString(),b=new Date(now-60000).toISOString()
 data.last_schedule=b;data.last_backup=b
 data.history=[{at:a,event:'schedule',checked:2,failed:['WSD']},{at:b,event:'schedule',checked:1,failed:['WSD']},
 {at:b,event:'watchdog',checked:1,successful:0},{at:b,event:'watchdog',checked:0}]
 return lastAuto()===a&&syncLabel().includes('逾時')&&scheduleReview(now).includes('主排程 1 次 · 備援 0 次')&&
 effectiveCheck({event:'schedule',checked:1,successful:1,failed:['stale']})
})()`,ctx))

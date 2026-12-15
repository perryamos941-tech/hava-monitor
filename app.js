'use strict';
const CENTER=[22.43761,114.0303],labels={cnp:'CNP 建築噪音',road:'道路工程',water:'水管工程',power:'地下電纜／電力',drain:'渠務工程',telecom:'電訊工程',cable:'電纜／管道（用途未確認）',gas:'煤氣工程',xp:'其他掘路',wsd:'暫停供水',plan:'規劃發展',eia:'EIA 環評',ep:'EP 環境許可證',notice:'公眾查閱'},colors={cnp:'#ba4c49',road:'#8063aa',water:'#227bb6',power:'#b97a24',drain:'#56796b',telecom:'#775c89',cable:'#8a6851',gas:'#b15c38',xp:'#746451',wsd:'#227bb6',plan:'#355f96',eia:'#398064',ep:'#398064',notice:'#9d581b'};
let data={sources:{},records:[],changes:[]},radius=1,page='home',filter='all',map,layer,ring,lastFitRadius=0,visibleLayers=new Set(Object.keys(labels)),limit=40,searchTimer,mapKey='',forecastDays=7,loadError=false,displayDay='';
const $=id=>document.getElementById(id);
const el=(tag,txt,cls)=>{const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;if(cls)e.className=cls;return e};
const safeLink=(url,txt)=>{try{const u=new URL(url);if(u.protocol!=='https:')return el('span',txt);const a=el('a',txt);a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';return a}catch{return el('span',txt)}};
const time=v=>v?new Date(v).toLocaleString('zh-HK',{timeZone:'Asia/Hong_Kong',hour12:false}):'未有成功同步';
function dateISO(v){const m=String(v||'').trim().match(/^(\d{4})-?(\d{2})-?(\d{2})$/);if(!m)return null;const s=m[1]+'-'+m[2]+'-'+m[3];try{return new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s?s:null}catch{return null}}
function period(r){let a=dateISO(r.valid_from||r.details?.Start_Date),b=dateISO(r.valid_to||r.details?.End_Date);if(r.category==='cnp'&&(!a||!b)){const m=(r.details?.['有效期']||'').match(/^\s*(\d{4}-\d{2}-\d{2})\s*(?:-|–|to|至)\s*(\d{4}-\d{2}-\d{2})\s*$/i);if(m){a=dateISO(m[1]);b=dateISO(m[2])}}return a&&b&&b<a?[null,null]:[a,b]}
function isPermit(r){return r.category==='cnp'||String(r.source||'').startsWith('HyD XP')}
function cnpStatus(r){const [a,b]=period(r);if(!a||!b)return 'unknown';const now=displayDay||hkToday();return now<a?'future':now>b?'expired':'valid'}
function permitMatches(r){if(!isPermit(r))return true;const f=$('permitFilter').value,s=cnpStatus(r);return f==='all'||(f==='current'&&s!=='expired')||f===s}
const permitText={valid:'有效期內',future:'尚未生效',expired:'已過期',unknown:'日期未確認'};
function dateLine(r){if(r.source==='TD Roadworks'&&r.details?.starttime)return '預定施工 '+r.details.starttime+' 至 '+(r.details.endtime||'待確認');if(r.district)return r.status;if(r.category==='wsd')return [r.details.DISTRICT_ZHT,r.details.WATER_TYPE_DESCRIPTION_ZHT,r.details.STATUS_ZHT,r.details.SUSPENSION_DATE_TIME&&'停水 '+r.details.SUSPENSION_DATE_TIME,r.details.ACTUAL_RESUMPTION_DATE_TIME&&'復水 '+r.details.ACTUAL_RESUMPTION_DATE_TIME].filter(Boolean).join(' · ');if(r.capacity)return r.status;if(r.housing)return r.id==='housing:SPHR'&&data.feeds?.[forecastKey]?r.status:'官方文件摘要 · 2026-12-13 核對';if(r===siuLo)return '歷史方案 · 未核實動工日期';if(r.category==='plan'&&r.details?.程序){const d=r.details;return [d.意見截止日期&&'意見截止 '+d.意見截止日期,d.暫定會議日期&&'暫定會議 '+d.暫定會議日期+(d.暫定會議日期<hkToday()?'（已過，結果待核對）':'')].filter(Boolean).join(' · ')||'日期待核實'}const [a,b]=period(r);if(isPermit(r))return '許可日期：'+(a||'未公布')+' 至 '+(b||'未公布')+' · '+permitText[cnpStatus(r)];if(r.category==='wsd'){const es=Object.entries(r.details||{}).filter(([k,v])=>v&&/date|time|start|end|日期|時間|開始|完結/i.test(k));return es.length?es.slice(0,4).map(([k,v])=>k+'：'+v).join(' · '):'停水日期：請查閱官方通告'}return '日期：以官方文件為準'}
let districtHomes=[];
// Approximate interior references read from the two TPB gists (pp. 4–5).
// Road/canal crossing south of Yuen Long Highway, footbridge and Tranquil Trees Living.
// Only active matching case numbers and addresses qualify. Never assign distance_m.
const tpbSites={
 'A/YL-TT/827':{lat:22.43104,lon:114.03276,side:'北',date:'20261201',suffix:''},
 'A/YL-TT/823':{lat:22.43080,lon:114.03286,side:'南',date:'20261117',suffix:'及毗連政府土地'}
}
function tpbSite(r){
 const no=r.details?.申請編號,p=tpbSites[no]
 if(!p||r.source!=='城規會 · 處理中的規劃申請'||r.distance_m!=null||r.details.地點!=='元朗大旗嶺丈量約份第116約多個地段'+p.suffix)return null
 return {...p,no,name:no+' · 大樹下東路（'+p.side+'）約址',wiki:'https://www.tpb.gov.hk/tc/plan_application/Attachment/'+p.date+'/s16_'+no.replaceAll('/','_')+'_0_gist.pdf#page=4'}
}
function locationGrade(r){
 const site=tpbSite(r)
 if(site)return 'D · 元朗公路以南，大樹下東路旁（'+site.side+'面地塊）· 圖則推算約址'
 if(r.parcel_ref)return 'C · 地段界線參考 · 申請範圍未核實'
 if(r.distance_m==null&&['plan','wsd'].includes(r.category)&&r!==siuLo){
  const refs=planPlaces.filter(([name])=>placeMatches(r,name)).map(x=>x[0])
  if(refs.length)return 'E · '+refs.join('、')+' 地名參考，未核實範圍'
 }
 if(r.pin)return 'B · 官方參考點 · '+Math.round(r.distance_m)+' m';
 if(r.housing)return 'D · 圖則及道路推算約址';
 if(r===siuLo)return 'D · 筱廬地標參考';
 if(r.distance_m==null)return 'E · 未定位 · 僅供區域參考';
 return (['Polygon','MultiPolygon'].includes(r.geometry?.type)?'A · 官方範圍':'B · 官方點位或路段')+' · '+Math.round(r.distance_m)+' m'
}

// WGS84 local curvature for short distances between reference points.
function metres91(y,x,lat=CENTER[0],lon=CENTER[1]){
 const rad=Math.PI/180,phi=(lat+y)*rad/2,e=0.0066943799901413165,k=1-e*Math.sin(phi)**2
 return Math.hypot((y-lat)*(1-e)/k,(x-lon)*Math.cos(phi))*6378137*rad/Math.sqrt(k)
}
// Regional corridors, deliberately outside the measured project layer.
// Approximate control points traced from TTC 66/2026 Annex 1, page 5.
// Never treat these as surveyed coordinates or service stops.
const greenDoc='https://www.districtcouncils.gov.hk/yl/doc/2024_2027/tc/committee_meetings_doc/ttc/31633/TTC_2026_paper_66.pdf'
// TTC 66/2026, Appendix 1. Trace in a 618 x 875 page, origin (515,58) in viewer.
// Similarity fit to Nai Wai (668,691), HSK (684,601), TSW (840,443), Chung Fu (766,300).
// Local east/north metres. Controls differ by 11–67 m; not an accuracy bound elsewhere.
function trace93(points){
 return points.map(([x,y])=>{
  const dx=x-684,dy=601-y
  return [22.4+(3598.75+10.80268*dy+.01489*dx)/110750,114+(-1200.75+10.80268*dx-.01489*dy)/102930]
 })
}
const phase93=trace93([[665,687],[655,679],[655,675],[668,641],[666,630],[667,624],[678,602],[677,598],[666,594],[664,590],[680,550],[681,543],[679,524],[681,520],[692,516],[695,510],[708,467],[707,458],[694,440],[689,436],[645,436],[643,433],[639,394],[641,389],[664,373],[674,370]])
const north93=trace93([[674,370],[683,366],[700,354],[700,349],[696,343],[687,335],[699,315],[704,312],[720,309],[733,303],[739,302],[763,302]])
const south93=trace93([[733,303],[732,319],[734,333],[740,351],[750,370],[776,412],[785,430],[790,447],[791,455],[790,496],[785,528],[786,539],[790,551],[797,563],[806,573],[815,580],[832,589],[840,591],[850,586],[863,583],[870,574],[875,571],[891,566],[911,555],[918,555],[924,565],[925,593],[928,615],[934,632],[945,650],[951,656],[958,658],[977,654],[982,650],[992,621]])
const schemes={
 green:{name:'智慧綠色集體運輸',title:'洪水橋／厦村及元朗南',parts:[
  {name:'第一階段 · 泥圍至洪水橋／厦村',state:'擬議走線',color:'#09644f',path:phase93,text:'約 4.5 公里，規劃設 7 站。政府目標於 2031 年或之前完成相關道路工程，通車日期另行公布。',url:greenDoc+'#page=5'},
  {name:'餘下階段 · 元朗南延伸',state:'規劃中',color:'#007f97',path:south93,branches:[trace93([[790,496],[806,493],[808,490],[806,482],[818,474],[822,468]])],text:'經屏山往元朗南，另有支線通往天水圍站一帶。南端箭嘴只表示未來延伸方向，未有明確終點，地圖不繪出該段。政府目標於 2027 年上半年展開餘下階段設計工作。未確認在朗天峰設站。',url:greenDoc+'#page=5'},
  {name:'餘下階段 · 向北延伸至頌富',state:'規劃中',color:'#007f97',path:north93,branches:[trace93([[687,335],[670,320],[655,305]])],text:'分別向流浮山方向及輕鐵頌富站延伸。全系統約 16 公里，採用無實體軌道的膠輪路面運輸。',url:greenDoc+'#page=5'}
 ]},
 rail:{name:'鐵路',title:'元朗及新界西北鐵路項目',parts:[
  {name:'北環綫主綫',state:'已批准 · 工程推展中',color:'#674498',path:[[22.4348,114.0634],[22.4573,114.0533],[22.4754,114.062],[22.5,114.073],[22.502,114.105]],text:'錦上路經凹頭、牛潭尾及新田接駁古洞。只標示站區，按港鐵時間表預計 2034 年完成建造工程。',url:'https://mtrnorthernlink.hk/index.php/tc/project-timeline'},
  {name:'港深西部鐵路 · 香港段',state:'2026 年 12 月 11 日刊憲',color:'#ab477d',path:[[22.4319,113.9884],...trace93([[742,372],[659,292]])],text:'示意洪水橋、厦村、流浮山三個擬建站區。香港段約 7.3 公里，跨海往前海的部分未繪出。',url:'https://www.info.gov.hk/gia/general/202612/11/P2026121100255p.htm'},
  {name:'屯馬綫洪水橋新站',state:'興建中',color:'#a55013',path:[[22.4319,113.9884]],text:'天水圍與兆康之間的新站，圖示為站區約址。',url:'https://www.mtr.com.hk/archive/corporate/en/press_release/PR-24-061-C.pdf'}
 ]},
 bus:{name:'新巴士線',title:'元朗區擬開辦巴士服務',parts:[
  {name:'朗天苑往高鐵西九龍站',state:'九巴曾公布籌備 · 待核實開辦日期',color:'#23559d',path:[[22.4406,114.0153],[22.305,114.165]],text:'九巴公布構想途經大欖隧道轉車站及深水埗。起點是朗邊的朗天苑，與朗天峰不同。只示意主要地區，未確認途經十八鄉路。',url:'https://www1.kmb.hk/news_detail.html?id=1394&year=2026'}
 ]}
}
let corridorLayer,projectType='green',priorMode='all',wasPlans=false
function upcomingBus(rows){
 return rows.some(s=>/朗天苑|朗邊/.test(s)&&/西九龍|高鐵/.test(s))
}
function planParts(){
 if(projectType==='bus'&&upcomingBus(data.feeds?.['交通 · 巴士及小巴站序']?.rows||[]))return []
 return schemes[projectType].parts
}
function planFocus(parts){
 if(!map||!parts.length)return
 map.closePopup()
 const pts=parts.flatMap(p=>[...p.path,...(p.branches||[]).flat()])
 if(parts.length>1)pts.push(CENTER)
 if(pts.length===1)map.setView(pts[0],14,{animate:false})
 else map.fitBounds(pts,{paddingTopLeft:[54,106],paddingBottomRight:[78,78],maxZoom:14,animate:false})
}
function planDetails(p){
 const d=el('div',undefined,'project92')
 d.style.borderLeftColor=p.color
 const name=el('strong',p.name)
 d.append(name,el('small',p.state),el('p',p.text),safeLink(p.url,p.url.startsWith(greenDoc)?'官方走線圖 · 附件一 ↗':'查閱原文 ↗'))
 return d
}
function hint93(){
 const hint=$('mapHint')
 if(map&&map.getZoom()>14)hint.textContent='街道比例已隱藏示意圖，按「全段」恢復'
 else hint.textContent=projectType==='green'?'概略走線 · 實線為第一階段，虛線為餘下階段':projectType==='rail'?'只標示站區概位 · 詳情列出沿途車站':'只標示起訖地區 · 途經地區見詳情'
 if(projectType==='green')hint.append(safeLink(greenDoc+'#page=5','對照原圖 ↗'))
}
function draw93(){
 if(!map||!corridorLayer||$('mode').value!=='transit')return
 corridorLayer.clearLayers()
 hint93()
 if(map.getZoom()>14)return
 const green=projectType==='green',bus=projectType==='bus'
 const parts=planParts()
 if(green){
  const lines=parts.flatMap((p,i)=>[p.path,...(p.branches||[])].map(path=>({p,i,path})))
  for(const {path} of lines)L.polyline(path,{weight:8,color:'white',interactive:false,smoothFactor:.25}).addTo(corridorLayer)
  for(const {p,i,path} of lines)L.polyline(path,{weight:4,color:p.color,smoothFactor:.25,dashArray:i?'6 5':null}).bindPopup(()=>planDetails(p),{maxWidth:240}).addTo(corridorLayer)
 }
 parts.forEach((p,i)=>{
  if(!green)for(const pt of p.path)L.circle(pt,{radius:bus?650:360,color:p.color,weight:2,fillOpacity:.16}).bindPopup(()=>planDetails(p),{maxWidth:240}).addTo(corridorLayer)
  const names=green?[['第一階段','元朗南','頌富'][i]]:bus?['朗天苑','西九龍']:[['北環綫','港深西部鐵路','洪水橋站'][i]]
  names.forEach((name,j)=>{
   const label=el('span',name)
   label.style.backgroundColor=p.color
   const pt=p.path[green?[18,27,11][i]:bus?j:[2,2,0][i]]
   L.marker(pt,{title:p.name,icon:L.divIcon({className:'schemeLabel',html:label,iconSize:[10,10],iconAnchor:[5,5]})}).bindPopup(()=>planDetails(p),{maxWidth:240}).addTo(corridorLayer)
  })
 })
}
function paintPlans(fit=false){
 const config=schemes[projectType],parts=planParts()
 const list=$('schemeList');list.replaceChildren(el('h2',config.title))
 corridorLayer?.clearLayers()
 for(const b of document.querySelectorAll('[data-scheme]'))b.setAttribute('aria-pressed',String(b.dataset.scheme===projectType))
 if(projectType==='green')list.append(el('p','按元朗區議會文件第 66/2026 號附件一重繪，位置有偏差。請勿用作判斷個別屋苑距離或出入口位置。'))
 if(!parts.length)list.append(el('p','已有相關班次紀錄，暫不列作未來新線。請核對最新公告。'))
 for(const p of parts){
  const card=planDetails(p),focus=el('button','聚焦地圖')
  focus.onclick=()=>{sheet('low');planFocus([p])}
  if(map)card.append(focus)
  list.append(card)
 }
 const notices=$('schemeDocs');notices.replaceChildren()
 for(const [k,f] of Object.entries(data.feeds||{})){
  if(!k.startsWith('交通 · ')||!f.links)continue
  for(const title of f.rows){
   const ok=projectType==='green'?/集體運輸/.test(title):projectType==='rail'?/北環綫|西部鐵路|洪水橋站/.test(title):/元朗區巴士路線計劃|開辦.*(?:巴士|小巴)|新增.*巴士路線/.test(title)
   if(ok&&f.links[title]){const para=el('p');para.append(safeLink(f.links[title],title));notices.append(para)}
  }
 }
 if(projectType==='green'&&data.feeds?.['交通 · 元朗南運輸系統走線']?.rows?.[0]!=='文件版本 428cd92ad569e3f5d12c')list.prepend(el('p','官方走線文件版本有變或未能核實，圖上仍為舊版示意，請對照原圖。','warn'))
 if(projectType==='bus'){
  const routes=data.feeds?.['交通 · 專營巴士走線核對']
  if(routes){
   const note=routes.diff?time(routes.diff.at)+' 走線資料有變 · '+routes.diff.routes.slice(0,8).join('、')+'。可能為改道、班次差異或修訂，須核對通告。':'已建立 5 公里內走線比較基準。'
   notices.append(el('p',note),safeLink(routes.url,'運輸署專營巴士路線 ↗'))
  }
 }
 if(!notices.childElementCount)notices.append(el('p','暫未有其他相關文件。'))
 $('dockTitle').textContent=$('dockTitle').dataset.summary='未來交通 · '+config.name+' · 查看詳情'
 if(fit)planFocus(parts)
 draw93()
}
function renderTransit91(){
 const active=$('mode').value==='transit',changed=active!==wasPlans
 document.body.classList.toggle('plans92',active);const reset=$('resetMap')
 reset.title=active?'查看全段':'回到 HAVA 朗天峰'
 reset.setAttribute('aria-label',reset.title)
 reset.querySelector('span').textContent=active?'全段':'HAVA'
 $('transport91').hidden=!active
 $('quickTraffic').setAttribute('aria-pressed',String(active))
 $('quickTraffic').textContent=active?'返回':'新交通'
 if(active){
  if(changed)$('browse').scrollTop=0
  if(map&&!corridorLayer){corridorLayer=L.layerGroup().addTo(map);map.on('zoomend',draw93)}
  if(map&&ring)ring.remove()
  paintPlans(changed)
 }else if(changed){
  corridorLayer?.clearLayers()
  if(map&&ring){ring.addTo(map);resetMap()}
 }
 wasPlans=active
}
function choosePlan(k){
 if(!Object.hasOwn(schemes,k))return
 if(page!=='home')setPage('home')
 projectType=k
 if(location.hash.startsWith('#transit-'))history.replaceState(null,'','#transit-'+k)
 if($('mode').value!=='transit'){priorMode=$('mode').value;setMode('transit')}
 else{sheet('low');paintPlans(true)}
 $('browse').scrollTop=0
}
function wireTransit91(){
 $('quickTraffic').onclick=()=>{if($('mode').value==='transit'){if(location.hash.startsWith('#transit-'))history.replaceState(null,'',location.pathname+location.search);setMode(priorMode)}else choosePlan('green')}
 for(const b of document.querySelectorAll('[data-scheme]'))b.onclick=()=>choosePlan(b.dataset.scheme)
}

function modeMatch(r,mode){
 const cat=r.category,desc=r.title+' '+(r.details?.用途分類||'')+' '+(r.details?.擬議用途||'');
 switch(mode){
 case 'life':return ['cnp','wsd','water','drain','power','gas','telecom','cable','road','xp'].includes(cat);
 case 'future':return cat==='plan';
 case 'transit':return false;
 case 'traffic':return cat==='road'||/交匯處|擴闊|公路|道路|行人|鐵路|鐵路站|交通|巴士|輕鐵|港鐵|路軌|小巴|北環綫|屯馬綫|railway|highway|footpath|\b(?:mtr|lrt|bus|rail|station|minibus|interchange|road)\b/i.test(desc);
 case 'community':return /安老|醫療|院舍|福利|學校|體育館|公園|社區|遊樂場|醫院|幼稚園|clinic|school|hospital/i.test(desc);
 case 'env':return ['cnp','eia','ep','notice','plan'].includes(cat);
 default:return true;
 }
}
function displayable(r,mode,history){
 return modeMatch(r,mode)&&(history||r.category!=='wsd'||!/已恢復|resumed|restored/i.test((r.details?.STATUS_ZHT||'')+' '+(r.details?.STATUS||'')))
}
function sheet(level){
 document.body.dataset.sheet=level;
 $('handle').setAttribute('aria-expanded',String(level!=='low'));
 if(level!=='low')options(false)
}
function options(show){
 if(show){$('preferences').open=false;legend94(false);$('options').scrollTop=0}
 $('options').hidden=!show;$('settings').setAttribute('aria-expanded',String(show));
 if(show)sheet('low')
}
function detailSheet(){
 if($('mapArea').classList.contains('expanded'))$('expandMap').click();
 $('browse').hidden=true;$('mapDetails').hidden=false;$('dock').scrollTop=0;$('mapDetails').scrollTop=0;
 $('dockTitle').textContent='項目詳情 · 上拉查看更多';sheet('mid')
}
function setMode(name){
 if(name==='transit'&&$('mode').value!=='transit')priorMode=$('mode').value;
 
 $('mode').value=name;filter='all';limit=40;closeDetails();$('search').value='';$('permitFilter').value='current';
 for(const b of $('filters').children)b.setAttribute('aria-pressed',String(b.textContent==='全部'));
 visibleLayers=new Set(Object.keys(labels));for(const c of $('layers').querySelectorAll('input'))c.checked=true;
 for(const k of Object.keys(homeColours))homeVisible.add(k);
 sheet('low');options(false);display()
}
function revealHousing(target){
 setPage('home');radius=target?([.5,1,3,5].find(x=>x*1000>=Math.max(1000,target.distance_m||0))||5):1;syncRadius();setMode('future');
 requestAnimationFrame(()=>{if(!map)return;map.invalidateSize();
 if(target)focusHousing(target);else resetMap()})
}

// Only automatic snapshots count. A gap is evidence of missing snapshots, not proof of a failed run.
function coverage(rows,now=Date.now()){
 const hour=3600000,start=now-72*hour
 const times=rows.filter(r=>['watchdog','schedule'].includes(r.event)).map(r=>Date.parse(r.at)).filter(t=>t<=now).sort((a,b)=>a-b)
 const recent=times.filter(t=>t>=start),full=times.some(t=>t<=start)
 const points=full?[start,...recent,now]:[...recent,now]
 let gaps=0,longest=0
 for(let i=1;i<points.length;i++){
  const gap=points[i]-points[i-1]
  if(gap>=hour)gaps++
  longest=Math.max(longest,gap)
 }
 return {full,gaps,longest:Math.floor(longest/60000),n:recent.length}
}
function publicStatus(){
 const last=lastAuto(),age=Date.now()-Date.parse(data.generated_at)
 if(loadError)return '讀取失敗，正顯示上次資料'
 if(age>=3600000)return '資料已超過 1 小時，請核對官方通告'
 if(!last||Date.now()-Date.parse(last)>=3600000)return '⚠ '+syncLabel()
 return '近 1 小時有自動更新'
}
function daily(totals){
 const host=$('daily'),today=hkToday()
 const starts=groups(permitWindow(data.records,radius,today,today))
 host.replaceChildren(el('strong','今日社區摘要 · '+kmLabel(radius)),el('p','今天 '+starts.length+' 個許可／計劃生效，明天 '+totals[2]+' 個。未來 7 日共 '+totals[3]+' 個（包括明天）。'))
 if(starts.length){
  const list=el('details');list.append(el('summary','今天生效的項目'),...starts.map(projectCard));host.append(list)
 }
 const water=data.records.filter(r=>r.category==='wsd'&&displayable(r,'life',false))
 const w=el('details')
 w.append(el('summary','元朗及屯門停水通告 · '+water.length+' 項（不限距離）'),el('p','不包括已恢復供水。請核對受影響地址、日期及供水類別。','meta'))
 if(data.sources['WSD Suspension']?.error||!data.sources['WSD Suspension']?.success_at)w.append(el('p','未能確認最新停水資料。','warn'))
 w.append(...water.map(card),safeLink('https://www.wsd.gov.hk/tc/customer-services/temporary-water-suspension-notices-and-enquiries/planned/index.html','查閱水務署通告'))
 host.append(w)
}
function sectionKey(r){
 const k=projectKey(r)
 return r.source?.startsWith('HyD XP')?k+'|'+(r.details?.REF_ID_1||r.id):r.id
}
function shareKey(r){
 const k=sectionKey(r)
 return r.source?.startsWith('HyD XP')&&r.details?.REF_ID_1&&r.geometry?.type?k+'|'+r.geometry.type:k
}
function sectionCount(rows){return new Set(rows.map(sectionKey)).size}
function sharedMatches(rows,key){
 if(!key)return []
 const exact=rows.filter(x=>shareKey(x)===key)
 return exact.length?exact:rows.filter(x=>sectionKey(x)===key)
}
function shareItem(r){
 const a=el('button','分享項目','share9')
 a.onclick=async()=>{
  const url=new URL(location.href);url.search='';url.hash='item='+encodeURIComponent(shareKey(r))
  const text='HAVA Monitor · '+recordTitle(r)+'\n'+dateLine(r)
  if(navigator.share)try{await navigator.share({text,url:url.href});return}catch(e){if(e.name==='AbortError')return}
  const panel=el('div'),input=el('input'),copy=el('button','複製連結')
  input.value=url.href;input.readOnly=true;input.setAttribute('aria-label','項目連結')
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(url.href);copy.textContent='已複製'}catch{input.select();copy.textContent='請長按複製'}}
  panel.append(input,copy,safeLink('https://wa.me/?text='+encodeURIComponent(text+'\n'+url.href),'用 WhatsApp 分享 ↗'))
  a.replaceWith(panel)
 }
 return a
}
function openShared(){
 let key
 try{key=decodeURIComponent(location.hash.slice(6))}catch{}
 const matches=sharedMatches([...data.records,...allHomes(),siuLo],key)
 const host=$('sharedBody')
 host.replaceChildren()
 if(matches.length){
  if(matches.length>1)host.append(el('p','舊連結對應多個圖形，請按路段或範圍查看。'))
  for(const r of matches){const item=card(r);item.open=true;host.append(item)}
 }
 else host.append(el('p','這個項目已不在最新清單內，或連結不完整。請查閱官方最新資料。'))
 if(!$('shared').open)$('shared').showModal()
}
function communityInfo(host){
 const intro=el('section',undefined,'public9')
 intro.append(el('h2','資料及使用說明'),el('p',publicStatus()+' · 最後檢查 '+time(data.generated_at)),el('p','非官方社區地圖。許可有效不代表已施工，規劃申請亦未必獲批。範圍按朗天峰中心直線距離計算。'),
 el('p','A 官方範圍　B 官方點位或路段　C 地段參考　D 圖則約址　E 未定位。C 至 E 級資料不計入精確距離統計。'),
 el('p','提醒和已選擇記住的地圖設定儲存在此瀏覽器。地圖由 OpenStreetMap 提供，載入圖磚會向服務供應商傳送 IP 地址及所查看的圖塊。分享前請核對內容。','meta'),
 safeLink('https://github.com/perryamos941-tech/hava-monitor/issues/new','回報資料錯誤 ↗'),el('small',' 需登入 GitHub。請提供項目編號及官方來源，切勿公開個人資料。'))
 const rights=details1('資料授權及使用限制')
 rights.id='rights11'
 rights.append(el('p',data.attribution||'© 香港特別行政區政府及相關機構。資料由空間數據共享平台及資料一線通提供。'),
  el('p','地政總署地段、環保署許可證、房屋及運輸署走線資料由各機構提供，版權及知識產權由原權利人保留。各資料集另有條款，轉載前請先查閱。'),
  el('p','城規會申請地界沒有匯入。圖則約址屬本站估算。交通示意圖不供導航，走線有變須核對官方通告。'),
  safeLink('https://static.csdi.gov.hk/csdi-webpage/doc/TNC','CSDI 使用條款 ↗'),
  safeLink('https://data.gov.hk/en/terms-and-conditions','資料一線通 ↗'),
  safeLink('https://www.openstreetmap.org/copyright','© OpenStreetMap contributors ↗'),
  safeLink('https://github.com/Leaflet/Leaflet/blob/v1.9.4/LICENSE','Leaflet 授權 ↗'))
 host.append(intro,rights)
}
function focusApplication(r){
 const p=tpbSite(r)
 if(!p||!map)return
 if($('shared').open)$('shared').close()
 setPage('home');radius=1;syncRadius();setMode('future')
 requestAnimationFrame(()=>{map.invalidateSize();map.closePopup();map.setView([p.lat,p.lon],17,{animate:false})
 L.popup({maxWidth:238}).setLatLng([p.lat,p.lon]).setContent(summaryPopup(r)).openOn(map)})
}
function openHash(){
 if(location.hash.startsWith('#tpb-')){
  const r=data.records.find(r=>tpbSite(r)?.no==='A/YL-TT/'+location.hash.slice(5))
  if(r&&map)focusApplication(r);else setPage('planning')
  return
 }
 if(location.hash.startsWith('#transit-')){if(page!=='home')setPage('home');choosePlan(location.hash.slice(9));return}
 if(location.hash.startsWith('#item=')){openShared();return}
 if(location.hash==='#yuen-lung-street'){const r=districtHomes.find(r=>r.short==='元龍街');if(r?.pin)revealHousing(r);else setPage('planning');return}
 if(location.hash==='#housing'||location.hash==='#Y-YL-19')revealHousing(location.hash==='#Y-YL-19'?scheme4:null)
}
function wireDock(){
 let start=null,drag=false;
 const levels=['low','mid','high'],pull=$('pull');
 pull.onpointerdown=e=>{start=e.clientY;drag=false};
 pull.onpointermove=e=>{if(start!==null&&Math.abs(e.clientY-start)>8){drag=true;pull.setPointerCapture(e.pointerId)}};
 pull.onpointerup=e=>{
  if(start===null)return;
  const dy=start-e.clientY;start=null;
  if(Math.abs(dy)>24){drag=true;sheet(levels[Math.max(0,Math.min(2,levels.indexOf(document.body.dataset.sheet)+Math.sign(dy)*(Math.abs(dy)>200?2:1)))])}
 };
 pull.onpointercancel=()=>{start=null;drag=false};
 $('handle').onclick=e=>{if(drag&&e.detail)return;sheet(document.body.dataset.sheet==='high'?'low':document.body.dataset.sheet==='mid'?'high':'mid')};
 $('collapse').onclick=()=>sheet('low');
 $('settings').onclick=()=>options($('options').hidden);$('dismiss').onclick=()=>options(false);
 $('mode').onchange=e=>{if(e.target.value==='transit')priorMode=$('mode').dataset.previous||'all';setMode(e.target.value)};$('restored').onchange=display;

 $('showHousing').onclick=()=>revealHousing(null);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!$('options').hidden){options(false);return}options(false);closeDetails();sheet('low');if($('mapArea').classList.contains('expanded'))$('expandMap').click()}});
}
function distText(r){return locationGrade(r)}
function recordTitle(r){return r.source?.startsWith('HyD XP')&&r.details?.XP_Purpose?r.details.XP_Purpose.trim()+' · '+(r.details.PLAN_ID||r.title):r.title||r.id}
function card(r){const d=el('details',undefined,'item');d.append(el('summary',recordTitle(r)),el('div',(labels[r.category]||r.category)+' · '+distText(r)+' · '+(isPermit(r)?'不代表實際施工':r.status||'以官方資料為準'),'meta'),el('div',dateLine(r),'permitDates'));if(r.id)d.append(shareItem(r));
 if(r.category==='cnp')d.append(el('p',/sections|roads|along|路軌|一帶|範圍|及|附件/i.test(r.title)?'涉及較長範圍或多處地點，標記只代表許可證參考點。':'單點只代表許可證登記位置，請核對實際施工範圍。','meta'))
 if(r.geometry&&/Line|Polygon/.test(r.geometry.type))d.append(el('p','距離量至官方路段或範圍最近處，並非圖形中心。','meta'))
 if(r.geoWarning)d.append(el('p',r.geoWarning,'warn'));for(const [k,v] of Object.entries(r.details||{})){if(v!==null&&v!==''&&!/^(OBJECTID|Shape__Length|Shape__Area|HP_LVL|REF_ID_1|LINE_ID|POLY_ID|POINT_ID|VERSION)$/i.test(k))d.append(el('p',k+'：'+String(v)))}if(onMap(r)){
 const {number,area,type}=homeInfo(r);
 d.append(el('p','地圖 '+number+' · '+type+' · '+area+(r.pin?'':'（位置估算）'),'meta'));
 if(map){const go=el('button',r.pin?'查看官方點位':'在地圖查看約址');go.onclick=()=>{if($('shared').open)$('shared').close();revealHousing(r)};d.append(go,el('p'))}
}d.append(el('p',modeFor(r),'meta'));
if(r.housing||r===siuLo){
 const key=r===siuLo?'筱廬 · A/YL/302 原方案':r.id==='housing:SPHR'?forecastKey:r.url===publicNotice?'十八鄉及大旗嶺 · 收地公報':'私樓 · 元朗改劃公告';
 const feed=data.feeds?.[key],src=data.sources?.[key];
 if(feed){const detail=el('details',undefined,'item');detail.append(el('summary','官方追蹤 · '+(src?.error?'沿用舊資料':time(src?.success_at))),...feed.rows.map(v=>el('p',v)),safeLink(feed.url,'查看監察文件'));d.append(detail)}
}
if(r.details?.申請編號){
 const site=tpbSite(r)
 if(site){
  d.append(el('p','大旗嶺 · 大樹下東路旁，明渠以東。827 在北，823 在南。只標示約址，地界請參閱位置圖第 4、5 頁。'),el('p',hkGrid94(site.lat,site.lon)+' · 推算約址'),safeLink(site.wiki,'查看申請位置圖 ↗'),el('p'))
  if(map){
   const go=el('button','查看申請約址')
   go.onclick=()=>focusApplication(r)
   d.append(go,el('p'))
  }
 }else if(r.distance_m==null){
  if(r.plan_docs)d.append(safeLink(r.plan_docs,'城規會申請文件及圖則 ↗'),el('p'))
  if(r.plan_pdf)d.append(safeLink(r.plan_pdf+(r.plan_page?'#page='+r.plan_page:''),r.plan_page?'查看位置圖 · 第 '+r.plan_page+' 頁 ↗':'城規會申請摘要及位置圖 ↗'),el('p'))
  if(r.parcel_ref){
   d.append(el('p',r.parcel_ref.id+' · HK1980 E '+r.parcel_ref.e+' N '+r.parcel_ref.n+' · 只供查閱地段界線，未核實申請範圍。'),safeLink('https://portal.csdi.gov.hk/csdi-webpage/dataset/landsd_rcd_1637217253134_22729','地政總署地段資料 ↗'),el('p'))
   if(map){const go=el('button','查看地段界線');go.onclick=()=>showParcel94(r);d.append(go)}
  }else d.append(el('p',(r.parcel_error?'地段服務暫未可用。':'')+'未核實申請地點，不以村名代替地段位置。請查閱城規會原圖。','meta'))
 }
 const matches=(data.feeds?.['城規會 · 季度審議結果']?.rows||[]).filter(t=>t.split(' · ')[0]===r.details.申請編號);
 for(const t of matches)d.append(el('p','歷次決定（以日期及覆核進度為準） · '+t))
}
if(r.distance_m!=null&&map&&(r.geometry||r.lat!=null)){
 const point94=sourceVertex(r);if(point94){const grid=hkGrid94(...point94);if(grid)d.append(el('p',grid+(r.geometry&&r.geometry.type!=='Point'?' · 圖形參考頂點':''),'meta'))}
 const focus=el('button','查看位置');focus.onclick=()=>focusRecord(r);d.append(focus,el('p'))
}
if(r===scheme4)d.append(safeLink('https://www.tpb.gov.hk/en/whats_new/Gist_Decision/757_rpc_Gist_e.pdf','2025-01-10 城規會決定摘要'),el('p'),safeLink('https://www.tpb.gov.hk/uploads/page/meetings/RNTPC/Y_YL_19/Y_YL_19_MainPaper.pdf','城規會 Y/YL/19 原方案'),el('p'),safeLink('https://www.hk01.com/%E5%9C%B0%E7%94%A2%E6%A8%93%E5%B8%82/1092605/%E6%96%B0%E4%B8%96%E7%95%8C%E5%85%83%E6%9C%97%E6%81%86%E9%A6%99%E8%A3%BD%E9%A4%85%E5%BB%A0%E6%97%81%E9%96%92%E7%BD%AE30%E5%B9%B4%E5%9C%B0%E7%9A%AE-%E7%94%B3%E5%BB%BA1116%E4%BC%99-%E8%A6%8F%E5%8A%83%E7%BD%B2%E4%B8%8D%E5%8F%8D%E5%B0%8D','香港01 報道'),el('p'));
if(r.short==='元龍街')d.append(safeLink(hkhsReport,'房協年報 · 720 伙'),el('p'),safeLink(ylsPlan,'區議會位置圖'),el('p'));
if(r.checkLink)d.append(safeLink(r.checkLink,'噪音許可證資料來源'),el('p'));
if(r.geoUrl)d.append(safeLink(r.geoUrl,'官方點位來源'),el('p'));if(r.capacity&&r.housing)d.append(safeLink(devURL,'發展局容量表'),el('p'));if(r.plan)d.append(safeLink(r.plan,r.url===publicNotice?'開啟地政總署收地圖（PDF）':'開啟區議會位置圖（PDF）'),el('p'));if(r.url)d.append(safeLink(r.url,'查閱官方資料'));if(r.parcel_error&&r.parcel_ref)d.append(el('p','查詢失敗，沿用舊地段參考','warn'));traceProject(r,d);return d}
// Anchor the popup on an actual source vertex, not the centre of an empty bounding box.
function sourceVertex(r){
 if(!r.geometry)return [r.lat,r.lon]
 let pt,best=Infinity
 function visit(a){
  if(typeof a[0]!=='number'){a.forEach(visit);return}
  const m=metres91(a[1],a[0])
  if(m<best){best=m;pt=[a[1],a[0]]}
 }
 visit(r.geometry.coordinates)
 return pt
}
function focusRecord(r){
 if($('shared').open)$('shared').close()
 if($('mode').value==='transit')$('quickTraffic').click()
 if(r.distance_m>radius*1000){radius=[1,3,5].find(k=>k*1000>=r.distance_m)||5;syncRadius()}
 setPage('home')
 requestAnimationFrame(()=>{
  map.closePopup()
  const pt=sourceVertex(r)
  if(!pt)return
  const shape=L.geoJSON(r.geometry||{type:'Point',coordinates:[pt[1],pt[0]]},{
   interactive:false,style:{color:'#082f49',weight:5,fillOpacity:.19},
   pointToLayer:(_,p)=>L.circleMarker(p,{interactive:false,color:'#082f49',radius:9})
  }).addTo(map)
  map.fitBounds(shape.getBounds(),{paddingTopLeft:[36,110],paddingBottomRight:[60,52],maxZoom:17,animate:false})
  const summary=summaryPopup(r)
  if(r.geometry&&/Line|Polygon/.test(r.geometry.type))summary.append(el('p','深藍色為所選圖形，氣泡指向圖形上的參考點。','meta'))
  L.popup({maxWidth:245}).setLatLng(pt).setContent(summary).on('remove',()=>shape.remove()).openOn(map)
 })
}
function projectKey(r){const d=r.details||{};if(r.source?.startsWith('HyD XP')){const p=d.PLAN_ID||d.XP_NO||d.PERMIT_NO||d.PERMIT_NUMBER;if(p)return 'HyD XP:'+String(p).trim()}if(r.category==='cnp'&&d['許可證'])return 'EPD CNP:'+String(d['許可證']).trim();return r.id}
function groups(rs){const g=new Map();for(const r of rs){const k=projectKey(r);if(!g.has(k))g.set(k,[]);g.get(k).push(r)}return [...g.values()].map(parts=>({parts,first:parts[0],distance:Math.min(...parts.map(x=>x.distance_m??Infinity))})).sort((a,b)=>a.distance-b.distance)}
function projectCard(g){if(g.parts.length===1)return card(g.first);const d=el('details',undefined,'item');d.append(el('summary',recordTitle(g.first)),el('div',(g.first.source?.startsWith('HyD XP')?sectionCount(g.parts)+' 個路段 · '+g.parts.length+' 個圖形':g.parts.length+' 項紀錄')+' · 最近 '+Math.round(g.distance)+' m · '+[...new Set(g.parts.map(x=>labels[x.category]||x.category))].join('／'),'meta'));d.append(el('p','各路段許可日期及用途可能不同，請展開核對。','meta'));d.addEventListener('toggle',()=>{if(d.open&&!d.dataset.loaded){d.dataset.loaded='1';for(const r of g.parts)d.append(card(r))}});return d}
function hkToday(){const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Hong_Kong',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day}
function futureLimit(days){const d=new Date(hkToday()+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}
function staleHours(s){return s.interval_minutes===360?8:s.interval_minutes===1440?27:s.interval_minutes===30?1.5:3}
function health(s){if(s.error)return s.success_at?'失敗／保留舊資料':'失敗／無可用資料';if(!s.success_at)return s.state||'未接駁';const hrs=(Date.now()-Date.parse(s.success_at))/3600000;return hrs>staleHours(s)?'同步逾時（超過 '+staleHours(s)+' 小時）':s.count===0?'已檢查／零項，需核查':'最近同步成功'}
function errorSources(sources){return Object.entries(sources||{}).filter(([,s])=>s.error)}
function effectiveCheck(row){
 const n=row.checked
 if(!['schedule','watchdog'].includes(row.event)||!Number.isInteger(n)||n<1)return false
 if('successful' in row)return Number.isInteger(row.successful)&&row.successful>0&&row.successful<=n
 return (!('failed' in row)||Array.isArray(row.failed))&&(row.failed||[]).length<n
}
function lastVerified(event){
 const stamp=event==='schedule'?data.last_schedule:data.last_backup
 const rows=(data.history||[]).filter(r=>r.event===event)
 if(!rows.some(r=>r.at===stamp&&!effectiveCheck(r)))return stamp
 return rows.filter(r=>effectiveCheck(r)&&Date.parse(r.at)<Date.parse(stamp)).map(r=>r.at).sort((a,b)=>Date.parse(b)-Date.parse(a))[0]
}
function lastAuto(){return [lastVerified('schedule'),lastVerified('watchdog')].filter(t=>Number.isFinite(Date.parse(t))&&Date.parse(t)<=Date.now()+60000).sort((a,b)=>Date.parse(a)-Date.parse(b)).pop()}
function hkGrid94(lat,lon){
 // Local linearisation at HAVA using EPSG:2326 control points. Round to 10 m.
 if(!Number.isFinite(lat)||!Number.isFinite(lon)||metres91(lat,lon)>5100)return ''
 const dy=lat-22.43761,dx=lon-114.03030
 const rnd=n=>Math.round(n/10)*10
 return '香港 1980 方格網約值（米） E '+rnd(821179.269+102942.63*dx+108.13*dy)+'　N '+rnd(833141.394+110736.63*dy-97.07*dx)
}
function planClass94(r){
 if(tpbSite(r))return '圖則約址'
 if(r.parcel_ref)return '地段界線參考'
 if(r.geometry?.type?.endsWith('Polygon')&&r.distance_m!=null)return '官方範圍'
 if(r.distance_m!=null)return '官方點位或路段'
 return '未定位'
}
function parcelMapCredit94(){
 const node=el('div')
 node.style.cssText='background:#fff;padding:2px 4px;font-size:9px;line-height:12px;margin:0 0 2px 2px'
 const logo=el('img')
 logo.src='https://www.landsd.gov.hk/images/landsd_logo_tc.svg'
 logo.alt='地政總署';logo.width=76;logo.style.display='block'
 node.append(logo,el('span','Map from Lands Department'))
 const c=L.control({position:'bottomleft'})
 c.onAdd=()=>node
 return c.addTo(map)
}
let credit94
function showParcel94(r){
 if($('shared').open)$('shared').close()
 const v=sourceVertex(r.parcel_ref)
 if(!v)return
 const m=metres91(...v)
 radius=[1,3,5].find(k=>k*1000>=m)||5
 syncRadius();setPage('home');setMode('future')
 requestAnimationFrame(()=>{
  map.invalidateSize();map.closePopup()
  const badge=credit94?null:parcelMapCredit94()
  const shape=L.geoJSON(r.parcel_ref.geometry,{interactive:false,style:{color:'#9b4a0a',weight:3,dashArray:'6 4',fillOpacity:.11}}).addTo(map)
  const bounds=shape.getBounds(),pt=bounds.getCenter()
  map.fitBounds(bounds,{maxZoom:18,padding:[55,75],animate:false})
  const note=el('div')
  note.append(el('small','Map from Lands Department · © 香港特區政府 地政總署 / CSDI'),el('p'),el('strong',r.details.申請編號+' · 地段參考'),el('p','橙色虛線為地段界線。實際範圍以城規會圖則為準。'),safeLink(r.plan_pdf||r.url,'查看城規會原文 ↗'))
  L.popup({maxWidth:230}).setLatLng(pt).setContent(note).on('remove',()=>{shape.remove();badge?.remove()}).openOn(map)
 })
}
function trigger94(){return ({push:'程式提交',schedule:'主排程',watchdog:'備援排程',workflow_dispatch:'手動執行'}[data.trigger]||'未記錄')}
function signal95(failed,stale){
 const auto=lastAuto(),late=!auto||Date.now()-Date.parse(auto)>=3600000
 const kind=loadError||!data.generated_at||Date.now()-Date.parse(data.generated_at)>=10800000?'bad':failed||stale||late?'warn':'ok'
 const note=loadError?'讀取失敗':!data.generated_at?'暫未有資料':kind==='bad'?'資料已逾時':failed?'部分來源失敗':late?'自動更新待核實':stale?'部分來源逾時':'資料正常'
 $('signal').dataset.state=kind;$('signal').title=note;$('signal').setAttribute('aria-label','資料狀態 · '+note)
 $('signalText').textContent=note
}
function init95(){
 const panel=$('syncPanel')
 function status(open){panel.hidden=!open;$('signal').setAttribute('aria-expanded',String(open))}
 $('signal').onclick=()=>status(panel.hidden)
 $('allStatus').onclick=()=>{status(false);setPage('sources')}
 $('sourceErrors').addEventListener('click',()=>status(false))
 $('alerts').onclick=()=>{
  status(false)
  if(!$('eve').hidden){$('eve').click();return}
  if(page!=='home')setPage('home')
  if(wasPlans)$('quickTraffic').click()
  options(true);$('preferences').open=true;$('lead').focus({preventScroll:true})
 }
 $('transport95').onclick=()=>choosePlan('green')
 $('search').oninput=e=>{
  clearTimeout(searchTimer)
  searchTimer=setTimeout(()=>{limit=40;closeDetails();display()
   if($('search').value.trim()){
    sheet('mid');$('browse').scrollTop=0
    const pane=matchMedia('(max-width:760px)').matches?$('browse'):$('dock')
    pane.scrollTop+=$('recordsArea').getBoundingClientRect().top-pane.getBoundingClientRect().top
   }else{sheet('low');$('dock').scrollTop=0;$('browse').scrollTop=0}
  },250)
 }
 $('search').onkeydown=e=>{if(e.key==='Enter')e.target.blur()}
 document.addEventListener('pointerdown',e=>{
  if(!e.target.closest('#signal,#syncPanel'))status(false)
  if(!$('options').hidden&&!e.target.closest('#options,#settings'))options(false)
 })
 document.addEventListener('keydown',e=>{if(e.key==='Escape')status(false)})
 if(map){
  map.on('moveend',arrange95)
  map.on('popupopen',e=>{
   const selected=e.popup._source
   $('map').classList.add('focused95')
   selected?.getElement?.()?.classList.add('selected95')
   if(selected?.feature&&selected.setStyle){selected.bringToFront?.();selected.setStyle({opacity:1,weight:strokeWidth()+3,fillOpacity:.52})}
  })
  map.on('popupclose',e=>{
   const selected=e.popup._source
   $('map').classList.remove('focused95')
   selected?.getElement?.()?.classList.remove('selected95')
   if(selected?.feature&&selected.setStyle)selected.setStyle({opacity:$('mode').value==='traffic'?.42:.62,weight:selected.setRadius?2:strokeWidth(),fillOpacity:selected.setRadius?.64:.12})
  })
 }
}
function header94(){
 if(!data.generated_at||loadError)return
 const last=lastAuto(),late=!last||Date.now()-Date.parse(last)>=3600000
 $('sync').textContent='最後檢查：'+time(data.generated_at)
 const status=el('span',trigger94()+' · '+(late?syncLabel():'自動 '+time(last).slice(-8)))
 status.style.cssText='display:block;font-weight:600;color:'+(late?'#ffdc91':'#a8efdc')
 $('sync').append(status)
}
function syncLabel(){
 const last=lastAuto()
 if(!last)return '排程待驗證'
 const mins=Math.max(0,Math.floor((Date.now()-Date.parse(last))/60000))
 return mins>=60?'自動同步逾時 '+mins+' 分鐘':(last===lastVerified('watchdog')?'備援同步':'主排程同步')
}
function statusCards(host,fresh,failed,stale){
 const panel=el('section');panel.id='systemStatus'
 function row(title,note,warn){
  const box=el('div',undefined,'check82'+(warn?' attn':''))
  box.append(el('strong',title),el('small',note));panel.append(box);return box
 }
 row('資料來源 · '+fresh+' 正常 · '+failed+' 失敗 · '+stale+' 逾時','各來源按自己的更新時間計算，手動參考另列。',failed||stale)
 row('自動更新 · '+syncLabel(),'最近自動快照 '+time(lastAuto())+'。'+scheduleText()+'。60 分鐘未錄得自動同步會提示逾時。',!lastAuto()||Date.now()-Date.parse(lastAuto())>=3600000)
 const batch=data.history?.find(x=>x.at===data.generated_at)
 row('本次檢查 '+(batch?.checked??'未記錄')+' 個來源', '快照時間為同步開始時間。其他來源按各自週期更新。主排程和備援分開記錄，備援來源未能細分。',false)
 const run=String(data.run_id||''),url='https://github.com/perryamos941-tech/hava-monitor/actions'
 const box=row('網站部署 · '+(loadError?'讀取失敗':'已讀取 V'+data.version+' 快照'),'快照時間 '+time(data.generated_at)+' · 網頁 V1.1',loadError||!['1.1'].includes(data.version))
 box.append(safeLink(/^\d+$/.test(run)?url+'/runs/'+run:url,'查看這次部署紀錄 ↗'))
 host.replaceChildren(panel)
}
function renderHealth(){header94();if($('scheduleReview'))$('scheduleReview').textContent=scheduleReview();const failures=errorSources(data.sources);$('sourceErrors').hidden=!failures.length;$('sourceErrors').textContent='查看 '+failures.length+' 個失敗來源';const entries=Object.entries(data.sources||{}),fresh=entries.filter(([,s])=>s.success_at&&!s.error&&(Date.now()-Date.parse(s.success_at))<=staleHours(s)*3600000).length;const failed=entries.filter(([,s])=>s.error).length,stale=entries.filter(([,s])=>s.success_at&&!s.error&&(Date.now()-Date.parse(s.success_at))>staleHours(s)*3600000).length;signal95(failed,stale);$('health').textContent=loadError?'網頁資料讀取失敗；顯示上次資料':entries.length?'來源健康：'+fresh+' 最近成功 · '+failed+' 失敗 · '+stale+' 逾時；未接駁／人工參考另列於資料來源':'尚未取得資料來源';$('health').append(el('div',publicStatus()));$('mapHint').textContent=(loadError?'讀取失敗 · ':data.generated_at&&Date.now()-Date.parse(data.generated_at)>10800000?'⚠ 超過 3 小時未更新 · ':publicStatus()+' · ')+(stale?'資料逾時 · ':'')+(radius===.5?'500 m':radius+' km')+' · '+($('mode').value==='future'?'官方點位 '+homesInView.filter(r=>r.pin).length+' · 方形約址 '+homesInView.filter(r=>!r.pin).length:'點選標記看詳情');if($('mode').value==='transit')hint93();$('health').classList.toggle('warn',loadError||failed>0||stale>0||!lastAuto()||Date.now()-Date.parse(lastAuto())>=3600000);if(page==='sources'&&$('statusHost'))statusCards($('statusHost'),fresh,failed,stale)}
function kmLabel(km){return km===0.5?'500 米':km+' 公里'}
function localPermit(r,km){return isPermit(r)&&Number.isFinite(r.distance_m)&&r.distance_m>=0&&r.distance_m<=km*1000}
function permitWindow(records,km,start,end){
 return records.filter(r=>{if(!localPermit(r,km))return false;const a=period(r)[0];return a&&a>=start&&a<=end})
}
function permitTotals(records,km){
 const active=records.filter(r=>localPermit(r,km)&&cnpStatus(r)==='valid')
 return [groups(active.filter(r=>r.category==='cnp')).length,groups(active.filter(r=>r.category!=='cnp')).length,
 eveGroups(records,km).length,groups(permitWindow(records,km,futureLimit(1),futureLimit(7))).length]
}
function eveGroups(records,km,day=futureLimit(1)){
 return groups(permitWindow(records,km,day,day))
}
const eveKey='hava-dismissed-permits',eveMemory={value:null,blocked:false}
function dismissed(day){
 let entry=eveMemory.value
 if(!eveMemory.blocked)try{entry=JSON.parse(localStorage.getItem(eveKey))}catch{eveMemory.blocked=true}
 return new Set(entry?.day===day&&Array.isArray(entry.ids)?entry.ids:[])
}
function saveDismissal(day,ids){
 eveMemory.value={day,ids:[...ids]}
 try{localStorage.setItem(eveKey,JSON.stringify(eveMemory.value))}catch{eveMemory.blocked=true}
}
function wirePrefs(){
 setupGlow()
 const ids=['lead','kindAlert','rangeAlert']
 let prefs={}
 try{prefs=JSON.parse(localStorage.getItem('hava-alerts8'))||{}}catch{}
 for(const id of ids){
  const input=$(id)
  if([...input.options].some(o=>o.value===prefs[id]))input.value=prefs[id]
  input.onchange=()=>{
   try{localStorage.setItem('hava-alerts8',JSON.stringify(Object.fromEntries(ids.map(k=>[k,$(k).value]))))}
   catch{$('prefHelp').textContent='此瀏覽器無法儲存設定，僅本頁有效。'}
   renderEve()
  }
 }
}
function renderEve(){
 const btn=$('eve'),dlg=$('eveList'),lead=Number($('lead').value),km=Number($('rangeAlert').value)||radius,kind=$('kindAlert').value
 const day=futureLimit(lead),items=lead?eveGroups(data.records,km,day).filter(g=>kind==='all'||(kind==='cnp')===(g.first.category==='cnp')):[]
 const when=lead===1?'明天':lead+' 天後'
 $('eveTitle').textContent=when+'生效的許可證'
 const seen=dismissed(day),keys=items.map(g=>projectKey(g.first)||g.first.title)
 const hide=$('eveHide'),restore=$('eveRestore')
 restore.hidden=!seen.size
 restore.onclick=()=>{saveDismissal(day,[]);options(false);renderEve();(btn.hidden?$('settings'):btn).focus()}
 hide.onclick=()=>{
  saveDismissal(day,new Set([...seen,...keys]))
  renderEve();$('settings').focus()
 }
 btn.hidden=$('eveBar').hidden=keys.every(k=>seen.has(k))
 $('alerts').classList.toggle('pending',!btn.hidden)
 if(btn.hidden){btn.textContent='';if(dlg.open)dlg.close();$('eveItems').replaceChildren();return}
 const custom=kind!=='all'||km!==radius
 btn.textContent='⚠ '+when+'生效 · '+day.slice(5).replace('-','/')+' · '+(custom?kmLabel(km)+' '+$('kindAlert').selectedOptions[0].textContent+' ':'')+items.length+' 個許可／計劃 ›'
 function fill(){
  const host=$('eveItems')
  host.replaceChildren(el('p',day+'（香港時間） · '+(km===.5?'500 m':km+' km')+' 內 · '+$('kindAlert').selectedOptions[0].textContent+'。許可生效不代表實際開工。','meta'))
  for(const g of items)host.append(projectCard(g))
 }
 btn.onclick=()=>{fill();dlg.showModal()}
 if(dlg.open)fill()
}
function watchDay(){
 const next=Date.parse(futureLimit(1)+'T00:00:00+08:00')
 setTimeout(()=>{watchDay();if(displayDay!==hkToday())display()},Math.max(50,next-Date.now()+30))
}
function renderForecast(){const host=$('forecast');host.replaceChildren();const h=el('div',undefined,'sectionhead');h.append(el('h2','未來 '+forecastDays+' 日許可生效預告'),el('span','不代表實際開工'));host.append(h);const buttons=el('div',undefined,'maptools');for(const days of [7,30,365]){const b=el('button',days+' 日');b.type='button';b.setAttribute('aria-pressed',String(days===forecastDays));b.onclick=()=>{forecastDays=days;renderForecast()};buttons.append(b)}host.append(buttons);const rs=permitWindow(data.records,radius,futureLimit(1),futureLimit(forecastDays));const gs=groups(rs).sort((a,b)=>a.parts.map(r=>period(r)[0]).sort()[0].localeCompare(b.parts.map(r=>period(r)[0]).sort()[0]));host.append(el('p',kmLabel(radius)+'內全部許可 · '+gs.length+' 個許可／計劃 · '+rs.length+' 條紀錄。按生效日期排列，不受圖層或個人提醒設定影響，不含未定位或生效日未確認項目。','meta'));const list=el('div');let n=0;const more=el('button','顯示更多');const add=()=>{for(const g of gs.slice(n,n+15))list.append(projectCard(g));n+=15;more.hidden=n>=gs.length};more.onclick=add;add();host.append(list,more);if(!gs.length)host.append(el('p','未有符合條件的已知許可；不代表沒有工程。','meta'))}
function closeDetails(){$('browse').hidden=false;$('dockTitle').textContent=$('dockTitle').dataset.summary||'工程及發展';$('mapDetails').hidden=true;$('mapDetailBody').replaceChildren();if(map)map.closePopup()}
function showDetails(r){map.closePopup();const d=card(r);d.open=true;$('mapDetailBody').replaceChildren(d);detailSheet();$('closeDetails').focus({preventScroll:true})}
function summaryPopup(r){const d=el('div',undefined,'mapSummary');const mark=startInfo(r);if(mark)d.append(el('strong',mark.label+' · '+mark.date,'start1'));d.append(el('strong',recordTitle(r)),el('div',(labels[r.category]||r.category)+' · '+distText(r),'meta'),el('div',dateLine(r),'permitDates'));if(r.geoWarning)d.append(el('div',r.geoWarning,'warn'));if(r.projectNote||r.note)d.append(el('div',r.projectNote||r.note,'housingNote'));const buttons=el('div',undefined,'popupButtons'),more=el('button','查看詳情'),close=el('button','關閉');more.type=close.type='button';more.onclick=()=>showDetails(r);close.onclick=()=>map.closePopup();buttons.append(more,close);d.append(buttons);return d}
function directoryRecord(r){return r.category==='wsd'&&Boolean(r.details?.DISTRICT||r.details?.DISTRICT_CHINESE)&&/WSMS_OPEN_DATA\([A-Z]+\)\.csv/i.test(r.details?.URL||'')}
function resetMap(){if($('mode').value==='transit'&&wasPlans){planFocus(planParts());return}if(map&&ring){map.closePopup();map.fitBounds(ring.getBounds(),{padding:[12,12],animate:false});lastFitRadius=radius}}
// Reference markers stay outside measured project counts and the live TPB feed.
const siuLo={tracking_id:'tpb:A/YL/302',id:'reference:A/YL/302',source:'城規會歷史文件',category:'plan',title:'大旗嶺筱廬 · 擬建安老院舍（A/YL/302）',status:'2023 年方案 · 未核實動工或落成情況',url:'https://www.tpb.gov.hk/uploads/page/meetings/RNTPC/A_YL_302/A_YL_302_MainPaper.pdf#page=2',details:{地點:'大旗嶺 643 號筱廬（地標參考）',擬議用途:'保留筱廬，另建六層安老院舍，方案約 241 個床位。',用途分類:'社區及政府設施',定位說明:'標記指向保育建築，並非安老院舍大樓位置或批地界線。',資料性質:'歷史規劃文件，詳見第 11.1 段。未核實最新批核及施工狀態。'}};
// Curated housing records are separate from the hourly TPB application register.
const publicNotice='https://www.info.gov.hk/gia/general/202607/16/P2026071600267.htm';
const zoningNotice='https://www.info.gov.hk/gia/general/202604/10/P2026041000195.htm';
const housingPlans=[
 ['B873CL','大旗嶺 · 公營房屋約 2,000 伙','公營房屋','元朗公路及大旗嶺路以北、十八鄉交匯處以西','2026-07-16 收地公告 · 預計 2036 年首批入伙',publicNotice,'https://www.landsd.gov.hk/doc/en/acq/plan/2026/YLM11038.pdf'],
 ['B874CL','十八鄉 · 公營房屋約 4,000 伙','公營房屋','竹新村以南、元朗公路、十八鄉交匯處及元朗排水繞道以東','2026-07-16 收地公告 · 預計 2034 年首批入伙',publicNotice,'https://www.landsd.gov.hk/doc/en/acq/plan/2026/YLM11056a.pdf'],
 ['SPHR','十八鄉路近龍田村 · 資助出售房屋約 900 伙','資助出售房屋','十八鄉路近龍田村，與十八鄉 4,000 伙項目分開','房屋局預測 2028/29 年度建成 · 銷售計劃待核實','https://www.hb.gov.hk/tc/publications/housing/public/phpf/Attachment1tc.pdf#page=5','https://www.districtcouncils.gov.hk/yl/doc/2020_2023/en/dc_meetings_doc/21834/dc_paper_2022_40.pdf#page=4'],
 ...[['9','十八鄉路與大樹下東路交界','私人住宅'],['10','十八鄉路與元朗體育路交界附近','私人住宅及社福設施'],['11','炮仗坊以西','私人住宅及安老院舍']].map(([n,loc,use])=>['RA'+n,loc+' · '+use,'私樓',loc,'2026-04-10 核准圖公告 · 住宅（甲類）'+n+'，未核實開工日期',zoningNotice])
].map(([id,title,type,loc,status,url,plan])=>({id:'housing:'+id,category:'plan',source:'房屋規劃專題',title,status,url,plan,housing:true,distance_m:null,details:{用途分類:'住宅、'+type,地點:loc,房屋類別:type==='公營房屋'?'公營房屋（未公布公屋或居屋分配）':type,資料性質:'2026-12-13 人工核對官方文件，非即時更新。未核實地界，不計入半徑統計。'}}));
const scheme4=housingPlans.find(r=>r.id==='housing:RA9');
scheme4.tracking_id='tpb:Y/YL/19';scheme4.title='恆香製餅廠西面 · 十八鄉路與大樹下東路交界 · 私樓原方案 1,116 伙';
Object.assign(scheme4.details,{改劃申請:'Y/YL/19 · 住宅（甲類）9',原方案:'新世界發展 · 1116 伙 · 兩期各一幢，29 至 35 層。屬示意方案，最終伙數及開工日待核實。',進度:'2025-01-10 城規會鄉郊及新市鎮規劃小組委員會部分同意申請。2026-04-10 政府公布核准圖，確認住宅改劃。'});
const forecastKey='房屋局 · 建屋預測';
const devKey='發展局 · 中長期用地容量',devURL='https://www.devb.gov.hk/filemanager/tc/content_1322/2nd%20five%20year%20%28tc%29.pdf';
const capacity=[["凹頭新發展區",3200,"2032-33"],["洪水橋／廈村新發展區餘下發展",4000,"2031-32"],["元朗蠔洲路",1700,"2028-29"],["元朗牛潭尾",800,"2028-29"],["元朗十八鄉",4000,"2029-30"],["元朗大旗嶺",2100,"2029-30"],["天水圍天慈路",8400,"待定"],["元朗永寧村",4100,"2029-30"],["洪水橋／廈村新發展區4-6、4-22、4-28、5-16及5-17號地盤",13900,"2027-28"],["近丹桂村（部分）",3000,"2026-27"],["新田科技城第1B區",3400,"2030-31"],["新田科技城第1C區（部分）",1800,"2029-30"],["天水圍天華路（部分）",2400,"2028-29"],["元朗南第二階段2.1、2.3、2.4及2.5號地盤",13800,"2027-28"]];
const initialHomes=housingPlans.map(r=>JSON.stringify(r));
const normSite=s=>String(s||'').replace(/[\s+^＊*]/g,'').replace('公共租住房屋','公屋').replace('綠表置居計劃','「綠置居」').replaceAll('／','/').replaceAll('╱','/').replaceAll('（','(').replaceAll('）',')');
let geoConflicts=[],rawGeo=[],linkedCount=0,homesInView=[];
const hkhsReport='https://www.hkhs.com/home/pdf/ar2025/files/basic-html/page78.html';
const ylsPlan='https://www.districtcouncils.gov.hk/yl/doc/2020_2023/en/dc_meetings_doc/21835/dc_paper_2022_50a.pdf';
function classifyHome(name,type){
 if(name.includes('專用安置'))return '專用安置屋邨';
 if(type==='資助出售房屋')return '房協資助出售';
 if(type==='其他資助出售房屋')return ['匯熙苑','朗風苑'].includes(name)?'居屋':'其他資助出售';
 if(type==='公屋')return '公屋';
 if(type.includes('綠置居'))return type.includes('公屋')?'公屋／綠置居':'綠置居';
 return '公營房屋（未定）'
}
function annotate(r,name,type,flags){
 r.kind=classifyHome(name,type);
 r.details.房屋類別=r.kind;
 r.details.用途分類='住宅、'+r.kind;
 r.details.建屋機構=type==='資助出售房屋'||name.startsWith('新田科技城第1C區第一期')?'房協':'房委會';
 const notes=[];
 if(flags.includes('^'))notes.push('原表 ^ · 文件編製時土地尚未移交'+r.details.建屋機構+'，現況待核實');
 if(flags.includes('+'))notes.push('原表 + · 按綠置居方向規劃，最終類別及銷售安排待確認');
 if(flags.includes('@'))notes.push('原表 @ · 已竣工');
 if(notes.length){r.note=notes.join('。');r.details.房屋局註腳=r.note}
 if(name==='元龍街'){
  r.title='元龍街 · 房協資助出售房屋 · 預測約 '+r.title.split('約 ').pop();
  r.details.地點='元朗站附近 · 元龍街與攸田東路交界，近 YOHO Midtown';
  r.details.房協年報='2024/25 年報列 720 伙，預計 2030 年落成。房屋局預測按百位取整，兩者勿相加。';
  r.projectNote='房協年報 720 伙 · 預計 2030 年落成';
 }
}
function checkSites(){
 const groups=new Map()
 for(const r of data.records.filter(r=>r.category==='cnp'&&Number.isFinite(r.lat)&&Number.isFinite(r.lon))){
  const key=r.lat+','+r.lon
  if(!groups.has(key))groups.set(key,new Set())
  groups.get(key).add(r.title.split('[')[0].trim().toLowerCase())
 }
 for(const r of data.records.filter(r=>r.category==='cnp'&&Number.isFinite(r.lat)&&Number.isFinite(r.lon))){
  const warnings=[]
  if(groups.get(r.lat+','+r.lon).size>1)warnings.push('多份不同描述共用此參考點')
  for(const [re,y,x] of [[/MTR Long Ping Station|港鐵朗屏站/i,22.4477,114.0253],[/MTR Kam Sheung Road Station|港鐵錦上路站/i,22.4348,114.0634],[/MTR Yuen Long Station|港鐵元朗站/i,22.4461,114.0352]]){
   if(re.test(r.title)&&metres91(y,x,r.lat,r.lon)>650)warnings.push('座標與站名參考點相距超過 650 米')
  }
  if(warnings.length)r.geoWarning=warnings.join(' · ')+'，請核對許可證。'
 }
 const permits=data.records.filter(r=>r.category==='cnp'&&Number.isFinite(r.lat)&&Number.isFinite(r.lon));
 const seen=[];
 for(const r of allHomes().filter(r=>r.pin)){
  const [lat,lon]=r.pin,metres=(y,x)=>metres91(y,x,lat,lon);
  const match=seen.find(x=>metres(...x.pin)<10);
  if(match)geoConflicts.push(r.short+' 與 '+match.short+' 參考點相距不足 10 米，請核對是否共址。');
  seen.push(r);
  const name=r.short||'';
  const test=name==='元龍街'?t=>/Yuen Lung Street|元龍街/i.test(t)&&/Housing Society|房協/i.test(t)&&/Subsidised Sale|資助出售/i.test(t):
   /^錦上路4a號地盤第[一二]期/i.test(name)?t=>/Kam Sheung Road Site 4a Phase 1 & 2/i.test(t):null;
  if(!test)continue;
  const matches=permits.filter(p=>test(p.title)).map(p=>({p,d:metres(p.lat,p.lon)})).sort((a,b)=>a.d-b.d);
  if(!matches.length){r.details.跨來源核對='本次沒有找到可按名稱配對的噪音許可，未能交叉驗證';continue}
  const {p,d}=matches[0];
  r.checkLink=p.url;r.details.跨來源核對=(p.details.許可證||p.id)+' · '+(p.details.有效期||'日期待核實')+' · '+(name==='元龍街'?'同名工地':'第一、二期共用工地')+'參考點相距約 '+Math.round(d)+' 米，不能據此判定地界或施工狀態。';
  if(d>300)geoConflicts.push(name+' · 噪音許可與房屋參考點相距超過 300 米，請覆核位置。')
 }
}
function shortLabel(r){
 const name=homeInfo(r).name;
 if(r.short==='元龍街')return '房協元龍街';
 if(r.id==='housing:SPHR')return '十八鄉路';
 if(r.id==='housing:RA9')return '恆香旁';
 return name.replace('號地盤','').replace('新發展區','').replace('洪水橋/厦村','洪水橋').replace('專用安置屋邨','安置').replace(/\+$/,'').slice(0,11)
}
function applyHousingFeed(){
 housingPlans.forEach((r,i)=>{Object.assign(r,JSON.parse(initialHomes[i]));for(const key of ["pin","geoUrl","note","kind","year","short","checkLink","capacity"])delete r[key]});
 rawGeo=data.records.filter(r=>r.source.startsWith('空間數據 · '));
 data.records=data.records.filter(r=>!r.source.startsWith('空間數據 · '));
 geoConflicts=[];linkedCount=0;
 const rows=data.feeds?.[forecastKey]?.rows||[],home=housingPlans[2];
 districtHomes=[];
 const link=(r,g)=>{
  const geom=g.geometry,pt=geom?.type==='Point'?geom.coordinates:geom?.type==='MultiPoint'&&geom.coordinates.length===1?geom.coordinates[0]:null;
  if(!pt||!Number.isFinite(g.distance_m))return;
  r.pin=[pt[1],pt[0]];r.distance_m=g.distance_m;r.geoUrl=g.url;r.details.位置來源=g.source+' · 至官方參考點，非地界';
  if(data.sources[g.source]?.error)r.details.座標狀態='同步失敗，沿用前次位置'
 };
 for(const row of rows){
  const [year,name,type,units]=row.split(' · ');if(!units)continue;
  const r=name==='十八鄉路'?home:{id:['forecast',name,type,year].join(':'),category:'plan',district:true,source:forecastKey,distance_m:null,details:{用途分類:'住宅、'+type,建屋預測:year}};
  r.tracking_id='home:'+normSite(name)+'|'+normSite(type);r.title=name+' · '+type+' · '+units;r.status=year;r.year=Number(year.slice(0,4));r.url=data.feeds[forecastKey].url;r.short=name;r.kind=type.includes('資助出售')?'資助出售房屋':'公營房屋';
  r.details.資料性質='房屋局預測 · '+time(data.sources[forecastKey]?.success_at)+' · 建成年份不等於入伙日';
  annotate(r,name,type,data.feeds[forecastKey].notes?.[row]||(name.endsWith('+')?'+':''));
  const candidates=rawGeo.filter(g=>{const a=g.details;return normSite(a.PROJECT_TITLE_TC||a.Project_Title_TC)===normSite(name)&&normSite(a.HOUSING_TYPE_TC)===normSite(type)});
  if(candidates.length===1){
   const g=candidates[0],a=g.details;
   if(+a.ESTIMATED_FLAT_NUMBER===Number(units.replace(/\D/g,''))&&a.COMPLETION_YEAR===year.slice(0,7).replace('/','-')){link(r,g);if(r.pin)linkedCount++}
   else geoConflicts.push(name+' · 年份或伙數不符')
  }
  if(r!==home)districtHomes.push(r)
 }
 for(const [name,n,yr] of capacity){
  const r=name==='元朗大旗嶺'?housingPlans[0]:name==='元朗十八鄉'?housingPlans[1]:null;
  const item=r||{id:'capacity:'+name,category:'plan',source:devKey,district:true,title:name+' · 約 '+n.toLocaleString('en-US')+' 伙容量',url:devURL,distance_m:null,status:'預計可供發展年度 '+yr+' · 非落成年份',details:{用途分類:'住宅、公營房屋'}};
  item.capacity=true;item.kind='公營房屋（未定）';item.short=name;
  Object.assign(item.details,{用地容量:'約 '+n.toLocaleString('en-US')+' 伙 · 2026 年 8 月估算',預計可供發展年度:yr+' · 不代表入伙',資料性質:'發展局 2032/33 至 2036/37 用地表 · 人工核對，文件變更自動監察，勿與建屋量相加'});
  if(data.feeds?.[devKey]?.rows.length>1)item.details.覆核提示='文件內容有變，估算待核對';
  const g=rawGeo.find(x=>normSite(x.details.Site_tc)===normSite(name)&&+x.details.Estimated_Flat_Number_About===n);
  if(g){
   if(name==='元朗十八鄉'&&home.pin&&Math.hypot(g.geometry.coordinates[1]-home.pin[0],g.geometry.coordinates[0]-home.pin[1])<.000008){
    geoConflicts.push('十八鄉 4,000 伙的發展局點位與十八鄉路 900 伙相距不足 1 米。停用前者座標，改用收地圖推算約址。');item.details.位置核對=geoConflicts.at(-1)
   }else if(name!=='元朗十八鄉')link(item,g)
  }
  if(!r)districtHomes.push(item)
 }
 const tai=housingPlans[0];tai.title='大旗嶺 · 公營房屋約 2,100 伙（用地容量）';tai.details.歷次估算='2026 年 7 月收地公告約 2,000 伙，8 月發展局用地表約 2,100 伙。最終伙數待定。';
 tai.year=2036;housingPlans[1].year=2034;
 districtHomes.forEach((r,i)=>r.number=7+i);checkSites()
}
function allHomes(){return [...housingPlans,...districtHomes]}
function onMap(r){return r.housing||r.pin}
function visibleHome(r){return onMap(r)&&homeVisible.has(homeInfo(r).type)}
function homeInfo(r){
 const ref=homeAreas[r.id.split(':')[1]],type=r.kind||(r.id==='housing:SPHR'?'其他資助出售':r.url===publicNotice?'公營房屋（未定）':r.details.用途分類.split('、')[1]);
 return {point:r.pin||ref?.slice(0,2),name:ref?.[2]||r.short,area:r.pin?'官方點位 · '+Math.round(r.distance_m)+' m':ref?.[3],type,color:homeColours[type],number:r.number||housingPlans.indexOf(r)+1}
}
function review(host){
 const h=allHomes(),counts=h.filter(r=>r.pin).length,b=el('details',undefined,'review');
 b.open=true;b.append(el('summary','房屋資料核對 · '+counts+' 個官方點位 / '+h.filter(r=>r.housing&&!r.pin).length+' 個約址'),
 el('p','房屋局註腳 · 土地未移交 '+h.filter(r=>r.note?.includes('^')).length+' 行 · 綠置居方向 '+h.filter(r=>r.note?.includes('+')).length+' 行。按文件當時狀況，詳見個別項目。'),
 el('p','房屋局 '+(data.feeds?.[forecastKey]?.rows.length||0)+' 行預測，當中 '+linkedCount+' 行在 5 km 內配對到房委會或房協點位。其他項目可能超出範圍或未能配對。'),
 el('p','發展局 14 組中長期用地包括大旗嶺及十八鄉。用地容量、建屋預測及私人改劃屬不同階段，請勿相加。'),
 el('p','大旗嶺 · 7 月公告約 2,000 伙，8 月容量約 2,100 伙。元朗南第二階段 · 空間資料與用地表涵蓋範圍不同，採用用地表 13,800 伙，未引用舊點位。'),
 ...geoConflicts.map(x=>el('p',x,'warn')),
 safeLink(devURL,'發展局用地表 ↗'),el('span','　'),safeLink(data.feeds?.[forecastKey]?.url||housingPlans[2].url,'房屋局預測 ↗'));
 const yl=h.find(r=>r.short==='元龍街');if(yl?.pin){const go=el('button','定位房協元龍街 · '+Math.round(yl.distance_m)+' 米');go.onclick=()=>revealHousing(yl);b.append(el('p','元龍街與錦上路是不同地盤。'+yl.details.跨來源核對),go)}
 if(data.feeds?.[devKey]?.rows.length>1)b.append(el('p','用地表有待覆核項目，請看來源頁。','warn'));
 host.append(b)
}
function historyPanel(host){
 const rows=(data.history||[]).filter(x=>Date.now()-Date.parse(x.at)<604800000),scheduled=rows.filter(x=>['schedule','watchdog'].includes(x.event));
 const b=el('details',undefined,'review');b.open=true;b.append(el('summary','近 7 日 · 已保存同步 '+rows.length+' 次 · 自動同步 '+scheduled.length+' 次'),
 el('p','主排程 '+scheduled.filter(x=>x.event==='schedule').length+' 次 · 備援標記 '+scheduled.filter(x=>x.event==='watchdog').length+' 次 · 自動快照有來源報錯 '+scheduled.filter(x=>x.failed?.length).length+' 次'),
 el('p',rows.length?'無來源報錯 '+rows.filter(x=>!x.failed.length).length+' 次（'+Math.round(100*rows.filter(x=>!x.failed.length).length/rows.length)+'%）':'未有新版本執行紀錄'),
 el('p','只計已寫入的快照。未觸發、中止或未部署的工作請到 GitHub 查閱。','meta'));
 for(const r of rows.slice().reverse())b.append(el('p',time(r.at)+' · '+({push:'提交',schedule:'排程',watchdog:'備援排程',workflow_dispatch:'手動'}[r.event]||r.event)+' · '+r.count+' 行 · '+(r.checked?'檢查 '+r.checked+' 來源 · ':'')+(r.failed.join('、')||'沒有已報錯誤'),'meta'));
 const c=coverage(rows)
 host.append(el('p','近 72 小時 · '+(c.full?'已覆蓋觀察期':'觀察時間不足')+' · 自動快照 '+c.n+' 次 · '+(c.full||c.n?'相隔至少 60 分鐘 '+c.gaps+' 段，最長間隔 '+c.longest+' 分鐘':'未有可比較紀錄')+'。只比較主排程和備援快照，不代表每次均部署成功。',c.gaps?'warn':'meta'))
 host.append(b)
}
function auditPanel(host){
 const box=el('details',undefined,'v8panel'),rows=data.audit||[]
 box.append(el('summary','許可及規劃變更對照 · '+rows.length+' 項'),el('small','由 V0.8 起保留最近 500 項。原表移除可能是修訂，並不代表已取消。'))
 const q=el('input'),list=el('div')
 q.type='search';q.placeholder='地點、許可編號或變更類別';q.setAttribute('aria-label',q.placeholder)
 function draw(){
  list.replaceChildren()
  const found=rows.filter(r=>JSON.stringify(r).toLowerCase().includes(q.value.trim().toLowerCase()))
  if(!found.length)list.append(el('p','暫無符合的變更紀錄。'))
  for(const r of found){
   const a=el('article');a.append(el('small',time(r.at)+' · '+r.kind),el('strong',r.title),el('p','原有　'+r.before),el('p','更新　'+r.after,'after'));list.append(a)
  }
 }
 box.ontoggle=()=>{if(box.open)draw()};q.oninput=draw;box.append(q,list);host.append(box)
}
function stages(host){
 const box=el('details',undefined,'v8panel')
 box.append(el('summary','發展進度 · 按資料來源查閱'),el('small','各階段獨立列出，日期屬預測時並不代表已動工或落成。'))
 const tpb=data.records.filter(r=>r.source==='城規會 · 處理中的規劃申請')
 for(const [name,rs] of [['規劃申請及諮詢',tpb],['工程合約及公告',data.records.filter(r=>/^Watch (CEDD|HyD)/.test(r.source))],['住宅預計建成或入伙',allHomes().filter(r=>r.year).sort((a,b)=>a.year-b.year)]]){
  const sub=el('details');sub.append(el('summary',name+' · '+rs.length));sub.ontoggle=()=>{if(sub.open&&sub.children.length===1)sub.append(...rs.map(card))};box.append(sub)
 }
 const decisions=data.feeds?.['城規會 · 季度審議結果']
 if(decisions){const sub=el('details');sub.append(el('summary','城規會審議結果 · '+decisions.period),...decisions.rows.map(x=>el('p',x)));box.insertBefore(sub,box.children[3])}
 host.append(box)
}
function impact(rows){
 const host=$('insights'),active=rows.filter(r=>!isPermit(r)||cnpStatus(r)==='valid'),near=active.filter(r=>r.distance_m<=500);
 host.replaceChildren(el('p','所選半徑內全部已定位紀錄，獨立於清單篩選。許可有效不代表正在施工，以下不屬噪音或交通量測。','meta'),
 el('strong','所選範圍內，距離 500 m 內有 '+groups(near).length+' 個計劃或有效許可'),
 el('p','噪音許可 '+groups(near.filter(r=>r.category==='cnp')).length+' · 掘路 '+groups(near.filter(r=>r.source?.startsWith('HyD XP'))).length+' · 房屋點位 '+near.filter(r=>r.pin).length,'meta'));
 const horizon=futureLimit(7),now=hkToday()
 const permits=rows.filter(r=>isPermit(r)&&period(r)[0]&&period(r)[0]<=horizon&&period(r)[1]>=now)
 const rank=r=>[Math.floor(r.distance_m/250),cnpStatus(r)==='valid'?0:1,r.category==='cnp'?0:1,r.distance_m]
 function order(a,b){const x=rank(a),y=rank(b);for(let i=0;i<x.length;i++)if(x[i]!==y[i])return x[i]-y[i];return 0}
 const ranked=groups(permits.sort(order)).sort((a,b)=>order(a.first,b.first))
 host.append(el('h3','優先留意 · 有效及未來 7 天許可'),el('p','先按每 250 米分組，同組優先顯示有效許可，再按噪音、掘路及距離排列。實際施工時段未確認。','meta'))
 if(!ranked.length)host.append(el('p','所選半徑內暫無符合的許可。'))
 for(const g of ranked.slice(0,5))host.append(projectCard(g))
 host.append(el('h3','重點工程及發展時間線'),el('p','元朗區 · 獨立於距離篩選，按預計建成或首批入伙年度排列。','meta'));
 for(const r of data.records.filter(r=>/CEDD (CV\/2026|YL\/2024)|HyD Long Ping/.test(r.source)))host.append(card(r));
 for(const [lo,hi,title] of [[2026,2030,'2026–2030'],[2031,2100,'2031 起'],[0,0,'未確認建成或入伙年度']]){
  const block=el('details'),a=allHomes().filter(r=>(r.year||0)>=lo&&(r.year||0)<=hi).sort((a,b)=>a.year-b.year);
  block.append(el('summary',title+' · '+a.length),...a.map(card));host.append(block)
 }
}
function saveView(){
 if($('mode').value==='transit'||!$('remember').checked||!map||page!=='home')return;
 try{const c=map.getCenter();localStorage.setItem('hava-view71',JSON.stringify({center:[c.lat,c.lng],zoom:map.getZoom(),mode:$('mode').value,radius,layers:[...visibleLayers],homes:[...homeVisible]}))}catch{}
}
function restoreView(){
 $('remember').onchange=()=>{try{if($('remember').checked)saveView();else localStorage.removeItem('hava-view71')}catch{}};
 if(!map)return;
 try{
 const v=JSON.parse(localStorage.getItem('hava-view71'));if(v&&[.5,1,3,5].includes(v.radius)&&!location.hash){
  radius=v.radius;$('mode').value=v.mode;visibleLayers=new Set(v.layers);
  for(const k of Object.keys(homeColours))if(!v.homes.includes(k))homeVisible.delete(k);
  [...$('layers').querySelectorAll('input')].forEach((c,i)=>c.checked=visibleLayers.has(Object.keys(labels)[i]));
  syncRadius();map.setView(v.center,v.zoom,{animate:false});lastFitRadius=radius;$('remember').checked=true
 }}catch{}
 map.on('moveend',saveView)
}
function syncRadius(){$('distance').value=String(radius)}
function strokeWidth(){return map.getZoom()<=13?1.25:map.getZoom()<=15?2:3}
let labelFrame95
function arrange95(){
 cancelAnimationFrame(labelFrame95)
 labelFrame95=requestAnimationFrame(()=>{
  if(page!=='home'||!map)return
  const root=$('map')
  const boxes=[...root.querySelectorAll('.planReference span:first-child,.parcelTag span,.pointV1,.leaflet-marker-icon[src]')].map(x=>x.getBoundingClientRect())
  const captions=[...root.querySelectorAll('.pinCaption')]
  for(const c of captions)c.hidden=false
  const hit=captions.map(c=>{const a=c.getBoundingClientRect();return boxes.some(b=>a.left<b.right+3&&a.right>b.left-3&&a.top<b.bottom+3&&a.bottom>b.top-3)})
  captions.forEach((c,i)=>c.hidden=hit[i])
 })
}
function buildPins(homes){
 arrange95()
 if(!map)return;
 if(!housingPins)housingPins=L.layerGroup().addTo(map);
 housingPins.clearLayers();
 const buckets=[];
 for(const r of homes){
  const {point}=homeInfo(r),p=map.latLngToLayerPoint(point),b=buckets.find(x=>x.p.distanceTo(p)<(map.getZoom()<=13?48:32));
  if(b)b.items.push(r);else buckets.push({p,items:[r]})
 }
 const placed=[],size=map.getSize();
 for(const {items} of buckets){
  const r=items[0],{point,color,number,type,name}=homeInfo(r),many=items.length>1;
  const tag=el('span',many?items.length+'項':String(number));
  tag.style.cssText='display:grid;place-items:center;width:30px;height:30px;box-sizing:border-box;background:'+(many?'#153e3a':color)+';border:2px solid white;border-radius:50%;color:white;font:bold 12px sans-serif;box-shadow:0 1px 5px #0006';
  if(!many&&map.getZoom()>=14){
   const label=shortLabel(r),p=map.latLngToContainerPoint(point),w=label.length*13+16;
   for(const [dx,dy] of [[-w/2,18],[-w/2,-43],[19,-12],[-w-19,-12]]){
    const x=p.x+dx,y=p.y+dy;
    if(x<3||x+w>size.x-3||y<3||y+24>size.y||placed.some(b=>x<b.x+b.w+2&&x+w+2>b.x&&y<b.y+26&&y+26>b.y)||buckets.some(b=>{const q=map.latLngToContainerPoint(homeInfo(b.items[0]).point);return q.x>x-16&&q.x<x+w+16&&q.y>y-16&&q.y<y+40}))continue;
    const caption=el('b',label,'pinCaption');caption.style.cssText='left:'+(15+dx)+'px;top:'+(15+dy)+'px;width:'+w+'px;color:'+color;
    tag.append(caption);placed.push({x,y,w});break
   }
  }
  const icon=L.divIcon({className:'homePin '+(many?'cluster':r.pin?'official':'housingApprox'),html:tag,iconSize:[30,30],iconAnchor:[15,15],popupAnchor:[0,-14]});
  tag.dataset.sites=String(items.length);const label=many?items.map(x=>homeInfo(x).name).join('、'):number+' · '+type+' · '+name+(r.pin?'（官方點位）':'（約址）');
  const m=L.marker(point,{icon,title:label,alt:label,zIndexOffset:1800,riseOnHover:true}).addTo(housingPins);
  if(many)m.on('click',()=>{if(map.getZoom()<19)map.fitBounds(items.map(x=>homeInfo(x).point),{padding:[50,70],maxZoom:19,animate:false});else{closeDetails();$('mapDetailBody').append(...items.map(card));detailSheet()}});
  else m.bindPopup(()=>summaryPopup(r),{maxWidth:245})
 }
}
let housingPins;
function modeFor(r){
 if(tpbSite(r))return '申請清單自動更新 · 約址人工核對';if(r.capacity)return '用地容量人工核對 · 文件自動監察';if(r.pin)return '房屋預測及參考點自動配對';if(r.housing||r===siuLo)return (r.id==='housing:SPHR'&&data.feeds?.[forecastKey]?'預測自動更新':'人工核對摘要')+' · 約址人工維護';
 return r.source==='Reference links'?'人工參考':r.source?.startsWith('Watch ')?'指定網頁監察':'自動擷取';
}
function scheduleText(){
 const late=data.generated_at&&Date.now()-Date.parse(data.generated_at)>10800000;
 const last=lastVerified('schedule');
 return (late?'⚠ 超過 3 小時未更新 · ':'')+'最近觸發方式 '+({push:'程式提交',schedule:'定時更新',watchdog:'備援排程',workflow_dispatch:'手動執行'}[data.trigger]||'未記錄')+' · 主排程每小時 02、32 分，GitHub 備援 17、47 分，Cloudflare 12、42 分檢查。備援上次成功 '+(lastVerified('watchdog')?time(lastVerified('watchdog')):'未錄得')+' · '+(last?'上次 GitHub 主排程 '+time(last)+(Date.now()-Date.parse(last)>10800000?'（已逾時）':''):'GitHub 主排程未錄得成功');
}
function feedPanel(host){
 const box=el('section');box.append(el('h3','官方資料追蹤'),el('p','元朗區及周邊 · 獨立於半徑統計。季度審議結果與處理中申請分開列出。指定文件只監察內容變更。','meta'));
 for(const [name,feed] of Object.entries(data.feeds||{})){
  if(name.startsWith('交通 · '))continue;
  const d=el('details',undefined,'item'),status=data.sources[name]||{};
  d.append(el('summary',name+' · '+(feed.period||'')+' '+feed.rows.length+' 項'+(status.error?'（沿用舊資料）':'')),el('p',status.state+' · '+time(status.success_at),'meta'));
  const input=el('input'),list=el('div');input.type='search';input.placeholder='搜尋編號、地點或審議結果';input.setAttribute('aria-label',name+' 搜尋');
  function draw(){const q=input.value.trim().toLowerCase(),rows=feed.rows.filter(t=>t.toLowerCase().includes(q));list.replaceChildren(el('p','符合 '+rows.length+' 項'+(rows.length>80?' · 首 80 項，請收窄搜尋':''),'meta'),...rows.slice(0,80).map(t=>el('p',t,'source')))}
  input.oninput=draw;d.ontoggle=()=>{if(d.open)draw()};if(feed.rows.length>5)d.append(input);d.append(list,safeLink(feed.url,'查閱官方原文'));box.append(d)
 }
 host.append(box)
}
const planPlaces=[
 // GeoNames village centres are references only, never substitute them for a lot or affected premises.
 ['大旗嶺',22.440028,114.031271,'https://www.geonames.org/1818725'],
 ['木橋頭村',22.429021,114.024996,'https://www.geonames.org/1819332'],
 ['塘頭埔村',22.426825,114.038716,'https://www.geonames.org/advanced-search.html?q=HK.&startRow=900'],
 ['屏山',22.44111,114.00608,'https://www.geonames.org/1819101'],
 ['水蕉新村',22.425245,114.029262,'https://www.geonames.org/1818799'],
 ['鳳池村',22.447751,114.020902,'https://www.geonames.org/advanced-search.html?q=China%2FHK&startRow=1250'],
 ['水田村',22.448661,114.020818,'https://www.geonames.org/advanced-search.html?q=HK.&startRow=1000'],
 ['筱廬',22.439243,114.029160,'香港三級歷史建築列表_(新界區及離島區)'],
 ['唐人新村',22.43508,114.010241,'Tong_Yan_San_Tsuen'],
 ['白沙村',22.421452,114.021485,'Pak_Sha_Tsuen'],
 ['大棠',22.417,114.017,'Tai_Tong']
];
function placeMatches(r,name){
 if(r===siuLo)return name==='筱廬'
 if(r.distance_m!=null||name==='筱廬')return false
 if(r.category==='wsd'&&r.details?.DISTRICT_ZHT==='元朗區'){
  return String(r.details.LONG_ADDRESS_ZHT||r.title).replace(/\s/g,'').split(/[，,、及]/).some(x=>{
   const part=x.replace(/^(新界)?(元朗區?)?(部份|部分)?/,'')
   return part.startsWith(name)&&/^(?:$|一帶|附近|近|第|\d|[（(])/.test(part.slice(name.length))
  })
 }
 return false // A village name cannot locate a planning application.
}
function referenceGroups(rows,km){
 const sites=[]
 for(const r of rows){
  const p=tpbSite(r)
  if(!p)continue
  const m=metres91(p.lat,p.lon)
  if(m<=km*1000)sites.push({...p,m,records:[r]})
 }
 return sites.concat(planPlaces.map(([name,lat,lon,wiki])=>{
 const m=metres91(lat,lon);
 const records=rows.filter(r=>placeMatches(r,name));
 return {name,lat,lon,wiki,m,records}
 }).filter(g=>g.records.length&&g.m<=km*1000))
}
let planPins;
// Approximate area labels only. Do not populate geometry, lat/lon or distance_m on records.
const homeAreas={
 B873CL:[22.4356,114.0327,'大旗嶺','交匯處西側，大旗嶺路以北'],
 B874CL:[22.4364,114.0381,'十八鄉','交匯處及排水繞道以東、竹新村以南'],
 SPHR:[22.4375,114.0230,'龍田村','十八鄉路以南、原築以西一帶'],
 RA9:[22.4380,114.0260,'恆香旁 · 1,116 伙','十八鄉路交界一帶'],
 RA10:[22.4382,114.0216,'元朗體育路','十八鄉路交界一帶'],
 RA11:[22.4457,114.0290,'炮仗坊','廣場西側一帶']
};
const homeColours={'公屋':'#164ca0','公屋／綠置居':'#245f83','綠置居':'#21844e','居屋':'#007454','房協資助出售':'#00626b','其他資助出售':'#487224','專用安置屋邨':'#6a478c','公營房屋（未定）':'#465475','私樓':'#a44413'};
const homeVisible=new Set(Object.keys(homeColours));
function focusHousing(r){options(false);sheet("low");
 const {point}=homeInfo(r);
 map.setView(point,17,{animate:false});$('map').scrollIntoView({block:'center'});
 L.popup({maxWidth:245,offset:[0,-14]}).setLatLng(point).setContent(summaryPopup(r)).openOn(map)
}
function housingLayer(bar,homes){
 const controls=el('div');controls.style.cssText='display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:8px 0';
 const shown=homes.filter(visibleHome);homesInView=shown;buildPins(shown);
 const all=el('button','顯示範圍內房屋（'+homes.length+'）');
 all.onclick=()=>{options(false);Object.keys(homeColours).forEach(t=>homeVisible.add(t));closeDetails();display();if(map){map.fitBounds([CENTER,...homes.map(r=>homeInfo(r).point)],{padding:[38,38],maxZoom:16,animate:false});$('map').scrollIntoView({block:'center'})}};
 controls.append(all);
 for(const [type,color] of Object.entries(homeColours)){
  if(!homes.some(r=>homeInfo(r).type===type))continue;
  const active=homeVisible.has(type),b=el('button',type+' '+homes.filter(r=>homeInfo(r).type===type).length);
  b.style.cssText='border-radius:7px;padding:6px 9px;border:1px solid '+color+';background:'+(active?color:'white')+';color:'+(active?'white':color);
  b.setAttribute('aria-pressed',String(active));b.onclick=()=>{active?homeVisible.delete(type):homeVisible.add(type);closeDetails();display()};controls.append(b)
 }
 bar.append(controls,el('p','圓形為範圍內官方點位。圓角方形為約址，獨立於距離統計。深綠色組合標記可點按放大。','meta'));
 const grid=el('div');grid.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:5px;margin-bottom:8px';
 for(const r of shown){
  const {point,name,type,color,number}=homeInfo(r);
  const b=el('button',number+' · '+name);b.style.cssText='background:white;color:'+color+';border:1px solid '+color+';border-radius:6px;text-align:left;padding:6px 9px';
  b.title=r.title;b.onclick=()=>map?focusHousing(r):null;grid.append(b);

 }
 bar.append(grid)
}
function inScope(r){
 if(r.pin)return r.distance_m<=radius*1000;
 if(!r.housing)return true;
 const p=homeInfo(r).point;
 return metres91(...p)<=radius*1000
}
function parcelLabel94(r){
 const no=r.details.申請編號.split('/').pop(),use=r.details.擬議用途||''
 const names=['商店','食肆','停車場','物流中心','貨倉','露天存放','辦公室','工場','康體設施'].filter(k=>use.split('連附屬')[0].includes(k))
 return no+' '+(names.slice(0,3).join('／')||r.details.用途分類||'地段參考')
}
function legend94(open){
 $('mapLegend').hidden=!open
 $('legendToggle').setAttribute('aria-expanded',String(open))
 if(open){options(false);$('mapLegend').scrollTop=0;$('legendClose').focus({preventScroll:true})}
}
function initLegend94(){
 for(const [target,palette] of [['homeKeys',homeColours],['workKeys',colors]]){
  for(const [key,color] of Object.entries(palette)){
   const row=el('p'),swatch=el('i')
   swatch.style.background=color
   row.append(swatch,el('span',labels[key]||key));$(target).append(row)
  }
 }
 $('legendToggle').onclick=()=>legend94($('mapLegend').hidden)
 $('legendClose').onclick=()=>{legend94(false);$('legendToggle').focus({preventScroll:true})}
 document.addEventListener('pointerdown',e=>{if(!$('mapLegend').hidden&&!e.target.closest('#mapLegend,#legendToggle'))legend94(false)})
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('mapLegend').hidden)$('legendClose').click()})
}
let lastRefs=[];function drawReferences(rows){lastRefs=rows;
 const planning=visibleLayers.has('plan')&&['all','plan'].includes(filter)
 const active=planning||(visibleLayers.has('wsd')&&['all','wsd'].includes(filter)&&rows.some(r=>r.category==='wsd'));
 homesInView=[];buildPins([]);const places=active?referenceGroups(rows.filter(r=>visibleLayers.has(r.category)),radius):[];
 if(map){if(!planPins)planPins=L.layerGroup().addTo(map);planPins.clearLayers()}
 let bar=$('planReferences');
 if(!bar)return;
 bar.hidden=!active;bar.replaceChildren();
 if(credit94){credit94.remove();credit94=null}
 if(!active)return;
 const parcels=planning?rows.filter(r=>r.parcel_ref&&(r.parcel_ref.edge_m??metres91(...sourceVertex(r.parcel_ref)))<=radius*1000):[]
 if(map&&parcels.length){
  credit94=parcelMapCredit94()
  for(const r of parcels){
   const f=L.geoJSON(r.parcel_ref.geometry,{style:{color:'#9b4a0a',weight:2.5,dashArray:'6 4',fillOpacity:.12}})
   f.bindPopup(()=>summaryPopup(r),{maxWidth:240}).addTo(planPins)
   const zoom=map.getZoom()
   if(zoom>=14){
    const label=parcelLabel94(r),tag=el('span',zoom>=16?label:label.split(' ')[0])
    const change=recent11(r)
    if(change){tag.textContent+=' · '+change.label;tag.style.background=change.fresh?'#067043':'#154eaa'}
    const part=f.getLayers()[0]
    const centre=part.getCenter?part.getCenter():f.getBounds().getCenter()
    const icon=L.divIcon({className:'parcelTag',html:tag,iconSize:[32,32],iconAnchor:[16,16]})
    L.marker(centre,{icon,title:label,alt:label,zIndexOffset:950})
     .bindPopup(()=>summaryPopup(r),{maxWidth:240}).addTo(planPins)
   }
  }
 }
 if(parcels.length){
  const list=el('details',undefined,'item')
  list.append(el('summary','地段界線參考 · '+parcels.length+' 宗（按地段篩選，非申請範圍）'),el('p','© 香港特區政府地政總署 / CSDI。地段可能只涉及部分申請用地。','meta'),...parcels.map(card))
  bar.append(list)
 }
 bar.append(el('p','實線面為官方範圍，紫色方點為圖則約址，橙色虛線為地段參考，藍色為停水地名。僅有村名的規劃申請保留於清單。同一通告可涵蓋多條村，參考點不計入精確統計。','meta'));
 const homes=rows.filter(r=>planning&&onMap(r)&&inScope(r)).sort((a,b)=>homeInfo(a).number-homeInfo(b).number);
 if(homes.length){
  housingLayer(bar,homes);
  const panel=el('details');panel.open=filter==='plan';
  panel.append(el('summary','地圖房屋及參考圖 · '+homes.length+' 項（含約址）'),el('p','大旗嶺在十八鄉交匯處以西，十八鄉地盤在交匯處以東。收地圖只顯示收地範圍。','meta'),...homes.map(card));bar.append(panel);
  for(const r of homes.filter(x=>x.plan&&x.url===publicNotice)){const a=safeLink(r.plan,r.title.split(' · ')[0]+'收地圖 ↗');a.style.cssText='display:inline-block;margin:6px 16px 10px 0';bar.append(a)}
 }
 for(const g of places){
  const water=g.records.some(r=>r.category==='wsd'),historic=g.name==='筱廬',label=g.no?g.name:historic?'筱廬安老院方案':(water?'停水通告 · ':'')+g.name+' · '+g.records.length+' 宗';
  const show=()=>{
   closeDetails();
   const body=$('mapDetailBody');
   body.append(el('h3',label),el('p',g.no?'元朗公路以南、明渠東面。按城規會位置圖推算，不計入精確距離。':'朗天峰距'+g.name+(historic?'地標':'村落參考點')+'約 '+Math.round(g.m/10)*10+' 米。並非實際地界或停水範圍，請核對原文。','meta'));
   for(const r of g.records){const item=card(r);item.open=historic||g.records.length===1;body.append(item)}
   if(!g.no)body.append(safeLink(g.wiki.startsWith('https://')?g.wiki:'https://'+(historic?'zh':'en')+'.wikipedia.org/wiki/'+encodeURIComponent(g.wiki),'參考座標來源'));
   detailSheet();
  };
  const b=el('button',label);b.style.cssText='margin:0 6px 6px 0;border:1px solid #694398;border-radius:16px;color:#542780;background:#f6f0ff;padding:6px 10px';
  b.onclick=()=>{if(map)map.setView([g.lat,g.lon],17,{animate:false});show()};bar.append(b);
  if(map){
   const compact=map.getZoom()<16&&!historic
   const tag=el('span',g.no?g.no.slice(-3)+(map.getZoom()>=15?' 約址':''):historic?(map.getZoom()>=15?'安老院方案':'安老院'):compact?(water?'水':'規')+g.records.length:(water?'水 · ':'')+g.name+' '+g.records.length);
   tag.style.cssText='display:block;white-space:nowrap;width:max-content;background:#633395;color:white;border:2px solid white;border-radius:12px;padding:3px 7px;font:bold 12px sans-serif;box-shadow:0 1px 5px #36235566;transform:translate('+(historic?'-100%':'0')+',-100%);cursor:pointer';
   const change=g.no&&recent11(g.records[0])
   if(change){tag.textContent+=' · '+change.label;tag.style.background=change.fresh?'#067043':'#154eaa'}
   const dot=el('span');dot.style.cssText='display:block;width:8px;height:8px;background:#633395;border:2px solid white;border-radius:50%;position:absolute;left:-5px;top:-5px';if(water)tag.style.background=dot.style.background='#145d89'
   if(g.name==='鳳池村')tag.style.transform='translate(-100%,0)'
   if(g.no){
    tag.dataset.tpb=g.no
    tag.style.transform=g.side==='北'?'translate(4px,-110%)':'translate(-118%,0)'
    dot.style.borderRadius='2px'
   }
   const wrap=el('div');wrap.append(tag,dot);const icon=L.divIcon({className:'planReference',html:wrap,iconSize:[1,1],iconAnchor:[0,0]});
   L.marker([g.lat,g.lon],{icon,title:label,alt:label,zIndexOffset:1100}).on('click',show).addTo(planPins)
  }
 }
 if(!places.length&&!homes.length)bar.append(el('p','這個範圍未有符合條件的參考點。','meta'))
}
let activity11=new Map()
function recentIndex11(events,day){
 const result=new Map(),start=Date.parse(day+'T00:00:00+08:00')-6*86400000
 for(const e of events){
  const t=Date.parse(e.at)
  if(!(t>=start&&t<start+7*86400000)||!['新增','資料變更','延期','期限更改','新增或修訂','重新列出'].includes(e.action))continue
  for(const key of [e.tracking_id,e.project_id]){
   if(key&&(!result.has(key)||result.get(key).time<t))result.set(key,{time:t,fresh:e.action==='新增',label:e.action==='新增'?'新增':'變更'})
  }
 }
 return result
}
function recent11(r){
 if(!$('recent11').checked)return null
 return activity11.get(r.tracking_id)||activity11.get(projectKey(r))
}
function display(){if(!data.generated_at)return;activity11=recentIndex11(data.changes||[],hkToday());syncRadius();const mode95=$('mode').value;if(mode95!=='transit')$('mode').dataset.previous=mode95;$('settings').querySelector('span').textContent=({future:'發展',life:'生活',env:'環評',traffic:'交通',community:'配套'})[mode95]||'圖層';displayDay=hkToday();renderEve();const all=[...data.records,...allHomes()].filter(r=>r.distance_m!=null&&r.distance_m<=radius*1000);const q=$('search').value.trim().toLowerCase();const matches=r=>displayable(r,$('mode').value,$('restored').checked)&&permitMatches(r)&&(filter==='all'||r.category===filter)&&(!q||JSON.stringify(r).toLowerCase().includes(q));const selected=all.filter(matches).sort((a,b)=>a.distance_m-b.distance_m);const regional=[...allHomes(),siuLo,...data.records].filter(r=>r.distance_m==null&&inScope(r)&&matches(r));const projects=groups(selected);drawReferences([...regional,...selected.filter(r=>r.pin)]);impact(all);saveView();$('dockTitle').dataset.summary=(q?'搜尋結果 · ':'附近 ')+projects.length+' 個計劃 · '+regional.length+' 項區域資料';if($('mapDetails').hidden)$('dockTitle').textContent=$('dockTitle').dataset.summary;$('unlocated').open=!!q||filter==='plan'||!projects.length;$('unlocated').querySelector('summary').textContent=(filter==='plan'?'區域規劃及公告（不限距離）':'區域公告及未能精確定位的紀錄')+' · '+regional.length;$('scope').textContent=({0.5:'屋苑周邊',1:'居住環境',3:'生活及交通',5:'物業發展'})[radius]+' · 屋苑中心直線距離';const totals=permitTotals(data.records,radius);daily(totals);$('areaLabel').textContent=kmLabel(radius)+'內全部許可';$('stats').replaceChildren(...['有效噪音許可','有效掘路計劃','明天生效','未來 7 日生效'].map((label,i)=>{const x=el('div',undefined,'stat');x.append(el('small',label),el('strong',String(totals[i])));return x}));$('count').textContent='篩選結果 · '+projects.length+' 個計劃／許可 · '+sectionCount(selected)+' 項路段／紀錄'+(Object.values(data.sources).some(s=>s.error||s.state==='尚未接駁')?' · 來源不完整':'');if(filter==='plan')$('count').textContent=projects.length+' 項已定位 · '+regional.length+' 項區域規劃';const msg=filter==='plan'&&regional.length?'以下區域資料尚未核實地界，請展開個別紀錄查看。':data.generated_at?'目前沒有符合條件的已定位紀錄；不代表附近沒有工程。':'尚未完成首次官方資料同步。';$('records').replaceChildren(...(projects.length?projects.slice(0,limit).map(projectCard):[el('p',msg,'meta')]));$('moreRecords').hidden=limit>=projects.length;$('regional').replaceChildren(...(regional.length?groups(regional).map(projectCard):[el('p','未有符合條件的區域紀錄。','meta')]));if(map){ring.setRadius(radius*1000);if($('mode').value!=='transit'&&(page==='home'||page==='map')&&lastFitRadius!==radius)resetMap();const mapped=selected.filter(r=>!r.pin&&visibleLayers.has(r.category));const key=[$('glow').checked,$('recent11').checked,displayDay,data.generated_at,radius,$('mode').value,...mapped.map(r=>r.id)].join('|');if(key!==mapKey){mapKey=key;layer.clearLayers();drawStarts(mapped);for(const g of groups(mapped)){const byCategory=new Map();for(const r of g.parts){if(!byCategory.has(r.category))byCategory.set(r.category,[]);byCategory.get(r.category).push(r)}for(const [cat,parts] of byCategory){const color=colors[cat]||'#555';const features=parts.map((r,i)=>({type:'Feature',properties:{i},geometry:r.geometry||(Number.isFinite(r.lat)&&Number.isFinite(r.lon)?{type:'Point',coordinates:[r.lon,r.lat]}:null)})).filter(f=>f.geometry);if(!features.length)continue;try{const m=L.geoJSON({type:'FeatureCollection',features},{renderer:canvasRenderer,style:{color,weight:strokeWidth(),opacity:$('mode').value==='traffic'?.42:.62,fillOpacity:.12},pointToLayer:(_,latlng)=>L.circleMarker(latlng,{renderer:canvasRenderer,radius:strokeWidth()+1,color,weight:2,fillOpacity:.64}),onEachFeature:(feature,item)=>item.bindPopup(()=>summaryPopup(parts[feature.properties.i]),{maxWidth:250,minWidth:135,closeButton:true,autoPan:true,autoPanPadding:[28,34],closeOnClick:true})});layer.addLayer(m)}catch(e){console.warn('Invalid geometry',g.first.id,e)}}}}}renderHealth();renderTransit91();if(page==='home'||page==='map')renderForecast();renderOther()}
// One layer for coincident point records, one non-interactive outline per dated shape.
let accents,alertInk
function startInfo(r,today=hkToday(),tomorrow=futureLimit(1)){
 const permit=isPermit(r)
 if(!permit&&r.source!=='TD Roadworks')return null
 const stamp=String(r.details?.starttime||r.details?.Start_Date||'')
 const date=permit?period(r)[0]:dateISO(stamp.split(/[ T]/)[0])
 if(!date||date!==today&&date!==tomorrow)return null
 if(!permit&&r.details?.endtime&&String(r.details.endtime)<stamp)return null
 return {date,today:date===today,label:(date===today?'今日':'明日')+(permit?'許可生效':'預定動工')}
}
function pointList(r){
 const g=r.geometry
 if(!g)return Number.isFinite(r.lat)&&Number.isFinite(r.lon)?[[r.lon,r.lat]]:[]
 return g.type==='Point'?[g.coordinates]:g.type==='MultiPoint'?g.coordinates:[]
}
function mergedPopup(rs){
 const host=el('div',undefined,'joint')
 host.append(el('strong','同一位置 · '+rs.length+' 項'))
 for(const r of rs){
  const b=el('button',(startInfo(r)?.label||labels[r.category]||'詳情')+' · '+recordTitle(r))
  b.onclick=()=>showDetails(r);host.append(b)
 }
 return host
}
function drawStarts(rows){
 if(!accents){
  accents=L.layerGroup().addTo(map)
  const pane=map.createPane('starts');pane.style.zIndex='425';pane.style.pointerEvents='none'
  alertInk=L.svg({pane:'starts',padding:.35})
 }
 accents.clearLayers()
 const points=new Map(),today=hkToday(),tomorrow=futureLimit(1),enabled=$('glow').checked
 for(const r of rows){
  const mark=(enabled&&startInfo(r,today,tomorrow))||recent11(r),g=r.geometry
  for(const pair of pointList(r)){
   const [x,y]=pair
   if(!Number.isFinite(x)||!Number.isFinite(y))continue
   const k=x+','+y
   if(!points.has(k))points.set(k,{x,y,rs:new Map()})
   const set=points.get(k).rs
   if(!set.has(projectKey(r))||mark)set.set(projectKey(r),r)
  }
  if(!mark||!g||!/Polygon|LineString/.test(g.type))continue
  const style={renderer:alertInk,pane:'starts',interactive:false,color:mark.fresh!=null?(mark.fresh?'#078456':'#1457bc'):mark.today?'#c62638':'#e77500',weight:7,opacity:.91,fillOpacity:.16,dashArray:mark.today||mark.fresh?null:'5 6',className:mark.fresh!=null?'activity11':mark.today?'dayShape':'nextShape'}
  try{
   L.geoJSON(g,{interactive:false,style}).addTo(accents)
   L.geoJSON(g,{interactive:false,style:{...style,className:'dayCore',color:colors[r.category]||'#364b46',weight:2,fill:false}}).addTo(accents)
  }catch{console.warn('略過無效圖形',r.id)}
 }
 for(const {x,y,rs} of points.values()){
  const items=[...rs.values()].sort((a,b)=>(startInfo(a,today,tomorrow)?.date||'z').localeCompare(startInfo(b,today,tomorrow)?.date||'z'))
  const mark=(enabled&&startInfo(items[0],today,tomorrow))||items.map(recent11).find(Boolean)
  if(!mark&&items.length===1)continue
  const label=(mark?mark.label+' · ':'')+items.length+' 項'
  const node=el('span',items.length>1?String(items.length):'','dotV1'+(mark?mark.fresh!=null?(mark.fresh?' fresh11':' changed11'):mark.today?' dayDot':' nextDot':''))
  node.style.backgroundColor=colors[items[0].category]||'#194940'
  L.marker([y,x],{icon:L.divIcon({html:node,className:'pointV1',iconSize:[32,32]}),title:label,alt:label,zIndexOffset:mark?2800:430})
   .bindPopup(()=>items.length===1?summaryPopup(items[0]):mergedPopup(items),{maxWidth:245}).addTo(accents)
 }
}
function setupGlow(){
 const recent=$('recent11')
 try{recent.checked=localStorage.getItem('hava-recent11')!=='off'}catch{}
 recent.onchange=()=>{try{localStorage.setItem('hava-recent11',recent.checked?'on':'off')}catch{}display()}
 const b=$('glow')
 try{b.checked=localStorage.getItem('hava-glow')!=='off'}catch{}
 b.onchange=()=>{try{localStorage.setItem('hava-glow',b.checked?'on':'off')}catch{}display()}
}
function button1(title,fn){
 const b=el('button',title);b.type='button';b.onclick=fn;return b
}
function details1(label){
 const d=el('details',undefined,'fold1');d.append(el('summary',label));return d
}
function projectInfo(r){return data.projects?.[r.tracking_id||projectKey(r)]}
function traceProject(r,host){
 const item=projectInfo(r)
 if(!item)return
 const box=details1('追蹤紀錄 · '+item.sources.length+' 個來源')
 host.append(box)
 box.ontoggle=()=>{
 if(!box.open||box.children.length>1)return
 box.append(el('p','本站首次追蹤 '+time(item.first)+' · 最近見於來源 '+time(item.last)))
 for(const name of item.sources){
  const src=data.sources[name]||data.feeds?.[name]
  box.append(el('p'),src?.url?safeLink(src.url,name):el('span',name))
 }
 if(item.decision)box.append(el('p',item.decision))
 for(const v of item.earlier||[])box.append(el('p','過往 · '+v))
 for(const c of data.changes.filter(x=>(x.tracking_id||x.project_id)===(r.tracking_id||projectKey(r))).slice(0,12))
  box.append(el('p',time(c.at)+' · '+c.action+(c.before?' · '+c.before+' → '+c.after:'')))
 }
}
function topic(r){
 if(r.housing||r.district)return '住宅'
 const s=[r.title,r.details?.擬議用途,r.details?.用途分類].join(' ')
 if(/安老|福利|院舍|醫療|學校|幼稚園|醫院|社區|公園|康樂|體育/.test(s))return '社區'
 if(/鐵路|車站|巴士|交通|運輸|停車場/.test(s)&&!/商店/.test(s))return '交通'
 if(/住宅|屋宇|房屋|屋苑|公寓/.test(s))return '住宅'
 if(/商場|商店|服務行業|商業|食肆|零售|辦公/.test(s))return '商業'
 return /道路|基建|平整|渠務|工程|設施|污水|行人通道/.test(s)?'基建':'其他'
}
function mapAction(r){
 if(!r||!map)return
 if(tpbSite(r))return button1('查看約址',()=>focusApplication(r))
 if(r.parcel_ref)return button1('地段參考',()=>showParcel94(r))
 if(onMap(r))return button1(r.pin?'查看點位':'查看約址',()=>revealHousing(r))
 if(sourceVertex(r)?.every(Number.isFinite))return button1('查看地圖',()=>focusRecord(r))
}
function planCard(r){
 const d=r.details||{},c=card(r),s=c.querySelector('summary'),wrap=el('article',undefined,'tile1')
 const place=d.地點?.split(/丈量約份|地段第/)[0]?.replace(/^新界元朗/,'').slice(0,24)
 const title=d.程序?((place||'元朗')+' · '+(d.用途分類||d.程序)):r.short||r.title.split(' · ')[0]
 const tag=d.程序?planClass94(r):r.pin?'官方點位':r.housing?'約址':r.district?'全區資料':'區域公告'
 const subtitle=d.程序?d.擬議用途:r.title===title?r.status:r.title.replace(title+' · ','')
 const timing=d.意見截止日期>=hkToday()?'意見截止 '+d.意見截止日期:d.暫定會議日期>=hkToday()?'暫定會議 '+d.暫定會議日期:''
 s.replaceChildren(el('small',[topic(r),tag,d.申請編號].filter(Boolean).join('  ·  ')),el('strong',title),el('span',subtitle,'desc1'))
 const change=recent11(r)
 if(change)s.append(el('span',change.label+' · '+time(new Date(change.time).toISOString()),'recent11tag'+(change.fresh?'':' blue11')))
 if(r.district||r.capacity)s.append(el('small',r.status))
 if(timing)s.append(el('small',timing))
 s.append(el('span','詳情','more1'))
 c.insertBefore(el('strong',recordTitle(r)),s.nextSibling)
 const go=mapAction(r)
 wrap.append(c);if(go)wrap.append(go)
 return wrap
}
const planState={tag:'全部',scope:false,q:'',kind:0,use:0,loc:0,count:15}
function planningPage(host){
 const state=planState,plans=[...allHomes(),siuLo,...data.records.filter(r=>r.category==='plan'||r.source.startsWith('Watch '))]
 const apps=plans.filter(r=>r.details?.程序)
 host.classList.add('reader1')
 if(data.sources['城規會 · 處理中的規劃申請']?.error)host.append(el('p','城規會同步失敗，清單可能未反映最新申請。','warn'))
 const bar=el('div',undefined,'chips1'),input=el('input'),filters=details1('篩選範圍及申請類別'),list=el('div',undefined,'grid1'),foot=el('div'),stat=el('p',undefined,'meta')
 input.type='search';input.placeholder='搜尋地點、申請編號或用途';input.setAttribute('aria-label',input.placeholder);input.value=state.q
 host.append(el('h2','規劃發展'),input,bar,filters,stat,list,foot)
 const near=el('input'),line=el('label',undefined,'check')
 near.type='checkbox';near.checked=state.scope;line.append(near,'僅限 '+kmLabel(radius)+' 內已核實距離的項目')
 filters.append(line)
 function select(label,opts,k){
  const b=el('select');b.setAttribute('aria-label',label)
  for(const t of opts)b.append(el('option',t))
  b.selectedIndex=state[k]<opts.length?state[k]:0
  b.onchange=()=>{state[k]=b.selectedIndex;reset()};filters.append(b);return b
 }
 const kind=select('申請程序',['全部程序','房屋規劃','規劃許可申請','修訂圖則申請','覆核申請','公告及工程','意見截止日未過','未來 30 日會議'],'kind')
 const use=select('擬議用途',['全部用途',...new Set(plans.flatMap(r=>r.details?.用途分類?.split('、')||[]))],'use')
 const loc=select('城規會定位狀態',['全部定位狀態','官方範圍','官方點位或路段','圖則約址','地段界線參考','未定位'],'loc')
 const tags=['全部','住宅','交通','社區','商業','基建','其他']
 for(const name of tags)bar.append(button1(name,()=>{state.tag=name;reset()}))
 function reset(){state.count=15;show()}
 filters.append(button1('清除篩選',()=>{input.value=state.q='';near.checked=state.scope=false;state.kind=kind.selectedIndex=state.use=use.selectedIndex=state.loc=loc.selectedIndex=0;state.tag='全部';reset()}))
 function show(){
  const today=hkToday(),end=futureLimit(30),q=state.q.trim().toLowerCase()
  for(const b of bar.children)b.setAttribute('aria-pressed',String(b.textContent===state.tag))
  const strict=near.checked||kind.selectedIndex||loc.selectedIndex||use.selectedIndex
  filters.querySelector('summary').textContent=strict?'篩選中 · 按此調整或清除':'篩選範圍及申請類別'
  if(strict)filters.open=true
  const rows=plans.filter(r=>{
   const d=r.details||{},k=kind.value,m=d.暫定會議日期
   return (state.tag==='全部'||topic(r)===state.tag)&&(!near.checked||Number.isFinite(r.distance_m)&&r.distance_m<=radius*1000)&&
    (!loc.selectedIndex||d.程序&&planClass94(r)===loc.value)&&(!q||[r.title,r.short,...Object.values(d)].join(' ').toLowerCase().includes(q))&&(!use.selectedIndex||d.用途分類?.includes(use.value))&&
    (!kind.selectedIndex||k===(d.程序||((r.housing||r.district)?'房屋規劃':'公告及工程'))||k==='意見截止日未過'&&d.意見截止日期>=today||k==='未來 30 日會議'&&m>=today&&m<=end)
  })
  const priority=r=>Number.isFinite(r.distance_m)?r.distance_m:tpbSite(r)||r.parcel_ref||r.housing?6000:10000
  rows.sort((a,b)=>priority(a)-priority(b)||(a.details?.暫定會議日期||'9999').localeCompare(b.details?.暫定會議日期||'9999'))
  const routes=Object.entries(schemes).filter(([k,v])=>!strict&&['交通','全部'].includes(state.tag)&&(!q||[v.name,v.title,...v.parts.map(x=>x.name)].join(' ').toLowerCase().includes(q))&&(k!=='bus'||!upcomingBus(data.feeds?.['交通 · 巴士及小巴站序']?.rows||[])))
  stat.textContent=(near.checked?kmLabel(radius)+' 內':'全區 · 已定位項目按距離排列')+' · '+rows.length+' 條資料'+(routes.length?' · '+routes.length+' 組交通方案':'')
  const cards=rows.slice(0,state.count).map(planCard)
  cards.splice(state.tag==='交通'?0:4,0,...routes.map(([k,v])=>{
   const box=el('article',undefined,'tile1 route1')
   box.append(el('small','交通 · 方案示意'),el('strong',v.name),el('span',v.title),button1('查看方案',()=>choosePlan(k)))
   return box
  }))
  list.replaceChildren(...cards);foot.replaceChildren()
  if(!cards.length)foot.append(el('p','未有符合條件的資料。'))
  if(rows.length>state.count)foot.append(button1('再看 15 項',()=>{state.count+=15;show()}))
 }
 input.oninput=()=>{state.q=input.value;reset()};near.onchange=()=>{state.scope=near.checked;reset()};show()
 const extra=details1('官方資料、發展階段及核對紀錄')
 extra.append(el('p','城規會 '+apps.length+' 宗 · '+apps.filter(r=>r.plan_pdf).length+' 宗附圖則摘要。會議日期可能更改，申請不代表已批准。'),safeLink('https://www.tpb.gov.hk/tc/plan_application/application_comment.html','城規會處理中申請'),button1('查看住宅地圖',()=>revealHousing(null)))
 review(extra);stages(extra);auditPanel(extra);feedPanel(extra);extra.append(safeLink('https://www.tpb.gov.hk/tc/meetings/rntpc_meeting.html','小組委員會會議紀錄及決定'));host.append(extra)
}
function eventDay(at){
 const t=Date.parse(at)
 return Number.isFinite(t)?new Date(t+28800000).toISOString().slice(0,10):''
}
function dayGroups(changes){
 const out=new Map()
 for(const c of changes){
  if(!c.project_id||/巴士及小巴站序|新見站位/.test(c.title))continue
  const day=eventDay(c.at),id=c.tracking_id||c.project_id,key=day+'|'+id
  if(!day)continue
  if(!out.has(key))out.set(key,{id,day,items:[]})
  out.get(key).items.push(c)
 }
 for(const g of out.values())g.items.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))
 return [...out.values()].sort((a,b)=>Date.parse(b.items[0].at)-Date.parse(a.items[0].at))
}
function timeline(host){
 host.append(el('h2','最新動態'),el('p','按香港日期合併同一項目。日期代表本站發現變動的時間。','meta'))
 const today=hkToday(),yesterday=futureLimit(-1),week=futureLimit(-6),rows=dayGroups(data.changes||[])
 const byId=new Map()
 for(const r of [...data.records,...allHomes(),siuLo]){
  const id=r.tracking_id||projectKey(r)
  if(!byId.has(id)||(r.distance_m??Infinity)<(byId.get(id).distance_m??Infinity))byId.set(id,r)
 }
 const bar=el('div',undefined,'chips1'),list=el('div')
 host.append(bar,list)
 const type=c=>/不再列出|移除/.test(c.action)?'移除':/延期|期限/.test(c.action)?'改期':/停水|WSD/.test(c.project_id+c.title)?'供水':/^tpb:|城規會|房屋|改劃/.test((c.tracking_id||c.project_id)+c.title)?'規劃':c.action==='新增'?'新增':'更新'
 function paint(tag){
  for(const b of bar.children)b.setAttribute('aria-pressed',String(tag===b.textContent))
  list.replaceChildren()
  const selected=rows.filter(g=>tag==='全部'||g.items.some(c=>type(c)===tag))
  if(!selected.length)list.append(el('p','未有符合條件的變更。'))
  const periods=[['今天',g=>g.day===today],['昨天',g=>g.day===yesterday],['過去 7 日內較早的動態',g=>g.day<yesterday&&g.day>=week],['更早紀錄',g=>g.day<week]]
  for(const [label,match] of periods){
   const batch=selected.filter(match)
   if(!batch.length)continue
   const section=details1(label+' · '+batch.length+' 項')
   section.open=label==='今天'||label==='昨天'
   list.append(section)
   let n=0
   function append(){
    for(const g of batch.slice(n,n+12)){
     const c=g.items[0],r=byId.get(g.id),item=details1(c.title),s=item.querySelector('summary'),act=type(c)
     item.className='event1';item.dataset.kind=act
     s.replaceChildren(el('small',g.day.slice(5).replace('-','/')+' · '+act+' · '+(g.items.length>1?g.items.length+' 次變更':c.action)),el('strong',c.title))
     if(c.before)s.append(el('span',c.before+' → '+c.after))
     if(act==='移除')s.append(el('span','來源不再列出，未必已完工或取消。'))
     for(const x of g.items)item.append(el('p',time(x.at)+' · '+x.action+' · '+x.title+(x.before?' · '+x.before+' → '+x.after:'')))
     const go=mapAction(r)
     if(go)item.append(go)
     if(r)item.append(card(r))
     else if(data.projects?.[g.id])traceProject({tracking_id:g.id},item)
     else if(c.project_id.startsWith('feed:'))item.append(button1('查閱來源',()=>setPage('sources')))
     section.append(item)
    }
    n+=12
    if(n<batch.length){const more=button1('再看 12 項',()=>{more.remove();append()});section.append(more)}
   }
   if(section.open)append()
   section.ontoggle=()=>{if(section.open&&!n)append()}
  }
 }
 for(const t of ['全部','新增','更新','改期','規劃','供水','移除'])bar.append(button1(t,()=>paint(t)))
 paint('全部');auditPanel(host)
}
function scheduleReview(now=Date.now()){
 const events=(data.history||[]).filter(x=>effectiveCheck(x)&&Date.parse(x.at)<=now&&Date.parse(x.at)>=now-86400000).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at))
 const intervals=events.slice(1).map((x,i)=>Date.parse(x.at)-Date.parse(events[i].at))
 const main=events.filter(x=>x.event==='schedule').length
 const gap=events.length?Math.ceil(Math.max(...intervals,Date.parse(events[0].at)-(now-86400000),now-Date.parse(events.at(-1).at))/6000)/10+' 分鐘':'樣本不足'
 return '過去 24 小時 · 主排程 '+main+' 次 · 備援 '+(events.length-main)+' 次 · 最長空檔（包括首尾） '+gap+'。備援未區分 Cloudflare 及 GitHub。'
}
function qualityPanel(host){
 const rows=data.records.filter(r=>r.details?.程序),requests=rows.filter(r=>!tpbSite(r)&&r.distance_m==null&&!r.parcel_ref)
 const failed=errorSources(data.sources)
 const box=details1('資料完整性及待核實項目')
 box.id='quality1'
 const count=rows.filter(r=>r.plan_pdf).length,verified=rows.filter(r=>r.pdf_case_match).length
 const lots=rows.filter(r=>r.parcel_ref).length
 const quality=el('p',scheduleReview())
 quality.id='scheduleReview'
 const auto=lastAuto(),overdue=!auto||Date.now()-Date.parse(auto)>=3600000
 box.append(el('h3','同步'),quality,el('p','主排程 '+time(lastVerified('schedule'))+' · 備援 '+time(lastVerified('watchdog'))),el('p',(overdue?'自動同步待核實':'一小時內有自動紀錄')+' · '+failed.length+' 個來源失敗。程式提交及手動更新不計。'),
 el('h3','解析'),el('p','城規會 '+rows.length+' 宗 · 附摘要 '+count+' 宗 · 文件編號已比對 '+verified+' 宗。只抽查部分圖則。'),
 el('h3','位置'),el('p','官方位置 '+rows.filter(r=>r.distance_m!=null).length+' · 圖則約址 '+rows.filter(tpbSite).length+' · 地段參考 '+lots+' · 未定位 '+requests.length+'。地段界線不代表實際申請範圍。'))
 const permits=data.records.filter(isPermit),unknown=permits.filter(r=>!period(r)[0]).length
 const links=Object.values(data.projects||{}).filter(v=>v.active&&v.sources.length>1).length
 box.append(el('p','許可及路段紀錄 '+permits.length+' 筆 · 未能辨識生效日期 '+unknown+' 筆。跨來源追蹤 '+links+' 組。'))
 const updates=(data.changes||[]).filter(c=>c.action==='官方資料變更'&&/圖則|走線|智慧綠色|北環綫|用地容量|原方案/.test(c.title))
 if(updates.length){
  const docs=details1('指定文件有變 · 請核對最新走線及規劃')
  for(const x of updates.slice(0,15))docs.append(el('p',time(x.at)+' · '+x.title))
  box.append(docs)
 }
 const pending=details1('定位待核實 · '+requests.length+' 宗')
 pending.append(el('p','每次同步城規會資料時，按上次核對時間輪流查詢最多 20 個可辨識地段。多地段或地址不清的項目保留在清單。'))
 for(const r of requests)pending.append(safeLink(r.url,r.details.申請編號+' · '+(r.parcel_status||'待核實')),el('br'))
 box.append(pending)
 for(const r of rows.filter(r=>r.parcel_error&&r.parcel_ref))box.append(el('p',r.details.申請編號+' · 沿用舊地界，待重試','warn'))
 for(const conflict of geoConflicts)box.append(el('p',conflict,'warn'))
 const changes=(data.audit||[]).filter(x=>/官方點位|圖則/.test(x.kind))
 for(const c of changes.slice(0,10))box.append(el('p',c.title+' · '+c.kind+' · '+time(c.at)))
 const archived=Object.entries(data.projects||{}).filter(([,p])=>!p.active)
 const past=details1('來源未再列出，待核實 · '+archived.length+' 組')
 past.append(el('p','不代表完工或取消。保留編號以便重新配對。'))
 for(const [id,p] of archived.sort((a,b)=>b[1].removed.localeCompare(a[1].removed)).slice(0,60))past.append(el('p',p.title+' · '+time(p.removed)))
 box.append(past);host.append(box)
}
function renderOther(){const other=$('other');other.replaceChildren();other.classList.remove('reader1');if(page==='planning')return planningPage(other);if(page==='sources'){const host=el('div');host.id='statusHost';communityInfo(other);qualityPanel(other);const adv=el('details');adv.id='advanced9';adv.append(el('summary','進階 · 自動更新及部署紀錄'),host);other.append(adv);renderHealth();historyPanel(adv);const env=el('button','查看環評及許可證');env.onclick=()=>setPage('environment');other.append(env);adv.append(el('p'),safeLink('https://github.com/perryamos941-tech/hava-monitor/actions?query=event%3Aschedule','排程執行紀錄'),el('p'));other.append(el('h2','官方資料來源及同步狀態'));feedPanel(other);for(const [name,s] of Object.entries(data.sources)){const d=el('div',undefined,'source');d.append(el('strong',name==='交通 · 巴士及小巴站序'?'交通 · 巴士路線核對':name),el('p',s.interval_minutes===1440?'每日檢查':s.interval_minutes?'目標每 '+s.interval_minutes+' 分鐘檢查':'參考或已整合來源','meta'),el('p',health(s)+' · '+(s.state||'待首次同步')+' · 最後成功：'+time(s.success_at)+' · 檢查：'+time(s.checked_at),'meta'));if(s.count!==undefined)d.append(el('p','取得 '+s.count+' 項紀錄；零項不代表無工程','meta'));if(s.error){d.classList.add('sourceFailed');const error=el('details',undefined,'sourceError');error.open=true;error.append(el('summary','錯誤詳情'),el('p',s.error,'warn'));d.append(error);if(name==='WSD Suspension')d.append(safeLink('https://www.wsd.gov.hk/tc/customer-services/temporary-water-suspension-notices-and-enquiries/planned/index.html','手動查閱官方停水通告'))}if(s.url)d.append(safeLink(s.url,'官方資料'));other.append(d)}}else if(page==='updates'){timeline(other)}else if(page==='environment'){other.append(el('h2','環評及環境許可證'));const rs=data.records.filter(r=>['eia','ep','notice','cnp'].includes(r.category)&&(r.distance_m==null||r.distance_m<=radius*1000)&&permitMatches(r));other.append(...rs.map(card));if(!rs.length)other.append(el('p','未有已同步的相關紀錄；請查閱官方登記冊。','meta'));other.append(safeLink('https://www.epd.gov.hk/eia/en/register/index.php?search_type=EIA','環評登記冊'),el('p'),safeLink('https://www.epd.gov.hk/eia/en/register/index.php?search_type=AEP','環境許可證'),el('p'),safeLink('https://www.epd.gov.hk/eia/en/adver/index.php','公眾查閱公告'))}}
function setPage(p){
 legend94(false);
 page=p==='map'?'home':p;const on=page==='home';document.body.classList.toggle('mapView',on);$('workspace').hidden=!on;$('other').hidden=on;
 document.querySelectorAll('[data-page]').forEach(b=>b.dataset.page===(page==='environment'?'sources':page)?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));
 if($('mapArea').classList.contains('expanded'))$('expandMap').click();
 options(false);closeDetails();sheet('low');window.scrollTo(0,0);
 if(on&&map)requestAnimationFrame(()=>{map.invalidateSize();display()});else display()
}
document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>setPage(b.dataset.page));$('sourceErrors').onclick=()=>{setPage('sources');requestAnimationFrame(()=>{const e=document.querySelector('.sourceFailed');if(e){e.scrollIntoView({block:'start',behavior:'smooth'});e.setAttribute('tabindex','-1');e.focus({preventScroll:true})}})};$('distance').onchange=()=>{radius=Number($('distance').value);limit=40;closeDetails();sheet('low');display()};for(const [k,v] of Object.entries({all:'全部',...labels})){const b=el('button',v);b.setAttribute('aria-pressed',String(k==='all'));b.onclick=()=>{filter=k;limit=40;closeDetails();[...$('filters').children].forEach(x=>x.setAttribute('aria-pressed',String(x===b)));display()};$('filters').append(b)}$('moreRecords').onclick=()=>{limit+=40;display()};for(const [k,v] of Object.entries(labels)){const l=el('label',undefined,'layerChoice'),c=el('input');c.type='checkbox';c.checked=true;c.onchange=()=>{c.checked?visibleLayers.add(k):visibleLayers.delete(k);closeDetails();display()};l.append(c,el('span',v));$('layers').append(l)}$('permitFilter').onchange=()=>{limit=40;closeDetails();display()};$('closeDetails').onclick=closeDetails;$('resetMap').onclick=()=>{if(wasPlans)planFocus(planParts());else resetMap()};$('expandMap').onclick=()=>{options(false);closeDetails();sheet('low');const expanded=$('mapArea').classList.toggle('expanded');$('expandMap').setAttribute('aria-pressed',String(expanded));$('expandMap').setAttribute('aria-label',expanded?'還原地圖':'全螢幕地圖');if(map)requestAnimationFrame(()=>{map.invalidateSize();resetMap()})};
let canvasRenderer;if(window.L){map=L.map('map',{preferCanvas:true}).setView(CENTER,14);canvasRenderer=L.canvas({padding:.5});L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(map);L.marker(CENTER).bindPopup('朗天峰 HAVA').addTo(map);ring=L.circle(CENTER,{radius:1000,color:'#36856b',fillOpacity:.05,dashArray:'5 5'}).addTo(map);layer=L.layerGroup().addTo(map)}else $('map').textContent='地圖元件未能載入；仍可查閱文字紀錄。';
window.addEventListener('hashchange',()=>{if(data.generated_at)openHash()})
$('shared').onclose=()=>{if(location.hash.startsWith('#item='))history.replaceState(null,'',location.pathname+location.search)}
let didHash=false,reading=false;async function load(){if(reading)return;reading=true;try{const res=await fetch('data/current.json',{cache:'no-cache',signal:globalThis.AbortSignal?.timeout?.(30000)});if(!res.ok)throw Error('HTTP '+res.status);const next=await res.json();if(!Number.isFinite(Date.parse(next.generated_at))||!Array.isArray(next.records))throw Error('資料格式錯誤');if(next.records.some(directoryRecord)){next.records=next.records.filter(r=>!directoryRecord(r));next.sources['WSD Suspension']={...next.sources['WSD Suspension'],state:'行政區索引已剔除；實際停水資料待驗收',error:'行政區不是實際停水範圍',count:undefined,success_at:undefined}}if(!next.sources||typeof next.sources!=='object')throw Error('來源格式錯誤');if(Date.parse(next.generated_at)<Date.parse(data.generated_at))throw Error('舊快照');if(!loadError&&data.generated_at&&next.generated_at===data.generated_at){if(displayDay!==hkToday())display();else renderHealth();return}loadError=false;data=next;applyHousingFeed();const failed=Object.values(data.sources).filter(s=>s.error).length;$('sync').textContent=data.generated_at?'最後檢查：'+time(data.generated_at)+(failed?' · '+failed+' 個來源失敗':''):'尚未首次同步';display();$('startup').hidden=true;if(!didHash){didHash=true;openHash()}}catch(e){loadError=true;signal95(0,0);if(!data.generated_at||!$('startup').hidden){$('startupText').textContent='暫時未能載入資料，請檢查網絡後重試。';$('retryData').hidden=false;$('sync').textContent='未能讀取資料'}else{$('sync').textContent='更新失敗 · 上次 '+time(data.generated_at);display()}}finally{reading=false}}$('retryData').onclick=()=>{$('startupText').textContent='重新讀取中…';$('retryData').hidden=true;load()};init95();initLegend94();wirePrefs();wireDock();wireTransit91();window.addEventListener('storage',e=>{if(e.key===eveKey||e.key===null)renderEve()});restoreView();if(map)map.on('zoomend',()=>{if(data.generated_at&&page==='home')drawReferences(lastRefs);layer?.eachLayer(g=>g.eachLayer?.(m=>{if(m.setRadius)m.setRadius(strokeWidth()+1);else m.setStyle?.({weight:strokeWidth()})}));buildPins(homesInView)});display();watchDay();load();setInterval(load,300000);document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(displayDay!==hkToday())display();load()}});
setInterval(()=>{if(data.generated_at)renderHealth()},60000)

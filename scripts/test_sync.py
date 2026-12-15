import unittest
from sync import category,coord,record,geomdistance,CENTER,rows,permit_period,Blocks,compact_date,district_directory,enrich_xp,district_csv_notices,project_key,project_changes,parse_water_csv,eia_v2,retry_call,contract_summary
class Test(unittest.TestCase):
 def test_lot94(self):
  from sync import lot_key,canonical_lot
  self.assertEqual(canonical_lot('DD 116 3563 S.C R.P.'),'DD116LOT3563CRP')
  self.assertEqual(canonical_lot('DD 121 1829 S.A ss.3'),'DD121LOT1829A3')
  self.assertEqual(canonical_lot('DD 118 1207 RP'),'DD118LOT1207RP')
  self.assertEqual(lot_key('元朗大棠丈量約份第 118 約地段第 1207 號餘段（部分）'),'DD118LOT1207RP')
  self.assertEqual(lot_key('丈量約份第121約地段第1829號A分段第3小分段（部分）和毗連政府土地'),'DD121LOT1829A3')
  self.assertIsNone(lot_key('元朗屏山丈量約份第126約多個地段'))
 def test_class(self):
  for s,c in [('Water main replacement','water'),('地下電纜維修','power'),('drainage','drain'),('光纖','telecom'),('舗路','xp')]:self.assertEqual(category(s),c)
 def test_coord(self):self.assertEqual(coord({'LAT':'22.43761','LONG':'114.0303'}),CENTER)
 def test_scope(self):
  self.assertEqual(record('s','road','1','x',{},'https://x.test',CENTER)['distance_m'],0)
  self.assertIsNone(record('s','road','1','x',{},'https://x.test',(22.8,114.0)))
  self.assertIsNone(record('s','road','1','x',{},'https://x.test'))
  self.assertIsNone(record('s','road','1','x',{},'https://x.test',regional=True)['distance_m'])
 def test_line(self):self.assertLess(geomdistance({'type':'LineString','coordinates':[[114.02,CENTER[0]],[114.04,CENTER[0]]]}),1)
 def test_rows(self):self.assertEqual(rows({'data':[{'x':1}]}),[{'x':1}])
 def test_period(self):
  import datetime as d
  today=d.date(2026,12,12)
  for v,s in [('2026-12-12 - 2026-12-12','valid'),('2026-12-13 - 2027-01-01','future'),('2026-11-01 - 2026-12-11','expired'),('2026-99-01 - 2027-01-01','unknown'),('bad','unknown')]:self.assertEqual(permit_period(v,today)[0],s)
 def test_blocks(self):
  p=Blocks('https://www.epd.gov.hk/eia/en/');p.feed('<div>Yuen Long EIA-123/2026 <a href="/eia/en/alpha/aspd.php?id=1">Report</a></div>')
  self.assertTrue(any('Yuen Long' in s and links for s,links in p.blocks))
 def test_xp_dates(self):
  self.assertEqual(compact_date('20261102'),'2026-11-02')
  self.assertIsNone(compact_date('20260230'))
  r=enrich_xp({'source':'HyD XP','details':{'Start_Date':'20261102','End_Date':'20270123','XP_Purpose':'WATERMAIN WORKS','PLAN_ID':'1339647'}})
  self.assertEqual((r['valid_from'],r['valid_to'],r['category']),('2026-11-02','2027-01-23','water'))
 def test_water_directory(self):
  self.assertTrue(district_directory({'category':'wsd','details':{'DISTRICT':'Yuen Long District','URL':'https://www.esd.wsd.gov.hk/wsms_open_data/WSMS_OPEN_DATA(YL).csv'}}))
  self.assertFalse(district_directory({'category':'wsd','details':{'Address':'Yuen Long'}}))
 def test_water_csv(self):
  from unittest.mock import patch
  url='https://www.esd.wsd.gov.hk/wsms_open_data/WSMS_OPEN_DATA(YL).csv'
  with patch('sync.fetch',return_value=b'Address,Start_Date,End_Date\nYuen Long,20261212,20261213\n'):
   records=district_csv_notices(url,'Yuen Long')
   self.assertEqual(len(records),1)
   self.assertIsNone(records[0]['distance_m'])
   self.assertNotIn('geometry',records[0])
  with patch('sync.fetch',return_value=b'DISTRICT,URL\nYuen Long,somewhere\n'):
   with self.assertRaises(ValueError):district_csv_notices(url,'Yuen Long')
 def test_class_abbreviations(self):
  for purpose,expected in [('COLD MILLING & RESURFACING WORKS','road'),('RECTIFY RN DEFECTS','road'),('LAY CABLE DUCTS','cable'),('LAY HV CABLE','power'),('LAY LV CABLE','power'),('LAY FW PIPE','water'),('GAS MAIN','gas'),('LAY MP MAIN','xp')]:self.assertEqual(category(purpose),expected)
 def test_project_changes(self):
  a={'id':'a','source':'HyD XP','title':'LAY CABLE','category':'xp','details':{'PLAN_ID':'123','REF_ID_1':'123-1','XP_Purpose':'LAY CABLE','OBJECTID':'1'},'valid_from':'2026-12-12','valid_to':'2027-01-01'}
  b={**a,'id':'b','category':'cable','permit_status':'expired','details':{**a['details'],'OBJECTID':'2'}}
  self.assertEqual(project_key(a),'HyD XP:123')
  self.assertEqual(project_changes([a],[b],'now'),[])
  self.assertEqual(len(project_changes([], [a,b],'now')),1)
  self.assertEqual(len(project_changes([a],[{**b,'valid_to':'2027-02-01'}],'now')),1)
 def test_water_full_csv(self):
  raw=b'Affected Address,Start Date,End Date\nYuen Long,20261212,20261213\nKowloon,20261212,20261213\n'
  self.assertEqual(len(parse_water_csv(raw,'https://example.test')),1)
  with self.assertRaises(ValueError):parse_water_csv(b'District,URL\nYuen Long,test\n','https://example.test')
 def test_ep_register(self):
  from unittest.mock import patch
  html=b'<div>Applications for Environmental Permits (EP)</div><div>Application No. : AEP-685/2026 Project Title : Yuen Long Granted on 13 Oct 2026 <a href="/eia/files/ep.pdf">EP-685/2026</a></div>'
  with patch('sync.fetch',return_value=html):
   result=eia_v2('EPD EP','ep','https://www.epd.gov.hk/eia/en/register/index.php?search_type=AEP')
   self.assertEqual(len(result),1)
   self.assertEqual(result[0]['id'],'EPD EP:AEP-685/2026')
 def test_retry(self):
  from unittest.mock import patch,Mock
  from urllib.error import URLError,HTTPError
  fn=Mock(side_effect=[URLError('temporary'),b'ok'])
  with patch('sync.time.sleep'):
   self.assertEqual(retry_call(fn),b'ok')
   self.assertEqual(fn.call_count,2)
  fn=Mock(side_effect=HTTPError('https://example.test',404,'not found',None,None))
  with self.assertRaises(HTTPError):retry_call(fn)
  self.assertEqual(fn.call_count,1)
 def test_wsd_official_schema(self):
  raw=('SUSPENSION_ID,DISTRICT_ENG,LONG_ADDRESS,LONG_ADDRESS_ZHT,SUSPENSION_DATE_TIME,STATUS\nA123,Yuen Long,Tai Tong Road,大棠道,12-12-2026 09:00,Planned\n').encode()
  rs=parse_water_csv(raw,'https://example.test')
  self.assertEqual(len(rs),1)
  self.assertEqual(rs[0]['id'],'WSD Suspension:A123')
  self.assertEqual(rs[0]['title'],'大棠道')
  self.assertIsNone(rs[0]['distance_m'])
 def test_cedd_contract_section(self):
  raw=b'<h2>Contract No. YL/2024/03</h2><p>Road Improvement Works at Tai Kei Leng Road</p><p>Commencement Date: 18 June 2026</p><h2>Other Related Information</h2>Ignore'
  s=contract_summary(raw)
  self.assertIn('18 June 2026',s)
  self.assertNotIn('Ignore',s)
  with self.assertRaises(ValueError):contract_summary(b'<p>Not found</p>')
 def test_wsd_hong_kong_encoding(self):
  from unittest.mock import patch
  from sync import wsd_primary
  raw='SUSPENSION_ID,LONG_ADDRESS_ZHT,SUSPENSION_DATE_TIME\nA,元朗大棠路,20261212'
  for enc in ('big5hkscs','utf-8-sig'):
   with patch('sync.secure_curl',return_value=raw.encode(enc)),patch('sync.fetch',side_effect=AssertionError):
    records,route=wsd_primary()
    self.assertEqual(records[0]['title'],'元朗大棠路')
    self.assertEqual(route,'WSD curl')
 def test_wsd_both_districts_required(self):
  from unittest.mock import patch
  from sync import wsd_primary
  with patch('sync.secure_curl',side_effect=ValueError),patch('sync.fetch',side_effect=ValueError),patch('sync.district_csv_notices',side_effect=[[],TimeoutError()]):
   with self.assertRaises(ValueError):wsd_primary()
 def test_forecast(self):
  from sync import forecast
  self.assertEqual(forecast('2028-29 年度預計完工的項目\n元朗區 十八鄉路 其他資助出售房屋 900'),['2028/29 年度預計建成 · 十八鄉路 · 其他資助出售房屋 · 約 900 伙'])
  with self.assertRaises(ValueError):forecast('元朗區 十八鄉路 其他資助出售房屋 900')
 def test_decision_filter(self):
  from sync import decisions
  from unittest.mock import patch
  raw=b'<Planning_Applications><S16><Application><ApplicationNo>A/YL/337</ApplicationNo><Decision>Deferred</Decision></Application><Application><ApplicationNo>A/H10/1</ApplicationNo><Decision>Approved</Decision></Application></S16></Planning_Applications>'
  with patch('sync.fetch',return_value=raw):self.assertEqual(decisions()[1],['A/YL/337 · Deferred'])
 def test_bd_filter(self):
  from sync import monitor,BD
  from unittest.mock import patch
  raw=b'AddressEN,Year_EN,Month_EN,Building_Type_EN,No_of_Blocks_EN\nYuen Long,2026,9,House,2\nTai Po,2026,8,Office,1'
  with patch('sync.fetch',return_value=raw):self.assertEqual(monitor(BD)['rows'],['2026-09 · Yuen Long · House · 2 幢'])
 def test_retain_feed(self):
  from sync import update_feeds,HB
  from unittest.mock import patch
  saved={HB:{'rows':['original']}};sources={}
  with patch('sync.FEEDS',{HB:'https://example.test'}),patch('sync.monitor',side_effect=TimeoutError('timeout')):
   self.assertEqual(update_feeds({'feeds':saved},sources,[],'workflow_dispatch'),saved)
   self.assertIn('error',sources[HB])
 def test_district_forecast(self):
  from sync import forecast
  rows=forecast('2029-30 年度預計完工的項目\n元朗區 天華路第一期 公屋/「綠置居」 1 400\n元朗南 2.2 號地盤 公屋/「綠置居」 5 000\n屯門區 測試 公屋 900\n元朗區 洪水橋/厦村新發展區專用安置屋邨\n第二期\n資助出售房屋 1 000\n元朗區 元龍街 資助出售房屋 700')
  self.assertEqual(len(rows),4)
  self.assertTrue(any('元朗南2.2' in x and '5000' in x for x in rows))
  self.assertTrue(any('安置屋邨第二期' in x for x in rows))
 def test_counts_and_legitimate_empty_water(self):
  from sync import guard_count
  for key in ('HyD XP','EPD CNP','空間數據 · 房委會'):
   with self.assertRaises(ValueError):guard_count(key,0,25)
  guard_count('WSD Suspension',0,35)
 def test_housing_wrapped_phase(self):
  from sync import forecast
  for row in ['專用安置屋邨 資助出售房屋 1 000\n第二期','專用安置屋邨\n第二期 資助出售房屋 1 000']:
   self.assertIn('屋邨第二期',forecast('2028/29年度\n元朗區 洪水橋/厦村新發展區'+row)[0])
 def test_cadence(self):
  import sync
  ago=lambda m:(sync.dt.datetime.fromisoformat(sync.NOW)-sync.dt.timedelta(minutes=m)).isoformat()
  s={'success_at':ago(30)}
  self.assertTrue(sync.due('WSD Suspension',s,'schedule'))
  self.assertTrue(sync.due('HyD XP',s,'schedule'))
  self.assertTrue(sync.due('HyD XP',{'success_at':ago(60)},'schedule'))
  self.assertFalse(sync.due('Watch example',{'success_at':sync.NOW},'schedule'))
  self.assertTrue(sync.due('Watch example',s,'workflow_dispatch'))
  self.assertTrue(sync.due('Watch example',dict(s,error='timeout'),'schedule'))
 def test_trigger_modes(self):
  import sync
  from unittest.mock import patch
  for raw,origin,expected,full in [
    ('workflow_dispatch','manual','workflow_dispatch',True),
    ('workflow_dispatch','watchdog','watchdog',False),
    ('workflow_dispatch','diagnostic','workflow_dispatch',True),
    ('push','watchdog','push',True),
    ('schedule','','schedule',False)]:
   with self.subTest(raw=raw,origin=origin),patch.dict(sync.os.environ,{'GITHUB_EVENT_NAME':raw,'HAVA_ORIGIN':origin}):
    e=sync.sync_event()
    self.assertEqual(e,expected)
    for source in ('WSD Suspension','HyD XP','Watch example',sync.HB):
     self.assertEqual(sync.due(source,{'success_at':sync.NOW},e),full)
     self.assertTrue(sync.due(source,{'success_at':sync.NOW,'error':'timeout'},e))
 def test_backup_timing(self):
  import sync
  def ago(m):return {'success_at':(sync.dt.datetime.fromisoformat(sync.NOW)-sync.dt.timedelta(minutes=m)).isoformat()}
  self.assertTrue(sync.due('WSD Suspension',ago(30),'watchdog'))
  self.assertTrue(sync.due('HyD XP',ago(30),'watchdog'))
  self.assertTrue(sync.due('HyD XP',ago(60),'watchdog'))
  self.assertTrue(sync.due(sync.HB,ago(1440),'watchdog'))
 def test_housing_footnotes(self):
  from sync import forecast
  notes={}
  rows=forecast('2031/32年度\n元朗區 新田科技城第1C區第一期^ 公屋 300\n新田科技城第1C區第一期＾ 資助出售房屋 800\n錦上路6號地盤第一期+ 公屋/「綠置居」 700\n元龍街 資助出售房屋 700',notes)
  self.assertEqual(len(rows),4)
  self.assertEqual(sorted(notes.values()),['+','^','^'])
  self.assertFalse(any('元龍街' in row for row in notes))
 def test_wgs84(self):
  from sync import dist
  self.assertAlmostEqual(dist(22.444933,114.035964),998.77,places=1)
  self.assertAlmostEqual(dist(*CENTER),0,places=4)
 def test_bus(self):
  from sync import route_table
  import io,zipfile
  b=io.BytesIO()
  with zipfile.ZipFile(b,'w') as z:
   z.writestr('routes.txt','route_id,agency_id,route_short_name,route_type\n1,KMB,88,3')
   z.writestr('trips.txt','route_id,trip_id\n1,t\n1,u')
   z.writestr('stops.txt','stop_id,stop_name,stop_lat,stop_lon\na,近,22.4376,114.0303\nb,遠,22.3,114.1')
   z.writestr('stop_times.txt','trip_id,stop_sequence,stop_id\nt,2,b\nt,1,a\nu,1,a\nu,2,b')
  tab=route_table(b.getvalue())
  self.assertEqual(len(tab['patterns']),1)
  self.assertEqual(next(iter(tab['patterns'].values()))[3],['a','b'])
 def test_notice(self):
  from sync import transit_feed,TDN,TRANSIT
  d=transit_feed(TDN,TRANSIT[TDN],'<a href="index_id_123.html">開辦元朗巴士線</a>'.encode())
  self.assertIn('開辦元朗巴士線',d['rows'])
 def test_lot_fields(self):
  from unittest.mock import patch
  import sync
  hit={'PlaceName':'DD 118 1439','User_fld':'Lot','X':822163,'Y':831111,'Ref_ID':'11'}
  poly={'type':'Polygon','coordinates':[[[114.03,22.43],[114.031,22.43],[114.031,22.431],[114.03,22.43]]]}
  with patch.object(sync,'lot_json',side_effect=[{'candidates':[{'attributes':hit}]},{'features':[{'properties':{'LotID':11},'geometry':poly}]}]) as req:
   self.assertEqual(sync.lookup_one('DD118LOT1439','base')['geometry'],poly)
   self.assertIn('outFields=*',req.call_args_list[0].args[0])
  with patch.object(sync,'lot_json',return_value={'candidates':[{'attributes':hit}]*2}):
   self.assertIsNone(sync.lookup_one('DD118LOT1439','base'))
  with patch.object(sync,'lot_json',return_value={'candidates':[{'attributes':{}}]}):
   with self.assertRaises(ValueError):sync.lookup_one('DD118LOT1439','base')
  self.assertIsNone(sync.lot_key('丈量約份第118約地段第5號及丈量約份第119約地段第6號'))
 def test_rotation(self):
  from unittest.mock import patch
  import sync
  rows=[dict(id=str(i),details={'地點':f'丈量約份第118約地段第{i}號'}) for i in range(1,26)]
  with patch.object(sync,'lot_lookup',return_value={}) as lookup:
   sync.refresh_lots(rows)
   self.assertEqual(len(lookup.call_args.args[0]),20)
   with patch.object(sync,'_plan_cache',{r['id']:dict(r) for r in rows}):
    sync.refresh_lots(rows)
    self.assertTrue(set('DD118LOT'+str(i) for i in (5,6,7,8,9)).issubset(lookup.call_args.args[0]))
 def test_lot_recovery(self):
  import sync
  from unittest.mock import patch
  a=dict(id='a',details={'地點':'丈量約份第118約地段第1439號'})
  ref=dict(id='DD 118 1439')
  with patch.object(sync,'_plan_cache',{'a':dict(a,parcel_ref=ref)}),patch.object(sync,'lot_lookup',return_value={}):
   sync.refresh_lots([a]);self.assertTrue(a['parcel_error']);self.assertEqual(a['parcel_ref'],ref)
  b=dict(id='a',details=a['details'])
  with patch.object(sync,'_plan_cache',{'a':a}),patch.object(sync,'lot_lookup',return_value={'DD118LOT1439':ref}):
   sync.refresh_lots([b]);self.assertNotIn('parcel_error',b);self.assertEqual(b['parcel_ref'],ref)
 def test_tracking(self):
  import sync
  from unittest.mock import patch
  a=dict(id='case',title='shop',details={'申請編號':'A/YL-TT/830'},source=sync.TPB_NAME)
  other=dict(a,id='case2',details={'申請編號':'A/YL-TT/831'})
  feeds={sync.DEC:{'rows':['A/YL-TT/830 · decision']}}
  change=dict(project_id='case',title='shop')
  with patch.object(sync,'NOW','first'):
   idx=sync.track_projects({},[a,other],feeds,{},[change])
  self.assertEqual(len(idx),2)
  self.assertEqual(len(idx[a['tracking_id']]['sources']),2)
  self.assertEqual(change['tracking_id'],'tpb:A/YL-TT/830')
  before=sync.track_projects({'projects':idx},[],{}, {},[])
  self.assertFalse(before[a['tracking_id']]['active'])
  after=sync.track_projects({'projects':before},[a],{}, {},[])[a['tracking_id']]
  self.assertTrue(after['active']);self.assertEqual(after['first'],'first');self.assertIn('decision',after['decision'])
 def test_housing_reject_conflict(self):
  import sync
  a=dict(id='geo',title='A',source='空間數據 · 房協',details={'PROJECT_TITLE_TC':'A','HOUSING_TYPE_TC':'公屋','ESTIMATED_FLAT_NUMBER':100,'COMPLETION_YEAR':'2029-30'})
  feeds={sync.HB:{'rows':['2029/30 年度預計建成 · A · 公屋 · 約 100 伙']}}
  self.assertEqual(len(sync.track_projects({},[a],feeds,{},[])),1)
  a['details']['ESTIMATED_FLAT_NUMBER']=101
  self.assertEqual(len(sync.track_projects({},[a],feeds,{},[])),2)
 def test_extension(self):
  a=dict(id='permit',source='HyD XP',title='A',details={'PLAN_ID':'X'},valid_to='2027-01-01')
  self.assertEqual(project_changes([a],[dict(a,valid_to='2027-01-02')],'now')[0]['action'],'延期')
 def test_reliability(self):
  import sync,datetime as dt
  from unittest.mock import patch
  now=dt.datetime.fromisoformat(sync.NOW)
  recent={'success_at':(now-dt.timedelta(minutes=5)).isoformat()}
  for event in ['watchdog','schedule']:
   self.assertFalse(sync.due('HyD XP',dict(recent),event))
   self.assertTrue(sync.due('HyD XP',dict(recent,error='timeout'),event))
  with patch.dict(sync.os.environ,dict(GITHUB_EVENT_NAME='push',HAVA_ORIGIN='watchdog')):
   self.assertEqual(sync.sync_event(),'push')
 def test_cadence11(self):
  import sync
  for name,interval in [(sync.TPB_NAME,60),(sync.TDN,30),(sync.BUS_GIS,360),('空間數據 · 房協',360),('EPD CNP',30),('TD Roadworks',30)]:
   for m,expected in [(interval-10,False),(interval,True)]:
    status={'success_at':(sync.dt.datetime.fromisoformat(sync.NOW)-sync.dt.timedelta(minutes=m)).isoformat()}
    self.assertEqual(sync.due(name,status,'schedule'),expected)
    self.assertEqual(status['interval_minutes'],interval)
 def test_lot_safety11(self):
  import sync
  ring=[[114.025,22.437],[114.036,22.437],[114.036,22.440],[114.025,22.437]]
  def row(n,coords):
   return dict(source=sync.TPB_NAME,details={'地點':f'丈量約份第118約地段第{n}號'},parcel_ref=dict(id=f'DD 118 {n}',geometry=dict(type='Polygon',coordinates=[coords])))
  item=row(1439,ring)
  sync.parcel_checks([item])
  self.assertLess(item['parcel_ref']['edge_m'],100)
  self.assertNotIn('distance_m',item)
  for broken in [ring[:-1],[[22,114]]*4,[ring[0]]*4,[]]:
   item=row(1439,broken)
   sync.parcel_checks([item])
   self.assertNotIn('parcel_ref',item)
  a,b=row(1439,ring),row(1440,ring)
  sync.parcel_checks([a,b])
  self.assertTrue(a['parcel_error'] and b['parcel_error'])
  a=row(1439,ring);a['parcel_ref']['id']='DD 118 1440'
  sync.parcel_checks([a]);self.assertNotIn('parcel_ref',a)
 def test_bus_geometry11(self):
  import sync
  from unittest.mock import patch
  feature=dict(properties=dict(ROUTE_SEQ=1,COMPANY_CODE='KMB',ROUTE_NAMEE='TEST'),geometry=dict(type='LineString',coordinates=[[114.03,22.431],[114.031,22.432]]))
  with patch.object(sync,'js',return_value={'features':[feature]}):
   a=sync.bus_shapes()
   self.assertNotIn('coordinates',str(a))
   self.assertEqual(sync.bus_delta(a,sync.bus_shapes()),[])
   feature['geometry']['coordinates'][0][0]=114.032
   self.assertEqual(sync.bus_delta(a,sync.bus_shapes()),['KMB TEST'])
   with self.assertRaises(ValueError):sync.bus_delta(a,{'shapes':{}})
  with patch.object(sync,'js',return_value={'features':[feature],'exceededTransferLimit':True}):
   with self.assertRaises(ValueError):sync.bus_shapes()
 def test_planning11(self):
  import sync
  self.assertIn('社區',sync.plan_use('安老院'))
  self.assertIn('住宅',sync.plan_use('擬議分層住宅'))
 def test_sync_success_matrix(self):
  import sync, tempfile, pathlib, json
  from unittest.mock import patch
  prev='2026-12-01T00:00:00+00:00'
  old=dict(records=[],sources={},last_schedule=prev,last_schedule_id='100',last_backup=prev,history=[])
  for event in ('schedule','watchdog'):
   for mode in ('empty','error','ok'):
    with self.subTest(event=event,mode=mode),tempfile.TemporaryDirectory() as tmp:
     target=pathlib.Path(tmp)/'current.json'
     target.write_text(json.dumps(old))
     def feed():
      if mode=='error':raise ValueError('offline')
      return [],'sample'
     with patch.object(sync,'FILE',target),patch.object(sync,'FEEDS',{}),patch.object(sync,'wsd_primary',feed),patch.object(sync,'sync_event',return_value=event),patch.dict(sync.os.environ,{'GITHUB_RUN_ID':'101'}),patch.object(sync,'due',side_effect=lambda name,*_:name=='WSD Suspension' and mode!='empty'):
      sync.main()
     d=json.loads(target.read_text())
     row=d['history'][-1]
     self.assertEqual((row['checked'],row['successful']),(int(mode!='empty'),int(mode=='ok')))
     main=mode=='ok' and event=='schedule'
     self.assertEqual(d['last_schedule_id'],'101' if main else '100')
     self.assertEqual(d['last_schedule'],sync.NOW if main else prev)
     self.assertEqual(d['last_backup'],sync.NOW if mode=='ok' and event=='watchdog' else prev)
 def test_legacy_sync(self):
  from verify_window import effective,last_effective
  for event in ('schedule','watchdog'):
   a=dict(event=event,at='2026-12-01T10:00:00Z',checked=2,failed=['WSD'])
   b=dict(a,at='2026-12-01T10:30:00Z',checked=1)
   self.assertTrue(effective(a))
   for bad in (b,dict(b,checked=0,failed=[]),dict(b,successful=0,failed=[]),dict(b,successful=2)):
    self.assertFalse(effective(bad))
    self.assertEqual(last_effective(dict(history=[a,bad],last_schedule=b['at'],last_backup=b['at']),event),a['at'])
   self.assertTrue(effective(dict(b,successful=1)))
 def test_exclude_bad_deployment(self):
  from verify_window import check
  import datetime as dt
  now=dt.datetime.now(dt.timezone.utc)
  rows=[dict(event='watchdog',at=(now-dt.timedelta(minutes=m)).isoformat(),checked=1) for m in range(0,1441,30)]
  proof={r['at']:dict(deployed=True,event='watchdog',ok=1) for r in rows}
  args=(dict(history=rows,sources={}),now,now-dt.timedelta(hours=24),proof)
  check(*args)
  proof[rows[2]['at']]['deployed']=False
  with self.assertRaises(ValueError):check(*args)
 def test_gate11(self):
  import datetime as dt
  from verify_window import check
  now=dt.datetime.now(dt.timezone.utc)
  start=now-dt.timedelta(days=1)
  history=[dict(at=(now-dt.timedelta(minutes=i*30)).isoformat(),event='schedule' if i%2 else 'watchdog',checked=1) for i in range(49)]
  d=dict(history=history,sources={})
  check(d,now,start)
  with self.assertRaises(ValueError):check(d,now,start+dt.timedelta(seconds=1))
  for kind in ('workflow_dispatch','push'):
   history[1]['event']=kind
   with self.assertRaises(ValueError):check(d,now,start)
  history[1].update(event='schedule',checked=0)
  with self.assertRaises(ValueError):check(d,now,start)
  history[1]['checked']=1
  d['sources']['WSD']={'error':'503'}
  with self.assertRaises(ValueError):check(d,now,start)
if __name__=='__main__':unittest.main()

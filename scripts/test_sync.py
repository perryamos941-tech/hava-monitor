import unittest
from sync import category,coord,record,geomdistance,CENTER,rows,permit_period,Blocks,compact_date,district_directory,enrich_xp,district_csv_notices
class Test(unittest.TestCase):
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
if __name__=='__main__':unittest.main()

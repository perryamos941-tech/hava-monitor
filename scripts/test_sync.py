import unittest
from sync import category,coord,record,geomdistance,CENTER,rows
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
if __name__=='__main__':unittest.main()

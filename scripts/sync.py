"""Hourly public-data ingestion; fail closed on unknown schemas."""
import csv, datetime as dt, hashlib, io, json, math, pathlib, re, urllib.request, urllib.parse
from html.parser import HTMLParser
FILE=pathlib.Path(__file__).resolve().parents[1]/'data/current.json'
CENTER=(22.43761,114.0303)
NOW=dt.datetime.now(dt.timezone.utc).isoformat()
LOCAL=re.compile(r'yuen long|shap pat heung|tai kei leng|tai tong|lung tin|hung shui kiu|ha tsuen|lau fau shan|tin shui wai|元朗|十八鄉|大旗嶺|大棠|洪水橋|厦村|廈村|流浮山|天水圍|朗天峰',re.I)
CNP='https://portal.csdi.gov.hk/server/rest/services/common/epd_rcd_1664940858993_72368/FeatureServer/0/query'
XP='https://xpms.hyd.gov.hk/psi/datasets/'
ROAD='https://resource.data.one.gov.hk/td/roadworks-location/get_all_the_roadworks.geojson'
WSD='https://www.esd.wsd.gov.hk/wsms_open_data/WSMS_OPEN_DATA(all).csv'
EIA='https://www.epd.gov.hk/eia/en/'
def fetch(url):
    req=urllib.request.Request(url,headers={'User-Agent':'HAVA-Monitor/0.1 (public data reader)','Accept':'*/*'})
    with urllib.request.urlopen(req,timeout=30) as r:
        b=r.read(40_000_001)
        if len(b)>40_000_000:raise ValueError('response exceeds limit')
        return b
def js(url):return json.loads(fetch(url))
def key(k):return re.sub(r'[^a-z0-9]','',str(k).lower())
def get(d,*names):
    x={key(k):v for k,v in d.items()}
    for n in names:
        v=x.get(key(n))
        if v is not None and v!='':return str(v)
    return ''
def flatten(d):return ' '.join(str(v) for v in d.values() if not isinstance(v,(list,dict)))
def hashid(x):return hashlib.sha256(str(x).encode()).hexdigest()[:20]
def dist(lat,lon):
    p,q=map(math.radians,[lat,CENTER[0]]);dl=math.radians(lon-CENTER[1]);a=math.sin((p-q)/2)**2+math.cos(p)*math.cos(q)*math.sin(dl/2)**2
    return 6371008.8*2*math.asin(min(1,math.sqrt(a)))
def coord(d):
    try:
        lat=float(get(d,'LAT','latitude','lat_wgs84','wgs84_lat'));lon=float(get(d,'LONG','LON','longitude','long_wgs84','wgs84_lon'))
        if 22<=lat<=23 and 113<=lon<=115:return lat,lon
    except (ValueError,TypeError):pass
    return None
def xy(p):return ((p[0]-CENTER[1])*111195*math.cos(math.radians(CENTER[0])),(p[1]-CENTER[0])*111195)
def segment(a,b):
    x,y=xy(a);u,v=xy(b);dx=u-x;dy=v-y;t=max(0,min(1,-(x*dx+y*dy)/(dx*dx+dy*dy))) if dx or dy else 0
    return math.hypot(x+t*dx,y+t*dy)
def geomdistance(g):
    typ=g['type'];c=g['coordinates']
    def line(p):return min([dist(x[1],x[0]) for x in p]+[segment(a,b) for a,b in zip(p,p[1:])])
    def inside(r):
        hit=False;x,y=CENTER[1],CENTER[0]
        for a,b in zip(r,r[1:]+r[:1]):
            if (a[1]>y)!=(b[1]>y) and x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]:hit=not hit
        return hit
    if typ=='Point':return dist(c[1],c[0])
    if typ=='MultiPoint':return min(dist(p[1],p[0]) for p in c)
    if typ=='LineString':return line(c)
    if typ=='MultiLineString':return min(map(line,c))
    if typ=='Polygon':return 0 if inside(c[0]) and not any(inside(r) for r in c[1:]) else min(map(line,c))
    if typ=='MultiPolygon':return min(geomdistance({'type':'Polygon','coordinates':p}) for p in c)
    raise ValueError('unsupported geometry')
def record(source,cat,id,title,details,url,point=None,geometry=None,status='',regional=False):
    distance=None
    if geometry is not None:
        def points(c):
            if isinstance(c,list) and len(c)>=2 and all(isinstance(x,(int,float)) for x in c[:2]):yield c
            elif isinstance(c,list):
                for p in c:yield from points(p)
        pp=list(points(geometry.get('coordinates')))
        if not pp or not all(113<=p[0]<=115 and 22<=p[1]<=23 for p in pp):geometry=None
        else:distance=geomdistance(geometry)
    if distance is None and point:distance=dist(*point)
    if distance is None and not regional:return None
    if distance is not None and distance>5000:return None
    r={'source':source,'category':cat,'id':source+':'+str(id),'title':title,'distance_m':round(distance,1) if distance is not None else None,'status':status,'details':details,'url':url}
    if point:r.update(lat=point[0],lon=point[1])
    if geometry:r['geometry']=geometry
    return r
def cnp():
    out=[];offset=0;seen=set()
    for _ in range(100):
        q=urllib.parse.urlencode({'f':'json','where':'1=1','outFields':'*','returnGeometry':'true','outSR':'4326','resultOffset':offset,'resultRecordCount':500,'orderByFields':'OBJECTID ASC'})
        d=js(CNP+'?'+q)
        if 'features' not in d:raise ValueError('CNP response schema changed')
        fs=d['features']
        for f in fs:
            a=f['attributes'];oid=get(a,'OBJECTID')
            if not oid or oid in seen:raise ValueError('CNP pagination/ID error')
            seen.add(oid);pid=get(a,'PERMIT_NO');title=get(a,'SITE_ADDRESS_CHIN','SITE_ADDRESS_ENG') or pid
            if not pid:raise ValueError('CNP permit number missing')
            p=coord(a);g=f.get('geometry') or {}
            if not p and isinstance(g.get('x'),(float,int)) and isinstance(g.get('y'),(float,int)) and 113<=g['x']<=115 and 22<=g['y']<=23:p=(g['y'],g['x'])
            out.append(record('EPD CNP','cnp',pid+'-'+oid,title,{'許可證':pid,'類型':get(a,'PERMIT_TYPE_CHIN','PERMIT_TYPE_ENG'),'簽發日':get(a,'ISSUE_ON'),'有效期':get(a,'VALIDITY'),'持證人':get(a,'PERMITTEE_NAME_CHIN','PERMITTEE_NAME_ENG')},'https://data.gov.hk/en-data/dataset/hk-epd-rngteam-issued-construction-noise-permit',p,status='已簽發紀錄；須核對有效期及施工條件',regional=bool(LOCAL.search(flatten(a)))))
        offset+=len(fs)
        if not fs or not d.get('exceededTransferLimit',False) and len(fs)<500:return [x for x in out if x]
    raise ValueError('CNP pagination limit reached')
def category(s):
    if re.search(r'water\s*(main|pipe|supply)|水管|供水|水務署|water supplies',s,re.I):return 'water'
    if re.search(r'telecom|fibre|fiber|光纖|電訊|電話',s,re.I):return 'telecom'
    if re.search(r'power|electric|clp|電纜|電力|中電|電欖',s,re.I):return 'power'
    if re.search(r'sewer|drain|渠務|污水|雨水渠',s,re.I):return 'drain'
    return 'xp'
def rows(d):
    if isinstance(d,list) and all(isinstance(x,dict) for x in d):return d
    if isinstance(d,dict):
        for k in ['features','records','data','result','results','items','permits','XP_DATA']:
            if k in d:
                try:return rows(d[k])
                except ValueError:pass
        arrays=[v for v in d.values() if isinstance(v,list) and all(isinstance(x,dict) for x in v)]
        if len(arrays)==1:return arrays[0]
    raise ValueError('unrecognised JSON record structure')
def xp(suffix,source):
    raw=rows(js(XP+'XP_DATA'+suffix+'.json'));out=[];recognised=0
    for f in raw:
        a=f.get('properties',f.get('attributes',f));text=flatten(a)
        pid=get(a,'XP_NO','PERMIT_NO','PERMIT_NUMBER','XPNumber','PermitNo','ExcavationPermitNo','XP_ID','XPNo','Permit Number','XP Number','Plan ID','PlanID')
        addr=get(a,'LOCATION','SITE_ADDRESS','WORK_LOCATION','STREET_NAME','ROAD_NAME','ADDRESS','LocationEnglish','LocationChinese','StreetName','Location_EN','Location_TC')
        purpose=get(a,'PURPOSE','WORKS_TYPE','WORK_TYPE','EXCAVATION_PURPOSE','PurposeOfExcavation','Description','WorksDescription','WORKS_PURPOSE')
        p=coord(a);g=f.get('geometry') if isinstance(f.get('geometry'),dict) and 'type' in f['geometry'] else None
        if pid or addr or p or g:recognised+=1
        if not (p or g or LOCAL.search(text)):continue
        details={str(k):str(v) for k,v in a.items() if isinstance(v,(str,int,float)) and v!=''}
        title=' · '.join(x for x in [addr,purpose] if x) or pid or '掘路紀錄（詳見原始欄位）'
        out.append(record(source,category(purpose or text),pid or hashid(text),title,details,XP+'XP_DATA'+suffix+'.json',p,g,status='掘路許可紀錄；不等於實際施工',regional=bool(LOCAL.search(text))))
    if raw and not recognised:raise ValueError('XP field mapping not confirmed; source requires schema review')
    return [x for x in out if x]
def road():
    d=js(ROAD)
    if d.get('type')!='FeatureCollection':raise ValueError('roadworks schema changed')
    out=[]
    for f in d['features']:
        a=f.get('properties',{});title=get(a,'ROAD_NAME_CHI','ROAD_NAME','ROAD_NAME_EN','RoadName','LOCATION','WORKS_TYPE','description') or '道路工程（詳見官方欄位）'
        out.append(record('TD Roadworks','road',get(a,'ID','OBJECTID','WORKS_ID') or hashid(f),title,a,ROAD,coord(a),f.get('geometry'),status='官方道路工程紀錄',regional=bool(LOCAL.search(flatten(a)))))
    return [x for x in out if x]
def water():
    raw=fetch(WSD).decode('utf-8-sig');reader=csv.DictReader(io.StringIO(raw));out=[]
    if not reader.fieldnames or len(reader.fieldnames)<2:raise ValueError('WSD CSV schema not recognised')
    for a in reader:
        text=flatten(a)
        if not LOCAL.search(text):continue
        title=get(a,'Address','Affected Address','District','District Affected','Location') or '元朗區暫停供水通告（須核實受影響地址）'
        out.append(record('WSD Suspension','wsd',hashid(text),title,a,WSD,coord(a),status='供水通告；核對受影響地址',regional=True))
    return [x for x in out if x]
class TableParser(HTMLParser):
    def __init__(self,url):super().__init__(convert_charrefs=True);self.url=url;self.rows=[];self.row=None;self.cell=None;self.links=[]
    def handle_starttag(self,t,attrs):
        if t=='tr':self.row=[];self.links=[]
        if t in ('td','th') and self.row is not None:self.cell=[]
        if t=='a' and self.row is not None:
            h=dict(attrs).get('href','');u=urllib.parse.urljoin(self.url,h)
            if h and u.startswith('https://www.epd.gov.hk/'):self.links.append(u)
    def handle_data(self,s):
        if self.cell is not None:self.cell.append(s)
    def handle_endtag(self,t):
        if t in ('td','th') and self.cell is not None and self.row is not None:self.row.append(' '.join(' '.join(self.cell).split()));self.cell=None
        if t=='tr' and self.row is not None:self.rows.append((self.row,self.links));self.row=None;self.cell=None
def eia(source,cat,url):
    p=TableParser(url);p.feed(fetch(url).decode('utf-8',errors='replace'));out=[]
    if not p.rows:raise ValueError('EIA page structure not recognised')
    for cells,links in p.rows:
        text=' | '.join(cells)
        if not LOCAL.search(text) or not links:continue
        name=next((c for c in cells if LOCAL.search(c)),text);rid=re.search(r'\b(?:EIA|AEIAR|VEP|AEP|EP|ESB)-[\w/-]+',text)
        out.append(record(source,cat,rid.group() if rid else hashid(text),name[:300],{'官方公告欄位':text,'定位':'區域名稱配對，未確認地盤邊界'},links[0],status='以官方公告及日期為準',regional=True))
    return [x for x in out if x]
def main():
    old=json.loads(FILE.read_text());prev={r['id']:r for r in old['records']};sources=old['sources'];result=[];changes=list(old.get('changes',[]))
    jobs=[('EPD CNP',cnp),('TD Roadworks',road),('WSD Suspension',water)]+[(name,lambda s=s,n=name:xp(s,n)) for s,name in [('', 'HyD XP'),('_EO','HyD XP Emergency'),('_SSW','HyD XP Small works'),('_CW','HyD XP Capital works'),('_EXTN','HyD XP Extension')]]+[(name,lambda n=name,c=c,u=u:eia(n,c,u)) for name,c,u in [('EPD EIA','eia',EIA+'register/index.php?search_type=EIA'),('EPD EP','ep',EIA+'register/index.php?search_type=AEP'),('EPD Public inspection','notice',EIA+'adver/index.php')]]
    for name,job in jobs:
        status=sources.setdefault(name,{});status['checked_at']=NOW;prior=[r for r in prev.values() if r['source']==name]
        try:
            unique={r['id']:r for r in job()};rr=list(unique.values());result.extend(rr);status.update(state='已同步（來源格式仍須驗收）',success_at=NOW,count=len(rr));status.pop('error',None)
            for r in rr:
                if r['id'] not in prev or r!=prev[r['id']]:changes.insert(0,{'at':NOW,'action':'新增' if r['id'] not in prev else '資料變更','title':r['title']})
            for r in prior:
                if r['id'] not in unique:changes.insert(0,{'at':NOW,'action':'來源不再列出（非完工證明）','title':r['title']})
        except Exception as exc:
            result.extend(prior);status.update(state='同步失敗；保留上次成功資料',error=str(exc)[:250]);print(name,repr(exc))
    handled={n for n,_ in jobs};result.extend(r for r in prev.values() if r['source'] not in handled)
    payload={'generated_at':NOW,'records':result,'sources':sources,'changes':changes[:2000]};tmp=FILE.with_suffix('.tmp');tmp.write_text(json.dumps(payload,ensure_ascii=False,indent=2));tmp.replace(FILE)
if __name__=='__main__':main()

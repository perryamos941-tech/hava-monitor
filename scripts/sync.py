"""Hourly public-data ingestion; fail closed on unknown schemas."""
import csv, datetime as dt, hashlib, io, json, math, pathlib, re, urllib.request, urllib.parse, urllib.error, time, subprocess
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
    req=urllib.request.Request(url,headers={'User-Agent':'HAVA-Monitor/1.1 (public data reader)','Accept':'*/*'})
    with urllib.request.urlopen(req,timeout=25) as r:
        b=r.read(40_000_001)
        if len(b)>40_000_000:raise ValueError('response exceeds limit')
        return b
def retry_call(fn, attempts=3, delays=(1,3)):
    for i in range(attempts):
        try:return fn()
        except (urllib.error.URLError, TimeoutError, ConnectionError) as exc:
            if isinstance(exc,urllib.error.HTTPError) and exc.code not in (408,429,500,502,503,504):raise
            if i==attempts-1:raise
            time.sleep(delays[min(i,len(delays)-1)])
def secure_curl(url):
    # Alternate TLS client, HTTPS and certificate validation remain mandatory.
    if urllib.parse.urlsplit(url).scheme!='https':raise ValueError('HTTPS required')
    p=subprocess.run(['curl','--fail','--silent','--show-error','--location','--max-redirs','3','--proto','=https','--proto-redir','=https','--tlsv1.2','--retry','2','--retry-delay','2','--connect-timeout','10','--max-time','20','--max-filesize','40000000','--user-agent','HAVA-Monitor/0.6','--url',url],capture_output=True,timeout=68)
    if p.returncode:raise ValueError('curl: '+p.stderr.decode(errors='replace')[:160])
    if len(p.stdout)>40000000:raise ValueError('response exceeds limit')
    return p.stdout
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
def local_xy(lat,lon):
    # WGS84 ECEF projected to the east/north tangent plane at HAVA.
    phi,lam=map(math.radians,(lat,lon-CENTER[1]))
    origin=math.radians(CENTER[0]); e2=6.6943799901413165e-3
    def n(p):return 6378137/math.sqrt(1-e2*math.sin(p)**2)
    x=n(phi)*math.cos(phi)
    return (x*math.sin(lam),n(phi)*(1-e2)*math.sin(phi)*math.cos(origin)-x*math.cos(lam)*math.sin(origin)+n(origin)*e2*math.sin(origin)*math.cos(origin))
def dist(lat,lon):
    return math.hypot(*local_xy(lat,lon))
def coord(d):
    try:
        lat=float(get(d,'LAT','latitude','lat_wgs84','wgs84_lat'));lon=float(get(d,'LONG','LON','longitude','long_wgs84','wgs84_lon'))
        if 22<=lat<=23 and 113<=lon<=115:return lat,lon
    except (ValueError,TypeError):pass
    return None
def xy(p):return local_xy(p[1],p[0])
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
    # Generic cable ducts cannot establish whether they carry power or telecom.
    if re.search(r'water\s*(main|pipe|supply|works)|\b(?:FW|SW)\s+PIPE\b|水管|供水|水務署|water supplies',s,re.I):return 'water'
    if re.search(r'telecom|fibre|fiber|光纖|電訊|電話',s,re.I):return 'telecom'
    if re.search(r'power|electric|clp|\b(?:HV|LV)\s+CABLE\b|電纜|電力|中電|電欖',s,re.I):return 'power'
    if re.search(r'sewer|drain|渠務|污水|雨水渠',s,re.I):return 'drain'
    if re.search(r'road\s*(works|construction|improvement|re-alignment|repair|resurfacing)|cold milling|resurfacing|\bRN DEFECTS\b|road collapse|road subsidence|道路維修|道路改善',s,re.I):return 'road'
    if re.search(r'\bgas\b|煤氣',s,re.I):return 'gas'
    if re.search(r'\bcable\b|\bducts?\b|jointing chamber|lead-in ducts',s,re.I):return 'cable'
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
        a=f.get('properties',{});title=get(a,'locdesc_tc','roadname_tc','ROAD_NAME_CHI','ROAD_NAME','ROAD_NAME_EN','RoadName','LOCATION','WORKS_TYPE','description') or '道路工程（詳見官方欄位）'
        out.append(record('TD Roadworks','road',get(a,'roadworks_id','ID','OBJECTID','WORKS_ID') or hashid(f),title,a,ROAD,coord(a),f.get('geometry'),status='官方道路工程紀錄',regional=bool(LOCAL.search(flatten(a)))))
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

# V0.2: alternate official spatial services; no TLS verification bypass.
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo
CSDI='https://portal.csdi.gov.hk/server/rest/services/common/'
XP_ID='hyd_rcd_1629267205230_65124'
WSD_ID='wsd_rcd_1696485865245_52313'
HK_DAY=dt.datetime.now(ZoneInfo('Asia/Hong_Kong')).date()
def permit_period(value, today=HK_DAY):
    m=re.fullmatch(r'\s*(\d{4}-\d{2}-\d{2})\s*(?:-|–|to|至)\s*(\d{4}-\d{2}-\d{2})\s*',value or '',re.I)
    if not m:return 'unknown',None,None
    try:a,b=map(dt.date.fromisoformat,m.groups())
    except ValueError:return 'unknown',None,None
    if b<a:return 'unknown',None,None
    return ('future' if today<a else 'expired' if today>b else 'valid'),a.isoformat(),b.isoformat()
def enrich_cnp(r):
    status,a,b=permit_period(r.get('details',{}).get('有效期',''))
    r.update(permit_status=status,valid_from=a,valid_to=b)
    r['status']='許可日期：'+{'valid':'有效期內','future':'尚未生效','expired':'已過期','unknown':'日期未能辨識'}[status]+'；不代表實際施工'
    return r
def spatial_layers(dataset):
    errors=[]
    for kind in ('FeatureServer','MapServer'):
        base=CSDI+dataset+'/'+kind
        try:
            meta=js(base+'?f=json')
            layers=[x for x in meta.get('layers',[]) if x.get('subLayerIds') in (None,[]) and 'id' in x]
            if layers:return base,layers
            raise ValueError('no published query layers')
        except Exception as e:errors.append(str(e))
    raise ValueError('CSDI service discovery failed: '+' | '.join(errors)[:180])
def spatial_features(dataset):
    base,layers=spatial_layers(dataset);out=[]
    # Slightly larger envelope, then exact minimum distance filter.
    bbox=f'{CENTER[1]-.055},{CENTER[0]-.05},{CENTER[1]+.055},{CENTER[0]+.05}'
    for layer in layers:
        url=base+'/'+str(layer['id']);meta=js(url+'?f=json')
        if not meta.get('geometryType'):continue
        query={'where':'1=1','geometry':bbox,'geometryType':'esriGeometryEnvelope','inSR':'4326','spatialRel':'esriSpatialRelIntersects','f':'json','returnIdsOnly':'true'}
        ids=js(url+'/query?'+urllib.parse.urlencode(query))
        if not isinstance(ids.get('objectIds'),list):
            if ids.get('objectIds') is None and 'objectIdFieldName' in ids:continue
            raise ValueError('CSDI object ID query failed')
        oid=ids.get('objectIdFieldName') or meta.get('objectIdField') or 'OBJECTID'
        step=min(200,int(meta.get('maxRecordCount') or 200))
        for i in range(0,len(ids['objectIds']),step):
            chunk=ids['objectIds'][i:i+step]
            args={'objectIds':','.join(map(str,chunk)),'outFields':'*','returnGeometry':'true','outSR':'4326','f':'geojson'}
            d=js(url+'/query?'+urllib.parse.urlencode(args))
            if d.get('type')!='FeatureCollection' or len(d.get('features',[]))!=len(chunk):raise ValueError('CSDI incomplete feature batch')
            for f in d['features']:out.append((layer['id'],oid,f,url))
    return out
def csdi_records(dataset,source,cat):
    out=[]
    for lid,oid,f,url in spatial_features(dataset):
        a=f.get('properties') or {};g=f.get('geometry')
        if not g:continue
        rid=get(a,oid,'OBJECTID','FID') or f.get('id') or hashid(f)
        if cat=='xp':
            permit=get(a,'XP_NO','PERMIT_NO','PERMIT_NUMBER','XPNumber','PermitNo','ExcavationPermitNo','PLAN_ID','PLAN_NO','XP_ID','PLANID')
            purpose=get(a,'PURPOSE','WORKS_TYPE','WORK_TYPE','EXCAVATION_PURPOSE','PurposeOfExcavation','Description','WorksDescription','WORKS_PURPOSE','PURPOSE_EN','PURPOSE_TC')
            address=get(a,'LOCATION','SITE_ADDRESS','WORK_LOCATION','STREET_NAME','ROAD_NAME','ADDRESS','LocationEnglish','LocationChinese','StreetName','Location_EN','Location_TC','STREET_NAME_EN','STREET_NAME_TC')
            title=' · '.join(x for x in (address,purpose,permit) if x) or '挖掘准許證地理紀錄'
            category_name=category(purpose or flatten(a))
        else:
            title=get(a,'Affected Address','Address','District Affected','District','Location','DISTRICT_AFFECTED','AFFECTED_ADDRESS') or '暫停供水通告'
            category_name=cat
        details={str(k):str(v) for k,v in a.items() if isinstance(v,(str,int,float)) and v!=''}
        if cat=='xp':details['分類提示']='按官方欄位文字分類，須核對原始紀錄'
        rec=record(source,category_name,str(lid)+'-'+str(rid),title,details,'https://portal.csdi.gov.hk/geoportal/?datasetId='+dataset+'&lang=en',coord(a),g,status='官方空間資料；須核對有效日期及範圍')
        if rec:out.append(rec)
    return out
def xp_primary():
    try:return csdi_records(XP_ID,'HyD XP','xp')
    except Exception as primary:
        out=[]
        try:
            for suffix in ('','_EO','_SSW','_CW','_EXTN'):
                out.extend(xp(suffix,'HyD XP'))
            return out
        except Exception as backup:raise ValueError('CSDI: '+str(primary)[:100]+'; JSON: '+str(backup)[:100])
def compact_date(value):
    s=str(value or '').strip()
    try:
        if re.fullmatch(r'\d{8}',s):return dt.datetime.strptime(s,'%Y%m%d').date().isoformat()
        if re.fullmatch(r'\d{4}-\d{2}-\d{2}',s):return dt.date.fromisoformat(s).isoformat()
    except ValueError:pass
    return None
def district_directory(r):
    d=r.get('details',{})
    return r.get('category')=='wsd' and bool(get(d,'DISTRICT','DISTRICT_CHINESE')) and bool(re.search(r'WSMS_OPEN_DATA\([A-Z]+\)\.csv',get(d,'URL'),re.I))
def enrich_xp(r):
    if not r.get('source','').startswith('HyD XP'):return r
    d=r.get('details',{});a=compact_date(get(d,'Start_Date','StartDate','PermitStartDate'));b=compact_date(get(d,'End_Date','EndDate','PermitEndDate'))
    if a and b and b<a:a=b=None
    purpose=get(d,'XP_Purpose','PURPOSE','WORKS_TYPE','WORK_TYPE','EXCAVATION_PURPOSE','PurposeOfExcavation','Description','WorksDescription','WORKS_PURPOSE','PURPOSE_EN','PURPOSE_TC')
    pid=get(d,'PLAN_ID','XP_NO','PERMIT_NO','PERMIT_NUMBER')
    if purpose:
        r['category']=category(purpose)
        r['title']=purpose.strip()+(' · '+pid if pid else '')
    r.update(valid_from=a,valid_to=b)
    status='unknown' if not a or not b else 'future' if HK_DAY.isoformat()<a else 'expired' if HK_DAY.isoformat()>b else 'valid'
    r['permit_status']=status
    r['status']='准許日期：'+{'valid':'有效期內','future':'尚未生效','expired':'已過期','unknown':'日期未確認'}[status]+'；不代表實際施工'
    return r
def parse_water_csv(raw,url,district=None):
    try:decoded=raw.decode('utf-8-sig')
    except UnicodeDecodeError:decoded=raw.decode('big5hkscs')
    delimiter='|' if decoded.partition('\n')[0].count('|')>=2 else ','
    reader=csv.DictReader(io.StringIO(decoded),delimiter=delimiter);fields=reader.fieldnames or []
    address_fields=[f for f in fields if re.search(r'address|location|premises|street|building|affected|地址|地點|樓宇|街道|受影響',f,re.I)]
    date_fields=[f for f in fields if re.search(r'date|time|start|end|from|until|日期|時間|開始|完結',f,re.I)]
    if not address_fields or not date_fields:raise ValueError('water suspension CSV address/date fields not verified')
    out=[]
    for row in reader:
        if not any(str(v or '').strip() for v in row.values()):continue
        if None in row or None in row.values():raise ValueError('malformed water suspension CSV row')
        d={str(k):str(v) for k,v in row.items() if v is not None and str(v).strip()}
        if not district and not (LOCAL.search(flatten(d)) or re.search(r'tuen mun|屯門',flatten(d),re.I)):continue
        title=get(d,'LONG_ADDRESS_ZHT','LONG_ADDRESS') or next((d[f] for f in address_fields if d.get(f)),None)
        if not title:raise ValueError('water suspension notice missing affected address')
        if not any(d.get(f) for f in date_fields):raise ValueError('water suspension notice missing dates')
        rec=record('WSD Suspension','wsd',get(d,'SUSPENSION_ID') or hashid(title+'|'+flatten(d)),title,d,url,coord(d),status='官方暫停供水通告；須核對受影響地址及日期',regional=True)
        if rec:out.append(rec)
    return out
def district_csv_notices(url,district):
    u=urllib.parse.urlsplit(url)
    if u.scheme!='https' or u.hostname!='www.esd.wsd.gov.hk' or not re.fullmatch(r'/wsms_open_data/WSMS_OPEN_DATA\((?:YL|TM)\)\.csv',u.path):
        raise ValueError('unrecognised district CSV URL')
    try:raw=fetch(url)
    except (OSError,TimeoutError):raw=secure_curl(url)
    return parse_water_csv(raw,url,district)
def water_backup():
    file=os.getenv('HAVA_WATER_FILE')
    if not file or not pathlib.Path(file).is_file():raise ValueError('未取得第二下載點資料')
    return pathlib.Path(file).read_bytes()
def wsd_primary():
    errors=[]
    for label,fn in [('WSD curl',lambda:secure_curl(WSD)),('WSD 備援',water_backup),('WSD',lambda:fetch(WSD))]:
        try:
            raw=fn()
            records=parse_water_csv(raw,WSD)
            print(label,len(raw),'bytes',raw.splitlines()[0][:250])
            return records,label
        except Exception as e:errors.append(label+': '+str(e)[:160])
    try:
        records=[r for code,district in [('YL','元朗區'),('TM','屯門區')] for r in district_csv_notices('https://www.esd.wsd.gov.hk/wsms_open_data/WSMS_OPEN_DATA('+code+').csv',district)]
        return records,'WSD 元朗及屯門'
    except Exception as e:errors.append('district: '+str(e)[:160])
    raise ValueError(' | '.join(errors))
class Blocks(HTMLParser):
    """Collect bounded document blocks and their original links; never invent locations."""
    tags={'tr','li','article','section','div','p'}
    def __init__(self,url):
        super().__init__(convert_charrefs=True);self.url=url;self.stack=[];self.blocks=[];self.ignore=0;self.link=None;self.links=[]
    def handle_starttag(self,tag,attrs):
        if tag in ('script','style'):self.ignore+=1
        if self.ignore:return
        if tag in self.tags:self.stack.append([tag,[],[]])
        if tag=='a':
            href=dict(attrs).get('href','');u=urllib.parse.urljoin(self.url,href)
            self.link=[u,[]] if href and urllib.parse.urlsplit(u).hostname=='www.epd.gov.hk' and u.startswith('https:') else None
            if self.link:
                for b in self.stack:b[2].append(u)
    def handle_data(self,s):
        if self.ignore:return
        for b in self.stack:b[1].append(s)
        if self.link:self.link[1].append(s)
    def handle_endtag(self,tag):
        if tag in ('script','style') and self.ignore:self.ignore-=1;return
        if self.ignore:return
        if tag=='a' and self.link:
            self.links.append((self.link[0],' '.join(' '.join(self.link[1]).split())));self.link=None
        if tag in self.tags:
            for i in range(len(self.stack)-1,-1,-1):
                if self.stack[i][0]==tag:
                    for b in self.stack[i:]:
                        s=' '.join(' '.join(b[1]).split())
                        if 8<len(s)<3500:self.blocks.append((s,list(dict.fromkeys(b[2]))))
                    del self.stack[i:];break
def eia_v2(source,cat,url):
    out={};recognized=False
    pages=1 if cat=='notice' else 3
    for page in range(1,pages+1):
        u=url if page==1 else url+'&page='+str(page)
        p=Blocks(u);p.feed(fetch(u).decode('utf-8',errors='replace'))
        text=' '.join(s for s,_ in p.blocks)
        if cat=='ep':
            if re.search(r'\bAEP-\d+/\d{4}\b',text,re.I) and re.search(r'Environmental Permits|Application No\.|Project Title',text,re.I):recognized=True
        elif re.search(r'EIAO Application Documents|Public Inspection|Environmental Impact Assessment',text,re.I):recognized=True
        if not p.blocks:raise ValueError('EIA content unavailable')
        for s,links in sorted(p.blocks,key=lambda x:len(x[0])):
            if not LOCAL.search(s):continue
            links=[l for l in links if re.search(r'/eia/(?:files/|en/(?:alpha/aspd|adver/adv|register/))',l,re.I) and l!=u and not re.search(r'page=|search_type=',l)]
            if not links:continue
            ids=re.findall(r'\b(?:AEIAR|EIA|VEP|AEP|EP|ESB)-\d[\w/-]*',s,re.I)
            if len(set(ids))>4:continue
            if cat=='ep' and not re.search(r'\bAEP-\d+/\d{4}\b',s,re.I):continue
            if cat!='notice' and not ids:continue
            if cat=='notice' and not any('/adver/adv' in l for l in links):continue
            link=next((l for l in links if '/adver/adv' in l),links[0])
            rid=next((x for x in ids if x.upper().startswith('AEP-')),ids[0] if ids else hashid(link)) if cat=='ep' else ids[0] if ids else hashid(link)
            if rid in out:continue
            title=s[:240]
            out[rid]=record(source,cat,rid,title,{'官方內容摘要':s[:1800],'覆蓋':'最新最多三頁；區域關鍵字配對，非完整登記冊'},link,status='須核對官方文件及公告期限',regional=True)
    if not recognized:raise ValueError('EIA page structure not verified')
    # No matching result may be legitimate, but do not report a fully validated register.
    return list(out.values())
WATCH=[
 ('CEDD CV/2026/01','plan','大旗嶺及十八鄉平整工程 · 十八鄉交匯處、朗河路擴闊 CV/2026/01','https://www.info.gov.hk/gia/general/202605/22/P2026052200374.htm','招標公告預計 2026 年 12 月展開，約 48 個月 · 未核實開工'),
 ('CEDD YL/2024/04','plan','元朗南第二期合約六 · 工地平整及基建框架 YL/2024/04/F1–F4','https://www.info.gov.hk/gia/general/202609/25/P2026092500218.htm','2026-09-25 招標 · 按施工要求委派，未核實開工'),
 ('HyD Long Ping','plan','朗屏站至教育路以南 · 元朗市高架行人通道','https://www.hyd.gov.hk/tc/our_projects/walkability_projects/district_facilities/long_ping/index.html','約 540 米 · 動工及啟用時間檢討中'),
 ('CEDD YL/2024/03','road','大旗嶺路及元政路道路改善工程','https://www.cedd.gov.hk/eng/our-projects/major-projects/index-id-151.html','2026-06-18 已展開 · 預計 2029 年完成，實際進度待核實'),
 ('CEDD YLS Phase 2','plan','元朗南新發展區第二期','https://www.cedd.gov.hk/eng/our-projects/major-projects/index-id-151.html','發展工程資料'),
 ('TPB S/YL/29','plan','元朗分區計劃大綱核准圖公告（2026-04-10）','https://www.info.gov.hk/gia/general/202604/10/P2026041000194p.htm','已公布核准圖；個別地盤須查閱法定圖則'),
 ('TPB 2026-12-11','plan','流浮山新圖則及四份圖則修訂公告','https://www.info.gov.hk/gia/general/202612/11/P2026121100303.htm','區域規劃公告'),
 ('EPD AEIAR-215/2017','eia','元朗南房屋用地環評及相關環境許可證','https://www.epd.gov.hk/eia/en/alpha/aspd.php?id=246','環評登記冊項目；不代表最新許可證狀態'),
 ('EPD YLS EPP','ep','元朗南淨水設施環境許可證文件','https://www.epd.gov.hk/eia/files/applications/en/pp_313/vep_6510/progress/action_183570/VEP_661/VEP_661.htm','官方許可證文件；須核對其後修訂')
]
class VisibleText(HTMLParser):
    def __init__(self):super().__init__(convert_charrefs=True);self.parts=[];self.ignore=0
    def handle_starttag(self,t,a):
        if t in ('script','style'):self.ignore+=1
    def handle_endtag(self,t):
        if t in ('script','style') and self.ignore:self.ignore-=1
    def handle_data(self,s):
        if not self.ignore:self.parts.append(s)
def contract_summary(raw):
    p=VisibleText();p.feed(raw.decode('utf-8',errors='replace'));text=' '.join(' '.join(p.parts).split())
    m=re.search(r'Contract\s+No\.?\s*:?\s*YL/2024/03\b',text,re.I)
    if not m:raise ValueError('CEDD contract YL/2024/03 not found')
    excerpt=re.split(r'Other Related Information|Contract\s+No\.?\s*:?\s*YL/\d{4}/\d+',text[m.end():],maxsplit=1,flags=re.I)[0].strip()
    if not re.search(r'Tai Kei Leng Road',excerpt,re.I) or not re.search(r'Commencement Date',excerpt,re.I):raise ValueError('CEDD contract section incomplete')
    return 'YL/2024/03 '+excerpt[:4000]
def watched(item):
    rid,cat,title,url,status=item;raw=retry_call(lambda:fetch(url))
    if rid=='CEDD YL/2024/03':
        excerpt=contract_summary(raw)
        return [record('Watch '+rid,cat,rid,title,{'資料性質':'官方合約專節；未核實工程精確邊界','頁面文字指紋':hashid(excerpt)},url,status=status,regional=True)]
    p=Blocks(url);p.feed(raw.decode('utf-8',errors='replace'))
    # Use normalized visible blocks; if unsupported, retain verified reference and mark failed.
    visible=' '.join(s for s,_ in p.blocks)
    if len(visible)<80:raise ValueError('official page content not recognised')
    return [record('Watch '+rid,cat,rid,title,{'資料性質':'指定官方頁面監察；未核實工程精確邊界','頁面文字指紋':hashid(visible)},url,status=status,regional=True)]
def reference_records():
    return [record('Reference links',cat,rid,title,{'資料性質':'人工整理的官方文件入口；未核實精確位置，不屬自動同步結果'},url,status=status,regional=True) for rid,cat,title,url,status in WATCH]

def project_key(r):
    d=r.get('details',{})
    if r.get('source','').startswith('HyD XP'):
        p=get(d,'PLAN_ID','XP_NO','PERMIT_NO','PERMIT_NUMBER')
        if p:return 'HyD XP:'+p.strip()
    if r.get('category')=='cnp':
        p=d.get('許可證','')
        if p:return 'EPD CNP:'+str(p).strip()
    return r['id']
def project_signatures(records):
    groups={}
    for r in records:
        k=project_key(r);d=r.get('details',{})
        # Do not count derived status, category, formatting, or transient object IDs as real changes.
        purpose=get(d,'XP_Purpose','PURPOSE','WORKS_TYPE','WORK_TYPE','EXCAVATION_PURPOSE','Description')
        stable=get(d,'REF_ID_1','LINE_ID','POINT_ID','POLY_ID') if r.get('source','').startswith('HyD XP') else ''
        fields={'segment':stable,'purpose':' '.join(purpose.lower().split()),'from':r.get('valid_from'),'to':r.get('valid_to'),'geometry':r.get('geometry'),'lat':r.get('lat'),'lon':r.get('lon')}
        if not r.get('source','').startswith('HyD XP'):
            fields['details']=d
        sig=json.dumps(fields,sort_keys=True,ensure_ascii=False,separators=(',',':'))
        groups.setdefault(k,{'title':r['title'],'parts':set()})['parts'].add(sig)
    return groups
def project_changes(before,after,now):
    a,b=project_signatures(before),project_signatures(after);out=[]
    for k in sorted(a.keys()|b.keys()):
        if k in a and k in b and a[k]['parts']==b[k]['parts']:continue
        action='新增' if k not in a else '來源不再列出（非完工證明）' if k not in b else '資料變更'
        change={'at':now,'action':action,'title':(b.get(k) or a[k])['title'],'project_id':k}
        if k in a and k in b:
            def ends(v):return sorted({json.loads(p)['to'] for p in v['parts'] if json.loads(p)['to']})
            x,y=ends(a[k]),ends(b[k])
            if len(x)==len(y)==1 and x!=y:
                change.update(action='延期' if y>x else '期限更改',before=x[0],after=y[0])
        out.append(change)
    return out

TPB='https://www.tpb.gov.hk/tc/plan_application/application_comment.html'
TPB_NAME='城規會 · 處理中的規劃申請'
class PlanningRows(HTMLParser):
    def __init__(self):
        super().__init__();self.rows=[];self.cells=[];self.cell=None;self.links=[];self.section=''
    def handle_starttag(self,t,attrs):
        if t=='tr':self.cells=[];self.links=[]
        if t in ('td','th'):self.cell=[]
        if t=='a' and self.cell is not None:
            url=urllib.parse.urljoin(TPB,dict(attrs).get('href',''))
            if re.fullmatch(r'https://www\.tpb\.gov\.hk/tc/plan_application/[\w-]+\.html',url):self.links.append(url)
    def handle_data(self,v):
        if self.cell is not None:self.cell.append(v)
        elif re.search(r'第\s*17\s*條',v):self.section='覆核申請'
        elif re.search(r'第\s*16\s*條',v):self.section='規劃許可申請'
        elif re.search(r'第\s*12A\s*條',v):self.section='修訂圖則申請'
    def handle_endtag(self,t):
        if t in ('td','th') and self.cell is not None:
            self.cells.append(' '.join(''.join(self.cell).split()));self.cell=None
        if t=='tr' and self.cells:self.rows.append((self.cells,self.links,self.section))
def plan_use(s):
    return '、'.join(k for k,p in [('住宅','住宅|屋宇|房屋|分層樓宇'),('商業','商業|商店|食肆|寫字樓|酒店'),('社區及政府設施','政府|社會福利|安老院|護老院|學校|社區|醫院'),('鐵路','鐵路|港鐵|輕鐵'),('道路及交通','道路|停車|運輸|車路'),('工業及物流','倉庫|貯物|工場|物流|工業')] if re.search(p,s)) or '其他用途'
def planning_rows(raw):
    parser=PlanningRows();parser.feed(raw.decode('utf-8-sig'));out=[]
    for cells,links,section in parser.rows:
        m=re.search(r'[AY]/[A-Z0-9-]+/\d+',cells[0])
        if not m:continue
        no=m.group()
        if not (no.startswith(('A/YL','Y/YL','A/HSK/','Y/HSK/')) or len(cells)>1 and LOCAL.search(cells[1])):continue
        if len(cells)<4 or not cells[1] or not cells[2]:raise ValueError('城規會申請欄位不全 '+no)
        address,use=cells[1:3]
        kind='修訂圖則申請' if no.startswith('Y/') else '覆核申請' if section=='覆核申請' else '規劃許可申請'
        d={'申請編號':no,'程序':kind,'地點':address,'擬議用途':use,'用途分類':plan_use(use)}
        for label,value in zip(('暫定會議日期','意見截止日期'),cells[3:5]):
            match=re.search(r'\d{1,2}/\d{1,2}/\d{4}',value)
            if match:d[label]=dt.datetime.strptime(match.group(),'%d/%m/%Y').date().isoformat()
        url=next((u for u in links if no.replace('/','_') in u),TPB)
        out.append(record(TPB_NAME,'plan',no,no+' · '+use,d,url,status='處理中 · '+kind,regional=True))
    if not out:raise ValueError('未辨識到元朗區申請，請核對城規會清單格式')
    return out

# Case plans and cadastral references are never promoted to application geometry.
LOT_ID='landsd_rcd_1637217253134_22729'
def lot_key(address):
    s=re.sub(r'\s+','',address)
    m=re.search(r'丈量約份第(\d+)約地段第(\d+)號([A-Z]分段)?(第\d+小分段)?(餘段)?(?:[（(]部分[）)])?(?:[和及]毗連政府土地)?$',s)
    if not m or s.count('丈量約份')!=1 or s.count('地段')!=1:return None
    dd,n,a,b,r=m.groups()
    if b and not a:return None
    return 'DD'+dd+'LOT'+n+(a[:1] if a else '')+(b[1:-3] if b else '')+('RP' if r else '')

def case_plan(r):
    no=r['details']['申請編號'].replace('/','_')
    url='https://www.tpb.gov.hk/tc/plan_application/'+no+'.html'
    if url!=r['url'] or not re.fullmatch(r'[AY]_YL-[A-Z]+_\d+',no):return
    try:
        page=html.unescape(fetch(url).decode('utf-8-sig')).replace('\\/','/')
        matches=re.findall(r'Attachment/\d{8}/(?:s16|s12a|s17)_'+re.escape(no)+r'_\d+_gist\.pdf',page,re.I)
        if matches:
            r['plan_pdf']=urllib.parse.urljoin(url,sorted(matches)[-1])
        else:
            if no+'_ac.html' in page:r['plan_docs']=url[:-5]+'_ac.html'
    except Exception as exc:print('Plan unavailable',no,str(exc)[:100])

def canonical_lot(value):
    s=re.sub(r'[\s./-]+','',value.upper())
    m=re.fullmatch(r'DD(\d{3})(?:LOT)?(\d+)(?:S?([A-Z])(?:SS?(\d+))?)?(RP)?',s)
    if not m:return None
    dd,n,a,b,r=m.groups()
    return 'DD'+dd+'LOT'+n+(a or '')+(b or '')+(r or '')

def lot_json(url):
    with urllib.request.urlopen(url,timeout=10) as response:return json.loads(response.read(2000000))

def lookup_one(key,base):
    dd,n=re.match(r'DD(\d+)LOT(\d+)',key).groups()
    url='https://mapapi.hkmapservice.gov.hk/gs/api/v1.0.0/lus/lot/SearchNumber?text='
    suffix=key.split('LOT')[1][len(n):].removesuffix('RP')
    term='DD '+dd+' '+n
    if suffix:term+=' S.'+suffix[0]
    res=lot_json(url+urllib.parse.quote(term)+'&outFields=*')
    candidates=[x['attributes'] for x in res['candidates']]
    if candidates and not any(a.get('Ref_ID') and a.get('PlaceName') for a in candidates):
        raise ValueError('地段識別欄位缺失')
    hits=[a for a in candidates if canonical_lot(a.get('PlaceName',''))==key and a.get('User_fld')=='Lot']
    print('Lot search',key,len(hits))
    if len(hits)!=1:return
    hit=hits[0]
    if not str(hit.get('Ref_ID') or '').isdigit():return
    x,y=float(hit['X']),float(hit['Y'])
    if not (815900<x<826400 and 827900<y<838400):return
    args=dict(where='1=1',geometry=f'{x-3},{y-3},{x+3},{y+3}',geometryType='esriGeometryEnvelope',inSR=2326,outSR=4326,outFields='*',returnGeometry='true',f='geojson')
    fc=lot_json(base+'/query?'+urllib.parse.urlencode(args))
    shapes=[f for f in fc['features'] if str(f['properties']['LotID'])==str(hit['Ref_ID'])]
    print('Lot shapes',key,len(shapes))
    if len(shapes)!=1:return
    g=shapes[0]['geometry']
    if g.get('type') not in ('Polygon','MultiPolygon'):return
    if record('lot','plan',key,key,{},'',geometry=g):
        return {'id':hit['PlaceName'],'geometry':g,'e':round(x),'n':round(y)}

def lot_lookup(keys):
    base,layers=spatial_layers(LOT_ID)
    out={}
    ids=[a['id'] for a in layers]
    if 0 not in ids:raise ValueError('地籍圖層不符')
    def probe(key):
        try:out[key]=lookup_one(key,base+'/0')
        except Exception as exc:
            print('Lot lookup unavailable',key,str(exc)[:180])
            out[key]=False
    with ThreadPoolExecutor(max_workers=2) as pool:list(pool.map(probe,sorted(keys)))
    return out

_plan_cache={}
def inspect_plan(r):
    prev=_plan_cache.get(r['id'],{})
    if prev.get('details')==r['details'] and prev.get('pdf_checked','')[:10]==NOW[:10] and prev.get('pdf_case_match'):
        for k in ('plan_pdf','pdf_checked','plan_page','pdf_case_match'):
            if k in prev:r[k]=prev[k]
        return
    case_plan(r)
    if not r.get('plan_pdf'):return
    prior=_plan_cache.get(r['id'],{})
    if prior.get('plan_pdf')==r['plan_pdf'] and prior.get('plan_page') and prior.get('pdf_case_match') and prior.get('pdf_checked','')[:10]==NOW[:10]:
        for k in ('pdf_checked','plan_page','pdf_case_match'):r[k]=prior[k]
        return
    try:
        raw=fetch(r['plan_pdf'])
        pages=subprocess.run(['pdftotext','-layout','-f','1','-l','6','-','-'],input=raw,capture_output=True,timeout=12,check=True).stdout.decode().split('\f')
        no=r['details']['申請編號']
        normal=lambda v:re.sub(r'\s+','',v.upper())
        if not any(re.search(re.escape(normal(no))+r'(?![0-9])',normal(p)) for p in pages):
            print('No text match',no)
            return
        r['pdf_case_match']=True
        r['pdf_checked']=NOW
        for i,p in enumerate(pages):
            if '申請地點' in normal(p) and 'APPLICATIONSITE' in normal(p) and i>=2:
                r['plan_page']=i+1
                break
        print('Plan index',no,r.get('plan_page'))
    except Exception as e:print('PDF check unavailable',r['details']['申請編號'],str(e)[:80])

def plan_references(rows):
    selected=[r for r in rows if re.search('大棠|大旗嶺|屏山|木橋頭村|塘頭埔村|唐人新村|白沙村',r['details']['地點'])][:40]
    with ThreadPoolExecutor(max_workers=3) as pool:list(pool.map(inspect_plan,selected))
    print('Case plans',sum('plan_pdf' in r for r in selected),'of',len(selected))
    refresh_lots(rows)

def refresh_lots(rows):
    # Rotate bounded batches across all districts, never guess at multi-lot sites.
    pending={}
    cutoff=(dt.datetime.fromisoformat(NOW)-dt.timedelta(hours=6)).isoformat()
    for r in rows:
        address=r['details']['地點']
        key=lot_key(address)
        if not key:
            r['parcel_status']='未能唯一辨識地段'
            continue
        prev=_plan_cache.get(r['id'],{})
        if prev.get('details',{}).get('地點')!=address:prev={}
        last=prev.get('parcel_checked','')
        old=prev.get('parcel_ref')
        if old and canonical_lot(old['id'])==key:
            r['parcel_ref']=old
            if last>=cutoff and not prev.get('parcel_error'):
                r.update(parcel_checked=last,parcel_status='地段參考')
                continue
        r.update(parcel_checked=last,parcel_status='輪候核對')
        pending.setdefault(key,[]).append(r)
    batch=sorted(pending,key=lambda k:(min(r['parcel_checked'] for r in pending[k]),not k.startswith(('DD116LOT','DD117LOT','DD118LOT','DD119LOT','DD121LOT')),k))[:20]
    if not batch:return
    try:lots=lot_lookup(batch)
    except Exception as exc:
        print('Lot reference unavailable',str(exc)[:180])
        lots={}
    for k in batch:
        for r in pending[k]:
            ref=lots.get(k,False)
            r['parcel_checked']=NOW
            if ref is False:
                r.update(parcel_error=True,parcel_status='查詢失敗，待重試')
            elif ref:
                r.update(parcel_ref=ref,parcel_status='地段參考')
            else:
                r.pop('parcel_ref',None)
                r['parcel_status']='未有唯一界線，待重試'
    print('Matched lots',sum(bool(x) for x in lots.values()),'of',len(batch))

def planning():
    out=[]
    for area in ('tmylw','fsyle'):
        url=TPB.replace('comment.html','comment_'+area+'.html')
        try:raw=fetch(url)
        except OSError:raw=secure_curl(url)
        items=planning_rows(raw)
        print(area,len(items))
        out.extend(items)
    plan_references(out)
    return out


import os, html, xml.etree.ElementTree as ET
HB='房屋局 · 建屋預測'
ACQ='地政總署 · 收地公告'
SALE='地政總署 · 賣地招標'
BD='屋宇署 · 已批新建樓宇圖則'
DEC='城規會 · 季度審議結果'
LONG='發展局 · 中長期用地容量'
FEEDS={
 LONG:'https://www.devb.gov.hk/filemanager/tc/content_1322/2nd%20five%20year%20%28tc%29.pdf',
 HB:'https://www.hb.gov.hk/tc/publications/housing/public/phpf/Attachment1tc.pdf',
 ACQ:f'https://www.landsd.gov.hk/tc/resources/gov-notices/acq/acq_{HK_DAY.year}.html',
 SALE:'https://www.landsd.gov.hk/en/whats-new/on-going-tenders/land-sale-list/coming-programme.html',
 BD:'https://portal.csdi.gov.hk/server/services/common/bd_rcd_1629267205235_1286/MapServer/WFSServer?service=wfs&request=GetFeature&typename=BDMD53&outputFormat=CSV',
 DEC:'https://www.tpb.gov.hk/en/resources/open_data/statistical_reports.html',
 '十八鄉及大旗嶺 · 收地公報':'https://www.info.gov.hk/gia/general/202607/16/P2026071600267.htm',
 '私樓 · 元朗改劃公告':'https://www.info.gov.hk/gia/general/202604/10/P2026041000195.htm',
 '恆香旁 · Y/YL/19 原方案':'https://www.tpb.gov.hk/uploads/page/meetings/RNTPC/Y_YL_19/Y_YL_19_MainPaper.pdf',
 '筱廬 · A/YL/302 原方案':'https://www.tpb.gov.hk/uploads/page/meetings/RNTPC/A_YL_302/A_YL_302_MainPaper.pdf'}
def plain(s):
    return ' '.join(html.unescape(re.sub('<[^>]+>',' ',s)).split())
def forecast(text,notes=None):
    year='';rows=[];pending='';district=False
    local=r'錦上路|匯熙苑|朗風苑|十八鄉路|橫洲|元朗南|朗邊|洪水橋|元龍街|天華路|大旗嶺|天水圍|屏山|錦田|流浮山|厦村|廈村'
    # In PDF layout the phase may be below the row containing the unit count.
    text=re.sub(r'(專用安置屋邨)([^\n]*)\n[ \t]*(第[一二三四五六七八九十0-9]+期)[ \t]*(?=\n|$)', r'\1\3\2', text)
    for line in text.splitlines():
        line=line.replace('＾','^').replace('＋','+').replace('＠','@')
        s=re.sub(r'[\s^#*＊@]','',line).replace('／','/')
        if not s:continue
        m=re.search(r'(20\d\d)[-/–](?:20)?(\d{2})年度',s)
        if m:year='/'.join(m.groups());pending='';district=False
        if not year or '合共' in s or '總計' in s or '年度' in s:continue
        if re.match(r'^.{1,6}區(?!地盤)',s) and not s.startswith('洪水橋'):district=s.startswith('元朗區')
        if s.startswith('元朗區'):s=s[3:]
        if re.match(r'洪水橋.*專用安置屋邨',s) and not re.search(r'\d$',s):pending=s;continue
        if pending and re.fullmatch('第.期',s):pending+=s;continue
        m=re.fullmatch(r'(.*?)(其他資助出售房屋|資助出售房屋|公屋(?:/「?綠置居」?)?)([\d,]+)',s)
        if not m:continue
        name=pending+m[1] if pending and re.fullmatch('第.期',m[1]) else m[1] or pending;pending=''
        if not name or not (district or re.match(local,name)):continue
        units=int(m[3].replace(',',''))
        if 0<units<100000:
            row=f'{year} 年度預計建成 · {name} · {m[2]} · 約 {units} 伙'
            rows.append(row)
            flags=''.join(k for k in '^+@' if k in line)
            if flags and notes is not None:notes[row]=flags
    if not rows:raise ValueError('未辨識元朗區建屋預測')
    return sorted(set(rows),key=lambda t:(' · 十八鄉路 · ' not in t,t))
def decisions():
    q=HK_DAY.year*4+(HK_DAY.month-1)//3
    for i in range(q-1,q-4,-1):
        yr,n=divmod(i,4)
        url=f'https://www.ozp.tpb.gov.hk/api/APPStatistic?year={yr}&quarter={n+1}&type=xml'
        try:
            raw=fetch(url)
            if b'<!DOCTYPE' in raw.upper():continue
            tree=ET.fromstring(raw)
        except (OSError,ET.ParseError):continue
        rows=[]
        for node in tree.iter():
            d={x.tag.split('}')[-1]:(x.text or '').strip() for x in node if not len(x)}
            if not any(re.match(r'^[AY]/(?:YL|HSK)',x) for x in d.values()):continue
            fields=[v for k,v in d.items() if re.search('decision|result|app_?no|application_?no|date|status',k,re.I) and v]
            if len(fields)<2:fields=list(filter(None,d.values()))
            rows.append(' · '.join(dict.fromkeys(fields))[:650])
        print('TPB XML',yr,n+1,len(rows))
        if rows:return url,sorted(set(rows)),f'{yr} Q{n+1}'
    raise ValueError('近三個完整季度未能辨識元朗審議結果')
BUS='交通 · 巴士及小巴站序'
TDN='交通 · 元朗公共交通通告'
RPP='交通 · 元朗巴士路線計劃'
TTC='交通 · 元朗區議會'
PRESS='交通 · 政府基建新聞'
GTFS='https://static.data.gov.hk/td/pt-headway-tc/gtfs.zip'
TRANSIT={
 BUS:GTFS,
 '交通 · 元朗南運輸系統走線':'https://www.districtcouncils.gov.hk/yl/doc/2024_2027/tc/committee_meetings_doc/ttc/31633/TTC_2026_paper_66.pdf',
 TDN:'https://www.td.gov.hk/tc/traffic_notices/index_type_3-district_17.html',
 RPP:'https://www.td.gov.hk/tc/publications_and_press_releases/consultation_papers/brpp/index.html',
 TTC:'https://www.districtcouncils.gov.hk/yl/tc_chi/meetings/committees/committee_meetings.php',
 PRESS:'https://www.news.gov.hk/tc/categories/infrastructure/html/articlelist.rss.xml',
 '交通 · 居民巴士 NR978':'https://www.td.gov.hk/filemanager/tc/content_4796/TNYL3/NR978%20details_chi_Online.pdf',
 '交通 · 港鐵北環綫':'https://mtrnorthernlink.hk/tc/about/sxo.php',
 '交通 · 路政署北環綫刊憲圖則':'https://www.hyd.gov.hk/tc/our_projects/railway_projects/nol/gazettal/main_line/scheme/index.html',
 '交通 · 洪水橋站':'https://www.mtr.com.hk/archive/corporate/en/press_release/PR-24-061-C.pdf',
 '交通 · 智慧綠色集體運輸':'https://www.tlb.gov.hk/tc/psp/pressreleases/transport/2026/20260130b1.pdf'
}
FEEDS.update(TRANSIT)

def route_table(raw):
    import zipfile
    from collections import defaultdict
    z=zipfile.ZipFile(io.BytesIO(raw))
    def read(name):
        item=next(f for f in z.infolist() if f.filename.split('/')[-1]==name+'.txt')
        if item.file_size>350_000_000:raise ValueError('GTFS table too large')
        with z.open(item) as b:
            yield from csv.DictReader(io.TextIOWrapper(b,encoding='utf-8-sig',newline=''),skipinitialspace=True)
    stops={};near=set()
    for s in read('stops'):
        try:y,x=float(s['stop_lat']),float(s['stop_lon'])
        except (ValueError,TypeError):continue
        if not (22<y<23 and 113<x<115):continue
        key=s['stop_id'];m=round(dist(y,x),1)
        stops[key]=[s['stop_name'].strip(),y,x,m]
        if m<=3000:near.add(key)
    routes={r['route_id']:[r.get('agency_id',''),r.get('route_short_name') or r['route_id'],r.get('route_long_name','')] for r in read('routes') if r['route_type']=='3'}
    trips={t['trip_id']:t['route_id'] for t in read('trips') if t['route_id'] in routes}
    seq=defaultdict(list)
    for s in read('stop_times'):
        t=s['trip_id']
        if t in trips and s['stop_id'] in stops:seq[t].append((int(s['stop_sequence']),s['stop_id']))
    patterns={};used=set()
    for t,items in seq.items():
        ids=[k for _,k in sorted(items)]
        if len(ids)<2 or near.isdisjoint(ids):continue
        rid=trips[t];key=hashid((rid,ids));used.update(ids)
        patterns[key]=[*routes[rid],ids]
    if not patterns:raise ValueError('未能配對元朗巴士站序，請核對 GTFS')
    print('GTFS',len(patterns),len(used),sorted(set(v[0] for v in patterns.values()))[:30])
    rows=sorted(set(' '.join(v[:2])+' · '+stops[v[3][0]][0]+' → '+stops[v[3][-1]][0] for v in patterns.values()))
    return dict(url=GTFS,period='3 公里內有站 · 班次表站序',rows=rows,stops={k:stops[k] for k in sorted(used)},patterns=patterns)

class TransitLinks(HTMLParser):
    def __init__(self):
        super().__init__();self.href=None;self.links=[]
    def handle_starttag(self,tag,attrs):
        if tag=='a':self.href=dict(attrs).get('href');self.buf=[]
    def handle_data(self,d):
        if self.href:self.buf.append(d)
    def handle_endtag(self,tag):
        if tag=='a' and self.href:
            self.links.append((' '.join(''.join(self.buf).split()),self.href));self.href=None

def transit_feed(name,url,raw):
    if name==BUS:return route_table(raw)
    if url.endswith('.pdf'):
        if not raw.startswith(b'%PDF'):raise ValueError('未取得交通文件')
        return dict(url=url,rows=['文件版本 '+hashid(raw)],period='指定文件變更監察')
    page=raw.decode('utf-8-sig','replace')
    if name==PRESS:
        root=ET.fromstring(raw)
        items=root.findall('.//item')
        if not items:raise ValueError('新聞格式未確認')
        pairs=[(x.findtext('title') or '',x.findtext('link') or '') for x in items if re.search('元朗|洪水橋|北環|巴士|小巴|輕鐵|屯馬|鐵路|公共交通|集體運輸',plain(' '.join(x.itertext())))]
    else:
        p=TransitLinks();p.feed(page)
        if name==TDN:
            pairs=[(t,h) for t,h in p.links if 'index_id_' in h and len(t)>4]
        elif name==RPP:
            pairs=[(t,h) for t,h in p.links if ('元朗' in t or re.search('yuen.?long|yuen%20long',h,re.I)) and '.pdf' in h.lower() and t][:6]
        elif name==TTC:
            meetings=[]
            for row in re.findall(r'(?is)<tr\b[^>]*>.*?</tr>',page):
                date=re.search(r'20\d\d-\d\d-\d\d',plain(row))
                if not date:continue
                tr=TransitLinks();tr.feed(row)
                for _,h in tr.links:
                    if 'dc_committee_meetings_doc.php' not in h:continue
                    dest=urllib.parse.urljoin(url,h)
                    u=urllib.parse.urlsplit(dest)
                    if u.scheme=='https' and u.netloc=='www.districtcouncils.gov.hk' and urllib.parse.parse_qs(u.query).get('committee')==['697']:
                        meetings.append((date.group(),dest))
            meetings=sorted(set(meetings),reverse=True)[:6]
            if not meetings:
                meetings=[('2026-10-22','https://www.districtcouncils.gov.hk/yl/tc_chi/meetings/committees/dc_committee_meetings_doc.php?committee=697&meeting_id=31633&year=2026')]
                print('TTC index missing, fixed meeting only')
            pairs=[] if len(meetings)>1 else [('會議目錄未完整核實，僅監察指定會議',url)]
            for date,dest in meetings:
                pairs.append((date+' · 交通運輸委員會討論文件',dest))
                if dest!=meetings[0][1]:continue
                docs=TransitLinks();docs.feed(fetch(dest).decode('utf-8-sig','replace'))
                for label,h in docs.links:
                    if '.pdf' in h.lower() and re.search(r'鐵路|鐵綫|港鐵|輕鐵|巴士|小巴|運輸系統|十八鄉|大旗嶺|北環',label):
                        pairs.append((date+' · '+label,urllib.parse.urljoin(dest,h)))
        else:
            body=plain(re.sub(r'(?is)<(script|style)\b.*?</\1>','',page))
            if not re.search('北環|Northern Link',body,re.I):raise ValueError('尚未核實北環綫頁面')
            pairs=[('指定頁面版本 '+hashid(body),url)]
        if not pairs:raise ValueError('未能辨識交通資料 '+name)
    links={t[:240]:urllib.parse.urljoin(url,h) for t,h in pairs if t}
    print('TRANSPORT',name,len(links),list(links)[:1])
    return dict(url=url,period='官方目錄／文件追蹤',rows=list(links),links=links)

BUS_GIS='交通 · 專營巴士走線核對'
BUS_ID='td_rcd_1638844988873_41214'
FEEDS[BUS_GIS]='https://portal.csdi.gov.hk/csdi-webpage/dataset/'+BUS_ID

def bus_shapes():
    # Keep fingerprints only. Changes can be service variants or GIS corrections.
    url='https://portal.csdi.gov.hk/server/rest/services/common/'+BUS_ID+'/FeatureServer/0/query?'
    args=dict(where='1=1',geometry='113.980,22.391,114.080,22.484',
              geometryType='esriGeometryEnvelope',inSR=4326,outSR=4326,
              spatialRel='esriSpatialRelIntersects',returnGeometry='true',
              outFields='COMPANY_CODE,ROUTE_NAMEE,ROUTE_SEQ',geometryPrecision=5,
              maxAllowableOffset=0.00008,f='geojson')
    data=retry_call(lambda:js(url+urllib.parse.urlencode(args)),attempts=2)
    if data.get('exceededTransferLimit') or data.get('properties',{}).get('exceededTransferLimit') or len(data['features'])>=3000:
        raise ValueError('走線資料未完整')
    groups={}
    for f in data['features']:
        p,g=f['properties'],f['geometry']
        if not p.get('ROUTE_NAMEE') or not p.get('COMPANY_CODE') or g['type'] not in ('LineString','MultiLineString'):
            raise ValueError('走線格式有變')
        if geomdistance(g)>5000:continue
        key=p['COMPANY_CODE']+' '+p['ROUTE_NAMEE']
        groups.setdefault(key,set()).add(hashid([p['ROUTE_SEQ'],g['coordinates']]))
    if not groups:raise ValueError('走線資料缺漏')
    return dict(url=FEEDS[BUS_GIS],period='5 公里內官方路線',rows=sorted(groups),
                shapes={k:hashid(sorted(v)) for k,v in groups.items()})

def bus_delta(prior,current):
    a,b=prior['shapes'],current['shapes']
    if len(b)<len(a)*.75:raise ValueError('走線數量異常，保留舊資料')
    return sorted(k for k in set(a)|set(b) if a.get(k)!=b.get(k))

def parcel_checks(rows):
    # Never copy a lot geometry into the planning application's geometry.
    sites={}
    for r in rows:
        if r['source']!=TPB_NAME or not r.get('parcel_ref'):continue
        ref=r['parcel_ref']
        key=lot_key(r['details']['地點'])
        try:
            g=ref['geometry']
            if not key or canonical_lot(ref['id'])!=key or g['type'] not in ('Polygon','MultiPolygon'):
                raise ValueError
            polys=[g['coordinates']] if g['type']=='Polygon' else g['coordinates']
            if not polys or any(not poly for poly in polys):raise ValueError
            for poly in polys:
                for ring in poly:
                    if len(ring)<4 or ring[0]!=ring[-1] or any(not (113.8<x<114.4 and 22.2<y<22.6) for x,y,*_ in ring):
                        raise ValueError
                    if not any((b[0]-ring[0][0])*(c[1]-ring[0][1])!=(c[0]-ring[0][0])*(b[1]-ring[0][1]) for b,c in zip(ring[1:],ring[2:])):
                        raise ValueError
            distance=geomdistance(g)
            if distance>5000:raise ValueError
            ref['edge_m']=round(distance,2)
            sites.setdefault(hashid(g['coordinates']),[]).append(r)
        except (ValueError,TypeError,KeyError,IndexError):
            r.pop('parcel_ref',None)
            r.update(parcel_error=True,parcel_status='地段編號或界線異常，暫停上圖')
    for group in sites.values():
        if len({r['parcel_ref']['id'] for r in group})>1:
            for r in group:
                r.pop('parcel_ref')
                r.update(parcel_error=True,parcel_status='不同地段共用界線，待核實')

def monitor(name):
    if name==BUS_GIS:return bus_shapes()
    url=FEEDS[name];period='';notes={}
    if name in TRANSIT:
        try:raw=fetch(url)
        except (OSError,TimeoutError):raw=secure_curl(url)
        return transit_feed(name,url,raw)
    if name==DEC:url,rows,period=decisions()
    else:
        raw=retry_call(lambda:fetch(url),attempts=2)
        if url.endswith('.pdf'):
            if not raw.startswith(b'%PDF'):raise ValueError('未取得 PDF')
            if name==LONG:
                body=subprocess.run(['pdftotext','-layout','-','-'],input=raw,capture_output=True,timeout=25,check=True).stdout.decode()
                clean=re.sub(r'\s+','',body)
                if not all(x in clean for x in ('元朗大旗嶺','元朗十八鄉','元朗南')):raise ValueError('用地表格格式已變，須重新核實')
                rows=['文件文字版本 '+hashid(clean)]
                if hashid(clean)!='d043e54419a626fa52c4':rows.append('文件文字已變，請覆核 14 組用地容量及年度')
                print('LONG REVIEW',rows)
            elif name==HB:
                text=subprocess.run(['pdftotext','-layout','-','-'],input=raw,capture_output=True,timeout=25,check=True).stdout.decode()

                rows=forecast(text,notes)
                print('Housing flags', {k:sum(k in f for f in notes.values()) for k in '^+@'})
                print("HOUSING",rows)
                if len(rows)<5:raise ValueError('元朗區預測項目異常偏少，保留舊資料')
            else:rows=['文件版本 '+hashlib.sha256(raw).hexdigest()[:16]]
        elif name==BD:
            rd=csv.DictReader(io.StringIO(raw.decode('utf-8-sig')))
            if len(rd.fieldnames or [])<4:raise ValueError('屋宇署 CSV 格式未確認')
            if not {'AddressEN','Year_EN','Month_EN','Building_Type_EN'}<=set(rd.fieldnames):raise ValueError('屋宇署欄位已變更')
            rows=[]
            for d in rd:
                addr=d.get('AddressEN') or d.get('AddressTC') or ''
                if LOCAL.search(addr):
                    fields=[f"{d['Year_EN']}-{str(d['Month_EN']).zfill(2)}",addr,plain(html.unescape(d['Building_Type_EN'] or '')),str(d.get('No_of_Blocks_EN') or '未列明')+' 幢']
                    rows.append(' · '.join(fields))
            if not rows:raise ValueError('未辨識到元朗圖則')
            rows=sorted(rows,reverse=True)
        else:
            page=raw.decode('utf-8-sig')
            if name in (ACQ,SALE):
                tr=[plain(x) for x in re.findall(r'<tr\b[^>]*>(.*?)</tr\s*>',page,re.I|re.S)]
                if not tr:raise ValueError('未辨識公告表格')
                rows=[x[:540] for x in tr if LOCAL.search(x)]
            else:
                body=plain(page)
                if '元朗' not in body:raise ValueError('無法核實政府公告')
                rows=[x[-400:] for x in body.split('。') if any(k in x for k in ('個公營房屋單位','私人住宅','首批公營房屋'))]
                if not rows:raise ValueError('未辨識公告內容')
                rows=['公告內容指紋 '+hashid(rows)]
    return {'url':url,'rows':rows,'period':period,**({'notes':notes} if name==HB else {})}
def sync_event():
    event=os.getenv('GITHUB_EVENT_NAME','local')
    return 'watchdog' if event=='workflow_dispatch' and os.getenv('HAVA_ORIGIN')=='watchdog' else event

def due(name,status,event):
    # Allow for delivery jitter. A delayed trigger must not postpone the daily check.
    if name in ('WSD Suspension','EPD CNP','TD Roadworks','HyD XP',TDN):interval=30
    elif name in (TPB_NAME,PRESS):interval=60
    elif name.startswith('空間數據 · ') or name==BUS_GIS:interval=360
    else:interval=1440
    status['interval_minutes']=interval
    if event not in ('schedule','watchdog') or status.get('error') or not status.get('success_at'):return True
    try:last=dt.datetime.fromisoformat(status['success_at'])
    except (ValueError,TypeError):return True
    if not last.tzinfo:return True
    if interval==1440:return last.astimezone(ZoneInfo('Asia/Hong_Kong')).date()!=HK_DAY
    return (dt.datetime.fromisoformat(NOW)-last).total_seconds()>=(interval-7)*60

def update_feeds(old,sources,changes,event):
    feeds=dict(old.get('feeds',{}))
    with ThreadPoolExecutor(max_workers=5) as pool:
        tasks={k:pool.submit(monitor,k) for k in FEEDS if due(k,sources.setdefault(k,{}),event) or k not in feeds}
        for k,f in tasks.items():
            s=sources.setdefault(k,{});s.update(checked_at=NOW,url=FEEDS[k])
            try:
                d=f.result();prior=feeds.get(k)
                if k==BUS_GIS and prior:
                    delta=bus_delta(prior,d)
                    if delta:
                        d['diff']=dict(at=NOW,routes=delta)
                        changes.insert(0,dict(at=NOW,action='須核對通告',title='專營巴士走線資料有變 · '+'、'.join(delta[:12])+'（共 '+str(len(delta))+' 條，未必改道）',project_id='transit:geometry'))
                    elif 'diff' in prior:d['diff']=prior['diff']
                if k==BUS and prior:
                    if len(d['patterns'])<len(prior['patterns'])*.7:raise ValueError('巴士站序大幅減少，保留舊表')
                    def nearby(table):return {key:v for key,v in table['stops'].items() if v[3]<=1000}
                    before,after=nearby(prior),nearby(d)
                    def route_set(table):return {' '.join(v[:2]) for v in table['patterns'].values()}
                    added=sorted(route_set(d)-route_set(prior))
                    delta=set(d['patterns'])-set(prior['patterns'])
                    affected=sorted({' '.join(d['patterns'][x][:2]) for x in delta})
                    moved=[key for key in before.keys()&after.keys() if before[key][:3]!=after[key][:3]]
                    fresh=sorted(after.keys()-before.keys())
                    if added:
                        title='班次表新見路線 · '+ '、'.join(added)+'（未必是新開辦路線）'
                        changes.insert(0,dict(at=NOW,action='須核對通告',title=title,project_id='transit:diff'))
                        d['diff']=dict(at=NOW,added=added,new=fresh,changed=affected,moved=moved)
                    elif affected or set(prior['patterns'])-set(d['patterns']):
                        names=sorted(set(affected)|{' '.join(prior['patterns'][x][:2]) for x in set(prior['patterns'])-set(d['patterns'])})
                        changes.insert(0,dict(at=NOW,action='須核對通告',title='班次表站序有變 · '+'、'.join(names[:12])+'（未必改道）',project_id='transit:diff'))
                        d['diff']=dict(at=NOW,added=[],new=fresh,changed=names,moved=moved)
                    elif 'diff' in prior:d['diff']=prior['diff']
                if k==HB and prior and len(d['rows'])<len(prior['rows'])*.65:raise ValueError('建屋預測缺行，須核對來源')
                if k==HB and prior and prior.get('notes')!=d.get('notes') and d['rows']==prior['rows']:
                    changes.insert(0,dict(at=NOW,action='註腳更新',title='房屋局 · 建屋預測註腳有變，請核對移交及銷售安排',project_id='feed:HB:notes'))
                if k==DEC and prior and d['period']<prior['period']:raise ValueError('未有較新季度，保留原有紀錄')
                if prior and k!=BUS_GIS and d['rows']!=prior['rows'] and not (k==BD and prior['rows'] and prior['rows'][0].startswith('BDMD53.')):
                    diff=sorted(set(d['rows'])-set(prior['rows']))
                    desc=('新增或修訂 '+str(len(diff))+' 項，移除 '+str(len(set(prior['rows'])-set(d['rows'])))+' 項')
                    for item in diff[:15] if k in (HB,BD,DEC,SALE,ACQ) else []:
                        changes.insert(0,dict(at=NOW,action='新增或修訂',title=k+' · '+item[:200],project_id='feed:'+hashid(item)))
                    changes.insert(0,dict(at=NOW,action='官方資料變更',title=k+' · '+desc,project_id='feed:'+k))
                feeds[k]=d;s.update(url=d['url'],success_at=NOW,count=len(d['rows']),state='自動擷取 '+d['period'] if k in (ACQ,SALE,DEC,BD,HB) or k in TRANSIT or k==BUS_GIS else '指定文件變更監察')
                s.pop('error',None);print('V06',k,len(d['rows']),str(d['rows'][:1])[:160])
            except Exception as e:
                s.update(error=str(e)[:240],state='同步失敗；保留上次資料' if k in feeds else '未取得可核實資料')
                print('V05 ERROR',k,repr(e))
    return feeds

HCP={'房委會':'housingauthority_rcd_1672733924730_16907','房協':'housingauthority_rcd_1672734160466_43745','發展局':'devb_plb_rcd_1670236864007_29270'}
def housing_geo(label):
    out=[]
    for lid,oid,f,url in spatial_features(HCP[label]):
        g=f.get('geometry')
        if not g:continue
        a=f.get('properties') or {}
        r=record('空間數據 · '+label,'plan',str(lid)+'-'+str(get(a,oid) or hashid(f)),label+'建屋用地',a,'https://portal.csdi.gov.hk/csdi-webpage/dataset/'+HCP[label],geometry=g,status='官方空間資料 · 另列，不與預測伙數相加')
        if r:
            r['title']=a.get('PROJECT_TITLE_TC') or a.get('Project_Title_TC') or a.get('Site_tc') or r['title']
            out.append(r)
    print('HCP',label,len(out))
    return out

def guard_count(name,n,prior):
    if (name in (TPB_NAME,'EPD CNP','HyD XP') and prior>=20 or name.startswith('空間數據 · ') and prior>=2) and n<prior*.55:
        raise ValueError(f'項目由 {prior} 減至 {n}，保留舊資料待核對')

def identity(r):
    d=r.get('details',{})
    no=d.get('申請編號') if r.get('source')==TPB_NAME else d.get('城規會申請編號')
    if no and re.fullmatch(r'[AY]/[A-Z0-9-]+/\d+',no):return 'tpb:'+no
    return project_key(r)

def track_projects(old,rows,feeds,sources,changes):
    # A source may disappear before its decision is published. Retain the stable key.
    seen={}
    index=dict(old.get('projects',{}))
    def observe(pid,title,source,member=None,decision=None):
        item=seen.setdefault(pid,dict(title=title[:180],sources=[],members=[]))
        if source not in item['sources']:item['sources'].append(source)
        if member and pid!=member and member not in item['members']:item['members'].append(member)
        if decision:item['decision']=decision[:200]
    def norm(t):
        return re.sub(r'[\s+^＊*]','',str(t or '')).replace('公共租住房屋','公屋').replace('綠表置居計劃','「綠置居」').translate(str.maketrans('／╱（）','//()'))
    forecast={}
    for line in feeds.get(HB,{}).get('rows',[]):
        parts=line.split(' · ')
        if len(parts)!=4:continue
        year,name,typ,n=parts
        key=(norm(name),norm(typ))
        forecast.setdefault(key,[]).append((year[:7].replace('/','-'),re.sub(r'\D','',n),line))
    spatial={}
    for r in rows:
        if r['source'].startswith('空間數據 · 房'):
            a=r['details']
            key=(norm(get(a,'PROJECT_TITLE_TC')),norm(get(a,'HOUSING_TYPE_TC')))
            spatial.setdefault(key,[]).append(r)
    links={}
    for key,entries in forecast.items():
        if len(entries)!=1 or not all(key):continue
        year,n,line=entries[0]
        pid='home:'+'|'.join(key)
        observe(pid,line,HB,'feed:'+hashid(line))
        matches=spatial.get(key,[])
        if len(matches)!=1:continue
        g=matches[0];a=g['details']
        if n and n==get(a,'ESTIMATED_FLAT_NUMBER') and year==get(a,'COMPLETION_YEAR'):
            links[g['id']]=pid
    for r in rows:
        pid=links.get(r['id']) or identity(r)
        observe(pid,r['title'],r['source'],project_key(r))
        r['tracking_id']=pid
    for row in feeds.get(DEC,{}).get('rows',[]):
        no=row.split(' · ')[0].strip()
        if re.fullmatch(r'[AY]/[A-Z0-9-]+/\d+',no):
            observe('tpb:'+no,index.get('tpb:'+no,{}).get('title',no),DEC,decision=row)
    for source in feeds:
        match=re.search(r' · ([AY]/[A-Z0-9-]+/\d+) 原方案$',source)
        if match:observe('tpb:'+match[1],source,source)
    aliases={k:pid for pid,v in {**index,**seen}.items() for k in v['members']}
    for c in changes:
        key=c.get('project_id','')
        if key in aliases and 'tracking_id' not in c:c['tracking_id']=aliases[key]
        if c.get('at')==NOW and c.get('action')=='新增' and index.get(c.get('tracking_id') or key,{}).get('active') is False:
            c['action']='重新列出'
        if c.get('title','').startswith(DEC+' · '):
            no=(c['title'].split(' · ')+[''])[2].strip()
            if 'tpb:'+no in seen:c['tracking_id']='tpb:'+no
    for pid,item in seen.items():
        for m in item['members']:
            prev=index.get(m)
            if prev and m not in seen and pid not in index and pid.startswith('home:'):
                index[pid]=index.pop(m)
        prev=index.get(pid,{})
        item['first']=prev.get('first',NOW)
        if prev.get('decision') and prev.get('decision')!=item.get('decision') and 'decision' in item:
            item['earlier']=list(dict.fromkeys([prev['decision']]+prev.get('earlier',[])))[:10]
        elif prev.get('earlier'):item['earlier']=prev['earlier']
        current=list(item['sources'])
        item['sources']=sorted(set(item['sources']+prev.get('sources',[])))
        item['members']=sorted(set(item['members']+prev.get('members',[])))
        if 'decision' in prev:item.setdefault('decision',prev['decision'])
        item['last']=max([sources.get(r,{}).get('success_at') or '' for r in current if r in sources and not sources[r].get('error')]+[prev.get('last','')])
        item['active']=True
        index[pid]=item
    for pid,item in index.items():
        if pid not in seen and item['active']:
            item['active']=False
            item['removed']=NOW
    return index

def record_round(old,sources,event):
    from verify_window import last_effective
    checked=[v for v in sources.values() if v.get('checked_at')==NOW]
    successful=sum(v.get('success_at')==NOW and not v.get('error') for v in checked)
    run_id=os.getenv('GITHUB_RUN_ID')
    last=last_effective(old,'schedule')
    last_id=old.get('last_schedule_id') if last and last==old.get('last_schedule') else None
    backup=last_effective(old,'watchdog')
    if successful and event=='schedule':last,last_id=NOW,run_id
    if successful and event=='watchdog':backup=NOW
    entry=dict(at=NOW,event=event,version='1.1',run_id=run_id,checked=len(checked),
               successful=successful,failed=[k for k,v in sources.items() if v.get('error')])
    return entry,dict(last_schedule=last,last_schedule_id=last_id,last_backup=backup)

def main():
    event=sync_event()
    old=json.loads(FILE.read_text());prev={r['id']:r for r in old['records'] if not district_directory(r)};sources=old['sources'];result=[];changes=[c for c in old.get('changes',[]) if c.get('project_id')] # V0.2 event history remains in Git; reset noisy legacy feed
    # Migrate earlier snapshots, including the network failure path.
    for r in prev.values():
        if r['source']=='Watch CEDD YL/2024/03':r['details'].pop('官方合約摘要',None)
    for k in ('十八鄉及大旗嶺 · 收地公報','私樓 · 元朗改劃公告'):
        f=old.get('feeds',{}).get(k)
        if f and f['rows'] and not f['rows'][0].startswith('公告內容指紋 '):
            f['rows']=['公告內容指紋 '+hashid(f['rows'])]
    _plan_cache.clear()
    _plan_cache.update((k,v) for k,v in prev.items() if v['source']==TPB_NAME)
    jobs=[(TPB_NAME,planning),('EPD CNP',lambda:[enrich_cnp(r) for r in cnp()]),('TD Roadworks',road),('WSD Suspension',wsd_primary),('HyD XP',lambda:[enrich_xp(r) for r in xp_primary()])]+[(name,lambda n=name,c=c,u=u:eia_v2(n,c,u)) for name,c,u in [('EPD EIA','eia',EIA+'register/index.php?search_type=EIA'),('EPD EP','ep',EIA+'register/index.php?search_type=AEP'),('EPD Public inspection','notice',EIA+'adver/index.php')]]+[(('Watch '+i[0]),lambda i=i:watched(i)) for i in WATCH]
    jobs += [('空間數據 · '+label,lambda l=label:housing_geo(l)) for label in HCP]
    selected={name for name,_ in jobs if due(name,sources.setdefault(name,{}),event)}
    # Individual sources run concurrently; one slow host must not block all other data.
    def safe(job):
        try:return (job() if job is wsd_primary else retry_call(job,attempts=2)),None
        except Exception as exc:return None,str(exc)[:700]
    with ThreadPoolExecutor(max_workers=5) as executor:
        futures={name:executor.submit(safe,job) for name,job in jobs if name in selected}
    for name,job in jobs:
        if name not in selected:
            result.extend(r for r in prev.values() if r['source']==name)
            continue
        status=sources.setdefault(name,{});status['checked_at']=NOW
        if name.startswith('Watch '):status['url']=next(i[3] for i in WATCH if 'Watch '+i[0]==name)
        if name.startswith('空間數據 · '):status['url']='https://portal.csdi.gov.hk/csdi-webpage/dataset/'+HCP[name.split()[-1]]
        if name==TPB_NAME:status['url']=TPB
        prior=[r for r in prev.values() if r['source']==name]
        try:
            items,error=futures[name].result()
            if error is not None:raise ValueError(error)
            if name=='WSD Suspension':
                items,route=items
            unique={r['id']:r for r in items}
            rr=list(unique.values())
            guard_count(name,len(rr),len(prior))
            if name==TPB_NAME:
                if not rr:raise ValueError('規劃清單為空')
                if any(r['details']!=unique[r['id']]['details'] for r in items):
                    raise ValueError('同一申請編號內容有衝突')
                parcel_checks(rr)
            status.update(state='已讀取 · 零項紀錄' if not rr else '已讀取',success_at=NOW,count=len(rr));status.pop('error',None)
            if name=='WSD Suspension':
                status['state']=('已讀取 '+route) if rr else '成功讀取 · 零項通告，不代表沒有停水'
                print(name,status)
            if name==TPB_NAME:print(name,len(rr))
            if old.get('version') in ('0.3','0.3.1','0.4','0.5','0.6','0.7','0.7.1','0.7.2','0.7.3','0.8','0.8.1','0.8.2','0.9','0.9.1','0.9.2','0.9.3','0.9.4','0.9.5','1.0','1.1') and (name!=TPB_NAME or prior):changes=project_changes(prior,rr,NOW)+changes
            result.extend(rr)
        except Exception as exc:
            result.extend([enrich_cnp(r) if r['category']=='cnp' else enrich_xp(r) if r['source']=='HyD XP' else r for r in prior])
            status.update(state='同步失敗；保留上次成功資料' if status.get('success_at') else '同步失敗；未有可用資料',error=str(exc)[:700],count=len(prior))
            if not prior and not status.get('success_at'):status.pop('success_at',None)
            print(name,repr(exc))
    retired={'HyD XP Emergency','HyD XP Small works','HyD XP Capital works','HyD XP Extension'}
    for name in retired:
        if name in sources:sources[name]['state']='已合併至 HyD XP；舊紀錄保留至新來源成功';sources[name].pop('error',None)
    handled={n for n,_ in jobs}|{'Reference links'}
    result.extend(r for r in prev.values() if r['source'] not in handled and (r['source'] not in retired or sources['HyD XP'].get('error')))
    # Keep one verified reference for a watched page only if no live record is available.
    present={r['id'].split(':',1)[1] for r in result if r['source'].startswith('Watch ')}
    result.extend(r for r in reference_records() if r['id'].split(':',1)[1] not in present)
    sources['Reference links']={'state':'人工核對官方入口；非實時數據','url':'https://www.cedd.gov.hk/'}
    sources.pop('TPB',None);sources.pop('BD / CEDD / HA',None)
    feeds=update_feeds(old,sources,changes,event)
    parcel_checks(result)
    projects=track_projects(old,result,feeds,sources,changes)
    audit=old.get('audit',[])
    def log(kind,title,previous,current):
        audit.insert(0,dict(at=NOW,kind=kind,title=title,before=previous,after=current))
    if len(result)!=len({r['id'] for r in result}):raise ValueError('重複紀錄 ID，停止發佈')
    for r in result:
        prior=prev.get(r['id'])
        if not prior or prior['title']!=r['title']:continue
        if r.get('category')=='cnp' or r['source'].startswith('HyD XP'):
            def dates(x):return (x.get('valid_from') or '?')+' 至 '+(x.get('valid_to') or '?')
            if dates(prior)!=dates(r):log('許可日期',project_key(r),dates(prior),dates(r))
        if r['source'].startswith('空間數據'):
            def position(x):
                g=x.get('geometry') or {};c=g.get('coordinates')
                return c if g.get('type')=='Point' else c[0] if g.get('type')=='MultiPoint' and len(c)==1 else None
            u,v=position(prior),position(r)
            if u and v and math.hypot((v[0]-u[0])*103000,(v[1]-u[1])*111195)>30:
                log('官方點位移動逾 30 米',r['title'],str(u[:2]),str(v[:2]))
            for field in ('ESTIMATED_FLAT_NUMBER','COMPLETION_YEAR','HOUSING_TYPE_TC'):
                a,b=[x['details'].get(field) for x in (prior,r)]
                if a!=b:log('住宅資料',r['title']+' · '+{'ESTIMATED_FLAT_NUMBER':'伙數','COMPLETION_YEAR':'落成年度','HOUSING_TYPE_TC':'房屋類別'}[field],str(a or '未列'),str(b or '未列'))
    for name in (HB,DEC):
        if name in old.get('feeds',{}) and name in feeds:
            a,b=[set(f[name]['rows']) for f in (old['feeds'],feeds)]
            for row in sorted(a-b):log('原表移除',name,row,'請對照新表，未必取消')
            for row in sorted(b-a):log('新表列入',name,'新增或修訂',row)
    for item in result:
        prior=prev.get(item['id'],{})
        if item.get('parcel_ref') and prior.get('parcel_ref') and item['parcel_ref']['geometry']!=prior['parcel_ref']['geometry']:
            log('地段界線有變',item['title'],prior['parcel_ref']['id'],item['parcel_ref']['id'])
            changes.insert(0,dict(at=NOW,action='資料變更',title=item['title']+' · 地段參考有變',project_id=project_key(item),tracking_id=item['tracking_id']))
        if prior.get('plan_pdf') and item.get('plan_pdf') and item['plan_pdf']!=prior['plan_pdf']:
            log('圖則更新',item['title'],prior['plan_pdf'],item['plan_pdf'])
        if item.get('geometry'):item['distance_m']=round(geomdistance(item['geometry']),1)
        elif item.get('lat') is not None:item['distance_m']=round(dist(item['lat'],item['lon']),1)
    history=[x for x in old.get('history',[]) if x['at']>=(dt.datetime.fromisoformat(NOW)-dt.timedelta(days=7)).isoformat()]
    entry,timestamps=record_round(old,sources,event)
    history.append(dict(entry,count=len(result)))
    attribution='© 香港特別行政區政府及相關資料提供機構。來源：空間數據共享平台 CSDI、資料一線通及各部門（見 sources）。地段只供參考。'
    payload={'attribution':attribution,'projects':projects,'audit':audit[:500],**timestamps,'version':'1.1','history':history,'run_id':os.getenv('GITHUB_RUN_ID'),'feeds':feeds,'trigger':event,'generated_at':NOW,'records':result,'sources':sources,'changes':changes[:2000]};tmp=FILE.with_suffix('.tmp');tmp.write_text(json.dumps(payload,ensure_ascii=False,indent=0,separators=(',',':')));tmp.replace(FILE)
if __name__=='__main__':main()

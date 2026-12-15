from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", args=["--no-sandbox"])
    for width, height in [(384,854),(1366,900)]:
        p = browser.new_page(viewport=dict(width=width,height=height))
        errors = []
        p.on("pageerror", lambda e: (errors.append(str(e)),print(e,flush=True)))
        p.route("https://tile.openstreetmap.org/**", lambda r: r.abort())
        p.goto("http://127.0.0.1:8765/",wait_until="domcontentloaded")
        p.wait_for_function("document.querySelector('#sync').textContent.includes('最後檢查')",timeout=15000)
        assert p.locator('#startup').is_hidden()
        assert p.locator('#workspace input[type=search]:visible').count()==1
        p.click('#expandMap')
        assert p.locator('#mapArea.expanded').is_visible()
        p.click('#expandMap')
        p.click('#signal')
        assert p.locator('#syncPanel').is_visible()
        assert p.locator('#allStatus').evaluate("e=>getComputedStyle(e).color==='rgb(19, 61, 57)' && getComputedStyle(e).backgroundColor!==getComputedStyle(e).color")
        assert p.locator('#resetMap span').inner_text()=='HAVA'
        assert p.locator('#resetMap svg').is_visible()
        p.click('#signal')
        p.click('#alerts')
        if p.locator('#eveList').is_visible():p.keyboard.press('Escape')
        else:
            assert p.locator('#preferences').evaluate('e=>e.open')
            p.click('#dismiss')
        p.fill('#search','大旗嶺')
        p.wait_for_function("document.querySelector('#dockTitle').textContent.includes('搜尋結果')")
        p.fill('#search','')
        p.wait_for_function("document.body.dataset.sheet==='low' && document.querySelector('#dockTitle').textContent.includes('附近')")
        assert '今天' in p.locator('#daily').text_content()
        p.click('#settings')
        p.click('#transport95')
        p.wait_for_selector('#projectTabs',timeout=5000)
        assert '智慧綠色集體運輸' in p.locator('#dockTitle').text_content(), p.locator('#dockTitle').text_content()
        if width<760:
            p.click('#handle')
        p.wait_for_selector('#transport91',timeout=5000)
        assert '元朗南延伸' in p.locator('#schemeList').text_content()
        assert p.locator('.schemeLabel').count()==3
        assert p.locator('#mapHint a').get_attribute('href').endswith('#page=5')
        p.evaluate("()=>{map.setZoom(16,{animate:false})}")
        assert p.evaluate("corridorLayer.getLayers().length")==0
        assert '全段' in p.locator('#mapHint').text_content()
        p.evaluate("()=>{map.setZoom(13,{animate:false})}")
        assert p.locator('.schemeLabel').count()==3
        assert not p.locator('#find91, #routes91, .station91').count()
        p.evaluate("data.feeds['交通 · 巴士及小巴站序']={rows:[]}")
        if width<760:p.click('#collapse')
        p.click('[data-scheme="bus"]')
        assert '西九龍' in p.locator('#schemeList').text_content()
        assert p.locator('.schemeLabel').count()==2
        assert not p.evaluate("corridorLayer.getLayers().some(l=>l instanceof L.Polyline)")
        p.click('[data-scheme="rail"]')
        assert not p.evaluate("corridorLayer.getLayers().some(l=>l instanceof L.Polyline)")
        assert '北環綫' in p.locator('#schemeList').text_content()
        assert p.locator('#resetMap span').inner_text()=='全段'
        assert p.locator('#resetMap svg').is_hidden()
        p.click('#quickTraffic')
        assert p.locator('#resetMap span').inner_text()=='HAVA'
        assert not p.locator('.schemeLabel').count()
        p.goto("http://127.0.0.1:8765/?v=1.1#transit-green")
        p.wait_for_selector('#projectTabs',timeout=15000)
        assert p.locator('.schemeLabel').count()==3
        p.goto("http://127.0.0.1:8765/")
        p.wait_for_function("document.querySelector('#sync').textContent.includes('最後檢查')",timeout=15000)
        for no in ['823','827']:
            if p.evaluate("n=>data.records.some(r=>tpbSite(r)?.no==='A/YL-TT/'+n)",no):
                p.evaluate("n=>{location.hash='tpb-'+n}",no)
                p.wait_for_function("n=>document.querySelector('.leaflet-popup-content')?.textContent.includes('A/YL-TT/'+n)",arg=no)
                assert p.evaluate("map.getCenter().lat<22.434")
                assert p.locator('[data-tpb="A/YL-TT/'+no+'"]').count()==1
        p.goto("http://127.0.0.1:8765/")
        p.wait_for_function("document.querySelector('#sync').textContent.includes('最後檢查')")
        print('Transit layer OK',width,flush=True)
        original=p.locator('#stats strong').all_text_contents()
        p.click("#settings")
        p.click("#showHousing")
        assert p.locator('#stats strong').all_text_contents()==original
        def sites():
            return p.locator(".homePin span").evaluate_all("els=>els.reduce((n,e)=>n+Number(e.dataset.sites),0)")
        assert sites() >= 6
        assert p.locator(".pinCaption").count()>0
        print("Labels",p.locator(".pinCaption").all_text_contents(),flush=True)
        for radius in ["0.5","1","3","5","1"]:
            p.select_option('#distance',radius)
            print("radius",radius,sites(),flush=True)
            assert sites() >= 1
            if radius=="0.5":
                assert sites()<=3
            if radius=="5":
                assert sites()>7
        assert p.locator("#toolbar").bounding_box()["width"]<=width
        p.click('[data-page="sources"]')
        p.click('[data-page="home"]')
        p.click("#settings")
        p.click("#showHousing")
        rect = p.locator("#map").bounding_box()
        print(width,rect,flush=True)
        if width<760:
            assert .84 <= rect["height"]/height <= .90
            b=p.locator("#handle").bounding_box()
            p.mouse.move(150,b["y"]+20)
            p.mouse.down()
            p.mouse.move(150,b["y"]-95,steps=7)
            p.mouse.up()
            assert p.locator("body").get_attribute("data-sheet")=="mid"
            p.click("#collapse")
        else:
            assert .68 <= rect["width"]/width <= .72
        p.click("#settings")
        p.click("#legendToggle")
        assert p.locator("#mapLegend").is_visible()
        assert "地段界線" in p.locator("#mapLegend").inner_text()
        assert p.locator("#mapLegend").bounding_box()["x"]>=0
        p.keyboard.press("Escape")
        assert p.locator("#mapLegend").is_hidden()
        if p.evaluate("data.records.some(r=>r.parcel_ref && r.details.申請編號==='A/YL-TT/788')"):
            p.evaluate("""()=>{map.closePopup();map.setView([22.4289,114.03304],17,{animate:false})}""")
            tag=p.locator('.parcelTag').filter(has_text="788 商店／食肆／停車場")
            tag.wait_for(state='visible',timeout=5000)
            tag.click(timeout=5000)
            assert 'A/YL-TT/788' in p.locator('.leaflet-popup-content').inner_text()
            p.evaluate('()=>map.closePopup()')
            print('Parcel label and legend OK',width,flush=True)
        p.click("#settings")
        p.select_option("#mode","life")
        assert p.locator(".parcelTag").count()==0
        assert sites()==0
        p.click('[data-page="planning"]')
        p.locator('#other .fold1 summary').first.click()
        p.select_option('[aria-label="城規會定位狀態"]','地段界線參考')
        if p.evaluate('data.records.some(r=>r.parcel_ref)'):
            p.locator('#other details.item').filter(has_text='查看地段界線').first.locator('summary').first.click()
            p.get_by_role("button",name="查看地段界線",exact=True).first.click()
            p.wait_for_selector('.leaflet-popup-content')
            assert '地段參考' in p.locator('.leaflet-popup-content').inner_text()
            assert p.locator('img[alt="地政總署"]').count()>=1
            p.click('[data-page="planning"]')
        print(p.locator("#other h3").all_text_contents(),flush=True)
        p.click('[data-page="home"]')
        p.click("#settings")
        p.click("#showHousing")
        p.goto("http://127.0.0.1:8765/?v=0.7#Y-YL-19")
        p.wait_for_selector(".leaflet-popup-content")
        assert "1,116" in p.locator(".leaflet-popup-content").inner_text()
        p.goto("http://127.0.0.1:8765/?v=1.1#yuen-lung-street")
        p.wait_for_selector(".leaflet-popup-content")
        info=p.locator(".leaflet-popup-content").inner_text()
        assert "房協資助出售" in info and "720" in info and "錦上路" not in info
        p.get_by_role('button',name='查看詳情').click()
        assert '攸田東路' in p.locator('#mapDetailBody').inner_text()
        p.goto("http://127.0.0.1:8765/?v=1.1")
        p.wait_for_function("document.querySelector('#sync').textContent.includes('最後檢查')")
        p.click('[data-page="updates"]')
        assert p.locator("#other").is_visible()
        p.click('[data-page="sources"]')
        assert p.locator('a[href$="/actions/workflows/sync.yml"]').count()==0
        assert p.locator('#systemStatus .check82').count()==4
        assert '本次檢查' in p.locator('#systemStatus').text_content()
        assert '備援標記' in p.locator('#advanced9').text_content()
        assert not p.locator('#advanced9').evaluate("e=>e.open")
        assert '近 72 小時' in p.locator('#advanced9').text_content()
        assert p.locator('#advanced9 a:visible').count()==0
        p.get_by_text('查看環評及許可證',exact=True).click()
        assert p.locator("#other").is_visible()
        p.click('[data-page="home"]')
        p.evaluate("location.hash='item='+encodeURIComponent(shareKey(data.records[0]))")
        p.wait_for_selector('#shared[open] .share9',timeout=5000)
        p.click('#shared form button')
        assert not p.locator('#shared').is_visible()
        p.evaluate("""()=>{const x=data.records.find(r=>r.source==='HyD XP'&&r.geometry?.type==='Polygon')
          if(x)focusRecord(x)
          else focusRecord({id:'test',category:'road',source:'HyD XP',title:'Test',details:{},distance_m:1,geometry:{type:'LineString',coordinates:[[114.03,22.437],[114.031,22.438]]}})}""")
        p.wait_for_selector('.leaflet-popup-content')
        assert '所選圖形' in p.locator('.leaflet-popup-content').inner_text()
        p.evaluate('()=>{map.closePopup()}')
        print('V1.1 public view and shared detail OK',width,flush=True)
        def fixture():
            p.evaluate("""() => {
          data.records=[{id:'test',category:'cnp',title:'Test CNP',source:'EPD CNP',distance_m:200,details:{},valid_from:'2026-12-28',valid_to:'2027-01-01'}]
          hkToday=()=> '2026-12-27'
          renderEve()
        }""")
        fixture()
        p.evaluate("setMode('future')")
        assert '1 個許可／計劃' in p.locator('#forecast').text_content()
        assert p.locator('#stats strong').all_text_contents()==['0','0','1','1']
        p.evaluate("setMode('all')")
        assert p.locator('#stats strong').all_text_contents()==['0','0','1','1']
        print("Forecast invariant OK",width,flush=True)
        assert '12/28' in p.locator('#eve').inner_text()
        assert p.locator('#eveHide').bounding_box()['width'] >= 44
        p.click('#eveHide',timeout=4000)
        assert p.locator('#eveBar').is_hidden()
        p.reload()
        p.wait_for_function("document.querySelector('#sync').textContent.includes('最後檢查')")
        fixture()
        assert p.locator('#eveBar').is_hidden()
        p.evaluate("data.records.push({...data.records[0],id:'test2',distance_m:1800});radius=3;renderEve()")
        assert p.locator('#eveBar').is_visible()
        p.evaluate("radius=1;renderEve()")
        assert p.locator('#eveBar').is_hidden()
        p.click('#settings')
        p.click('#eveRestore',timeout=4000)
        p.click('#eve',timeout=4000)
        assert p.locator('#eveList').is_visible()
        p.evaluate("hkToday=()=> '2026-12-28';renderEve()")
        assert p.locator('#eve').is_hidden() and p.locator('#eveList').is_hidden()
        assert p.locator('#eveBar').is_hidden()
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        p.evaluate("hkToday=()=> '2026-12-25';renderEve()")
        p.click('#settings')
        p.click('#preferences summary')
        p.select_option('#lead','3')
        assert '3 天後' in p.locator('#eve').inner_text()
        p.select_option('#rangeAlert','3')
        assert '2 個' in p.locator('#eve').inner_text()
        p.select_option('#kindAlert','xp')
        assert p.locator('#eveBar').is_hidden()
        p.select_option('#kindAlert','all')
        p.select_option('#lead','0')
        assert p.locator('#eveBar').is_hidden()
        p.reload()
        assert p.locator('#lead').input_value()=='0'
        p.route("**/data/current.json",lambda r:r.abort(),times=1)
        p.reload()
        p.wait_for_selector('#retryData',timeout=5000)
        assert not p.locator('.homePin').count()
        p.click('#retryData')
        p.wait_for_selector('#startup',state='hidden',timeout=15000)
        print("Eve dialog OK" ,width,flush=True)
        # Validate against deterministic HK dates, independent of today's live permits.
        p.evaluate("""()=>{
          setMode('all')
          const pt={source:'EPD CNP',category:'cnp',valid_from:hkToday(),valid_to:futureLimit(1),details:{},lat:22.438,lon:114.032,distance_m:200}
          const road={source:'TD Roadworks',category:'road',distance_m:300,title:'施工測試',details:{starttime:hkToday()+' 09:00'}}
          data.records=[
            {...pt,id:'01',title:'甲許可'},{...pt,id:'02',title:'乙許可'},
            {...road,id:'03',geometry:{type:'LineString',coordinates:[[114.03,22.44],[114.032,22.44]]}},
            {...road,id:'04',geometry:{type:'Polygon',coordinates:[[[114.027,22.438],[114.028,22.438],[114.028,22.439],[114.027,22.438]]]}},
            {...pt,id:'05',title:'明日',lat:22.434,valid_from:futureLimit(1)}]
          data.changes=['2026-12-14T16:01:00Z','2026-12-14T16:02:00Z','2026-12-14T15:59:00Z'].map(at=>({at,title:'甲許可',action:'新增',project_id:'01'}))
          display()
        }""")
        assert p.locator('.dayShape').count()==2 and p.locator('.nextDot').count()==1
        assert p.evaluate("startInfo(data.records[2]).label==='今日預定動工'&&startInfo(data.records[0]).label==='今日許可生效'")
        assert p.locator('.dayDot').inner_text()=='2'
        p.locator('.dayDot').click(timeout=4000)
        assert p.locator('.joint button').count()==2
        p.evaluate("()=>{map.closePopup();$('glow').click()}")
        assert not p.locator('.dayDot,.dayShape,.nextDot').count()
        p.evaluate("()=>{$('glow').click()}")
        assert p.locator('.dayDot').count()==1
        p.evaluate("""()=>{
          data.records.push({...data.records[0],id:'todayChange',lat:22.4345,valid_from:futureLimit(2)})
          data.changes.unshift({project_id:'todayChange',action:'資料變更',at:new Date().toISOString()})
          display()
        }""")
        assert p.locator('.changed11').count()==1
        p.evaluate("document.getElementById('recent11').click()")
        assert not p.locator('.changed11').count() and p.locator('.dayDot').count()==1
        p.evaluate("()=>{data.records.pop();data.changes.shift();$('recent11').click()}")
        assert p.evaluate("dayGroups(data.changes).map(g=>g.items.length).join(',')==='2,1'")
        assert p.evaluate("startInfo(data.records[0],futureLimit(1),futureLimit(2))===null")
        assert p.evaluate("!startInfo({...data.records[0],valid_from:'bad'})")
        p.evaluate("""()=>{
          data.records.push({source:'城規會 · 處理中的規劃申請',id:'new',category:'plan',distance_m:null,title:'A/YL-TT/830 · 安老院',details:{申請編號:'A/YL-TT/830',地點:'大旗嶺',程序:'規劃許可申請',擬議用途:'安老院',用途分類:'社區'},url:'https://www.tpb.gov.hk/'})
          Object.assign(planState,{loc:0,tag:'全部',q:''})
          setPage('planning')
        }""")
        p.click('.chips1 button:text-is("社區")')
        p.fill('#other input[type=search]:visible','830')
        assert p.locator('.grid1 .tile1').count()==1
        assert '未定位' in p.locator('.grid1').inner_text()
        assert not p.locator('.grid1 .tile1>button').count()
        p.click('[data-page="sources"]')
        assert '定位待核實' in p.locator('#quality1').text_content()
        assert p.evaluate("()=>{data.last_schedule=null;data.last_backup=null;data.trigger='push';return !lastAuto()}")
        print("V1 dates, grouping, map filters, tracking and fallback OK",width,flush=True)
        assert p.evaluate('''()=>{let now=Date.now(),at=new Date(now-10000).toISOString();data.history=[{event:'watchdog',at,checked:1},{event:'push',at,checked:1},{event:'workflow_dispatch',at,checked:1},{event:'schedule',at,checked:1},{event:'watchdog',at,checked:0},{event:'schedule',at,checked:1,failed:['WSD']}];return scheduleReview(now).includes('主排程 1 次 · 備援 1 次')}''')
        assert not errors, errors
        p.close()
    browser.close()

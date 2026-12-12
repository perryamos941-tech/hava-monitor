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
        p.click("#showHousing")
        assert p.locator(".housingApprox").count()==6
        rect = p.locator("#map").bounding_box()
        print(width,rect,flush=True)
        if width<760:
            assert .75 <= rect["height"]/height <= .81
            b=p.locator("#handle").bounding_box()
            p.mouse.move(150,b["y"]+20)
            p.mouse.down()
            p.mouse.move(150,b["y"]-95,steps=7)
            p.mouse.up()
            assert p.locator("body").get_attribute("data-sheet")=="mid"
            p.click("#collapse")
        else:
            assert .68 <= rect["width"]/width <= .72
        p.select_option("#mode","life")
        assert not p.locator(".housingApprox").count()
        p.click('[data-page="planning"]')
        print(p.locator("#other h3").all_text_contents(),flush=True)
        p.click('[data-page="home"]')
        p.click("#showHousing")
        assert not errors, errors
        p.close()
    browser.close()

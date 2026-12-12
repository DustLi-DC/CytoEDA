from pathlib import Path
from playwright.sync_api import sync_playwright
import json, csv, struct, zlib
from xml.etree import ElementTree

root = Path(__file__).resolve().parents[1]
out = root.parent / 'work'
out.mkdir(exist_ok=True)
url = (root/'dev-dist/CytoEDA.html').as_uri()

with sync_playwright() as driver:
    browser = driver.chromium.launch()
    page = browser.new_page(viewport={"width":1440,"height":900}, offline=True)
    page.set_default_timeout(3500)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.goto(url)
    q = page.locator
    def drag(selector, dx, dy):
        box = q(selector).first.bounding_box()
        x,y=box["x"]+box["width"]/2,box["y"]+box["height"]/2
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x+dx,y+dy,steps=6)
        page.mouse.up()
    for width,height in [(1280,720),(1366,768),(1440,900)]:
        page.set_viewport_size(dict(width=width,height=height))
        for selector in ['.drawing','.tinyGrid','.matrix tbody tr:last-child','.timeline','.details','.chart']:
            box=q(selector).bounding_box()
            assert box['y']+box['height']<=height,(width,selector,box)
        page.screenshot(path=out/f'workspace-{width}.png')
    drag('.dividerHandle.left',36,0)
    drag('.dividerHandle.right',-40,0)
    assert q('aside').bounding_box()['width']==284 and q('.instruments').bounding_box()['width']==530
    q('.fold').click()
    assert not q('.instruments').is_visible()
    q('.fold').click()
    tile=q('.tile').nth(2)
    initial=tile.get_attribute('transform')
    drag('.tile:not(.flip)',-25,35)
    moved=tile.get_attribute('transform')
    assert moved!=initial
    page.keyboard.press('Control+z')
    assert tile.get_attribute('transform')==initial
    page.keyboard.press('Control+y')
    assert tile.get_attribute('transform')==moved
    q('.tinyGrid button').nth(26).click()
    assert '0.57' in q('.details').inner_text() and '81.00%' in q('.mini').inner_text()
    assert '75.0–85.8%' in q('tr.active td.ci').inner_text()
    page.screenshot(path=out/'workspace-linked.png')
    q('.timeline input').press('ArrowLeft')
    q('.share').click()
    link=q('.linkDialog textarea').input_value()
    assert 'input=10' in link and 'frame=74' in link
    other=browser.new_page(offline=True, viewport=dict(width=1440,height=900))
    other.goto(link)
    assert '81.00%' in other.locator('.mini').inner_text()
    assert other.locator('.timeline input').input_value()=='74'
    other.close()
    page.keyboard.press('Escape')
    for i in range(5):
        q('.transfer summary').click()
        with page.expect_download() as event:
            q('.files button').nth(i).click()
        data=event.value.path().read_bytes()
        if i==0:
            config=data
            assert json.loads(data)['frame']=='74'
        elif i==1:
            rows=list(csv.DictReader(data.decode('utf-8-sig').splitlines()))
            assert len(rows)==101 and float(rows[-1]['reading'])==.57
        elif i==2:
            assert ElementTree.fromstring(data).tag.endswith('svg') and b'/10/demo/74' in data
        else:
            assert struct.unpack('>II',data[16:24])==(440*(i-1),311*(i-1))
            assert data.count(b'pHYs')==1 and struct.unpack('>IIB',data[41:50])==(11811,11811,1)
            assert zlib.crc32(data[37:50])==int.from_bytes(data[50:54],'big')
    q('.bar .reset').first.click()
    def load(payload):
        q('input[type=file]').set_input_files(dict(name='scene.json',mimeType='application/json',buffer=payload))
    load(config)
    page.wait_for_function("document.querySelector('.timeline input').value==='74'")
    load(b'{}')
    q('.linkDialog[open]').wait_for()
    assert q('.timeline input').input_value()=='74'
    page.keyboard.press('Escape')
    q('.pickLanguage').click();q(f'.languageOptions [lang="ar"]').click()
    page.screenshot(path=out/'workspace-ar.png')
    q('.pickLanguage').click();q(f'.languageOptions [lang="zh-CN"]').click()
    page.set_viewport_size(dict(width=390,height=844))
    page.screenshot(path=out/'workspace-mobile.png',full_page=True)
    assert not errors,errors
    browser.close()
    print("Resize, collapse, undo/redo, grid, fresh context, versioned import, CSV, SVG, PNG x2/x3 at 300 dpi PASS")


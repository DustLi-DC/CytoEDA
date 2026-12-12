from pathlib import Path
from playwright.sync_api import sync_playwright
import csv,json,re,os

root=Path(__file__).resolve().parents[1]
out=Path(os.getenv('CYTOEDA_SHOTS',root.parent/'work'))
out.mkdir(exist_ok=True)
with sync_playwright() as s:
    b=s.chromium.launch()
    p=b.new_page(viewport={'width':1440,'height':900},offline=True)
    p.set_default_timeout(4500)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.goto((root/'dist/CytoEDA.html').as_uri())
    q=p.locator
    def click(selector):
        q(selector).first.click()
    def check(text):
        assert text in q('.verification').inner_text(),q('.verification').inner_text()
    def wire(src,dst,i=1):
        click(f'[aria-label="{src} · 输出端"]')
        click(f'[aria-label="{dst} · 输入端 {i}"]')
    def download(selector):
        click('.downloadMenu summary')
        with p.expect_download() as event:
            click(selector)
        return event.value.path().read_bytes()
    def load(data):
        q('input[type=file]').set_input_files(dict(name='graph.json',mimeType='application/json',buffer=data))

    click('[data-mode=logic]')
    check('4 / 4')
    wire('G2','G1')
    assert '环路' in q('.logicNote').inner_text()
    check('4 / 4')
    p.keyboard.press('Escape')
    wire('B','Y')
    check('3 / 4')
    assert '10' in q('.truth tr:has(.diff)').inner_text()
    p.keyboard.press('Control+z')
    check('4 / 4')
    p.keyboard.press('Control+y')
    check('3 / 4')
    click('.fromTable')
    click('[data-tab="edit"]')
    click('[data-add="NOT"]')
    assert q('.logicNode').count()==6
    q('.pinRow select').select_option('G2')
    wire('G3','Y')
    check('0 / 4')
    click('[data-id="G3"]')
    p.keyboard.press('Delete')
    check('输出未接通')
    assert 'INCOMPLETE' in download('.saveTruth').decode()
    p.keyboard.press('Control+z')
    check('0 / 4')
    click('[data-tab="synth"]')
    q('#formula').fill('A & (B ^ C)')
    click('.compile')
    assert '三个输入' in q('.logicNote').inner_text()
    check('0 / 4')
    q('.varSwitch button').last.click()
    click('.compile')
    check('8 / 8')
    click('.truth tr:nth-child(2) .targetBit')
    check('7 / 8')
    click('.fromTable')
    check('8 / 8')
    q('#formula').fill('(A & B) | C')
    click('.compile')
    click('.truth tbody tr:nth-child(4) td button')
    assert '011' in q('.logicHUD').inner_text()
    p.screenshot(path=out/'logic-3.png')
    from xml.etree import ElementTree
    import struct
    click('.netFoot .zoom button:nth-child(3)')
    doc=ElementTree.fromstring(download('[data-image=svg]'))
    size=[int(doc.get(k)) for k in ('width','height')]
    assert 'Matched 8/8' in ''.join(doc.itertext())
    for factor in [2,3]:
        image=download(f'[data-image="{factor}"]')
        assert struct.unpack('>II',image[16:24])==tuple(factor*i for i in size)
        assert b'pHYs' in image
    click('.netFoot .zoom button:last-child')
    click('.netBits button')
    assert '111' in q('.logicHUD').inner_text()
    node=q('[data-id="G1"]')
    original=node.get_attribute('transform')
    box=node.bounding_box()
    x,y=box['x']+40,box['y']+40
    p.mouse.move(x,y)
    p.mouse.down()
    p.mouse.move(x+30,y-20,steps=6)
    p.mouse.up()
    moved=node.get_attribute('transform')
    assert original!=moved
    p.keyboard.press('Control+z')
    assert node.get_attribute('transform')==original
    p.keyboard.press('Control+y')
    assert node.get_attribute('transform')==moved
    data=download('.saveNet')
    assert json.loads(data)['target']=='01010111'
    rows=list(csv.DictReader(download('.saveTruth').decode().splitlines()))
    assert len(rows)==8 and all(x['status']=='MATCH' for x in rows)
    click('.examples button')
    check('4 / 4')
    load(data)
    p.wait_for_function("document.querySelector('.verification').innerText.includes('8 / 8')")
    assert node.get_attribute('transform')==moved
    load(b'{}')
    q('.logicNote.warning').wait_for()
    check('8 / 8')
    click('.relayout')
    assert node.get_attribute('transform')==original

    assert q('.reasonCard').is_visible()
    for lang in ['zh-CN','en','fr','es','ar']:
        q('.pickLanguage').click();q(f'.languageOptions [lang="{lang}"]').click()

        check('8 / 8')
        if lang!='zh-CN':
            assert not re.search('[一-龿]',q('body').inner_text().replace('简体中文','')),q('body').inner_text()
        for w,h in [(1440,900),(1366,768),(1280,720),(1024,768),(390,844),(320,700)]:
            p.set_viewport_size(dict(width=w,height=h))
            assert p.evaluate("document.body.scrollWidth<=innerWidth"),(lang,w,p.evaluate('document.body.scrollWidth'))
            if lang=='ar' and w==1440:p.screenshot(path=out/'logic-ar.png')
            if lang=='zh-CN' and w==390:p.screenshot(path=out/'logic-mobile.png',full_page=True)
        p.set_viewport_size(dict(width=1440,height=900))

    assert not errors,errors
    b.close()
    print('Logic UI: wiring, cycle, incomplete states, undo/redo, 3 inputs, downloads and five locales PASS')

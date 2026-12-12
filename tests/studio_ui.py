"""Exercise the production entry, including the real picker, graph persistence and plots."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import csv,json,os

root=Path(__file__).resolve().parents[1]
out=Path(os.getenv('CYTOEDA_SHOTS',root.parent/'work'))
out.mkdir(exist_ok=True)
html=root/'dist/CytoEDA.html'
assert all(term not in html.read_text(encoding='utf8') for term in ('teaching-1','教学演示数据','扰动示例','teaching_only'))
manifest=json.loads((root/'dist/release.json').read_bytes())
assert manifest['dataset']=='logic-'+manifest['app']

with sync_playwright() as driver:
    b=driver.chromium.launch()
    p=b.new_page(offline=True,viewport={'width':1440,'height':900})
    errors=[]
    p.on('pageerror',lambda err:errors.append(str(err)))
    p.set_default_timeout(4000)
    p.goto(html.as_uri())
    q=p.locator
    def click(selector):
        q(selector).first.click()
    def check(text):
        assert text in q('.logicHUD').inner_text()
    def load_case(key):
        click('[data-case='+key+']')
    def share():
        click('.share')
        link=q('.projectDialog textarea').input_value()
        p.keyboard.press('Escape')
        return link
    def screenshot(name):
        p.screenshot(path=out/('studio-'+name+'.png'),full_page=name=='mobile')
    check('01')
    click('.pickLanguage')
    assert q('.languageOptions [role=option]').count()==5
    screenshot('languages')
    p.keyboard.press('Escape')
    q('.languagePicker').screenshot(path=out/'studio-picker.png')
    q('.pickLanguage').press('ArrowDown')
    p.keyboard.press('ArrowUp')
    p.keyboard.press('Enter')
    assert q('html').get_attribute('lang')=='en'
    for w,h in [(2716,1530),(1366,768)]:
        p.set_viewport_size(dict(width=w,height=h))
        click('.pickLanguage')
        p.wait_for_timeout(100)
        screenshot('reference-'+str(w))
        p.keyboard.press('Escape')
    click('.pickLanguage')
    click('.languageOptions [lang="zh-CN"]')
    p.mouse.click(65,35)
    assert q('#formula').input_value()=='A | B' and not q('.demo,.timeline,.launchLogic').count()
    for w,h in [(2716,1530),(1440,900),(1366,768),(1280,720)]:
        p.set_viewport_size(dict(width=w,height=h))
        p.wait_for_function("()=>matchMedia('(max-width:1280px)').matches===!!document.querySelector('.leftClosed')")
        for selector in ['.logicHUD','.snapScope','.snapMatrix','.snapPair','.languagePicker .lucide-globe']:
            box=q(selector).bounding_box()
            assert box and box['x']>=0 and box['x']+box['width']<=w and box['y']+box['height']<=h,(w,selector,box)
        assert p.evaluate('document.body.scrollWidth<=innerWidth && document.body.scrollHeight<=innerHeight')
        p.wait_for_timeout(100)
        if w>1280:
            assert abs(q('.logicRight').bounding_box()['width']/w-.334)<.01
            assert abs(q('.logicLeft').bounding_box()['width']/w-.171)<.01
        screenshot(str(w))
    click('[data-mode=logic]')
    assert q('.verification').is_visible() and q('.signals .toggleView').is_visible()
    assert q('.truth .fromTable').is_visible()
    click('.leftToggle')
    assert q('#formula').is_visible()
    p.keyboard.press('Escape')
    assert not q('#formula').is_visible()
    p.set_viewport_size(dict(width=1440,height=900))
    q('#formula').wait_for()
    click('.rightToggle')
    assert not q('.signals').is_visible()
    click('.rightToggle')
    for selector in ['.dividerHandle.left','.dividerHandle.right']:
        bar=q(selector)
        size=bar.get_attribute('aria-valuenow')
        bar.press('ArrowLeft')
        assert bar.get_attribute('aria-valuenow')!=size
        bar.press('ArrowRight')
    click('[data-tab=library]')
    q('.nodeSearch input').fill('NOR')
    assert q('.nodeShelf .part').count()==1
    q('.nodeSearch input').fill('')
    q('.inputBank input').first.press('End')
    check('11')
    click('.playSequence')
    p.wait_for_function("document.querySelector('.logicHUD').innerText.includes('00')")
    click('.share')
    assert q('.playSequence .lucide-play').count()==1
    p.keyboard.press('Escape')
    click('.flipMap button[aria-label^="10"]')
    check('10')
    click('.lights [aria-label^="01 · G1"]')
    check('01')
    click('.vectorHit[aria-label="10"]')
    check('10')
    assert q('.truth tr.active td').first.inner_text()=='10'
    click('.toggleView')
    assert q('.stateMatrix').is_visible()
    click('[aria-label="B · 输出端"]')
    click('[aria-label="Y · 输入端 1"]')
    assert '3 / 4' in q('.verification').inner_text()
    assert 'Y ← B = 0' in q('.reasonCard').inner_text()
    screenshot('rewired')
    url=share()
    assert '#logic=' in url
    fresh=b.new_page(offline=True,viewport={'width':1440,'height':900})
    fresh.goto(url)
    assert '3 / 4' in fresh.locator('.verification').inner_text()
    assert '10' in fresh.locator('.logicHUD').inner_text()
    fresh.close()
    records=root/'science'/'outputs'/manifest['app']/'logic_index.csv'
    if records.exists():
        with records.open(encoding='utf8') as f:
            cases=list(csv.DictReader(f))
        assert len(cases)==24
        for record in cases:
            p.goto(html.as_uri()+record['fragment'])
            p.wait_for_function("input=>document.querySelector('.logicHUD b')?.innerText===input",arg=record['input'])
            if q('[data-mode=logic]').count():click('[data-mode=logic]')
            p.wait_for_function("""expected=>{
                const line=document.querySelector('.truth tr.active')
                return line && line.cells[0].innerText===expected.input &&
                       line.cells[1].innerText===expected.expected &&
                       line.cells[2].innerText===expected.actual &&
                       document.querySelector('.netTools code').innerText.startsWith(expected.count+' /')
            }""",arg=dict(record,count=int(record['gates'])+len(record['input'])+1))
        p.goto(url)
        p.wait_for_function("document.querySelector('.logicHUD')?.innerText.includes('10')")
        print('24 digital record links passed')
    click('.myGraphs')
    q('.projectDialog input').fill('OR 10')
    click('.projectDialog .primary')
    assert q('.savedGraph').count()==1
    p.keyboard.press('Escape')
    load_case('xor')
    click('[data-mode=logic]')
    assert '4 / 4' in q('.verification').inner_text()
    load_case('nor')
    assert q('#formula').input_value()=='!(A | B)'
    load_case('majority')
    assert '8 / 8' in q('.verification').inner_text()
    p.reload()
    click('.myGraphs')
    click('.savedGraph button')
    check('10')
    assert '3 / 4' in q('.verification').inner_text()
    load_case('or')
    click('[data-mode=resource_constrained]')
    for locale in ['zh-CN','fr','es','en','ar']:
        q('.pickLanguage').click();q(f'.languageOptions [lang="{locale}"]').click()
        for width in [1440,1280,1024,790,390,320]:
            p.set_viewport_size(dict(width=width,height=844))
            p.wait_for_timeout(45)
            assert p.evaluate('document.body.scrollWidth<=innerWidth'),(locale,width)
            globe=q('.languagePicker .lucide-globe').bounding_box()
            box=q('.pickLanguage').bounding_box()
            assert globe and globe['width']>=16
            assert (globe['x']>box['x']+box['width']/2)==(locale=='ar')
            assert q('.snapScope h2').evaluate('(el)=>el.scrollWidth<=el.clientWidth+1'),(locale,width)
            if locale=='ar' and width==1440:screenshot('ar')
            if locale=='zh-CN' and width==390:screenshot('mobile')
        p.set_viewport_size(dict(width=1440,height=900))
    p.reload()
    assert q('html').get_attribute('dir')=='rtl'
    assert not errors,errors
    b.close()
    print('Production: default OR, globe, 5 languages, 6 widths, signals, cases, panels, local saves and links PASS')

import csv,json,re,struct
from pathlib import Path
from xml.etree import ElementTree
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
out=root.parent/'work'
out.mkdir(exist_ok=True)
with sync_playwright() as sync:
    b=sync.chromium.launch()
    p=b.new_page(viewport={'width':1366,'height':768},offline=True)
    p.set_default_timeout(4000)
    errors=[]
    p.on("pageerror",lambda e:errors.append(str(e)))
    p.goto((root/'dev-dist/CytoEDA.html').as_uri())
    q=p.locator
    def click(s):q(s).first.click()
    def check(lang):
        if lang!='zh-CN':
            text=q('body').inner_text().replace('简体中文','')
            assert not re.search('[一-龿]',text),re.findall('[一-龿]+',text)
        assert p.evaluate('document.body.scrollWidth<=innerWidth'),(lang,p.viewport_size)
    click('.analysisBtn')
    click('.heat g[aria-label^="10 ±0.2 "]')
    assert '81.00%' in q('.breakdown').inner_text()
    assert q('.hist rect').count()==20
    click('.palette')
    for kind in ['csv','json','svg-hist','svg-heat','png-hist','png-heat']:
        q('.export select').select_option(kind)
        with p.expect_download() as event:click('.export button')
        dl=event.value
        content=dl.path().read_bytes()
        if kind=='csv':
            rows=list(csv.DictReader(content.decode('utf-8-sig').splitlines()))
            assert len(rows)==800 and sum(r['status']!='PASS' for r in rows if r['input']=='10')==162
        elif kind=='json':
            record=json.loads(content)
            assert record['selected']=='10' and record['grid'][2][4]['rate']==.81
            assert sum(len(row['samples']) for row in record['results'])==800
        elif kind.startswith('png'):
            assert content[:4]==b'\x89PNG' and struct.unpack('>I',content[16:20])[0]>=1440
        else:
            assert ElementTree.fromstring(content).tag.endswith('svg') and b'CE2/' in content
        (out/('check-'+kind+'.'+kind.split('-')[0])).write_bytes(content)
    click('.palette')
    for lang in ['zh-CN','en','fr','es','ar']:
        p.set_viewport_size({'width':1366,'height':768})
        q('.pickLanguage').click();q(f'.languageOptions [lang="{lang}"]').click()
        assert q('html').get_attribute('dir')==('rtl' if lang=='ar' else 'ltr')
        assert '81.00%' in q('.breakdown').inner_text()
        check(lang)
        if lang in ['zh-CN','ar','fr']:p.screenshot(path=out/('dashboard-'+lang+'.png'),full_page=True)
        click('.analysisBtn')
        check(lang)
        click('.demo')
        check(lang)
        click('.records nav button:last-child')
        check(lang)
        p.keyboard.press('Escape')
        for w in [1280,920,390,320]:
            p.set_viewport_size({'width':w,'height':800})
            check(lang)
            click('.analysisBtn')
            check(lang)
            click('.analysisBtn')
        click('.analysisBtn')
    p.reload()
    assert q('html').get_attribute('lang')=='ar'
    assert not errors,errors
    print("5 languages, 5 screen widths, linked heatmap and 6 export forms PASS")
    b.close()

from pathlib import Path
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
(root.parent/'work').mkdir(exist_ok=True)
with sync_playwright() as driver:
    b=driver.chromium.launch()
    page=b.new_page(viewport={'width':1366,'height':768},offline=True)
    page.set_default_timeout(3000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto((root/'dev-dist/CytoEDA.html').as_uri())
    q=page.locator
    def click(css): q(css).first.click()
    click('tbody tr:nth-child(3)')
    click('.analysisBtn')
    assert '81.00%' in q('.breakdown').inner_text()
    assert '82.50%' in q('.breakdown').inner_text()
    page.screenshot(path=root.parent/'work/analysis.png')
    q('.settings select').select_option('100')
    q('.settings input[type=text]').fill('7')
    q('.settings input[type=range]').press('Home')
    assert '100.00%' in q('.breakdown').inner_text()
    click('.header-save')
    click('.save-box .primary')
    page.keyboard.press('Escape')
    page.reload()
    click('.header-save')
    click('.saved-link')
    assert q('.settings input[type=text]').input_value()=='7'
    assert q('.settings select').input_value()=='100'
    assert q('.settings input[type=range]').input_value()=='0'
    assert '100.00%' in q('.breakdown').inner_text()
    click('.modes button')
    assert '0.00%' in q('.breakdown').inner_text()
    click('[title="周期信号"]')
    assert not q('.analysisBtn').count() and q('.chart').is_visible()
    click('.bar .reset')
    click('.analysisBtn')
    for width,height in [(1440,900),(1280,720),(980,720),(390,844),(320,640)]:
        page.set_viewport_size({'width':width,'height':height})
        assert page.evaluate('document.body.scrollWidth<=innerWidth'),width
        if width==390:page.screenshot(path=root.parent/'work/stats-mobile.png',full_page=True)
    assert not errors,errors
    print('Analysis and saved configurations PASS')
    b.close()

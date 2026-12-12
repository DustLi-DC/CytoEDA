"""Exercise the bundled HTML with no network access, including storage failures."""
from pathlib import Path
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
url=(root/"dev-dist/CytoEDA.html").as_uri()
out=root.parent/'work'
out.mkdir(exist_ok=True)
with sync_playwright() as sync:
    b=sync.chromium.launch()
    context=b.new_context(offline=True,viewport={"width":1440,"height":900})
    p=context.new_page()
    p.set_default_timeout(3600)
    errors=[]
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.goto(url)
    q=p.locator
    def click(selector):
        q(selector).first.click()
    def close():
        p.keyboard.press("Escape")
        q('.records').wait_for(state='detached')
    def tab(name):
        p.get_by_role("button",name=name,exact=True).last.click()
    def shot(name):
        p.screenshot(path=out/(name+'.png'))
    shot('desktop2')
    click('tbody tr:nth-child(3)')
    click('.demo')
    assert '0.57' in q('.record-table').inner_text()
    assert 'cases[0].end[2]' in q('.record-table').inner_text()
    shot('source')
    p.evaluate("Object.defineProperty(navigator, 'clipboard', {value:undefined})")
    click('.copyline button')
    assert '/C01/10/demo/75' in q('.copyline textarea').input_value()
    click('.records summary')
    assert q('.digest').count()==4
    tab('文献背景')
    assert '45 / 60' in q('.paper').inner_text() and '92%' in q('.paper').inner_text()
    assert q('.paper a').last.get_attribute('href').endswith('science.aac7341')
    shot('paper')
    tab('我的场景')
    q('#sceneName').fill('OR · 灰区复核')
    click('.save-box .primary')
    assert q('.stored').count()==1
    code=p.evaluate("JSON.parse(localStorage.getItem('cytoeda:scenes:1'))[0].code")
    q('#sceneName').fill('OR · 末帧复核')
    click('.save-box .primary')
    assert q('.stored').count()==1
    shot('saved')
    close()
    p.reload()
    click('[title="周期信号"]')
    click('.demo')
    assert q('.record-table>div').count()==2
    close()
    click('.header-save')
    q('input[type=search]').fill('没有这个案例')
    assert q('.stored').count()==0
    q('input[type=search]').fill('10')
    click('.saved-link')
    assert '0.57' in q('.details').inner_text()
    click('.reset')
    click('.header-save')
    for token,reason in [(code.replace('teaching-1','teaching-2'),'缺少'),(code+'0','无效'),(code[:12],'不完整')]:
        q('[aria-label="场景定位码"]').fill(token)
        click('.records .reset')
        assert reason in q('.warn').inner_text()
    q('[aria-label="场景定位码"]').fill(code)
    click('.records .reset')
    assert '0.57' in q('.details').inner_text()
    click('.header-save')
    click('[title=删除场景]')
    tab('取消')
    assert q('.stored').count()==1
    click('[title=删除场景]')
    tab('确认删除')
    assert q('.stored').count()==0
    close()
    for width,height in [(1280,720),(390,844),(320,640)]:
        p.set_viewport_size({'width':width,'height':height})
        if width==390: shot('mobile2')
        click('.demo')
        if width==390: shot('source-mobile')
        for name in ['读数来源','我的场景','文献背景']:
            tab(name)
            assert p.evaluate('document.body.scrollWidth<=innerWidth')
            assert p.evaluate("document.querySelector('.record-scroll').scrollWidth<=document.querySelector('.record-scroll').clientWidth")
        close()
    p.evaluate("localStorage.setItem('cytoeda:scenes:1','not-json')")
    click('.header-save')
    assert q('.save-box .primary').is_disabled()
    assert p.evaluate("localStorage.getItem('cytoeda:scenes:1')")=='not-json'
    close()
    p.evaluate("Object.defineProperty(window,'localStorage',{get:()=>{throw Error('blocked')}})")
    click('.header-save')
    assert q('.save-box .primary').is_disabled()
    assert '不可用' in q('.warn').inner_text()
    assert not errors,errors
    print('Record flows passed (offline)')
    b.close()

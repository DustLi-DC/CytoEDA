"""Run after npm run build with Python Playwright and Chromium installed."""
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as driver:
    browser = driver.chromium.launch()
    page = browser.new_page(viewport={"width":1440, "height":900})
    page.set_default_timeout(4000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.goto((Path(__file__).resolve().parents[1] / "dev-dist/CytoEDA.html").as_uri())
    q = page.locator
    def click(selector):
        q(selector).first.click()
    def check(selector, text):
        assert text in q(selector).first.inner_text(), (selector, text)
    check('.summary', '3 / 4')
    click('tbody tr:nth-child(3)')
    check('.details', '未通过')
    check('.details', '0.57')
    click('.modes button:first-child')
    check('.summary', '4 / 4')
    click('[aria-label="切换输入 B"]')
    check('.metrics', '1 1')
    for i, title in enumerate(['OR','NOR','XOR','周期']):
        q('.example').nth(i).click()
        check('h1', title)
        assert q('tbody tr').count() == (4 if i < 3 else 5)
    click('tbody tr:first-child')
    check('.timeline','0 / 100')
    click('.primary')
    page.wait_for_function("Number(document.querySelector('.timeline input').value)>0")
    click('.play')
    click('.reset')
    click('[title="放大"]')
    check('.zoom','110%')
    click('[title="放大画布"]')
    assert q('.expanded').count() == 1
    page.keyboard.press("Escape")
    assert q('.expanded').count() == 0
    click('[title="居中适配"]')
    check('.zoom','100%')
    click('.guideBtn')
    assert q('dialog[open]').is_visible()
    page.keyboard.press("Escape")
    click('.desktop')
    assert q('.collapsed').count() == 1
    for width,height in [(1440,900),(1366,768),(1280,720),(1024,650),(900,790),(390,844)]:
        page.set_viewport_size({'width':width,'height':height})
        page.wait_for_timeout(120)
        dims=page.evaluate('() => [document.body.scrollWidth, document.body.scrollHeight]')
        print(width,height,dims)
        assert dims[0] <= width
        if width>=1280:
            assert dims[1] <= height
    click('header .mobile')
    click('[title="NOR 单门"]')
    check('h1','NOR')
    assert not errors, errors
    print('UI smoke PASS')
    browser.close()

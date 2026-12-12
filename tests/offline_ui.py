"""Exercise an actual service worker on a local secure context, in an isolated site."""
from pathlib import Path
from functools import partial
from threading import Thread
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from tempfile import TemporaryDirectory
import shutil
from playwright.sync_api import sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass


root=Path(__file__).resolve().parents[1]
with TemporaryDirectory() as directory, sync_playwright() as driver:
    site=Path(directory)/'cyto'
    shutil.copytree(root/'dist',site)
    with ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=directory)) as host:
        Thread(target=host.serve_forever,daemon=True).start()
        browser=driver.chromium.launch()
        context=browser.new_context()
        page=context.new_page()
        page.set_default_timeout(6000)
        url=f'http://127.0.0.1:{host.server_port}/cyto/'
        page.goto(url)
        page.wait_for_function('Boolean(navigator.serviceWorker.controller)')
        page.locator('.snapMatrix tbody tr').nth(2).click()
        page.locator('.share').click()
        link=page.locator('.projectDialog textarea').input_value()
        context.set_offline(True)
        page.goto('about:blank')
        page.goto(link)
        page.wait_for_function("document.querySelector('.logicHUD')?.innerText.includes('10')")
        assert page.locator('.snapScope[data-input="10"] .ssaTrace').count()==15
        page.locator('[data-case=xor]').click()
        assert page.locator('.snapScope[data-preset=xor]').is_visible()
        assert page.locator('.unit64').count()==64
        assert page.evaluate("caches.keys().then(keys=>keys.length)") == 1
        context.set_offline(False)
        # A malformed asset must prevent installation in an empty browser profile.
        asset=next((site/'assets').glob('*.css'))
        asset.write_text('/* changed */',encoding='utf-8')
        clean=browser.new_page()
        clean.goto(url)
        rejected=clean.evaluate("""async()=>{
          const reg=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'})
          const w=reg.installing
          if(!w)return !reg.active
          return new Promise(resolve=>{w.onstatechange=()=>{
            if(['redundant','activated'].includes(w.state))resolve(w.state==='redundant')
          }})
        }""")
        assert rejected and clean.evaluate("caches.keys().then(keys=>keys.length)") == 0
        browser.close()
        host.shutdown()
        print('Offline URL restore and integrity rejection PASS')

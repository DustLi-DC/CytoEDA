"""Local browser timing with throttled networking. Does not measure a cloud VM."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
import json,statistics,os
from functools import partial

root=Path(__file__).resolve().parents[1]
compressed=os.getenv('CYTOEDA_GZIP')=='1'
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
    def send_head(self):
        if compressed and 'gzip' in self.headers.get('Accept-Encoding',''):
            name=self.translate_path('/index.html' if self.path=='/' else self.path)
            artifact=Path(name+'.gz')
            if artifact.is_file():
                self.send_response(200)
                self.send_header('Content-Type',self.guess_type(name))
                self.send_header('Content-Encoding','gzip')
                self.send_header('Content-Length',str(artifact.stat().st_size))
                self.end_headers()
                return artifact.open('rb')
        return super().send_head()
    def end_headers(self):
        self.send_header("Cache-Control","public,max-age=3600,immutable" if self.path.startswith("/assets/") else "no-store")
        super().end_headers()

with ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(root/'dist'))) as server,sync_playwright() as pw:
    Thread(target=server.serve_forever,daemon=True).start()
    b=pw.chromium.launch()
    result={'version':json.loads((root/'package.json').read_text())['version'],'chromium':b.version,'viewport':[1366,768],
        'server':'loopback static, '+('gzip' if compressed else 'uncompressed'),
        'bps':3000000,'latencyMS':40,'cold':[],'warm':[]}
    for i in range(5):
        context=b.new_context(viewport={'width':1366,'height':768},service_workers='block')
        p=context.new_page()
        c=context.new_cdp_session(p)
        c.send('Network.enable')
        c.send('Network.clearBrowserCache')
        c.send('Network.emulateNetworkConditions',dict(offline=False,latency=40,downloadThroughput=375000,uploadThroughput=375000))
        for key in ['cold','warm']:
            p.goto('http://127.0.0.1:%s/'%server.server_port)
            p.locator('.snapMatrix tbody tr').nth(2).click()
            p.wait_for_function("document.querySelector('.logicHUD')?.innerText.includes('10') && document.querySelector('.snapScope')?.dataset.input==='10'")
            elapsed=p.evaluate('Math.round(performance.now())')
            result[key].append(elapsed)
            if key=='cold':
                result['bodyBytes']=p.evaluate("""performance.getEntries()
                    .filter(r=>r.entryType==='navigation'||['link','script'].includes(r.initiatorType))
                    .reduce((sum,r)=>sum+r.encodedBodySize,0)""")
        context.close()
    result['serviceWorkers']='blocked for HTTP cache benchmark'
    for key in ['cold','warm']:result[key+'Median']=statistics.median(result[key])
    b.close()
    server.shutdown()
print(result)
if os.getenv('CYTOEDA_TIMINGS'):
    Path(os.environ['CYTOEDA_TIMINGS']).write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')

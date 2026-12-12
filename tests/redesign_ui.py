"""End-to-end Playwright verification & screenshot capture for redesigned CytoEDA-UI."""
from __future__ import annotations

from pathlib import Path
import socket
import sys
import threading
import time

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from playwright.sync_api import sync_playwright
import uvicorn

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT.parent / "work" / "redesign"
OUT.mkdir(parents=True, exist_ok=True)
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend import main as backend_main


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _combined_app() -> FastAPI:
    wrapper = FastAPI(lifespan=backend_main.lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    for route in backend_main.app.routes:
        wrapper.router.routes.append(route)
    wrapper.mount("/", StaticFiles(directory=str(ROOT / "dist"), html=True), name="static")
    return wrapper


def run() -> None:
    port = _free_port()
    server = uvicorn.Server(uvicorn.Config(_combined_app(), host="127.0.0.1", port=port, log_level="error"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + 10.0
    while not server.started and time.monotonic() < deadline:
        time.sleep(0.05)
    assert server.started

    errors: list[str] = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            p = browser.new_page(viewport={"width": 1440, "height": 900})
            p.on("pageerror", lambda e: errors.append(str(e)))
            p.set_default_timeout(20000)
            q = p.locator

            # 1. Online default OR workbench
            p.goto(f"http://127.0.0.1:{port}/")
            q(".scopeBlock").wait_for()
            assert p.evaluate("document.body.scrollWidth <= innerWidth")
            p.screenshot(path=OUT / "redesign-or-overview.png")

            # 2. XOR: Scope + Full-Sample Histogram tab & Expanded Heatmap + Inline Inspector tab
            q('[data-case="xor"]').click()
            q(".matrixBay tbody tr").nth(2).click()  # input 10 (FAIL: gray_zone)
            q('[data-deck-tab="scope"]').click()
            q(".histBlock").wait_for()
            p.screenshot(path=OUT / "redesign-xor-hist.png")

            q('[data-deck-tab="heatmap"]').click()
            q('.heatMatrix button[data-cell="5-5"]').click()
            q(".cellInspector .edaBadge").wait_for()
            p.screenshot(path=OUT / "redesign-xor-heat.png")

            # 3. Extension A (Repressilator) & Extension B (RegulonDB FFL)
            q('[data-case="repressilator"]').click()
            q(".repPlot").wait_for()
            p.screenshot(path=OUT / "redesign-repressilator.png")

            q('[data-case="regulondb"]').click()
            q(".rdbTablePanel").wait_for()
            p.screenshot(path=OUT / "redesign-regulondb.png")

            # 4. Live custom 3-input (A & B) | C: Auto-allocate + Live Simulate + Cancel
            q('[data-case="or"]').click()
            q('[data-rail="synth"]').click()
            if not q("#formula").is_visible():
                q('[data-rail="synth"]').click()
            q(".exampleChips button", has_text="(A & B) | C").click()
            p.wait_for_function("() => document.querySelector('#formula')?.value === '(A & B) | C'")

            q("select[data-allocate-strategy]").select_option("resource_aware_sa")
            q("button.allocateParts").click()
            q(".allocTelemetry").wait_for()
            badges = q(".partBadge").evaluate_all("els => els.map(e => e.dataset.part)")
            assert len(badges) == 3, badges

            # Switch to params rail, pick N=50, run live simulation
            q('[data-rail="params"]').click()
            q('button[data-repeats="50"]').click()
            q("button.runLiveBtn").click()
            q('.scopeBlock[data-live="true"]').wait_for(timeout=30000)
            assert q(".matrixBay tbody tr").count() == 8
            assert q(".unit64").count() == 50
            p.screenshot(path=OUT / "redesign-live-abc.png")

            # Cancel test
            q('button[data-repeats="200"]').click()
            q("button.runLiveBtn").click()
            q("button.cancelLiveBtn").wait_for(timeout=5000)
            q("button.cancelLiveBtn").click()
            p.wait_for_function("() => !document.querySelector('button.cancelLiveBtn')")

            # 5. 5 languages + Arabic RTL + Mobile 390px
            q('[data-case="or"]').click()
            for loc in ("zh-CN", "en", "fr", "es", "ar"):
                q(".pickLanguage").click()
                q(f'.languageOptions [lang="{loc}"]').click()
                p.wait_for_timeout(40)
                assert p.evaluate("document.body.scrollWidth <= innerWidth"), loc
                assert q("html").get_attribute("dir") == ("rtl" if loc == "ar" else "ltr")
                if loc == "ar":
                    p.screenshot(path=OUT / "redesign-ar.png")

            q(".pickLanguage").click()
            q('.languageOptions [lang="zh-CN"]').click()
            p.set_viewport_size({"width": 390, "height": 844})
            p.wait_for_timeout(60)
            assert p.evaluate("document.body.scrollWidth <= innerWidth"), "mobile overflow"
            p.screenshot(path=OUT / "redesign-mobile.png", full_page=True)

            # 6. Offline standalone file:// degradation, Majority Digital Logic mode & OfflineNotice modal check
            off = browser.new_page(offline=True, viewport={"width": 1440, "height": 900})
            off.on("pageerror", lambda e: errors.append(str(e)))
            off.goto((ROOT / "dist/CytoEDA.html").as_uri())
            off.locator(".offlineAction").wait_for()
            off.locator(".scopeBlock").wait_for()
            # Verify Majority (Digital Logic Bay: Signals, Truth Table, Diagnostics FlipMap + Lights, Reason)
            off.locator('[data-case="majority"]').click()
            off.locator(".logicBay .flipMap").wait_for()
            f_box = off.locator(".logicBay .flipMap").bounding_box()
            assert f_box and f_box["height"] > 120, f"FlipMap collapsed: {f_box}"
            off.locator(".logicBay .toggleView").click()
            off.wait_for_timeout(80)
            off.screenshot(path=OUT / "redesign-majority-logic.png")

            off.locator('[data-case="xor"]').click()
            off.locator(".offlineAction").click()
            off.locator(".offlineNotice").wait_for()
            t_box = off.locator("#offlineTitle").bounding_box()
            x_box = off.locator(".offlineNotice .dialogCloseBtn").bounding_box()
            assert t_box and x_box and x_box["x"] > t_box["x"] + t_box["width"], (t_box, x_box)
            assert abs(x_box["y"] - t_box["y"]) < 14, (t_box, x_box)
            off.screenshot(path=OUT / "redesign-offline-modal.png")
            off.locator(".offlineNotice .dialogCloseBtn").click()
            off.close()

            assert not errors, errors
            browser.close()
    finally:
        server.should_exit = True
        thread.join(timeout=5)

    print("Redesigned CytoEDA-UI E2E (OR/XOR/Hist/Heat/Repressilator/RegulonDB/Live (A&B)|C/Cancel/5-lang/RTL/Mobile/Offline) PASS")


if __name__ == "__main__":
    run()

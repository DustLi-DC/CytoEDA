"""End-to-end Playwright test for live /api/v1/allocate & /api/v1/simulate wiring.

Serves the built production `dist/` alongside the real FastAPI `backend.main.app`
on a single local HTTP origin, then verifies:
  1. Custom 3-input expression `(A & B) | C` synthesis + real `/api/v1/allocate`
     showing real Cello UCF gate badges on canvas node cards.
  2. Live parameter controls (`L_bg`, `c_scale`, `omega`, `N=50`) + real `/api/v1/simulate`
     updating the dual-track oscilloscope, 8-row truth matrix, and dark-field unit viewport.
  3. AbortController cancel button during an active simulation.
  4. Five-language switching + Arabic RTL without overflow or runtime errors.
"""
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
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend import main as backend_main


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _build_combined_app() -> FastAPI:
    wrapper = FastAPI(lifespan=backend_main.lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    # Reuse all /api/v1/* routes from backend.main.app
    for route in backend_main.app.routes:
        wrapper.router.routes.append(route)
    wrapper.mount("/", StaticFiles(directory=str(ROOT / "dist"), html=True), name="static")
    return wrapper


def run_test() -> None:
    port = _free_port()
    app = _build_combined_app()
    config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error")
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    deadline = time.monotonic() + 10.0
    while not server.started and time.monotonic() < deadline:
        time.sleep(0.05)
    assert server.started, "Uvicorn test server failed to start"

    errors: list[str] = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            page = browser.new_page(viewport={"width": 1440, "height": 900})
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.set_default_timeout(20000)

            page.goto(f"http://127.0.0.1:{port}/")
            q = page.locator

            # Online mode must show live run button (not offline action)
            q(".runLiveBtn").wait_for()
            assert q(".offlineAction").count() == 0

            # Switch to left synthesizer tab and compile custom 3-input expression (A & B) | C
            q("[data-tab=synth]").click()
            q(".examples button", has_text="(A & B) | C").click()
            page.wait_for_function("() => document.querySelector('#formula')?.value === '(A & B) | C'")

            # Adjust live parameters: L_bg=1.2, c_scale=2.0, omega=40, N=50
            q('input[data-param="l_bg"]').evaluate("""(el) => {
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '1.2');
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
            }""")
            q('input[data-param="c_scale"]').evaluate("""(el) => {
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '2');
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
            }""")
            q('button[data-repeats="50"]').click()
            assert q('button[data-repeats="50"]').get_attribute("aria-pressed") == "true"

            # 1. Auto-allocate real UCF parts via POST /api/v1/allocate
            q("select[data-allocate-strategy]").select_option("resource_aware_sa")
            q("button.allocateParts").click()
            q(".allocSummary").wait_for()
            part_badges = q(".partBadge").evaluate_all("els => els.map(e => e.dataset.part)")
            assert len(part_badges) == 3, f"Expected 3 UCF part badges on canvas, got {part_badges}"
            assert all("_" in pid for pid in part_badges), f"Unexpected part IDs: {part_badges}"

            # 2. Run live simulation via POST /api/v1/simulate
            q("button.runLiveBtn").click()
            q('.snapScope[data-live="true"]').wait_for(timeout=30000)

            assert q(".snapMatrix tbody tr").count() == 8
            assert q(".snapScope .odeTrace").count() == 1
            assert q(".snapScope .ssaTrace").count() == 15
            assert q(".unit64").count() == 50

            # Click input row '111' (index 7) and verify synchronized HUD + scope
            q(".snapMatrix tbody tr").nth(7).click()
            assert q(".logicHUD b").inner_text() == "111"
            assert q(".snapScope").get_attribute("data-input") == "111"

            # 3. Verify AbortController cancel button cleanly aborts an in-flight request
            q('button[data-repeats="200"]').click()
            q("button.runLiveBtn").click()
            q("button.cancelLiveBtn").wait_for(timeout=5000)
            q("button.cancelLiveBtn").click()
            page.wait_for_function("() => !document.querySelector('button.cancelLiveBtn')")
            assert "取消" in q(".logicNote").inner_text()

            # 4. Verify 5-language switching & Arabic RTL with zero horizontal overflow
            for locale in ("zh-CN", "en", "fr", "es", "ar"):
                q(".pickLanguage").click()
                q(f'.languageOptions [lang="{locale}"]').click()
                page.wait_for_timeout(40)
                assert page.evaluate("document.body.scrollWidth <= innerWidth"), (locale,)
                assert q("html").get_attribute("dir") == ("rtl" if locale == "ar" else "ltr")

            assert not errors, f"Page errors detected: {errors}"
            browser.close()
    finally:
        server.should_exit = True
        thread.join(timeout=5)

    print("Live compute E2E ((A & B) | C allocate + simulate + cancel + 5 locales/RTL) PASS")


if __name__ == "__main__":
    run_test()

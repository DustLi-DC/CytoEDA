"""Dedicated 6-point Playwright audit verifying every P0 & P1 fix from 审阅报告.md."""
from __future__ import annotations

import csv
import io
import json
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
OUT = ROOT.parent / "work" / "review_fixes"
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
            ctx = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
            p = ctx.new_page()
            p.on("pageerror", lambda e: errors.append(str(e)))
            p.set_default_timeout(25000)
            q = p.locator

            # --- P1-6 & P0-1: Oscilloscope SSA Mean Curve + Valid-only Histogram ---
            p.goto(f"http://127.0.0.1:{port}/")
            q(".scopeBlock").wait_for()
            assert q(".scopeBlock .ssaMeanTrace").count() == 1
            mean_pts = q(".scopeBlock .ssaMeanTrace").get_attribute("points") or ""
            assert len(mean_pts.split()) >= 10, "SSA mean curve missing points"

            q('[data-case="xor"]').click()
            q(".matrixBay tbody tr").nth(2).click()  # input 10
            q('[data-deck-tab="scope"]').click()
            q(".histBlock").wait_for()
            h_tot = int(q(".histBlock").get_attribute("data-hist-total"))
            h_val = int(q(".histBlock").get_attribute("data-ssa-valid"))
            h_pln = int(q(".histBlock").get_attribute("data-ssa-planned"))
            assert h_tot == h_val and h_pln == 200, f"Histogram mismatch: tot={h_tot} val={h_val} pln={h_pln}"
            p.screenshot(path=OUT / "audit-hist.png")
            print(f"P0-1 & P1-6 PASS: XOR RC '10' hist_total={h_tot} == ssa_valid={h_val} / planned={h_pln}, SSA mean curve rendered")

            # --- P1-4: Simulation Verdict CSV + Full Run Config JSON ---
            q(".edaMenu summary").click()
            with p.expect_download() as dl_csv:
                q('[data-export="sim-csv"]').click()
            csv_text = dl_csv.value.path().read_text(encoding="utf-8-sig")
            rows = list(csv.DictReader(io.StringIO(csv_text)))
            assert len(rows) == 4
            row10 = next(r for r in rows if r["input_key"] == "10")
            assert row10["status"] == "FAIL" and row10["reason"] == "gray_zone"
            assert row10["data_origin"] == "precomputed_snapshot" and int(row10["ssa_planned"]) == 200
            assert float(row10["wilson95_high"]) > float(row10["wilson95_low"])

            q(".edaMenu summary").click()
            with p.expect_download() as dl_json:
                q('[data-export="run-json"]').click()
            run_doc = json.loads(dl_json.value.path().read_text(encoding="utf-8"))
            assert run_doc["schema"] == "cytoeda.run/1"
            assert run_doc["app_version"] == "0.8.1"
            assert run_doc["preset_id"] == "xor"
            assert len(run_doc["truth_matrix"]) == 4
            assert run_doc["permalink"].startswith(f"http://127.0.0.1:{port}/#logic=")
            print("P1-4 PASS: Simulation CSV matches VerdictMatrix (FAIL/gray_zone + Wilson95) & run JSON complete")

            # --- P0-3: Full Scene Permalink Fidelity ---
            q('[data-case="or"]').click()
            q('[data-mode="ideal"]').click()
            q(".matrixBay tbody tr").nth(2).click()  # input 10
            q('[data-deck-tab="heatmap"]').click()
            q('[data-cell="10-10"]').click()
            # Set time to 600 min via range input
            q(".stageDock input[type=range]").fill("600")
            q(".stageDock input[type=range]").dispatch_event("change")
            q(".share").click()
            q(".edaDialog textarea").wait_for()
            permalink = q(".edaDialog textarea").input_value()
            q(".edaDialog .dialogCloseBtn").click()

            # Open permalink in a completely fresh browser context
            ctx2 = browser.new_context(viewport={"width": 1440, "height": 900})
            p2 = ctx2.new_page()
            p2.on("pageerror", lambda e: errors.append(str(e)))
            p2.goto(permalink)
            p2.locator('[data-deck-tab="heatmap"][aria-selected="true"]').wait_for()
            assert p2.locator('[data-mode="ideal"][aria-pressed="true"]').count() == 1
            assert p2.locator(".matrixBay tbody tr.active .rowKeyBtn").inner_text().strip() == "10"
            assert p2.locator('[data-cell="10-10"].activeCell').count() == 1
            assert "600" in p2.locator(".stageDock").inner_text()
            p2.screenshot(path=OUT / "audit-restored.png")
            ctx2.close()
            print("P0-3 PASS: Permalink restored OR + ideal + input 10 + t=600 + heatmap tab + cell (10,10)")

            # --- P0-2: Heatmap Cell Source Clarity & Live Load Synchronization ---
            assert q('.cellInspector[data-synced="false"]').count() == 1
            assert q(".cellDiffNote").is_visible()
            # Click failed input 01 inside inspector -> focuses input 01
            q(".failItemBtn").first.click()
            assert q(".matrixBay tbody tr.active .rowKeyBtn").inner_text().strip() == "01"
            # Click "Load & simulate this cell" -> live simulates L_bg=4, c_scale=10
            q(".loadGridCellBtn").click()
            q('.cellInspector[data-synced="true"]').wait_for(timeout=25000)
            assert q('.matrixBay[data-source="live"][data-lbg="4"][data-cscale="10"]').count() == 1
            assert q(".matrixBay .edaBadge.FAIL").count() >= 1
            p.screenshot(path=OUT / "audit-heat-synced.png")
            print("P0-2 PASS: Grid cell (4, 10) loaded live -> matrix & inspector synced with FAIL verdicts")

            # --- P1-5: 1366x768 & 1280x720 Zero Internal Overflow in Overview ---
            for vw, vh, fname in [(1366, 768, "audit-1366.png"), (1280, 720, "audit-1280.png")]:
                pv = browser.new_page(viewport={"width": vw, "height": vh})
                pv.on("pageerror", lambda e: errors.append(str(e)))
                pv.goto(f"http://127.0.0.1:{port}/")
                pv.locator(".scopeBlock").wait_for()
                overflow = pv.evaluate("""() => {
                    const el = document.querySelector('.deckUpper');
                    return {
                        deckOverflow: el ? (el.scrollHeight - el.clientHeight) : -1,
                        pageHOverflow: document.body.scrollWidth - window.innerWidth,
                    };
                }""")
                pv.screenshot(path=OUT / fname)
                print(f"P1-5 {vw}x{vh}: deckOverflow={overflow['deckOverflow']}px, pageHOverflow={overflow['pageHOverflow']}px")
                assert overflow["pageHOverflow"] <= 0, f"{vw}x{vh} horizontal overflow: {overflow}"
                assert overflow["deckOverflow"] <= 4, f"{vw}x{vh} deckUpper vertical overflow: {overflow}"
                pv.close()

            # --- Oscilloscope drag stability: 0px width shift on heatmap below ---
            q('[data-case="or"]').click()
            q('[data-deck-tab="overview"]').click()
            q(".stageDock input[type=range]").fill("0")
            q(".stageDock input[type=range]").dispatch_event("change")
            w_t0 = q(".compactHeat .heatMatrix").bounding_box()["width"]
            q(".stageDock input[type=range]").fill("495")
            q(".stageDock input[type=range]").dispatch_event("change")
            w_t495 = q(".compactHeat .heatMatrix").bounding_box()["width"]
            deck_h_ov = p.evaluate("document.querySelector('.deckUpper').scrollWidth - document.querySelector('.deckUpper').clientWidth")
            assert abs(w_t495 - w_t0) < 0.5 and deck_h_ov <= 0, f"Drag shift: {w_t0} -> {w_t495}, hOv={deck_h_ov}"
            print(f"DRAG STABILITY PASS: heatmap width {w_t0:.1f}px -> {w_t495:.1f}px, hOverflow={deck_h_ov}px")

            # --- Guide & About full dedicated pages ---
            q("[data-guide-btn]").click()
            q(".docWorkspace").wait_for()
            p.screenshot(path=OUT / "audit-guide-page.png")
            q(".extHeader button").first.click()
            q("[data-about-btn]").click()
            q(".docWorkspace").wait_for()
            p.screenshot(path=OUT / "audit-about-page.png")
            q(".extHeader button").first.click()
            print("GUIDE & ABOUT PAGES PASS")

            # --- Incomplete circuit guard (no [object Object]) ---
            q('[data-case="majority"]').click()
            q('.logicNode[data-id="G1"]').click()
            p.keyboard.press("Delete")
            q(".runLiveBtn").click()
            q(".stageAlert.warning").wait_for()
            alert_txt = q(".stageAlert.warning").inner_text()
            assert "[object Object]" not in alert_txt and "未接通" in alert_txt, f"Bad alert: {alert_txt}"
            print(f"INCOMPLETE GUARD PASS: '{alert_txt.strip()}'")

            ctx.close()
            browser.close()
    finally:
        server.should_exit = True
        thread.join(timeout=5)

    assert not errors, f"Console/Page errors: {errors}"
    print("ALL 6 REVIEW AUDIT CHECKS PASS")


if __name__ == "__main__":
    run()

"""End-to-end Playwright verification & screenshots for CytoEDA Open Workbench v2 capabilities."""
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
OUT = ROOT.parent / "work" / "v2"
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

            # 1. Double-click gate -> Gate Biophysical Inspector + manual part swap + parameter override
            p.goto(f"http://127.0.0.1:{port}/")
            q(".scopeBlock").wait_for()
            q('.logicNode[data-id="G2"]').dblclick()
            q(".hillPlot").wait_for()
            q("[data-gate-part-select]").select_option("E1_BetI")
            q('[data-gate-override="ymax"]').fill("5.2")
            assert (q('.partBadge[data-part="E1_BetI"]').text_content() or "").endswith("*")
            p.screenshot(path=OUT / "v2-gate-inspector.png")
            print("V2-1 PASS: Gate Inspector (Hill+Tox SVG, manual E1_BetI swap, ymax override *)")

            # 2. Live Bottleneck Diagnosis + SBOL Construct Blueprint + BOM CSV
            q('[data-case="xor"]').click()
            q('[data-deck-tab="diagnose"]').click()
            q("[data-run-diagnose]").click()
            q(".diagKpiGrid").wait_for(timeout=20000)
            assert q(".sensRow").count() >= 5
            assert q(".sbolRow").count() == 5
            with p.expect_download() as dl_bom:
                q("[data-export-bom]").click()
            bom_txt = dl_bom.value.path().read_text(encoding="utf-8-sig")
            assert "ucf_part_id" in bom_txt and "G5" in bom_txt
            p.screenshot(path=OUT / "v2-diagnose-sbol.png")
            print("V2-2 PASS: XOR Live Bottleneck Diagnosis + Toxicity + SBOL Blueprint + BOM CSV")

            # 3. Custom Circuit (A & B) | C Live 2D Parameter Sweep
            q('[data-rail="synth"]').click()
            q('.exampleChips button', has_text="(A & B) | C").click()
            q(".runLiveBtn").click()
            q('.scopeBlock[data-live="true"]').wait_for(timeout=25000)
            q('[data-deck-tab="heatmap"]').click()
            q("[data-run-sweep]").click()
            q('[data-cell="3-3"]').wait_for(timeout=25000)
            assert q(".heatMatrix button").count() == 49
            q('[data-cell="3-3"]').click()
            p.screenshot(path=OUT / "v2-custom-sweep.png")
            print("V2-3 PASS: Custom 3-Var (A & B) | C Live 7x7 2D Parameter Sweep")

            # 4. Canvas CAD Quick-Add Gate + Wire Click Disconnect
            before_nodes = q(".logicNode").count()
            q('[data-quick-add="NOR"]').click()
            assert q(".logicNode").count() == before_nodes + 1
            before_wires = q(".wireGroup").count()
            q(".wireHit").first.click(force=True)
            assert q(".wireGroup").count() == before_wires - 1
            print("V2-4 PASS: Canvas CAD quick +NOR & click-wire disconnect")

            # 5. Live Repressilator + Phase-Space Limit Cycle Portrait
            q('[data-case="repressilator"]').click()
            q("[data-run-rep-live]").click()
            q(".repPhasePanel svg polyline").first.wait_for(timeout=15000)
            p.screenshot(path=OUT / "v2-repressilator-live.png")
            print("V2-5 PASS: Live Repressilator + R1-R2 Phase Portrait")

            # 6. Live RegulonDB E. coli K-12 Subnetwork Explorer (Fur)
            q('[data-case="regulondb"]').click()
            q("[data-regulon-seed]").fill("Fur")
            q("[data-run-regulon]").click()
            q(".feedbackStrip").wait_for(timeout=15000)
            assert "Fur" in q(".rdbGrid").inner_text()
            p.screenshot(path=OUT / "v2-regulon-fur.png")
            print("V2-6 PASS: Live RegulonDB Fur Subnetwork + FFLs + Feedback Loops")

            ctx.close()
            browser.close()
    finally:
        server.should_exit = True
        thread.join(timeout=5)

    assert not errors, f"Page errors: {errors}"
    print("ALL 6 WORKBENCH V2 E2E CHECKS PASS")


if __name__ == "__main__":
    run()

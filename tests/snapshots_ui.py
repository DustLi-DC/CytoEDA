"""Compare the offline production UI against every two-input snapshot and mode."""
import json
import math
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
source = root / 'backend/data/precomputed'
shots = Path(os.environ['CYTOEDA_SHOTS']) if 'CYTOEDA_SHOTS' in os.environ else None


def examine_lines(lines, times, values, ceiling):
    assert len(lines) == len(values)
    for line, vector in zip(lines, values):
        points = [tuple(map(float, p.split(','))) for p in line.split()]
        assert len(points) == len(vector) == len(times)
        for (x, y), t, v in zip(points, times, vector):
            assert abs(x - (37 + 369*t/600)) < .0051
            assert abs(y - (166 - 150*v/ceiling)) < .0051


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    p = browser.new_page(offline=True, viewport={'width': 1440, 'height': 900})
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.set_default_timeout(3500)
    p.goto((root / 'dist/CytoEDA.html').as_uri())
    q = p.locator
    q('.timeBar input').press('Home')
    assert q('.timeCursor').get_attribute('data-time') == '0'
    snapshot = json.loads((source/'or.json').read_bytes())
    frames = snapshot['unit_frames_64']['resource_constrained']['01']
    for index, minute in enumerate(snapshot['unit_frame_times']):
        p.locator('.timeBar input').evaluate("""(bar, t)=>{
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(bar, t)
            bar.dispatchEvent(new Event('input',{bubbles:true}))
        }""", minute)
        assert float(q('.snapUnits svg').get_attribute('data-frame')) == minute
        assert q('.unit64').evaluate_all('units=>units.map(u=>Number(u.dataset.value))') == [
            unit[index] for unit in frames]
    q('.timeBar input').press('Home')
    q('.playSequence').click()
    p.wait_for_function("Number(document.querySelector('.timeCursor').dataset.time)>=30")
    q('.playSequence').click()
    q('.timeBar input').press('End')
    assert q('.snapUnits svg').get_attribute('data-frame') == '600'
    q('.snapScope svg[role=img]').click()
    assert 0 < int(q('.timeCursor').get_attribute('data-time')) < 600
    q('.timeBar input').press('End')
    q('.timeBar input').press('ArrowLeft')
    assert q('.timeCursor').get_attribute('data-time') == '595'
    assert q('.snapUnits svg').get_attribute('data-frame') == '600'
    for preset in ('or', 'nor', 'xor'):
        data = json.loads((source / (preset + '.json')).read_bytes())
        q(f'[data-case={preset}]').click()
        for mode in ('ideal', 'resource_constrained'):
            q(f'[data-mode={mode}]').click()
            for n, record in enumerate(data['truth_matrix'][mode]):
                key = record['input_key']
                row = q('.snapMatrix tbody tr').nth(n)
                row.click()
                assert q('.logicHUD b').inner_text() == key
                assert q('.snapScope').get_attribute('data-input') == key
                assert q('.threshold').count() == 2 and q('.steadyBand').count() == 1
                assert row.get_attribute('aria-selected') == 'true'
                assert row.locator('.snapBadge').inner_text() == record['status']
                assert q('.snapOutput').text_content() == 'ODE ' + record['status']
                cells = row.locator('td').all_inner_texts()
                assert math.isclose(float(cells[2]), record['ode_steady'], abs_tol=.000051)
                assert cells[4] == ('—' if record['t50'] is None else f"{record['t50']:.2f}")
                if record['wilson95']:
                    assert all(abs(float(actual)-expected) <= .000501 for actual,expected in
                               zip(cells[5].strip('[]').split(','), record['wilson95']))
                ode = data['ode_series'][mode]['output'][key]
                paths = data['ssa_trajectories'][mode][key]['trajectories']
                ceiling = math.ceil(max(data['meta']['thresholds']['high'], max(ode),
                                        max(map(max, paths))) * 1.06)
                examine_lines([q('.odeTrace').get_attribute('points')], data['times'], [ode], ceiling)
                segments = q('.ssaTrace').evaluate_all('els=>els.map(e=>e.getAttribute("points"))')
                assert len(segments) == 15
                examine_lines(segments, data['ssa_times'], paths, ceiling)
                marks = q('.unit64').evaluate_all('els=>els.map(e=>Number(e.dataset.value))')
                assert len(marks) == 64
                assert marks == [unit[-1] for unit in data['unit_frames_64'][mode][key]]
        grid = data['grid_2d']
        for strategy, group in grid['strategies'].items():
            q('.gridFoot select').select_option(strategy)
            assert q('.heatCells button').count() == len(group['cells'])
            for i,j,status,failures,ratio in (group['cells'][0],group['cells'][-1]):
                q(f'[data-cell="{i}-{j}"]').click()
                text = q('.gridDetail').inner_text()
                assert status in text and strategy in text
                assert all(v.split(':')[0] in text for v in failures)
                p.keyboard.press('Escape')
    q('.paletteSwitch').click()
    assert q('.heatCells').get_attribute('data-palette') == 'Cividis'
    assert q('.heatCells button').first.evaluate('e=>getComputedStyle(e).backgroundColor') in (
        'rgb(0, 34, 78)', 'rgb(254, 232, 56)')
    q('.snapMatrix tbody tr').nth(2).click()
    assert q('.snapMatrix .active .FAIL').is_visible()
    if shots:
        p.screenshot(path=shots/'studio-snapshot-xor.png')
        q('[data-cell="10-10"]').click()
        p.screenshot(path=shots/'studio-grid-detail.png')
        p.keyboard.press('Escape')
    q('[data-case=or]').click()
    q('[aria-label="B · 输出端"]').click()
    q('[aria-label="Y · 输入端 1"]').click()
    assert q('.snapScope').count() == 0 and q('.verification').is_visible()
    p.keyboard.press('Control+z')
    assert q('.snapScope[data-preset=or]').is_visible()
    q('[data-case=majority]').click()
    assert q('.snapScope').count() == 0
    assert not errors, errors
    browser.close()
print('24 input/mode records, ODE samples, 360 trajectories, 64-unit frames, 9 grids, fallback PASS')

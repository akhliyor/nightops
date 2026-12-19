#!/usr/bin/env python3
"""NightOps real-shift path QA (Sunday 21:00 Zenith shift readiness).

Runs the exact real-shift path in BOTH Day and Night mode at 1440x900 and 390x844:
  1. Manager Dispatch: paste a real multi-floor Zenith iMessage sample → live parse preview
     (last-4 plates only) → build route.
  2. Worker HUD: first car B5 A04 4483 기스주의 → Done → Next is 64–72px → plate-confirm
     hard-stop sheet (4483) → confirm → progress advances.
  3. Mid-shift drip-feed merge on the already-finished floor B5 → car 9090 flagged as
     복귀 · Qaytish tail (verified in API + worker Route UI).
Each step asserts: zero contrast failures (WCAG AA), zero horizontal overflow, zero
console/page errors. Writes real-shift-results.json.
"""
import json
import os
import sys
import time
import urllib.request
from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(__file__))
from audit_modes import SCAN_JS  # noqa: E402

BASE = os.environ.get('NIGHTOPS_URL', 'https://nightops.useclasspilot.com')
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', 'downloads'))
os.makedirs(OUT, exist_ok=True)

REAL_SAMPLE = """5층 -> 이거하고 1층 go
2층
3층
4층
5층 A04 4483 기스주의
5층 B19 58로 7000 Wax 세차
3층 C08 9027 휠 집중
1층 C07 5512 Wax 세차"""

MERGE_TAIL = "5층 D12 9090 기스주의"


def check(res, name, cond, detail=''):
    res['checks'].append({'name': name, 'ok': bool(cond), 'detail': str(detail)[:300]})
    print(('PASS ' if cond else 'FAIL ') + name + (f' — {detail}' if detail else ''))
    return bool(cond)


def scan(page, res, label, ctx):
    data = page.evaluate(SCAN_JS)
    issues = sorted(data['issues'], key=lambda i: i['ratio'])
    ov = data['overflow']
    res['contrast'].append({'label': label, 'fail_count': len(issues), 'issues': issues[:12]})
    ok = len(issues) == 0 and ov['sw'] <= ov['iw'] + 1
    if not ok:
        print(f'    [scan {label}] contrast={len(issues)} overflow={ov["sw"]}/{ov["iw"]}')
        for it in issues[:6]:
            print(f"       - {it['ratio']}:1 {it['color']} on {it['bg']} '{it['text'][:30]}' <{it['sel'][-90:]}>")
    return ok


def snap_token(page):
    return page.evaluate("""async () => {
      const open = () => new Promise((res, rej) => { const r = indexedDB.open('nightops-db'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const db = await open();
      const tx = db.transaction('kv', 'readonly'); const store = tx.objectStore('kv');
      const keys = await new Promise((res) => { const rq = store.getAllKeys(); rq.onsuccess = () => res(rq.result); });
      for (const k of keys) if (String(k).startsWith('np.snap.')) {
        const snap = await new Promise((res) => { const rq = store.get(k); rq.onsuccess = () => res(rq.result); });
        if (snap && snap.session) return snap.session.token;
      }
      return null;
    }""")


def api_state(token):
    req = urllib.request.Request(BASE + '/api/state', headers={'x-np-token': token or '', 'User-Agent': 'NightOps-RealShiftQA'})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode())


def run_pass(browser, vp_name, vp, theme, res):
    pref = f'{vp_name}-{theme}'
    ctx = browser.new_context(viewport=vp, has_touch=(vp_name == '390'), is_mobile=(vp_name == '390'), device_scale_factor=1 if vp_name == '1440' else 2, reduced_motion='reduce')
    ctx.add_init_script(f"try {{ localStorage.setItem('nightops.theme.v2', '{theme}'); }} catch(e) {{}}")
    page = ctx.new_page()
    errs = []
    page.on('console', lambda m: errs.append({'ctx': pref, 'text': m.text[:240]}) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errs.append({'ctx': pref, 'text': 'PAGEERROR ' + str(e)[:300]}))
    res['errors'].extend(errs)

    # ── 1. Manager demo → Dispatch → paste real multi-floor sample ───────────────
    page.goto(BASE, wait_until='domcontentloaded')
    page.wait_for_selector('[data-testid=landing]', timeout=30000)
    page.wait_for_timeout(600)
    page.click('[data-testid=landing-signin]')
    page.wait_for_selector('[data-testid=auth-screen]', timeout=10000)
    page.click('[data-testid=auth-demo-manager]')
    page.wait_for_selector('[data-testid=app-shell][data-role=manager]', timeout=30000)
    page.wait_for_timeout(1000)
    page.click('[data-testid=tab-dispatch]')
    page.wait_for_selector('[data-testid=dispatch-textarea]', timeout=10000)
    page.wait_for_timeout(300)

    page.fill('[data-testid=dispatch-textarea]', REAL_SAMPLE)
    page.wait_for_selector('[data-testid=parse-count]', timeout=8000)
    page.wait_for_timeout(600)
    count_txt = page.locator('[data-testid=parse-count]').inner_text()
    parsed_n = page.locator('[data-testid=parsed-job]').count()
    check(res, f'{pref}: real multi-floor Zenith paste parses into 4 cars', parsed_n == 4 and '4' in count_txt, f'{count_txt} jobs={parsed_n}')
    preview_txt = page.locator('[data-testid=dispatch-textarea]').input_value() + ' ' + page.locator('[data-testid=parsed-job]').first.inner_text()
    jobs_txt = '\n'.join(page.locator('[data-testid=parsed-job]').all_inner_texts())
    check(res, f'{pref}: parse preview shows last-4 plate only (7000, no 58로 7000)', '7000' in jobs_txt and '58로' not in jobs_txt, jobs_txt.replace('\n', ' | ')[:140])
    check(res, f'{pref}: parse preview scan (AA contrast, no overflow)', scan(page, res, f'{pref} parse-preview', pref))
    if vp_name == '390' and theme == 'light':
        page.screenshot(path=os.path.join(OUT, 'nightops-v2-realshift-parse-390.png'), full_page=False)

    # Build route (saves locally + syncs D1)
    page.click('[data-testid=dispatch-save]')
    page.wait_for_timeout(1800)

    # ── 2. Worker HUD: first car 기스주의 → plate-confirm hard stop → Done ────────
    page.click('[data-testid=header-role-switch]')
    page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=10000)
    page.wait_for_selector('[data-testid=today-hud]', timeout=15000)
    page.wait_for_timeout(900)
    plate0 = page.locator('[data-testid=today-plate]').inner_text().strip()
    pillar0 = page.locator('[data-testid=today-pillar]').inner_text().strip()
    check(res, f'{pref}: worker HUD first car is B5 A04 4483 기스주의 (route B5→B3→B1)', plate0 == '4483' and 'A04' in pillar0 and 'B5' in pillar0, f'{pillar0} / {plate0}')
    prog0 = page.locator('[data-testid=today-progress]').inner_text()
    check(res, f'{pref}: HUD shows 0 / 4 progress', '/ 4' in prog0, prog0)
    box = page.locator('[data-testid=today-done]').bounding_box()
    check(res, f'{pref}: Done → Next primary target is 64–72px tall (§3.5)', bool(box) and 64 <= box['height'] <= 72, box and round(box['height'], 1))
    check(res, f'{pref}: worker HUD scan (AA contrast, no overflow)', scan(page, res, f'{pref} worker-hud', pref))

    page.click('[data-testid=today-done]')
    page.wait_for_timeout(500)
    sheet = page.locator('[data-testid=scratch-confirm-sheet]')
    confirm_plate = page.locator('[data-testid=scratch-confirm-plate]').inner_text().strip() if page.locator('[data-testid=scratch-confirm-plate]').count() else ''
    check(res, f'{pref}: 기스주의 car gates Done behind plate-confirm sheet (4483 mashina ekanligini tasdiqlang)', sheet.count() == 1 and confirm_plate == '4483', f'sheet={sheet.count()} plate={confirm_plate}')
    sheet_txt = sheet.inner_text() if sheet.count() else ''
    check(res, f'{pref}: confirm sheet shows the 1-tap plate-suffix text', '4483' in sheet_txt and ('tasdiqlang' in sheet_txt.lower() or '확인' in sheet_txt), sheet_txt.replace('\n', ' ')[:120])
    check(res, f'{pref}: confirm sheet scan (AA contrast, no overflow)', scan(page, res, f'{pref} scratch-confirm', pref))
    if vp_name == '390' and theme in ('light', 'dark'):
        page.screenshot(path=os.path.join(OUT, f'nightops-v2-scratch-confirm-{theme}-390.png'), full_page=False)
    page.click('[data-testid=scratch-confirm-ok]')
    page.wait_for_timeout(1500)
    prog1 = page.locator('[data-testid=today-progress]').inner_text()
    check(res, f'{pref}: confirm → Done advances to 1 / 4', prog1 != prog0 and prog1.startswith('1'), f'{prog0} -> {prog1}')
    next_plate = page.locator('[data-testid=today-plate]').inner_text().strip()
    check(res, f'{pref}: next car auto-advances to the next B5 car (7000)', next_plate == '7000', next_plate)
    # Finish the rest of B5 (7000 Wax — no hard stop) so floor B5 is complete before the drip-feed test
    page.click('[data-testid=today-done]')
    page.wait_for_timeout(1400)
    prog2 = page.locator('[data-testid=today-progress]').inner_text()
    plate2 = page.locator('[data-testid=today-plate]').inner_text().strip()
    check(res, f'{pref}: wax car completes without hard stop → 2 / 4, next is B3 C08 9027', prog2.startswith('2') and plate2 == '9027', f'{prog2} / {plate2}')

    # ── 3. Mid-shift merge on the finished floor B5 → 복귀 · Qaytish tail ─────────
    page.click('[data-testid=header-role-switch]')
    page.wait_for_selector('[data-testid=app-shell][data-role=manager]', timeout=10000)
    page.wait_for_timeout(500)
    page.click('[data-testid=tab-dispatch]')
    page.wait_for_selector('[data-testid=merge-textarea]', timeout=8000)
    page.fill('[data-testid=merge-textarea]', MERGE_TAIL)
    page.click('[data-testid=merge-submit]')
    page.wait_for_selector('[data-testid=merge-result]', timeout=15000)
    page.wait_for_timeout(900)
    mres = page.locator('[data-testid=merge-result]').inner_text()
    check(res, f'{pref}: mid-shift merge appends the new car 9090', '1' in mres or '추가' in mres or 'qo' in mres, mres.replace('\n', ' ')[:100])
    check(res, f'{pref}: merge result scan (AA contrast, no overflow)', scan(page, res, f'{pref} dispatch-merged', pref))

    # API truth: tail job route_section = 복귀 · Qaytish, completed 4483 untouched, plates last-4
    tok = snap_token(page)
    st = api_state(tok)
    jobs = st.get('jobs', [])
    done4483 = next((j for j in jobs if j.get('plate') == '4483' and j.get('floor_code') == 'B5' and j.get('status') == 'done'), None)
    tail9090 = next((j for j in jobs if j.get('plate') == '9090'), None)
    check(res, f'{pref}: API — completed B5 cars stay done (walked cars untouched)', done4483 is not None and done4483.get('status') == 'done' and done4483.get('route_order') == 1, done4483 and (done4483.get('status'), done4483.get('route_order')))
    check(res, f'{pref}: API — new 9090 on finished floor B5 flagged 복귀 · Qaytish tail', tail9090 is not None and tail9090.get('route_section') == '복귀 · Qaytish' and tail9090.get('route_order', 0) > max([j.get('route_order', 0) for j in jobs if j.get('id') != tail9090.get('id')] or [0]), tail9090 and (tail9090.get('route_section'), tail9090.get('route_order')))
    raw = (st.get('shift') or {}).get('raw_dispatch_text') or ''
    check(res, f'{pref}: PIPA — shift raw text never stores the full plate 58로 7000', '58로 7000' not in raw and '7000' in raw, raw.replace('\n', ' | ')[:100])

    # Worker Route list shows the tail chip
    page.click('[data-testid=header-role-switch]')
    page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=10000)
    page.click('[data-testid=tab-route]')
    page.wait_for_timeout(900)
    page.click('[data-testid=route-view-list]')
    page.wait_for_timeout(500)
    route_txt = page.locator('[data-testid=main-content]').inner_text()
    tail_chips = page.locator('[data-testid=tail-chip]').count()
    check(res, f'{pref}: worker Route list shows 복귀 · Qaytish tail chip', tail_chips >= 1 and ('Qaytish' in route_txt or '복귀' in route_txt), f'chips={tail_chips}')
    check(res, f'{pref}: route list scan (AA contrast, no overflow)', scan(page, res, f'{pref} route-list', pref))
    if vp_name == '390' and theme == 'light':
        page.screenshot(path=os.path.join(OUT, 'nightops-v2-realshift-route-390.png'), full_page=False)

    errs_now = list(errs)
    check(res, f'{pref}: zero console/page errors across real-shift flow', len(errs_now) == 0, json.dumps(errs_now)[:200])
    ctx.close()


def main():
    res = {'checks': [], 'contrast': [], 'errors': [], 'url': BASE}
    chrome_bin = os.environ.get('CHROME_BIN', '/workspace/tools/bin/chrome-headless-shell')
    launch_args = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage']
    vps = {'1440': {'width': 1440, 'height': 900}, '390': {'width': 390, 'height': 844}}
    for vpn in ('1440', '390'):
        for theme in ('light', 'dark'):
            print(f'\n=== real-shift {vpn} · {theme} ===')
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True, executable_path=chrome_bin, args=launch_args)
                try:
                    run_pass(browser, vpn, vps[vpn], theme, res)
                except Exception as e:  # keep going, record the failure
                    res['checks'].append({'name': f'{vpn}-{theme}: unexpected exception', 'ok': False, 'detail': str(e)[:400]})
                    print('EXCEPTION', vpn, theme, e)
                browser.close()
    passed = sum(1 for c in res['checks'] if c['ok'])
    res['summary'] = {'passed': passed, 'total': len(res['checks']), 'contrast_failures': sum(c['fail_count'] for c in res['contrast']), 'errors': len(res['errors'])}
    with open(os.path.join(os.path.dirname(__file__), '..', 'real-shift-results.json'), 'w') as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
    print('\nSUMMARY', json.dumps(res['summary']))
    sys.exit(0 if passed == len(res['checks']) and res['summary']['contrast_failures'] == 0 and not res['errors'] else 1)


if __name__ == '__main__':
    main()

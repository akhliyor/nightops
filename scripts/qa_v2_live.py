#!/usr/bin/env python3
"""NightOps v2 live QA — runs against https://nightops.useclasspilot.com.

Covers desktop 1440x900 and mobile 390x844:
  Landing (KO/UZ, Day/Night, hero HUD preview, bento, anchor alignment),
  Auth screen (Google / Kakao / 1-tap Telegram sheet / Demo),
  1-tap Demo Worker (HUD + live message banner), Floor-by-Floor 3D Map,
  Pillar Snap, Offline queue -> drain, Car Memory search, Learn, Theme,
  Manager Demo: Incremental Shift Merge + live manager->worker message,
  cross-session manager->worker message via API (same company, invite join).
Fails on page errors, console errors (outside offline window) or horizontal overflow.
"""
import json
import os
import sys
import time
import urllib.request
from playwright.sync_api import sync_playwright

BASE = os.environ.get('NIGHTOPS_URL', 'https://nightops.useclasspilot.com')
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', 'downloads'))
os.makedirs(OUT, exist_ok=True)

results = {'checks': [], 'console_errors': [], 'page_errors': [], 'screenshots': []}


def check(name, cond, detail=''):
    results['checks'].append({'name': name, 'ok': bool(cond), 'detail': str(detail)[:300]})
    print(('PASS ' if cond else 'FAIL ') + name + (f' — {detail}' if detail else ''))
    return bool(cond)


def attach_errors(page, label, errs):
    def on_console(m):
        if m.type == 'error':
            errs['console_errors'].append({'ctx': label, 'text': m.text[:300], 'offline': errs['offline'][0]})
    def on_pageerror(e):
        errs['page_errors'].append({'ctx': label, 'text': str(e)[:400]})
    page.on('console', on_console)
    page.on('pageerror', on_pageerror)


def no_overflow(page):
    return page.evaluate("""() => ({ ok: document.documentElement.scrollWidth <= window.innerWidth + 1,
      sw: document.documentElement.scrollWidth, iw: window.innerWidth })""")


def snap_token(page):
    return page.evaluate("""async () => {
      const open = () => new Promise((res, rej) => { const r = indexedDB.open('nightops-db'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const db = await open();
      const tx = db.transaction('kv', 'readonly'); const store = tx.objectStore('kv');
      const keys = await new Promise((res) => { const rq = store.getAllKeys(); rq.onsuccess = () => res(rq.result); });
      for (const k of keys) if (String(k).startsWith('np.snap.')) {
        const snap = await new Promise((res) => { const rq = store.get(k); rq.onsuccess = () => res(rq.result); });
        return snap && snap.session ? snap.session.token : null;
      }
      return null;
    }""")


def api(path, token=None, method='GET', body=None):
    req = urllib.request.Request(BASE + path, method=method)
    req.add_header('User-Agent', 'Mozilla/5.0 (NightOpsQA)')
    if token:
        req.add_header('x-np-token', token)
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        req.add_header('content-type', 'application/json')
    with urllib.request.urlopen(req, data=data, timeout=20) as r:
        return json.loads(r.read().decode())


def main():
    errs = {'console_errors': results['console_errors'], 'page_errors': results['page_errors'], 'offline': [False]}

    with sync_playwright() as p:
        chrome_bin = os.environ.get('CHROME_BIN', '/workspace/tools/bin/chrome-headless-shell')
        browser = p.chromium.launch(headless=True, executable_path=chrome_bin, args=[
            '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
            '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage',
        ])

        # ════════════════ DESKTOP 1440×900 ════════════════
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900})
        page = ctx.new_page()
        attach_errors(page, 'desktop', errs)
        page.goto(BASE, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=landing]', timeout=20000)
        page.wait_for_timeout(900)
        check('desktop: landing renders with NightOps brand', page.locator('[data-testid=landing]').count() > 0)
        check('desktop: logo png loaded', page.evaluate("() => { const i = document.querySelector('img[src*=\"nightops-logo\"]'); return !!i && i.complete && i.naturalWidth > 0; }"))
        o = no_overflow(page); check('desktop: landing has zero horizontal overflow', o['ok'], o)
        dark0 = page.evaluate("() => document.documentElement.dataset.theme")
        check('desktop: default theme is Night (Midnight Slate)', dark0 == 'dark', dark0)
        page.screenshot(path=os.path.join(OUT, 'nightops-v2-landing-desktop.png'), full_page=False)
        results['screenshots'].append('downloads/nightops-v2-landing-desktop.png')

        # language toggle KO / UZ
        page.click('[data-testid=land-ko]') if page.locator('[data-testid=land-ko]').count() else page.locator('[data-testid=lang-ko]').first.click()
        page.wait_for_timeout(250)
        ko_txt = page.locator('[data-testid=landing] h1').inner_text()
        page.locator('[data-testid=lang-uz]').first.click()
        page.wait_for_timeout(250)
        uz_txt = page.locator('[data-testid=landing] h1').inner_text()
        check('desktop: KO/UZ landing switch changes hero copy', '어두운 지하에서도' in ko_txt and 'kunduzgi tartib' in uz_txt, f'{ko_txt[:20]} | {uz_txt[:20]}')

        # theme toggle light → dark
        page.click('[data-testid=theme-toggle]')
        page.wait_for_timeout(450)
        light = page.evaluate("() => document.documentElement.dataset.theme")
        check('desktop: 1-tap theme toggle switches to Day', light == 'light', light)
        page.click('[data-testid=theme-toggle]')
        page.wait_for_timeout(450)
        check('desktop: theme toggles back to Night', page.evaluate("() => document.documentElement.dataset.theme") == 'dark')

        # hero HUD preview interactive
        ph0 = page.locator('[data-testid=hero-hud-preview] .font-black').first.inner_text()
        page.click('[data-testid=preview-done]')
        page.wait_for_timeout(350)
        ph1 = page.locator('[data-testid=hero-hud-preview] .font-black').first.inner_text()
        check('desktop: hero HUD preview advances on tap', ph0 != ph1, f'{ph0} -> {ph1}')

        # bento map interactive
        page.click('nav a[href="#features"]')
        page.wait_for_timeout(1200)
        top = page.evaluate("() => document.getElementById('features').getBoundingClientRect().top")
        check('desktop: section anchor aligns under sticky header (scroll-mt-24)', 0 <= top <= 140, top)
        page.click('[data-testid=bento-floor-B4]')
        page.wait_for_timeout(300)
        check('desktop: bento floor selector focuses B4', 'F69' in page.locator('[data-testid=bento-map]').inner_text() and page.get_attribute('[data-testid=bento-floor-B4]', 'class').find('bg-accent') >= 0)

        # auth screen
        page.click('[data-testid=landing-signin]')
        page.wait_for_selector('[data-testid=auth-screen]', timeout=8000)
        for tid in ['auth-google', 'auth-kakao', 'auth-telegram', 'auth-demo-worker', 'auth-demo-manager']:
            check(f'desktop: auth shows {tid}', page.locator(f'[data-testid={tid}]').count() > 0)
        o = no_overflow(page); check('desktop: auth screen zero overflow', o['ok'], o)
        page.click('[data-testid=auth-telegram]')
        page.wait_for_selector('[data-testid=tg-login-sheet]', timeout=8000)
        page.wait_for_timeout(1200)
        tg_txt = page.locator('[data-testid=tg-login-sheet]').inner_text()
        tg_cfg = api('/api/auth/config')
        check('desktop: /api/auth/config reports telegram: true (@nightops_uz_bot)', tg_cfg.get('telegram') is True and tg_cfg.get('telegramBotUsername') == 'nightops_uz_bot', tg_cfg)
        tg_open = page.locator('[data-testid=tg-login-open]')
        tg_href = tg_open.get_attribute('href') if tg_open.count() else ''
        check('desktop: 1-tap Telegram sheet shows live t.me/nightops_uz_bot flow', tg_open.count() > 0 and 't.me/nightops_uz_bot?start=' in (tg_href or ''), tg_href or tg_txt[:80])
        page.locator('[data-testid=tg-login-sheet] ~ * button[aria-label=close], button[aria-label=close]').last.click()
        page.wait_for_timeout(300)
        page.click('[data-testid=auth-back]')
        page.wait_for_selector('[data-testid=landing]', timeout=8000)

        # manager demo
        page.locator('#preview').scroll_into_view_if_needed()
        page.click('[data-testid=cta-demo-manager]')
        page.wait_for_selector('[data-testid=app-shell][data-role=manager]', timeout=25000)
        page.wait_for_timeout(1200)
        check('desktop: manager 1-tap demo enters app shell', page.locator('[data-testid=app-shell]').get_attribute('data-role') == 'manager')
        page.click('[data-testid=tab-dispatch]')
        page.wait_for_selector('[data-testid=merge-panel]', timeout=8000)
        page.click('[data-testid=merge-sample]')
        page.click('[data-testid=merge-submit]')
        page.wait_for_selector('[data-testid=merge-result]', timeout=15000)
        mr = page.locator('[data-testid=merge-result]').inner_text()
        check('desktop: incremental merge appends new cars mid-shift', '2' in mr or '추가' in mr or 'qo' in mr, mr[:100])

        page.click('[data-testid=tab-live]')
        page.wait_for_timeout(1200)
        check('desktop: live tab shows done counter', page.locator('[data-testid=live-done]').count() > 0)
        page.click('[data-testid=live-compose-open]')
        page.wait_for_selector('[data-testid=msg-composer]', timeout=8000)
        page.fill('[data-testid=msg-composer-input]', '5층 A04 기스 조심하세요')
        page.click('[data-testid=msg-composer-send]')
        page.wait_for_timeout(1600)
        lm = page.locator('[data-testid=live-messages]').inner_text()
        check('desktop: manager message appears in live thread', '기스 조심하세요' in lm, lm[-120:])
        page.screenshot(path=os.path.join(OUT, 'nightops-v2-manager.png'), full_page=False)
        results['screenshots'].append('downloads/nightops-v2-manager.png')
        o = no_overflow(page); check('desktop: manager live zero overflow', o['ok'], o)

        # cross-session manager → worker message (invite join, same company)
        mtok = snap_token(page)
        mstate = api('/api/state', mtok)
        invite = mstate['session'].get('invite_code')
        joined = api('/api/join', method='POST', body={'code': invite, 'name': 'QA Worker', 'lang': 'uz'})
        wtok = joined['session']['token']; wsid = joined['session']['id']
        check('desktop: worker joins manager company via invite code', bool(invite) and joined['session']['company_id'] == mstate['session']['company_id'], invite)
        sent = api('/api/messages', mtok, 'POST', {'shift_id': mstate['shift']['id'], 'to_session_id': wsid, 'text': '오늘 5층 먼저 해주세요'})
        uz = sent.get('message', {}).get('translations', {}).get('uz', '')
        check('desktop: manager→worker message translated to Uzbek', bool(uz), uz)
        wstate = api('/api/state', wtok)
        check('desktop: worker state receives the manager message', any(m['original_text'] == '오늘 5층 먼저 해주세요' for m in wstate['messages']))

        # logout / clean
        ctx.close()

        # ════════════════ MOBILE 390×844 ════════════════
        mctx = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
        mp = mctx.new_page()
        attach_errors(mp, 'mobile', errs)
        mp.goto(BASE, wait_until='domcontentloaded')
        mp.wait_for_selector('[data-testid=landing]', timeout=20000)
        mp.wait_for_timeout(900)
        o = no_overflow(mp); check('mobile: landing zero horizontal overflow (390)', o['ok'], o)
        mp.screenshot(path=os.path.join(OUT, 'nightops-v2-landing-390.png'), full_page=False)
        results['screenshots'].append('downloads/nightops-v2-landing-390.png')
        # header controls fit on 390
        hdr = mp.evaluate("""() => { const b = document.querySelector('[data-testid=landing-signin]').getBoundingClientRect();
          const t = document.querySelector('[data-testid=theme-toggle]').getBoundingClientRect();
          return { signinRight: b.right, themeRight: t.right, iw: window.innerWidth }; }""")
        check('mobile: landing header buttons fit inside 390px', hdr['signinRight'] <= hdr['iw'] + 1 and hdr['themeRight'] <= hdr['iw'] + 1, hdr)

        # 1-tap demo worker from hero
        mp.click('[data-testid=landing-demo]')
        mp.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=25000)
        mp.wait_for_selector('[data-testid=today-hud]', timeout=12000)
        mp.wait_for_timeout(700)
        check('mobile: worker demo HUD shows giant pillar + plate', mp.locator('[data-testid=today-pillar]').inner_text().strip() != '' and mp.locator('[data-testid=today-plate]').count() > 0)
        check('mobile: live manager message banner visible', mp.locator('[data-testid=msg-banner]').count() > 0)
        if mp.locator('[data-testid=msg-banner]').count() > 0:
            btxt = mp.locator('[data-testid=msg-banner]').inner_text()
            check('mobile: banner shows Korean original + Uzbek translation', mp.locator('[data-testid=msg-banner-ko]').count() > 0 and mp.locator('[data-testid=msg-banner-uz]').count() > 0, btxt[:80])
            mp.screenshot(path=os.path.join(OUT, 'nightops-v2-hud-390.png'), full_page=False)
            results['screenshots'].append('downloads/nightops-v2-hud-390.png')
        o = no_overflow(mp); check('mobile: HUD zero horizontal overflow', o['ok'], o)

        # Done → Next (with §6.2 기스주의 plate-confirm hard stop for the first demo car B5 A04 4483 기스주의)
        done_box = mp.locator('[data-testid=today-done]').bounding_box()
        check('mobile: Done → Next primary target is 64–72px tall (wet-glove §3.5)', bool(done_box) and 64 <= done_box['height'] <= 72, done_box and done_box['height'])
        prog0 = mp.locator('[data-testid=today-progress]').inner_text()
        mp.click('[data-testid=msg-banner-dismiss]')
        mp.wait_for_timeout(300)
        mp.click('[data-testid=today-done]')
        mp.wait_for_timeout(500)
        first_plate = mp.locator('[data-testid=scratch-confirm-plate]')
        check('mobile: 기스주의 car gates Done behind plate-confirm sheet (4483)', first_plate.count() > 0 and first_plate.inner_text().strip() == '4483' and mp.locator('[data-testid=scratch-confirm-sheet]').count() > 0, first_plate.inner_text().strip() if first_plate.count() else 'no sheet')
        mp.screenshot(path=os.path.join(OUT, 'nightops-v2-scratch-confirm.png'), full_page=False)
        results['screenshots'].append('downloads/nightops-v2-scratch-confirm.png')
        mp.click('[data-testid=scratch-confirm-ok]')
        mp.wait_for_timeout(1800)
        prog1 = mp.locator('[data-testid=today-progress]').inner_text()
        check('mobile: Done → Next advances progress after plate confirm', prog0 != prog1, f'{prog0} -> {prog1}')

        # floor-by-floor 3D map
        mp.click('[data-testid=tab-route]')
        mp.wait_for_selector('[data-testid=route-map]', timeout=10000)
        mp.wait_for_timeout(1200)
        has_canvas = mp.evaluate("() => !!document.querySelector('[data-testid=route-map] canvas')")
        check('mobile: floor-by-floor 3D map renders (WebGL canvas)', has_canvas)
        f0 = mp.get_attribute('[data-testid=route-map]', 'data-floor')
        mp.click('[data-testid=floor-chip-B4]')
        mp.wait_for_timeout(900)
        f1 = mp.get_attribute('[data-testid=route-map]', 'data-floor')
        check('mobile: floor chip focuses only the active floor', f0 != f1 and f1 == 'B4', f'{f0} -> {f1}')
        mp.screenshot(path=os.path.join(OUT, 'nightops-v2-3d-floor.png'), full_page=False)
        results['screenshots'].append('downloads/nightops-v2-3d-floor.png')
        o = no_overflow(mp); check('mobile: 3D map zero horizontal overflow', o['ok'], o)

        # pillar snap
        mp.click('[data-testid=pillar-snap-open]')
        mp.wait_for_selector('[data-testid=snap-apply]', timeout=8000)
        mp.click('[data-testid=snap-apply]')
        mp.wait_for_timeout(900)
        check('mobile: pillar snap saves position', 'B4' in mp.locator('[data-testid=hybrid-location-bar]').inner_text() or mp.locator('[data-testid=toast]').count() > 0)

        # list view
        mp.click('[data-testid=route-view-list]')
        mp.wait_for_timeout(300)
        check('mobile: route list view shows items', mp.locator('[data-testid=route-list-item]').count() >= 3)

        # Car Memory
        mp.click('[data-testid=tab-cars]')
        mp.wait_for_timeout(300)
        mp.fill('[data-testid=cars-search]', '4483')
        mp.wait_for_timeout(300)
        ct = mp.locator('[data-testid=car-card]').first.inner_text()
        check('mobile: Car Memory search 4483 → BMW 5', '4483' in ct and 'BMW 5' in ct, ct[:60])

        # Learn
        mp.click('[data-testid=tab-learn]')
        mp.click('[data-testid=learn-seg-faster]')
        mp.wait_for_timeout(300)
        check('mobile: Learn speed levers render in Uzbek', 'daq' in mp.locator('[data-testid=main-content]').inner_text())

        # Offline queue → drain
        errs['offline'][0] = True
        mp.click('[data-testid=tab-today]')
        mp.wait_for_timeout(400)
        mctx.set_offline(True)
        mp.wait_for_timeout(500)
        # next car may also be a 기스주의 car — confirm the plate sheet if it opens, then queue
        mp.click('[data-testid=today-done]')
        mp.wait_for_timeout(500)
        if mp.locator('[data-testid=scratch-confirm-ok]').count() > 0:
            mp.click('[data-testid=scratch-confirm-ok]')
        mp.wait_for_timeout(900)
        pill = mp.locator('[data-testid=online-pill]').first.inner_text()
        check('mobile: offline action queues locally', ('Oflayn' in pill) or ('Offline' in pill) or ('navbat' in pill) or ('Queued' in pill), pill)
        mctx.set_offline(False)
        errs['offline'][0] = False
        mp.wait_for_timeout(1500)
        for _ in range(15):
            ptxt = mp.locator('[data-testid=online-pill]').first.inner_text()
            if ('navbat' not in ptxt) and ('Queued' not in ptxt):
                break
            mp.wait_for_timeout(1000)
        ptxt = mp.locator('[data-testid=online-pill]').first.inner_text()
        check('mobile: queue drains when back online', ('navbat' not in ptxt) and ('Queued' not in ptxt), ptxt)
        tok = snap_token(mp)
        st = api('/api/state', tok)
        done_n = sum(1 for j in st['jobs'] if j['status'] == 'done')
        check('mobile: offline Done synced to D1', done_n >= 2, f'done={done_n}')

        # Me tab: theme + language
        mp.click('[data-testid=tab-me]')
        mp.wait_for_timeout(400)
        mp.click('[data-testid=me-theme-light]')
        mp.wait_for_timeout(600)
        check('mobile: Day mode applied from Me tab', mp.evaluate("() => document.documentElement.dataset.theme") == 'light')
        mp.click('[data-testid=me-theme-dark]')
        mp.wait_for_timeout(400)
        check('mobile: back to Night mode', mp.evaluate("() => document.documentElement.dataset.theme") == 'dark')
        o = no_overflow(mp); check('mobile: Me tab zero horizontal overflow', o['ok'], o)
        mctx.close()
        browser.close()

    results['ok'] = all(c['ok'] for c in results['checks']) and not results['page_errors'] and not [e for e in results['console_errors'] if not e['offline']]
    with open(os.path.join(os.path.dirname(__file__), '..', 'qa-results-v2.json'), 'w') as f:
        json.dump(results, f, ensure_ascii=False, indent=1)
    print('\nSUMMARY', sum(1 for c in results['checks'] if c['ok']), '/', len(results['checks']), 'checks passed;',
          'page_errors', len(results['page_errors']), 'console_errors', len(results['console_errors']))
    if results['page_errors']:
        print('PAGE ERRORS', json.dumps(results['page_errors'], ensure_ascii=False)[:800])
    ce = [e for e in results['console_errors'] if not e['offline']]
    if ce:
        print('CONSOLE ERRORS', json.dumps(ce, ensure_ascii=False)[:800])
    sys.exit(0 if results['ok'] else 1)


if __name__ == '__main__':
    main()

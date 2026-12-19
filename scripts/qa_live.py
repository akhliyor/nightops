#!/usr/bin/env python3
"""NightOps live QA — runs against https://nightops.useclasspilot.com.

Covers mobile 390x844 and desktop 1440x900:
  onboarding, 4-language switching, invite-code join, iMessage paste parsing,
  3D B1–B5 map rendering + floor focus, offline toggle & queue drain,
  Car Memory persistence, manager dispatch/live/calibrator/quality/team.
Fails on any page error, console error (outside the intentional offline window) or horizontal overflow.
"""
import json
import os
import re
import sys
import time
import urllib.request
from playwright.sync_api import sync_playwright, expect, TimeoutError as PWTimeout

BASE = os.environ.get('NIGHTOPS_URL', 'https://nightops.useclasspilot.com')
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', 'downloads'))
os.makedirs(OUT, exist_ok=True)

results = {'checks': [], 'console_errors': [], 'page_errors': [], 'offline_expected_net': [], 'screenshots': []}


def check(name, cond, detail=''):
    results['checks'].append({'name': name, 'ok': bool(cond), 'detail': str(detail)[:300]})
    print(('PASS ' if cond else 'FAIL ') + name + (f' — {detail}' if detail else ''))
    return bool(cond)


def no_overflow(page):
    return page.evaluate("""() => {
      const w = window.innerWidth;
      return { ok: document.documentElement.scrollWidth <= w + 1, sw: document.documentElement.scrollWidth, iw: w };
    }""")


def attach_errors(page, label, errs):
    def on_console(m):
        if m.type == 'error':
            errs['console_errors'].append({'ctx': label, 'text': m.text[:300], 'offline': errs['offline_phase'][0]})
    def on_pageerror(e):
        errs['page_errors'].append({'ctx': label, 'text': str(e)[:400]})
    page.on('console', on_console)
    page.on('pageerror', on_pageerror)


def read_state_from_page(page):
    """Read session token from the IndexedDB snapshot and query /api/state as the app itself does."""
    return page.evaluate("""async () => {
      const open = () => new Promise((res, rej) => { const r = indexedDB.open('nightops-db'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const db = await open();
      const tx = db.transaction('kv', 'readonly');
      const store = tx.objectStore('kv');
      const keys = await new Promise((res) => { const rq = store.getAllKeys(); rq.onsuccess = () => res(rq.result); });
      let snap = null;
      for (const k of keys) {
        if (String(k).startsWith('np.snap.')) {
          snap = await new Promise((res) => { const rq = store.get(k); rq.onsuccess = () => res(rq.result); });
          break;
        }
      }
      if (!snap) return { error: 'no snapshot' };
      const r = await fetch('/api/state', { headers: { 'x-np-token': snap.session.token } });
      const st = await r.json();
      return {
        token: snap.session.token,
        invite: st.session && st.session.invite_code,
        jobs: st.jobs ? st.jobs.length : 0,
        vehicles: st.vehicles || [],
        b4zoneA: (() => { try { return st.building.floors.find(f => f.code === 'B4').zones[0]; } catch (e) { return null; } })(),
      };
    }""")


def wait_pill(page, predicate, timeout=15000):
    start = time.time()
    while time.time() - start < timeout / 1000:
        txt = page.locator('[data-testid=online-pill]').inner_text()
        if predicate(txt):
            return txt
        page.wait_for_timeout(300)
    return page.locator('[data-testid=online-pill]').inner_text()


def run():
    errs = {'console_errors': results['console_errors'], 'page_errors': results['page_errors'], 'offline_phase': [False]}
    with sync_playwright() as p:
        chrome_bin = os.environ.get('CHROME_BIN', '/workspace/tools/bin/chrome-headless-shell')
        browser = p.chromium.launch(headless=True, executable_path=chrome_bin, args=[
            '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
            '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage',
        ])

        # ══════════════════════ MOBILE 390×844 — WORKER FLOW ══════════════════════
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='en-US')
        page = ctx.new_page()
        attach_errors(page, 'mobile-worker', errs)

        page.goto(BASE, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=onb-lang-en]', timeout=20000)
        check('mobile: onboarding loads live', True)

        # 4-language switching
        lang_expect = [
            ('ko', 'NightOps를 어떻게 사용하시나요?'),
            ('uz', 'NightOps dan qanday foydalanasiz?'),
            ('en', 'How will you use NightOps?'),
            ('ru', 'Как вы будете использовать NightOps?'),
        ]
        all_langs_ok = True
        for code, expected in lang_expect:
            page.reload(wait_until='domcontentloaded')
            page.wait_for_selector(f'[data-testid=onb-lang-{code}]', timeout=15000)
            page.click(f'[data-testid=onb-lang-{code}]')
            try:
                page.wait_for_selector(f'text={expected}', timeout=4000)
                ok = True
            except PWTimeout:
                ok = False
            ov = no_overflow(page)
            check(f'language {code.upper()} renders translated onboarding', ok, expected)
            check(f'language {code.upper()} no horizontal overflow (390)', ov['ok'], ov)
            all_langs_ok = all_langs_ok and ok
        results['languages_ok'] = all_langs_ok

        # onboarding worker (custom company, Zenith)
        page.reload(wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=onb-lang-en]', timeout=15000)
        page.click('[data-testid=onb-lang-en]')
        page.wait_for_selector('[data-testid=onb-role-worker]')
        page.click('[data-testid=onb-role-worker]')
        page.click('[data-testid=onb-role-next]')
        page.wait_for_selector('[data-testid=onb-no-code]')
        page.click('[data-testid=onb-no-code]')
        page.fill('[data-testid=onb-company-input]', 'Ocean Wash Crew')
        page.click('[data-testid=onb-company-next]')
        page.wait_for_selector('[data-testid=onb-building-haeundae-zenith]')
        check('onboarding: Zenith seeded in building catalog', 'B1–B5' in page.locator('[data-testid=onb-building-haeundae-zenith]').inner_text() or '4,469' in page.locator('[data-testid=onb-building-haeundae-zenith]').inner_text())
        page.click('[data-testid=onb-building-haeundae-zenith]')
        page.click('[data-testid=onb-building-next]')
        page.fill('[data-testid=onb-name-input]', 'QA Worker')
        page.click('[data-testid=onb-start]')
        page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=20000)
        check('onboarding: worker lands in app shell', True)
        for tab in ['tab-today', 'tab-route', 'tab-cars', 'tab-learn', 'tab-me']:
            page.wait_for_selector(f'[data-testid={tab}]')
        check('worker: 5 tabs present', page.locator('nav [data-testid^=tab-]').count() == 5)

        # tabs + overflow + learn
        for tab in ['tab-route', 'tab-cars', 'tab-learn', 'tab-me']:
            page.click(f'[data-testid={tab}]')
            page.wait_for_timeout(350)
            ov = no_overflow(page)
            check(f'worker {tab}: no overflow (390)', ov['ok'], ov)
        page.click('[data-testid=tab-learn]')
        page.wait_for_selector('[data-testid=sop-card]')
        check('learn: 10-step exterior SOP card visible', True)
        page.click('[data-testid=learn-seg-phrases]')
        page.wait_for_selector('[data-testid=phrase-card]')
        check('learn: 15 Korean phrase cards', page.locator('[data-testid=phrase-card]').count() == 15, page.locator('[data-testid=phrase-card]').count())
        page.click('[data-testid=learn-seg-faster]')
        page.wait_for_timeout(250)
        check('learn: speed levers render', page.locator('text=Zero-backtrack route').count() > 0)

        # worker paste dispatch + parse + HUD
        page.click('[data-testid=tab-today]')
        page.wait_for_selector('[data-testid=today-paste]')
        page.click('[data-testid=today-paste]')
        page.wait_for_selector('[data-testid=dispatch-textarea]')
        page.click('[data-testid=dispatch-sample1]')
        page.wait_for_selector('[data-testid=parse-count]', timeout=5000)
        page.wait_for_timeout(400)
        cnt = page.locator('[data-testid=parsed-job]').count()
        check('parser: Zenith paste → 5 car cards', cnt == 5, cnt)
        check('parser: summary chip shows 5 cars', '5 cars' in page.locator('[data-testid=parse-count]').inner_text(), page.locator('[data-testid=parse-count]').inner_text())
        page.click('[data-testid=dispatch-save]')
        page.wait_for_selector('[data-testid=today-hud]', timeout=8000)
        pillar = page.locator('[data-testid=today-pillar]').inner_text()
        plate = page.locator('[data-testid=today-plate]').inner_text()
        check('HUD: giant floor·pillar B5 · A04', 'B5 · A04' in pillar, pillar)
        check('HUD: giant plate 4483', plate.strip() == '4483', plate)
        check('HUD: orange warning pill for 기스주의', 'Scratch caution' in page.locator('[data-testid=today-hud]').inner_text())
        page.wait_for_timeout(600)

        # OFFLINE toggle → queue → reload offline → online drain
        errs['offline_phase'][0] = True
        ctx.set_offline(True)
        page.wait_for_timeout(600)
        pill_off = page.locator('[data-testid=online-pill]').inner_text()
        check('offline: status pill switches to Offline', 'Offline' in pill_off, pill_off)
        page.click('[data-testid=today-done]')
        page.wait_for_timeout(500)
        prog = page.locator('[data-testid=today-progress]').inner_text()
        check('offline: Done succeeds immediately (1 / 5)', '1 / 5' in prog, prog)
        pill_q = page.locator('[data-testid=online-pill]').inner_text()
        m = re.search(r'Queued (\d+)', pill_q)
        check('offline: queued badge shows pending ops', bool(m) and int(m.group(1)) >= 1, pill_q)
        page.wait_for_timeout(2800)
        shot1 = os.path.join(OUT, 'nightops-live-worker-390.png')
        page.screenshot(path=shot1)
        results['screenshots'].append(shot1)
        check('screenshot worker-390 saved', os.path.exists(shot1), shot1)

        # offline reload: app shell + IndexedDB snapshot keep state
        try:
            page.reload(wait_until='domcontentloaded', timeout=15000)
            page.wait_for_selector('[data-testid=app-shell]', timeout=15000)
            page.wait_for_selector('[data-testid=today-hud]', timeout=10000)
            prog2 = page.locator('[data-testid=today-progress]').inner_text()
            check('offline reload: state restored from IndexedDB (1 / 5)', '1 / 5' in prog2, prog2)
        except Exception as e:
            check('offline reload: state restored from IndexedDB', False, repr(e)[:200])

        ctx.set_offline(False)
        errs['offline_phase'][0] = False
        pill_on = wait_pill(page, lambda t: 'Online' in t and 'Queued' not in t, timeout=20000)
        check('online: queue drains and pill returns to Online', 'Online' in pill_on and 'Queued' not in pill_on, pill_on)
        page.wait_for_timeout(1200)
        prog3 = page.locator('[data-testid=today-progress]').inner_text()
        check('online: synced progress kept (1 / 5)', '1 / 5' in prog3, prog3)

        # Car Memory add → reload → persists from D1
        page.click('[data-testid=tab-cars]')
        page.wait_for_selector('[data-testid=cars-add]')
        page.click('[data-testid=cars-add]')
        page.wait_for_selector('[data-testid=car-plate-input]')
        page.fill('[data-testid=car-plate-input]', '4483')
        page.fill('[data-testid=car-model-input]', 'BMW 5')
        page.click('button:has-text("Black")')
        page.fill('[data-testid=car-notes-input]', 'Near elevator')
        page.click('[data-testid=car-save]')
        page.wait_for_selector('[data-testid=car-card]', timeout=6000)
        check('cars: Car Memory card added for 4483', '4483' in page.locator('[data-testid=car-card]').first.inner_text())
        page.wait_for_timeout(2500)
        page.reload(wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=app-shell]', timeout=15000)
        page.click('[data-testid=tab-cars]')
        page.wait_for_selector('[data-testid=car-card]', timeout=8000)
        card_text = page.locator('[data-testid=car-card]').first.inner_text()
        check('cars: Car Memory persists after reload (BMW 5)', '4483' in card_text and 'BMW 5' in card_text, card_text.replace('\n', ' | ')[:120])
        st = read_state_from_page(page)
        v4483 = next((v for v in st.get('vehicles', []) if v['plate_key'] == '4483'), None)
        check('D1: vehicle 4483 stored with BMW 5 in server state', bool(v4483) and v4483.get('model') == 'BMW 5', v4483)

        # 3D map + focus floor + screenshot
        page.click('[data-testid=tab-route]')
        page.wait_for_selector('[data-testid=map3d]', timeout=8000)
        page.wait_for_timeout(1000)
        renderer = page.locator('[data-testid=map3d-canvas-wrap]').get_attribute('data-renderer')
        canvas_box = page.locator('[data-testid=map3d-canvas-wrap] canvas').first.bounding_box()
        check('3D map: canvas rendered', bool(canvas_box) and canvas_box['width'] > 200 and canvas_box['height'] > 200, f"renderer={renderer} box={canvas_box}")
        results['map_renderer'] = renderer
        page.click('[data-testid=floor-chip-B4]')
        page.wait_for_timeout(900)
        ov = no_overflow(page)
        check('3D map: no overflow after floor focus (390)', ov['ok'], ov)
        shot2 = os.path.join(OUT, 'nightops-live-3d-map.png')
        page.screenshot(path=shot2)
        results['screenshots'].append(shot2)
        check('screenshot 3d-map saved', os.path.exists(shot2), shot2)

        # Pillar Snap + distance
        page.click('[data-testid=pillar-snap-open]')
        page.wait_for_selector('[data-testid=snap-apply]')
        page.click('[data-testid=snap-apply]')
        page.wait_for_timeout(600)
        bar = page.locator('[data-testid=hybrid-location-bar]').inner_text()
        check('hybrid location: Pillar Snap sets "At pillar" position', 'At pillar' in bar, bar.replace('\n', ' ')[:120])
        check('hybrid location: live distance to next car shown', page.locator('[data-testid=nav-distance]').count() > 0)
        ctx.close()

        # ══════════════════════ DESKTOP 1440×900 — MANAGER FLOW ══════════════════════
        ctx2 = browser.new_context(viewport={'width': 1440, 'height': 900}, locale='en-US', accept_downloads=True)
        page = ctx2.new_page()
        attach_errors(page, 'desktop-manager', errs)
        page.goto(BASE, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=onb-lang-en]', timeout=20000)
        page.click('[data-testid=onb-lang-en]')
        page.click('[data-testid=onb-role-manager]')
        page.click('[data-testid=onb-role-next]')
        page.wait_for_selector('[data-testid=onb-company-yujin]')
        page.click('[data-testid=onb-company-yujin]')
        page.click('[data-testid=onb-company-next]')
        page.wait_for_selector('[data-testid=onb-building-haeundae-zenith]')
        page.click('[data-testid=onb-building-haeundae-zenith]')
        page.click('[data-testid=onb-building-next]')
        page.fill('[data-testid=onb-name-input]', 'QA Manager')
        page.click('[data-testid=onb-start]')
        page.wait_for_selector('[data-testid=app-shell][data-role=manager]', timeout=20000)
        page.wait_for_selector('[data-testid=tab-dispatch]')
        check('manager: lands on Dispatch with 5 tabs', page.locator('nav [data-testid^=tab-]').count() == 5)
        ov = no_overflow(page)
        check('manager dispatch: no overflow (1440)', ov['ok'], ov)

        page.click('[data-testid=dispatch-sample1]')
        page.wait_for_selector('[data-testid=parse-count]', timeout=5000)
        page.wait_for_timeout(400)
        check('manager parse: 5 car cards', page.locator('[data-testid=parsed-job]').count() == 5)
        page.click('[data-testid=dispatch-save]')
        page.wait_for_selector('[data-testid=live-done]', timeout=8000)
        page.wait_for_timeout(1500)
        check('manager: dispatch → Live tab with 0 / 5', '0 / 5' in page.locator('[data-testid=live-done]').inner_text(), page.locator('[data-testid=live-done]').inner_text())
        check('manager Live: worker card shown', page.locator('[data-testid=live-worker-card]').count() >= 1)
        ov = no_overflow(page)
        check('manager Live: no overflow (1440)', ov['ok'], ov)
        shot3 = os.path.join(OUT, 'nightops-live-manager.png')
        page.screenshot(path=shot3)
        results['screenshots'].append(shot3)
        check('screenshot manager saved', os.path.exists(shot3), shot3)

        # manager live: reply input present (wait for jobs alert via worker later; skip if none)
        page.click('[data-testid=tab-buildings]')
        page.wait_for_selector('[data-testid=bld-calibrate]')
        ov = no_overflow(page)
        check('manager buildings: no overflow (1440)', ov['ok'], ov)
        page.click('[data-testid=bld-calibrate]')
        page.wait_for_selector('[data-testid=calibrator-board]')
        page.click('[data-testid=cal-floor-B4]')
        page.wait_for_timeout(400)
        zone_a = page.locator('[data-testid=cal-zone-A]')
        box = zone_a.bounding_box()
        page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
        page.mouse.down()
        page.mouse.move(box['x'] + box['width'] / 2 + 36, box['y'] + box['height'] / 2 + 10, steps=6)
        page.mouse.up()
        page.wait_for_timeout(250)
        page.click('[data-testid=calibrator-save]')
        page.wait_for_timeout(2500)
        st = read_state_from_page(page)
        z = st.get('b4zoneA') or {}
        check('calibrator: B4 zone A moved and saved to D1', z.get('x', 0.04) > 0.05, z)
        invite = st.get('invite')
        check('manager: invite code present', bool(invite) and bool(re.match(r'^[A-Z]{3}-[A-Z0-9]{3}$', str(invite))), invite)

        page.click('[data-testid=tab-quality]')
        page.wait_for_selector('[data-testid=notice-done]')
        check('quality: 5 Korean resident notice templates', page.locator('[data-testid^=notice-]').count() == 5)
        page.select_option('[data-testid=q-notice-job]', index=1)
        page.wait_for_timeout(250)
        notice_text = page.locator('[data-testid=notice-done]').inner_text()
        check('quality: notice auto-fills plate + position', '4483' in notice_text and 'B' in notice_text, notice_text[:120].replace('\n', ' '))
        ov = no_overflow(page)
        check('manager quality: no overflow (1440)', ov['ok'], ov)

        page.click('[data-testid=tab-team]')
        page.wait_for_selector('[data-testid=team-invite-code]')
        code_txt = page.locator('[data-testid=team-invite-code]').inner_text().strip()
        check('team: invite code shown', code_txt == invite, f'{code_txt} vs {invite}')
        check('team: roster lists manager', page.locator('[data-testid=team-member-row]').count() >= 1)
        try:
            with page.expect_download(timeout=6000) as dl:
                page.click('[data-testid=team-export-csv]')
            download = dl.value
            check('team: CSV settlement export downloads', download.suggested_filename.startswith('nightops-settlement'), download.suggested_filename)
        except Exception as e:
            check('team: CSV settlement export downloads', False, repr(e)[:180])
        ov = no_overflow(page)
        check('manager team: no overflow (1440)', ov['ok'], ov)

        # ══════════════════════ MOBILE — INVITE CODE JOIN → NOT FOUND → MANAGER REPLY ══════════════════════
        ctx3 = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='en-US')
        page = ctx3.new_page()
        attach_errors(page, 'mobile-join', errs)
        page.goto(BASE, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=onb-lang-en]', timeout=20000)
        page.click('[data-testid=onb-lang-en]')
        page.click('[data-testid=onb-role-worker]')
        page.click('[data-testid=onb-role-next]')
        page.wait_for_selector('[data-testid=onb-code-input]')
        page.fill('[data-testid=onb-code-name]', 'Join QA')
        page.fill('[data-testid=onb-code-input]', invite or 'XXX-XXX')
        page.click('[data-testid=onb-code-join]')
        page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=15000)
        page.wait_for_selector('[data-testid=today-hud]', timeout=10000)
        plate_j = page.locator('[data-testid=today-plate]').inner_text().strip()
        check('invite join: worker sees manager shift immediately (4483)', plate_j == '4483', plate_j)

        # worker taps Not Found → manager Live alert → 1-tap reply → worker sees reply banner
        page.click('[data-testid=today-notfound]')
        page.wait_for_timeout(1800)
        page2 = page  # naming only
        mgr = ctx2.pages[0]
        mgr.click('[data-testid=tab-live]')
        try:
            mgr.wait_for_selector('[data-testid=live-alert]', timeout=15000)
            alert_txt = mgr.locator('[data-testid=live-alert]').first.inner_text()
            check('manager Live: Not-Found alert appears within polling', 'Not found' in alert_txt and '4483' in alert_txt, alert_txt.replace('\n', ' ')[:100])
            mgr.click('[data-testid=live-reply-open]')
            mgr.wait_for_selector('[data-testid=live-reply-input]')
            pref = mgr.input_value('[data-testid=live-reply-input]')
            check('manager Live: reply input prefilled from Car Memory (BMW 5 검은색)', pref == 'BMW 5 검은색', pref)
            mgr.click('[data-testid=live-reply-send]')
            mgr.wait_for_timeout(1200)
            mgr.screenshot(path=os.path.join(OUT, 'nightops-live-manager-alert.png'))
        except Exception as e:
            check('manager Live: Not-Found alert + reply flow', False, repr(e)[:200])
        page.reload(wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=app-shell]', timeout=15000)
        try:
            page.wait_for_selector('[data-testid=cantfind-card]', timeout=12000)
            page.wait_for_selector('[data-testid=cantfind-card]:has-text("BMW 5 검은색")', timeout=12000)
            cf = page.locator('[data-testid=cantfind-card]').first.inner_text()
            check('worker: manager reply banner appears on Not-Found car', 'BMW 5 검은색' in cf, cf.replace('\n', ' ')[:140])
            page.wait_for_timeout(700)
            cf2 = page.locator('[data-testid=cantfind-card]').first.inner_text()
            check('worker: reply translated (BMW 5, black) with Korean kept', 'BMW 5, black' in cf2, cf2.replace('\n', ' ')[:140])
        except Exception as e:
            check('worker: manager reply banner appears on Not-Found car', False, repr(e)[:200])
        ctx3.close()
        ctx2.close()

        # ══════════════════════ MOBILE — 1-TAP DEMO MODE + LIVE TRANSLATION + ROLE SWITCH ══════════════════════
        ctx4 = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='en-US')
        page = ctx4.new_page()
        attach_errors(page, 'mobile-demo', errs)
        page.goto(BASE, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=onb-lang-en]', timeout=20000)
        page.click('[data-testid=onb-lang-en]')
        page.wait_for_selector('[data-testid=onb-demo]')
        page.click('[data-testid=onb-demo]')
        page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=20000)
        page.wait_for_selector('[data-testid=today-hud]', timeout=10000)
        check('demo: 1-tap demo opens worker HUD with Zenith shift', '4483' in page.locator('[data-testid=today-plate]').inner_text())
        mem_txt = page.locator('[data-testid=today-memory]').inner_text()
        check('demo: Car Memory auto-fills BMW 5 · Black', 'BMW 5' in mem_txt and 'Black' in mem_txt, mem_txt.replace('\n', ' ')[:100])
        page.click('[data-testid=today-done]')
        page.wait_for_selector('text=B5 · B19', timeout=6000)
        page.wait_for_timeout(1400)
        page.click('[data-testid=today-done]')
        try:
            page.wait_for_selector('text=B4 · F69', timeout=8000)
            check('demo: route advances B5 A04 → B5 B19 → B4 F69', True)
        except PWTimeout:
            check('demo: route advances to B4 F69', False, page.locator('[data-testid=today-pillar]').inner_text())
        hud_txt = ''
        for _ in range(20):
            hud_txt = page.locator('[data-testid=today-hud]').inner_text()
            if 'lower body' in hud_txt.lower() or 'sticker' in hud_txt.lower():
                break
            page.wait_for_timeout(300)
        check('demo: Korean note shown with 4-language translation (하단 → lower body)', ('하단' in hud_txt) and ('lower body' in hud_txt.lower()), hud_txt.replace('\n', ' ')[:160])
        # role switch manager view (demo)
        page.click('[data-testid=header-role-switch]')
        page.wait_for_selector('[data-testid=app-shell][data-role=manager]', timeout=8000)
        page.wait_for_selector('[data-testid=tab-live]')
        page.click('[data-testid=tab-live]')
        page.wait_for_selector('[data-testid=live-done]', timeout=8000)
        page.wait_for_timeout(1200)
        ld = page.locator('[data-testid=live-done]').inner_text()
        check('demo: role switch shows Manager Live with worker progress (2 / 5)', '2 / 5' in ld, ld)
        ov = no_overflow(page)
        check('demo: no overflow (390)', ov['ok'], ov)
        ctx4.close()

        browser.close()

    # ── error accounting ─────────────────────────────────────────────────────
    real_console_errors = [e for e in results['console_errors'] if not e['offline']]
    offline_net = [e for e in results['console_errors'] if e['offline']]
    results['real_console_errors'] = real_console_errors
    results['offline_expected_net'] = offline_net
    check('zero page errors', len(results['page_errors']) == 0, results['page_errors'][:3])
    check('zero console errors outside offline window', len(real_console_errors) == 0, real_console_errors[:3])

    passed = sum(1 for c in results['checks'] if c['ok'])
    total = len(results['checks'])
    results['summary'] = {'passed': passed, 'total': total, 'failed': [c['name'] for c in results['checks'] if not c['ok']]}
    out_json = os.path.join(os.path.dirname(__file__), '..', 'qa-results.json')
    with open(out_json, 'w') as f:
        json.dump(results, f, indent=2, ensure_ascii=False)
    print(f"\nQA SUMMARY: {passed}/{total} checks passed; console_errors={len(real_console_errors)} page_errors={len(results['page_errors'])} offline_net={len(offline_net)}")
    if results['summary']['failed']:
        print('FAILED:', results['summary']['failed'])
    return 0 if passed == total and len(results['page_errors']) == 0 and len(real_console_errors) == 0 else 1


if __name__ == '__main__':
    sys.exit(run())

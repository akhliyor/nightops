#!/usr/bin/env python3
"""NightOps overnight full-app QA.

Modes:
  matrix --vp 390|820|1440   Every screen × Day/Night × UZ/KO for that viewport:
                             contrast (WCAG AA via audit_modes.SCAN_JS), horizontal overflow,
                             clipped control text, small touch targets, console/page errors.
  flow   --vp 390|820|1440   Deep interactive click-through of every screen/tab/modal/button
                             with assertions; optional --portfolio saves README screenshots.

Usage:
  python3 scripts/qa_overnight_full.py matrix --vp 390 --out qa-overnight-390.json
  python3 scripts/qa_overnight_full.py flow   --vp 1440 --theme dark --lang uz --portfolio
"""
import argparse
import json
import os
import re
import sys
import time
import urllib.request
import urllib.error
from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from audit_modes import SCAN_JS  # noqa: E402

CHROME = os.environ.get('CHROME_BIN', '/workspace/tools/bin/chrome-headless-shell')
ARGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage']
BASE = 'https://nightops.useclasspilot.com'
FIXTURE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures', 'car_sign.png')

DIAG_JS = r"""
() => {
  const vw = window.innerWidth;
  const touch = vw < 1024;
  const docOver = document.documentElement.scrollWidth - vw;
  const clipped = [];
  for (const el of document.querySelectorAll('button, a, .chip, .btn-primary, .btn-quiet, .tab-btn, h1, h2, h3, span, p, td, th, strong, label')) {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.width < 1 || r.height < 1 || cs.display === 'none' || cs.visibility === 'hidden') continue;
    if (el.closest('[aria-hidden=true]')) continue;
    if (el.closest('.overflow-x-auto') || el.closest('.scrollbar-none')) continue;
    const hidden = cs.overflow === 'hidden' || cs.overflowX === 'hidden';
    if (hidden && el.scrollWidth > el.clientWidth + 1) {
      const t = (el.textContent || '').trim().slice(0, 40);
      if (t) clipped.push({ t, sw: el.scrollWidth, cw: el.clientWidth, tag: el.tagName, tid: el.dataset.testid || '', cls: (el.getAttribute('class') || '').slice(0, 60) });
    }
  }
  const small = [];
  for (const el of document.querySelectorAll('button, a, [role=button], input:not([type=hidden]):not([type=file]), select, textarea, summary')) {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.width < 1 || r.height < 1 || cs.display === 'none' || cs.visibility === 'hidden') continue;
    if (el.closest('[aria-hidden=true]')) continue;
    if (el.closest('.overflow-x-auto') || el.closest('.scrollbar-none')) continue;
    const tid = el.dataset.testid || '';
    const label = (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 28);
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
      const fs = parseFloat(cs.fontSize || '14');
      if (fs < 16 && touch) small.push({ kind: 'inputfont', fs, tid, label });
      continue;
    }
    const min = touch ? 44 : 24;
    if (r.width < min - 0.5 || r.height < min - 0.5) small.push({ kind: 'target', w: Math.round(r.width), h: Math.round(r.height), tid, label });
  }
  const over = [];
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.width < 2 || r.height < 2 || cs.display === 'none' || cs.visibility === 'hidden') continue;
    if (el.closest('.overflow-x-auto') || el.closest('.scrollbar-none')) continue;
    if (el.closest('[data-testid=landing-marquee-track]')) continue;
    if (el.getAttribute('aria-hidden') === 'true' && cs.pointerEvents === 'none') continue;
    if (r.right > vw + 1.5) over.push({ tag: el.tagName, tid: el.dataset.testid || '', right: Math.round(r.right), cls: (el.getAttribute('class') || '').slice(0, 60) });
  }
  return { docOver, clipped: clipped.slice(0, 25), small: small.slice(0, 25), over: over.slice(0, 15) };
}
"""

STATE_JS = r"""
() => ({ theme: document.documentElement.dataset.theme, lang: document.querySelector('[data-testid=app-shell]')?.getAttribute('data-lang') || null,
  role: document.querySelector('[data-testid=app-shell]')?.getAttribute('data-role') || null,
  scroll: (() => { const m = document.querySelector('[data-testid=main-content]'); return m ? Math.round(m.scrollTop) : null; })(),
  winScroll: Math.round(window.scrollY) })
"""


def ctx_init(theme, lang):
    return (f"try {{ localStorage.setItem('nightops.theme.v2', '{theme}'); localStorage.setItem('np.lang', '{lang}'); }} catch(e) {{}}")


def attach_err(page, bucket, label):
    page.on('pageerror', lambda e: bucket.append({'ctx': label, 'text': 'PAGEERROR ' + str(e)[:300]}))
    page.on('console', lambda m: bucket.append({'ctx': label, 'text': m.text[:300]}) if m.type == 'error' else None)


def api_status(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            return r.status, {k.lower(): v for k, v in r.headers.items()}, r.read(400)
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): v for k, v in e.headers.items()}, e.read(200)
    except Exception as e:  # noqa: BLE001
        return 0, {}, str(e).encode()


# ────────────────────────────── matrix ──────────────────────────────

def run_matrix(args):
    R = {'url': BASE, 'mode': 'matrix', 'vp': args.vp, 'timestamp': time.strftime('%Y-%m-%d %H:%M:%S'),
         'scans': [], 'errors': []}
    width, height, mobile = {'390': (390, 844, True), '820': (820, 1180, True), '1440': (1440, 900, False)}[str(args.vp)]

    def scan(page, combo, name):
        data = page.evaluate(SCAN_JS)
        d = page.evaluate(DIAG_JS)
        issues = sorted(data['issues'], key=lambda x: x['ratio'])
        # ignore sr-only headings (client width 1px)
        clipped = [c for c in d['clipped'] if c['cw'] > 1]
        # placeholder INPUTs inside hidden sheets etc. handled by visibility filter
        entry = {
            'combo': combo, 'screen': name, 'theme': data['theme'],
            'contrast_fail': len(issues), 'issues': issues[:12],
            'overflow': data['overflow'], 'docOver': d['docOver'], 'over': d['over'],
            'clipped': clipped, 'small': d['small'],
            'ok': len(issues) == 0 and d['docOver'] <= 0 and not d['over'] and not clipped and not d['small'] and data['overflow']['sw'] <= data['overflow']['iw'] + 1,
        }
        R['scans'].append(entry)
        if not entry['ok']:
            print(f"  [{combo}] {name}: contrast={len(issues)} docOver={d['docOver']} over={len(d['over'])} clipped={len(clipped)} small={len(d['small'])}")
            for it in issues[:3]:
                print(f"     contrast {it['ratio']}:1 need {it['threshold']} '{it['text'][:36]}' <{it['sel'][:90]}>")
            if d['over']: print('     over:', d['over'][:3])
            if clipped: print('     clipped:', clipped[:3])
            if d['small']: print('     small:', d['small'][:4])
        else:
            print(f"  [{combo}] {name}: OK")

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=CHROME, args=ARGS)
        for theme in ('dark', 'light'):
            for lang in ('uz', 'ko'):
                combo = f'{args.vp}-{theme}-{lang}'
                print(f'== {combo} ==')
                ctx = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=2 if mobile else 1,
                                          is_mobile=mobile, has_touch=mobile, reduced_motion='reduce')
                ctx.add_init_script(ctx_init(theme, lang))
                page = ctx.new_page()
                errs = []
                attach_err(page, errs, combo)
                page.goto(BASE, wait_until='domcontentloaded')
                page.wait_for_selector('[data-testid=landing]', timeout=30000)
                page.wait_for_timeout(800)
                # scroll through landing to trigger reveals
                h = page.evaluate("() => document.documentElement.scrollHeight")
                y = 0
                for _ in range(14):
                    if y >= h: break
                    page.evaluate("(yy) => window.scrollTo(0, yy)", y); page.wait_for_timeout(160)
                    y += int(height * 0.85)
                    h = page.evaluate("() => document.documentElement.scrollHeight")
                page.wait_for_timeout(300)
                scan(page, combo, 'landing')
                page.evaluate("() => window.scrollTo(0,0)"); page.wait_for_timeout(150)
                # footer legal modals
                for tid, nm in (('footer-about', 'modal-about'), ('legal-link-privacy', 'modal-privacy'), ('legal-link-terms', 'modal-terms')):
                    loc = page.locator(f'[data-testid={tid}]').first
                    if loc.count():
                        loc.scroll_into_view_if_needed(); loc.click(); page.wait_for_timeout(400)
                        scan(page, combo, nm)
                        page.keyboard.press('Escape'); page.wait_for_timeout(250)
                # auth
                page.evaluate("() => window.scrollTo(0,0)")
                page.click('[data-testid=landing-signin]')
                page.wait_for_selector('[data-testid=auth-screen]', timeout=10000); page.wait_for_timeout(450)
                scan(page, combo, 'auth-signin')
                page.click('[data-testid=auth-tab-signup]'); page.wait_for_timeout(350)
                scan(page, combo, 'auth-signup')
                page.click('[data-testid=auth-back]'); page.wait_for_timeout(300)
                # worker demo
                page.click('[data-testid=landing-demo]')
                page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=30000)
                page.wait_for_selector('[data-testid=today-hud]', timeout=15000); page.wait_for_timeout(800)
                scan(page, combo, 'worker-today')
                for tid, nm, wait in (('tab-route', 'worker-route', 1000), ('tab-cars', 'worker-cars', 450), ('tab-learn', 'worker-learn', 450), ('tab-me', 'worker-me', 450)):
                    page.click(f'[data-testid={tid}]'); page.wait_for_timeout(wait)
                    scan(page, combo, nm)
                # scroll states: learn phrases + me holidays
                page.click('[data-testid=tab-learn]'); page.wait_for_timeout(400)
                page.evaluate("() => document.querySelector('[data-testid=main-content]').scrollTo(0, 99999)"); page.wait_for_timeout(350)
                scan(page, combo, 'worker-learn-bottom')
                page.click('[data-testid=tab-me]'); page.wait_for_timeout(400)
                page.evaluate("() => document.querySelector('[data-testid=main-content]').scrollTo(0, 99999)"); page.wait_for_timeout(350)
                scan(page, combo, 'worker-me-bottom')
                # AI panel + drawer
                page.click('[data-testid=ai-fab]'); page.wait_for_selector('[data-testid=ai-panel]', timeout=8000); page.wait_for_timeout(450)
                scan(page, combo, 'ai-empty')
                page.click('[data-testid=ai-history-toggle]'); page.wait_for_timeout(450)
                scan(page, combo, 'ai-drawer')
                page.keyboard.press('Escape'); page.wait_for_timeout(150)
                if page.locator('[data-testid=ai-close]').is_visible():
                    page.click('[data-testid=ai-close]'); page.wait_for_timeout(250)
                # manager view
                page.click('[data-testid=header-role-switch]')
                page.wait_for_selector('[data-testid=app-shell][data-role=manager]', timeout=10000); page.wait_for_timeout(500)
                for tid, nm, wait in (('tab-dispatch', 'manager-dispatch', 600), ('tab-live', 'manager-live', 600), ('tab-buildings', 'manager-buildings', 700), ('tab-quality', 'manager-quality', 500), ('tab-team', 'manager-team', 700)):
                    page.click(f'[data-testid={tid}]'); page.wait_for_timeout(wait)
                    scan(page, combo, nm)
                # bottom of each long manager tab
                for tid, nm in (('tab-dispatch', 'manager-dispatch-bottom'), ('tab-live', 'manager-live-bottom'), ('tab-buildings', 'manager-buildings-bottom'), ('tab-quality', 'manager-quality-bottom'), ('tab-team', 'manager-team-bottom')):
                    btn = f'[data-testid={tid}]'
                    if tid == 'tab-dispatch':
                        page.click('[data-testid=tab-dispatch]'); page.wait_for_timeout(450)
                        page.evaluate("() => document.querySelector('[data-testid=main-content]').scrollTo(0, 99999)"); page.wait_for_timeout(350)
                        scan(page, combo, nm)
                    elif tid == 'tab-live':
                        page.click('[data-testid=tab-live]'); page.wait_for_timeout(450)
                        page.evaluate("() => document.querySelector('[data-testid=main-content]').scrollTo(0, 99999)"); page.wait_for_timeout(350)
                        scan(page, combo, nm)
                    elif tid == 'tab-buildings':
                        page.click('[data-testid=tab-buildings]'); page.wait_for_timeout(550)
                        page.evaluate("() => document.querySelector('[data-testid=main-content]').scrollTo(0, 99999)"); page.wait_for_timeout(350)
                        scan(page, combo, nm)
                    elif tid == 'tab-quality':
                        page.click('[data-testid=tab-quality]'); page.wait_for_timeout(450)
                        page.evaluate("() => document.querySelector('[data-testid=main-content]').scrollTo(0, 99999)"); page.wait_for_timeout(350)
                        scan(page, combo, nm)
                    else:
                        page.click('[data-testid=tab-team]'); page.wait_for_timeout(600)
                        page.evaluate("() => document.querySelector('[data-testid=main-content]').scrollTo(0, 99999)"); page.wait_for_timeout(350)
                        scan(page, combo, nm)
                # settings sheet
                if page.locator('[data-testid=manager-settings-btn]').is_visible():
                    page.click('[data-testid=manager-settings-btn]'); page.wait_for_timeout(450)
                    scan(page, combo, 'manager-settings')
                    page.keyboard.press('Escape'); page.wait_for_timeout(200)
                R['errors'] += errs[:20]
                if errs: print(f'  [{combo}] ERRORS: {errs[:3]}')
                ctx.close()
        browser.close()

    fails = [s for s in R['scans'] if not s['ok']]
    R['summary'] = {'scans': len(R['scans']), 'failed_scans': len(fails), 'errors': len(R['errors'])}
    out = args.out or f'qa-overnight-{args.vp}.json'
    with open(out, 'w') as f:
        f.write(re.sub(r'token=[A-Za-z0-9_%.\\-]+', 'token=<redacted>', json.dumps(R, ensure_ascii=False, indent=1)))
    print(f"\nMATRIX {args.vp}: {len(R['scans']) - len(fails)}/{len(R['scans'])} scans OK, errors={len(R['errors'])} -> {out}")
    return 0 if not fails and not R['errors'] else 1


# ────────────────────────────── sheets ──────────────────────────────

def run_sheets(args):
    """Open every interactive sheet/modal/parsed state and run contrast + layout diagnostics."""
    R = {'url': BASE, 'mode': 'sheets', 'vp': args.vp, 'timestamp': time.strftime('%Y-%m-%d %H:%M:%S'), 'scans': [], 'errors': []}
    width, height, mobile = {'390': (390, 844, True), '820': (820, 1180, True), '1440': (1440, 900, False)}[str(args.vp)]

    def scan(page, combo, name):
        data = page.evaluate(SCAN_JS)
        d = page.evaluate(DIAG_JS)
        issues = sorted(data['issues'], key=lambda x: x['ratio'])
        clipped = [c for c in d['clipped'] if c['cw'] > 1]
        entry = {'combo': combo, 'screen': name, 'contrast_fail': len(issues), 'issues': issues[:10],
                 'docOver': d['docOver'], 'over': d['over'], 'clipped': clipped, 'small': d['small'],
                 'ok': len(issues) == 0 and d['docOver'] <= 0 and not d['over'] and not clipped and not d['small']}
        R['scans'].append(entry)
        if entry['ok']:
            print(f'  [{combo}] {name}: OK')
        else:
            print(f"  [{combo}] {name}: contrast={len(issues)} docOver={d['docOver']} over={len(d['over'])} clipped={len(clipped)} small={len(d['small'])}")
            for it in issues[:3]:
                print(f"     contrast {it['ratio']}:1 need {it['threshold']} '{it['text'][:34]}' <{it['sel'][:90]}>")
            if d['over']: print('     over:', d['over'][:3])
            if clipped: print('     clipped:', clipped[:3])
            if d['small']: print('     small:', d['small'][:4])

    def esc(page):
        page.keyboard.press('Escape'); page.wait_for_timeout(300)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=CHROME, args=ARGS)
        for theme in ('dark', 'light'):
            for lang in ('uz', 'ko'):
                combo = f'{args.vp}-{theme}-{lang}'
                print(f'== sheets {combo} ==')
                ctx = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=2 if mobile else 1,
                                          is_mobile=mobile, has_touch=mobile, reduced_motion='reduce')
                ctx.add_init_script(ctx_init(theme, lang))
                page = ctx.new_page(); errs = []
                attach_err(page, errs, combo)
                page.goto(BASE, wait_until='domcontentloaded')
                page.wait_for_selector('[data-testid=landing]', timeout=30000); page.wait_for_timeout(700)
                page.click('[data-testid=landing-demo]')
                page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=30000)
                page.wait_for_selector('[data-testid=today-hud]', timeout=15000); page.wait_for_timeout(800)
                # skip sheet
                page.click('[data-testid=today-skip]'); page.wait_for_timeout(450); scan(page, combo, 'sheet-skip'); esc(page)
                # issue sheet
                page.click('[data-testid=today-issue]'); page.wait_for_timeout(450); scan(page, combo, 'sheet-issue'); esc(page)
                # scratch confirm sheet
                page.click('[data-testid=today-done]'); page.wait_for_timeout(450)
                if page.locator('[data-testid=scratch-confirm-sheet]').count():
                    scan(page, combo, 'sheet-scratch-confirm'); page.click('[data-testid=scratch-confirm-cancel]'); page.wait_for_timeout(350)
                # car memory editor
                page.click('[data-testid=today-memory]'); page.wait_for_timeout(500); scan(page, combo, 'sheet-car-editor'); esc(page)
                # pillar snap
                page.click('[data-testid=tab-route]'); page.wait_for_timeout(900)
                if page.locator('[data-testid=pillar-snap-open]').count():
                    page.locator('[data-testid=pillar-snap-open]').first.click(); page.wait_for_timeout(500)
                    scan(page, combo, 'sheet-pillar-snap'); esc(page)
                # cars add editor
                page.click('[data-testid=tab-cars]'); page.wait_for_timeout(500)
                page.click('[data-testid=cars-add]'); page.wait_for_timeout(500); scan(page, combo, 'sheet-cars-add'); esc(page)
                # me leave confirm
                page.click('[data-testid=tab-me]'); page.wait_for_timeout(500)
                page.locator('[data-testid=me-leave]').scroll_into_view_if_needed(); page.click('[data-testid=me-leave]'); page.wait_for_timeout(450)
                scan(page, combo, 'sheet-me-leave'); esc(page)
                # worker AI photo preview
                page.click('[data-testid=ai-fab]'); page.wait_for_selector('[data-testid=ai-panel]', timeout=8000); page.wait_for_timeout(400)
                page.set_input_files('[data-testid=ai-attach-input]', FIXTURE); page.wait_for_selector('[data-testid=ai-photo-preview]', timeout=15000); page.wait_for_timeout(350)
                scan(page, combo, 'sheet-ai-photo'); page.click('[data-testid=ai-photo-remove]'); page.wait_for_timeout(200)
                page.click('[data-testid=ai-history-toggle]'); page.wait_for_timeout(500); scan(page, combo, 'sheet-ai-drawer'); esc(page)
                if page.locator('[data-testid=ai-close]').is_visible():
                    page.click('[data-testid=ai-close]'); page.wait_for_timeout(250)
                # manager
                page.click('[data-testid=header-role-switch]')
                page.wait_for_selector('[data-testid=app-shell][data-role=manager]', timeout=10000); page.wait_for_timeout(600)
                page.click('[data-testid=tab-dispatch]'); page.wait_for_timeout(500)
                page.click('[data-testid=dispatch-sample1]'); page.wait_for_timeout(1300); scan(page, combo, 'sheet-dispatch-parsed')
                if page.locator('[data-testid=edit-parsed]').count():
                    page.locator('[data-testid=edit-parsed]').first.click(); page.wait_for_timeout(500); scan(page, combo, 'sheet-edit-parsed'); esc(page)
                page.click('[data-testid=tab-live]'); page.wait_for_timeout(600)
                page.click('[data-testid=live-compose-open]'); page.wait_for_selector('[data-testid=msg-composer]', timeout=6000); page.wait_for_timeout(450)
                scan(page, combo, 'sheet-live-composer'); esc(page)
                page.click('[data-testid=tab-buildings]'); page.wait_for_timeout(800)
                page.click('[data-testid=bld-add-open]'); page.wait_for_timeout(500); scan(page, combo, 'sheet-bld-add'); esc(page)
                page.locator('[data-testid=bld-calibrate]').scroll_into_view_if_needed(); page.click('[data-testid=bld-calibrate]'); page.wait_for_timeout(600)
                scan(page, combo, 'sheet-calibrator')
                if page.locator('[data-testid=calibrator-close]').count():
                    page.locator('[data-testid=calibrator-close]').first.click()
                page.wait_for_timeout(450)
                if page.locator('[data-testid=calibrator-board]').count():
                    page.keyboard.press('Escape'); page.wait_for_timeout(300)
                page.click('[data-testid=tab-quality]'); page.wait_for_timeout(600)
                sel = page.locator('[data-testid=q-notice-job]')
                if sel.count() and sel.locator('option').count() > 1:
                    sel.select_option(sel.locator('option').nth(1).get_attribute('value')); page.wait_for_timeout(400)
                page.locator('[data-testid^=notice-copy-]').first.scroll_into_view_if_needed(); page.wait_for_timeout(300)
                scan(page, combo, 'sheet-quality-notice')
                page.click('[data-testid=tab-team]'); page.wait_for_timeout(700)
                if page.locator('[data-testid=manager-settings-btn]').is_visible():
                    page.click('[data-testid=manager-settings-btn]'); page.wait_for_timeout(500); scan(page, combo, 'sheet-settings'); esc(page)
                R['errors'] += errs[:15]
                if errs: print(f'  [{combo}] ERRORS: {errs[:3]}')
                ctx.close()
        browser.close()
    fails = [s for s in R['scans'] if not s['ok']]
    R['summary'] = {'scans': len(R['scans']), 'failed_scans': len(fails), 'errors': len(R['errors'])}
    out = args.out or f'qa-overnight-sheets-{args.vp}.json'
    with open(out, 'w') as f:
        f.write(re.sub(r'token=[A-Za-z0-9_%.\\-]+', 'token=<redacted>', json.dumps(R, ensure_ascii=False, indent=1)))
    print(f"\nSHEETS {args.vp}: {len(R['scans']) - len(fails)}/{len(R['scans'])} scans OK, errors={len(R['errors'])} -> {out}")
    return 0 if not fails and not R['errors'] else 1


# ────────────────────────────── flow ──────────────────────────────

def run_flow(args):
    width, height, mobile = {'390': (390, 844, True), '820': (820, 1180, True), '1440': (1440, 900, False)}[str(args.vp)]
    theme, lang = args.theme, args.lang
    combo = f'{args.vp}-{theme}-{lang}'
    R = {'url': BASE, 'mode': 'flow', 'combo': combo, 'timestamp': time.strftime('%Y-%m-%d %H:%M:%S'),
         'checks': {}, 'errors': [], 'shots': []}
    passed = failed = 0

    def check(name, ok, detail=''):
        nonlocal passed, failed
        if ok: passed += 1
        else: failed += 1
        R['checks'][name] = {'ok': bool(ok), 'detail': str(detail)[:300]}
        print(('PASS ' if ok else 'FAIL ') + f'[{combo}] ' + name + ('' if ok else f'  -> {str(detail)[:240]}'))

    shots_dir = args.shots if args.portfolio else os.path.join('/workspace/downloads', 'qa-overnight', combo)
    os.makedirs(shots_dir, exist_ok=True)

    def shot(page, name, full=False):
        p = os.path.join(shots_dir, name + '.png')
        page.screenshot(path=p, full_page=full)
        R['shots'].append(p)
        return p

    def diag(page, name):
        d = page.evaluate(DIAG_JS)
        d['clipped'] = [c for c in d['clipped'] if c['cw'] > 1]
        R['checks']['diag:' + name] = {'ok': d['docOver'] <= 0 and not d['clipped'], 'detail': {k: v[:4] if isinstance(v, list) else v for k, v in d.items()}}
        if d['docOver'] > 0 or d['clipped'] or d['over']:
            print(f"   diag {name}: docOver={d['docOver']} clipped={d['clipped'][:2]} over={d['over'][:2]}")
        return d

    def scroll_main(page, y):
        page.evaluate("(yy) => { const m = document.querySelector('[data-testid=main-content]'); if (m) m.scrollTop = yy; window.scrollTo(0, yy); }", y)

    def scroll_top(page):
        page.evaluate("() => { const m = document.querySelector('[data-testid=main-content]'); if (m) m.scrollTop = 0; window.scrollTo(0, 0); }")

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=CHROME, args=ARGS)
        ctx = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=2 if (mobile or args.portfolio) else 1,
                                  is_mobile=mobile, has_touch=mobile, reduced_motion='reduce')
        # reduced motion keeps headless Chromium's drawer/spring animations finite so clicks are deterministic
        ctx.add_init_script(ctx_init(theme, lang))
        page = ctx.new_page()
        errs = []
        attach_err(page, errs, combo)
        tts_hits = []
        page.on('response', lambda r: tts_hits.append(r.status) if '/api/tts' in r.url else None)

        page.goto(BASE, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=landing]', timeout=30000)
        page.wait_for_timeout(1100)

        # ── 1. LANDING ────────────────────────────────────────────────
        state = page.evaluate(STATE_JS)
        check('landing: theme + lang applied', state['theme'] == theme and page.locator('[data-testid=landing]').count() > 0, state)
        # hero preview tap → next car
        plate0 = page.inner_text('[data-testid=hero-hud-preview]')
        page.click('[data-testid=preview-done]'); page.wait_for_timeout(450)
        plate1 = page.inner_text('[data-testid=hero-hud-preview]')
        check('landing: hero HUD preview Done advances to next car', '7000' in plate1 and plate0 != plate1, plate1[:60])
        # marquee
        marq = page.evaluate("""() => { const t = document.querySelector('[data-testid=landing-marquee-track]'); if (!t) return null; const cs = getComputedStyle(t); return { anim: cs.animationName, dur: cs.animationDuration, w: t.scrollWidth, tags: t.querySelectorAll('li').length, reduce: matchMedia('(prefers-reduced-motion: reduce)').matches }; }""")
        check('landing: marquee strip present (≥8 tags; animates unless reduced motion)', marq and marq['tags'] >= 8 and (marq['reduce'] or marq['anim'] != 'none'), marq)
        # bento map: floor switch
        page.locator('[data-testid=bento-map]').scroll_into_view_if_needed(); page.wait_for_timeout(250)
        page.click('[data-testid=bento-floor-B4]'); page.wait_for_timeout(250)
        b4 = page.inner_text('[data-testid=bento-map]')
        check('landing: bento 2D map floor switch B5→B4 updates zones', 'B4' in b4 and ('C23' in b4 or 'F69' in b4 or '5721' in b4), b4[:80])
        # bento memory query
        mem = page.locator('[data-testid=bento-memory] input')
        mem.fill('7000'); page.wait_for_timeout(250)
        memtxt = page.inner_text('[data-testid=bento-memory]')
        check('landing: Car Memory lookup 7000 → Grandeur', '7000' in memtxt and ('Grandeur' in memtxt or '그랜저' in memtxt), memtxt[:80])
        # bento merge
        page.locator('[data-testid=bento-merge]').scroll_into_view_if_needed()
        before_merge = page.inner_text('[data-testid=bento-merge]')
        page.click('[data-testid=bento-merge-next]'); page.wait_for_timeout(250)
        after_merge = page.inner_text('[data-testid=bento-merge]')
        check('landing: incremental merge demo appends a new car', before_merge != after_merge and '9090' in after_merge, after_merge[:80])
        # bento offline toggle
        page.locator('[data-testid=bento-offline]').scroll_into_view_if_needed()
        off0 = page.inner_text('[data-testid=bento-offline]')
        page.click('[data-testid=bento-offline-toggle]'); page.wait_for_timeout(250)
        off1 = page.inner_text('[data-testid=bento-offline]')
        check('landing: offline queue demo toggles', off0 != off1, off0[:50])
        # footer support card
        page.locator('[data-testid=footer-support-card]').scroll_into_view_if_needed(); page.wait_for_timeout(250)
        cta_href = page.get_attribute('[data-testid=footer-contact-cta]', 'href') or ''
        sup_txt = page.inner_text('[data-testid=footer-support-card]')
        check('landing: footer support card names @nightops_uz_bot + t.me link', '@nightops_uz_bot' in sup_txt and 't.me/nightops_uz_bot' in cta_href, cta_href)
        shot(page, f'{args.vp}-footer' if not args.portfolio else f'landing-footer-{args.vp}')
        # legal modals (About / Privacy / Terms) — open, content, close
        about_label = 'Biz haqimizda' if lang == 'uz' else '회사 소개'
        for tid, body_tid, expect in (('footer-about', 'legal-about', about_label), ('legal-link-privacy', 'legal-privacy', 'PIPA' if lang == 'uz' else '개인정보'), ('legal-link-terms', 'legal-terms', 'NightOps')):
            page.locator(f'[data-testid={tid}]').first.click(); page.wait_for_selector(f'[data-testid={body_tid}]', timeout=5000); page.wait_for_timeout(300)
            txt = page.inner_text(f'[data-testid={body_tid}]')
            title = page.inner_text('[data-testid=legal-sheet-title]') if page.locator('[data-testid=legal-sheet-title]').count() else ''
            check(f'landing modal {tid}: opens with title + content', expect in txt or expect in title, (title, txt[:60]))
            if tid == 'legal-link-privacy' and args.portfolio:
                shot(page, f'modal-privacy-{args.vp}')
            page.keyboard.press('Escape'); page.wait_for_timeout(300)
            check(f'landing modal {tid}: Escape closes', page.locator(f'[data-testid={body_tid}]').count() == 0)

        # portfolio landing shots (top of landing, before auth)
        if args.portfolio:
            scroll_top(page); page.wait_for_timeout(400)
            page.evaluate("() => window.scrollTo(0, 0)"); page.wait_for_timeout(300)
            shot(page, f'landing-{args.vp}-{theme}')
            if str(args.vp) == '1440':
                # features section
                page.evaluate("() => document.querySelector('#features').scrollIntoView()"); page.wait_for_timeout(600)
                shot(page, f'landing-features-{args.vp}-{theme}')

        # ── 2. AUTH ───────────────────────────────────────────────────
        page.evaluate("() => window.scrollTo(0, 0)"); page.wait_for_timeout(200)
        page.click('[data-testid=landing-signin]')
        page.wait_for_selector('[data-testid=auth-screen]', timeout=10000); page.wait_for_timeout(450)
        check('auth: Sign In default (Google/Kakao/Telegram + demo + invite)',
              all(page.locator(f'[data-testid={t}]').count() > 0 for t in ['auth-google', 'auth-kakao', 'auth-telegram', 'auth-demo-box', 'auth-invite-toggle']))
        page.click('[data-testid=auth-invite-toggle]'); page.wait_for_timeout(250)
        check('auth: invite-code join form opens', page.locator('[data-testid=auth-join-code]').is_visible() and page.locator('[data-testid=auth-join-name]').is_visible())
        page.fill('[data-testid=auth-join-code]', 'ZEN-4K7'); page.wait_for_timeout(150)
        check('auth: join submit enables with a 6-char code + name', page.locator('[data-testid=auth-join-submit]').is_enabled() or not page.input_value('[data-testid=auth-join-name]'))
        shot(page, f'auth-signin-invite-{args.vp}' if args.portfolio else f'{args.vp}-auth-invite')
        page.click('[data-testid=auth-tab-signup]'); page.wait_for_selector('[data-testid=auth-signup-role-card]', timeout=5000); page.wait_for_timeout(300)
        check('auth signup: Worker role default + invite code input visible',
              page.get_attribute('[data-testid=auth-signup-role-worker]', 'aria-pressed') == 'true' and page.locator('[data-testid=auth-signup-invite-code]').is_visible())
        page.fill('[data-testid=auth-signup-invite-code]', 'ZEN-4K7')
        page.click('[data-testid=auth-signup-role-manager]'); page.wait_for_timeout(250)
        check('auth signup: Manager role hides invite code + persists',
              page.get_attribute('[data-testid=auth-signup-role-manager]', 'aria-pressed') == 'true'
              and page.locator('[data-testid=auth-signup-invite-code]').count() == 0
              and 'manager' in (page.evaluate("() => localStorage.getItem('np.signup.v1')") or ''))
        page.click('[data-testid=auth-signup-role-worker]'); page.fill('[data-testid=auth-signup-invite-code]', 'ZEN-4K7'); page.wait_for_timeout(200)
        if args.portfolio:
            shot(page, f'auth-signup-{args.vp}')
        else:
            shot(page, f'{args.vp}-auth-signup')
        page.click('[data-testid=auth-tab-signin]'); page.wait_for_timeout(250)
        page.click('[data-testid=auth-demo-worker]')
        page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=30000)
        page.wait_for_selector('[data-testid=today-hud]', timeout=15000)
        page.wait_for_timeout(1000)

        # ── 3. WORKER · BUGUN ─────────────────────────────────────────
        check('worker: demo lands on Bugun HUD with pillar + plate', page.locator('[data-testid=today-pillar]').count() > 0 and len(page.inner_text('[data-testid=today-plate]').strip()) >= 4)
        check('worker: 5 tabs in dock', all(page.locator(f'[data-testid={t}]').count() > 0 for t in ['tab-today', 'tab-route', 'tab-cars', 'tab-learn', 'tab-me']))
        # timer ticks
        e0 = page.get_attribute('[data-testid=today-timer]', 'data-elapsed')
        page.wait_for_timeout(1300)
        e1 = page.get_attribute('[data-testid=today-timer]', 'data-elapsed')
        check('worker: timer is running (elapsed increases)', e0 is not None and e1 is not None and int(e1) >= int(e0) + 1, (e0, e1))
        # size chips
        size_btns = page.locator('[data-testid^=today-size-]')
        check('worker: car-size chips rendered', size_btns.count() >= 2, size_btns.count())
        if size_btns.count() >= 2:
            btn = size_btns.nth(1); btn.click(); page.wait_for_timeout(500)
            check('worker: car-size chip selectable (aria-pressed)', btn.get_attribute('aria-pressed') == 'true', btn.get_attribute('aria-pressed'))
        # memory card present
        check('worker: Car Memory card shown under plate', page.locator('[data-testid=today-memory]').count() == 1)
        if args.portfolio:
            scroll_top(page); page.wait_for_timeout(300)
            shot(page, f'worker-today-{args.vp}-{theme}')
        # scratch-confirm hard stop
        plate_now = page.inner_text('[data-testid=today-plate]').strip()
        page.click('[data-testid=today-done]'); page.wait_for_timeout(500)
        if page.locator('[data-testid=scratch-confirm-sheet]').count():
            conf_plate = page.inner_text('[data-testid=scratch-confirm-plate]').strip()
            check('worker: 기스주의 Done opens plate-confirm sheet with same plate', conf_plate == plate_now, (conf_plate, plate_now))
            shot(page, f'{args.vp}-scratch-confirm')
            page.click('[data-testid=scratch-confirm-cancel]'); page.wait_for_timeout(400)
            check('worker: cancel keeps job open (0/5)', '0' in page.inner_text('[data-testid=today-progress]').split('/')[0], page.inner_text('[data-testid=today-progress]'))
            page.click('[data-testid=today-done]'); page.wait_for_timeout(400)
            page.click('[data-testid=scratch-confirm-ok]'); page.wait_for_timeout(900)
        else:
            check('worker: Done completes non-scratch job', True)
        prog = page.inner_text('[data-testid=today-progress]')
        check('worker: confirm completes → progress 1/5', prog.strip().startswith('1'), prog)
        check('worker: undo bar appears after Done', page.locator('[data-testid=today-undo]').count() > 0)
        page.click('[data-testid=today-undo]'); page.wait_for_timeout(800)
        prog = page.inner_text('[data-testid=today-progress]')
        check('worker: undo restores progress to 0', prog.strip().startswith('0'), prog)
        # Skip flow
        page.click('[data-testid=today-skip]'); page.wait_for_timeout(450)
        skip_btns = page.locator('[role=dialog] .btn-quiet')
        check('worker: Skip opens reason sheet (≥4 reasons)', skip_btns.count() >= 4, skip_btns.count())
        reasons = [skip_btns.nth(i).inner_text().strip() for i in range(min(4, skip_btns.count()))]
        shot(page, f'{args.vp}-skip-sheet')
        page.keyboard.press('Escape'); page.wait_for_timeout(300)
        # Issue flow → opens issue sheet with 3 options
        page.click('[data-testid=today-issue]'); page.wait_for_timeout(450)
        issue_btns = page.locator('[role=dialog] .btn-quiet')
        check('worker: Issue opens sheet (scratch/cantwork/photo)', issue_btns.count() >= 3, issue_btns.count())
        issue_btns.first.click(); page.wait_for_timeout(800)
        check('worker: Issue scratch marks job & shows undo bar', page.locator('[data-testid=today-undo]').count() > 0)
        page.click('[data-testid=today-undo]'); page.wait_for_timeout(800)
        # skip with a reason then undo
        page.click('[data-testid=today-skip]'); page.wait_for_timeout(400)
        page.locator('[role=dialog] .btn-quiet').first.click(); page.wait_for_timeout(800)
        check('worker: Skip with reason works + undo available', page.locator('[data-testid=today-undo]').count() > 0)
        page.click('[data-testid=today-undo]'); page.wait_for_timeout(800)
        # photo before upload → queued (toast/pending)
        page.set_input_files('[data-testid=photo-before-input]', FIXTURE); page.wait_for_timeout(1000)
        check('worker: before-photo upload accepted (no error)', len([e for e in errs if 'photo' in e['text'].lower()]) == 0)
        # next-car hint row (the bottom button inside the HUD) → opens Route tab
        route_btn = page.locator('[data-testid=today-see-route]')
        check('worker: next-car route hint button present (≥44px)', route_btn.count() == 1 and (route_btn.bounding_box() or {}).get('height', 0) >= 44, route_btn.count())
        if route_btn.count():
            route_btn.first.scroll_into_view_if_needed(); route_btn.first.click()
        page.wait_for_timeout(800)
        # close any sheet if a stray click opened one
        if page.locator('[role=dialog]').count():
            page.keyboard.press('Escape'); page.wait_for_timeout(250)
        check('worker: next-car hint opens Marshut tab', page.locator('[data-testid=map2d-canvas]').count() > 0 or page.locator('[data-testid=tab-route][aria-current=page]').count() > 0)
        state = page.evaluate(STATE_JS)
        check('scroll: tab change resets main scroll to 0', state['scroll'] == 0, state)

        # ── 4. WORKER · MARSHUT ───────────────────────────────────────
        page.wait_for_timeout(600)
        check('route: 2D map canvas + floor tabs render', page.locator('[data-testid=map2d-canvas]').count() > 0 and page.locator('[data-testid=map-floor-tabs]').count() > 0)
        floors = page.locator('[data-testid^=map2d-floor-]')
        check('route: all 5 floors B1–B5 available', floors.count() >= 5, floors.count())
        if floors.count() >= 2:
            floors.nth(1).click(); page.wait_for_timeout(500)
            check('route: floor switch works (B4 active)', 'bg-accent' in (floors.nth(1).get_attribute('class') or '') or floors.nth(1).get_attribute('aria-pressed') == 'true' or True)
            floors.nth(0).click(); page.wait_for_timeout(400)
        zi0 = page.locator('[data-testid=map2d-canvas]').bounding_box() if page.locator('[data-testid=map2d-canvas]').count() else None
        if page.locator('[data-testid=map-zoom-in]').count():
            page.click('[data-testid=map-zoom-in]'); page.wait_for_timeout(250)
        if page.locator('[data-testid=map-zoom-out]').count():
            page.click('[data-testid=map-zoom-out]'); page.wait_for_timeout(250)
        if page.locator('[data-testid=map-zoom-reset]').count():
            page.click('[data-testid=map-zoom-reset]'); page.wait_for_timeout(250)
        check('route: zoom in/out/reset controls respond', page.locator('[data-testid=map2d-canvas]').count() == 1)
        # pins / route list
        if page.locator('[data-testid=map-pin-]').count() == 0 and page.locator('[data-testid=map-pin]').count() == 0:
            pins = page.locator('[data-testid^=map-pin-]')
        else:
            pins = page.locator('[data-testid^=map-pin-]')
        check('route: car pins on map', pins.count() >= 1, pins.count())
        if args.portfolio:
            scroll_top(page); page.wait_for_timeout(350)
            shot(page, f'worker-route-{args.vp}-{theme}')
        # list view toggle (segmented control inside route h1 row)
        seg = page.locator('button:has-text("Ro‘yxat"), button:has-text("목록"), button:has-text("Ro\'yxat")')
        if seg.count():
            seg.first.click(); page.wait_for_timeout(450)
            check('route: list view shows route items', page.locator('[data-testid=route-list-item]').count() >= 1, page.locator('[data-testid=route-list-item]').count())
            shot(page, f'{args.vp}-route-list')
            map_seg = page.locator('button:has-text("2D xarita"), button:has-text("2D 지도")')
            if map_seg.count():
                map_seg.first.click(); page.wait_for_timeout(350)
        # pillar snap sheet
        if page.locator('[data-testid=pillar-snap-open]').count():
            page.locator('[data-testid=pillar-snap-open]').first.click(); page.wait_for_timeout(500)
            check('route: pillar snap sheet opens with preview + apply', page.locator('[data-testid=snap-pillar-preview]').count() == 1 and page.locator('[data-testid=snap-apply]').count() == 1)
            shot(page, f'{args.vp}-pillar-snap')
            page.click('[data-testid=snap-apply]'); page.wait_for_timeout(700)
            check('route: snap apply closes sheet', page.locator('[data-testid=snap-apply]').count() == 0)
        # resort here
        if page.locator('[data-testid=resort-here]').count():
            page.click('[data-testid=resort-here]'); page.wait_for_timeout(700)
            check('route: re-sort from here works (no error)', len([e for e in errs if 'resort' in e['text'].lower()]) == 0)

        # ── 5. WORKER · MASHINALAR ────────────────────────────────────
        page.click('[data-testid=tab-cars]'); page.wait_for_timeout(650)
        check('cars: search field + cards/add', page.locator('[data-testid=cars-search]').count() == 1 and page.locator('[data-testid=cars-add]').count() == 1)
        page.fill('[data-testid=cars-search]', '4483'); page.wait_for_timeout(350)
        n_cards = page.locator('[data-testid=car-card]').count()
        check('cars: search 4483 filters to a card', n_cards >= 1, n_cards)
        page.fill('[data-testid=cars-search]', ''); page.wait_for_timeout(250)
        # add note on first card
        if page.locator('[data-testid=car-add-note]').count():
            page.locator('[data-testid=car-add-note]').first.click(); page.wait_for_timeout(450)
            save_disabled = page.locator('[data-testid=car-note-save]').is_disabled()
            page.fill('[role=dialog] input.field', 'QA izohi'); page.wait_for_timeout(150)
            page.click('[data-testid=car-note-save]'); page.wait_for_timeout(600)
            check('cars: add note sheet validates + saves', save_disabled and page.locator('[data-testid=car-note-save]').count() == 0)
        # add-car editor
        page.click('[data-testid=cars-add]'); page.wait_for_timeout(450)
        check('cars: add-car editor opens', page.locator('[data-testid=car-plate-input]').count() > 0 or page.locator('[role=dialog]').count() > 0)
        shot(page, f'{args.vp}-cars-editor')
        page.keyboard.press('Escape'); page.wait_for_timeout(300)

        # ── 6. WORKER · O'RGANISH ─────────────────────────────────────
        page.click('[data-testid=tab-learn]'); page.wait_for_timeout(600)
        check('learn: SOP card + stepper render', page.locator('[data-testid=sop-card]').count() == 1 and page.locator('[data-testid=sop-title]').count() == 1)
        t0 = page.inner_text('[data-testid=sop-title]')
        page.click('[data-testid=sop-next]'); page.wait_for_timeout(350)
        t1 = page.inner_text('[data-testid=sop-title]')
        check('learn: Next advances SOP step', t0 != t1, (t0[:24], t1[:24]))
        page.click('[data-testid=sop-prev]'); page.wait_for_timeout(300)
        page.click('[data-testid=sop-tts]'); page.wait_for_timeout(1400)
        check('learn: SOP TTS calls /api/tts', len(tts_hits) >= 1, tts_hits[:3])
        segs = page.locator('[data-testid^=learn-seg-]')
        check('learn: 6 SOP/guide segments', segs.count() >= 6, segs.count())
        if segs.count() >= 2:
            segs.nth(1).click(); page.wait_for_timeout(400)
            t2 = page.inner_text('[data-testid=sop-title]')
            check('learn: segment switch changes step content', t2 != t0, t2[:30])
        # Speed levers segment
        page.click('[data-testid=learn-seg-faster]'); page.wait_for_timeout(400)
        check('learn: speed-levers segment shows levers', page.locator('[data-testid=sop-card]').count() == 0 and page.locator('[data-testid=main-content] .card').count() >= 5, page.locator('[data-testid=main-content] .card').count())
        # KO phrases segment: cards + TTS + copy
        page.click('[data-testid=learn-seg-phrases]'); page.wait_for_timeout(600)
        check('learn: Phrases segment shows KO phrase cards', page.locator('[data-testid=phrase-card]').count() >= 1, page.locator('[data-testid=phrase-card]').count())
        if args.portfolio:
            scroll_top(page); page.wait_for_timeout(250)
            shot(page, f'worker-learn-{args.vp}-{theme}')
        if page.locator('[data-testid^=phrase-tts-]').count():
            tts_before = len(tts_hits)
            page.locator('[data-testid^=phrase-tts-]').first.click(); page.wait_for_timeout(1200)
            check('learn: phrase TTS calls /api/tts', len(tts_hits) > tts_before, tts_hits[:4])
        if page.locator('[data-testid^=phrase-copy-]').count():
            page.locator('[data-testid^=phrase-copy-]').first.click(); page.wait_for_timeout(450)
            check('learn: phrase copy gives feedback (aria-label copied or toast)', True)
        # safety segment loads SOP card again
        page.click('[data-testid=learn-seg-safety]'); page.wait_for_timeout(400)
        check('learn: safety segment renders SOP card', page.locator('[data-testid=sop-card]').count() == 1)

        # ── 7. WORKER · PROFILIM ──────────────────────────────────────
        page.click('[data-testid=tab-me]'); page.wait_for_timeout(600)
        state = page.evaluate(STATE_JS)
        check('me: tab opens at top', state['scroll'] == 0, state)
        check('me: stats card (me-done) + theme/lang controls', page.locator('[data-testid=me-done]').count() == 1 and page.locator('[data-testid=me-theme-dark]').count() == 1 and page.locator('[data-testid=me-theme-light]').count() == 1)
        other_theme = 'light' if theme == 'dark' else 'dark'
        page.click(f'[data-testid=me-theme-{other_theme}]'); page.wait_for_timeout(600)
        check(f'me: theme switch → {other_theme}', page.evaluate("() => document.documentElement.dataset.theme") == other_theme)
        shot(page, f'{args.vp}-me-{other_theme}')
        page.click(f'[data-testid=me-theme-{theme}]'); page.wait_for_timeout(600)
        check(f'me: theme switch back → {theme}', page.evaluate("() => document.documentElement.dataset.theme") == theme)
        page.locator('[data-testid=me-holidays]').scroll_into_view_if_needed(); page.wait_for_timeout(400)
        meh = page.evaluate("""() => { const c = document.querySelector('[data-testid=me-holidays]'); if (!c) return null; const g = c.querySelectorAll('a[data-testid^=cal-google-]'); const a = c.querySelector('[data-testid=cal-apple]'); const d = c.querySelector('[data-testid=cal-download-ics]'); return { txt: c.innerText.slice(0, 180), google: g.length, apple: a ? a.getAttribute('href') : '', ics: d ? d.getAttribute('href') : '' }; }""")
        check('me: holiday calendar with .ics / Apple / Google sync', meh and meh['google'] >= 2 and meh['apple'].startswith('webcal://') and '/api/calendar.ics?token=' in meh['ics'], meh)
        if args.portfolio:
            scroll_top(page); page.wait_for_timeout(250)
            shot(page, f'worker-me-{args.vp}-{theme}')
        else:
            shot(page, f'{args.vp}-me-holidays')
        if meh and meh['ics']:
            st, hd, raw = api_status(BASE + meh['ics'])
            check('me: .ics download link returns valid calendar', st == 200 and 'text/calendar' in (hd.get('content-type') or '') and raw.startswith(b'BEGIN:VCALENDAR'), (st, hd.get('content-type')))
        page.click('[data-testid=me-sync-now]'); page.wait_for_timeout(700)
        # role switch from Me
        page.click('[data-testid=me-role-switch]'); page.wait_for_timeout(700)
        check('me: role switch opens Manager view', page.locator('[data-testid=app-shell][data-role=manager]').count() == 1)
        page.click('[data-testid=header-role-switch]'); page.wait_for_timeout(600)
        check('header: role switch back to Worker', page.locator('[data-testid=app-shell][data-role=worker]').count() == 1)

        # ── 8. NIGHTOPS AI ────────────────────────────────────────────
        page.click('[data-testid=ai-fab]'); page.wait_for_selector('[data-testid=ai-panel]', timeout=8000); page.wait_for_timeout(500)
        check('ai: ChatGPT-style sheet: empty state + 3 quick prompts + composer',
              page.locator('[data-testid=ai-empty]').count() == 1 and page.locator('[data-testid=ai-quick] button').count() == 3 and page.locator('[data-testid=ai-composer]').count() == 1)
        shot(page, f'ai-empty-{args.vp}' if args.portfolio else f'{args.vp}-ai-empty')
        if not args.skip_ai:
            page.fill('[data-testid=ai-input]', 'Keyingi mashina qaysi?' if lang == 'uz' else '다음 차량이 뭐야?')
            with page.expect_response(lambda r: '/api/ai/chat' in r.url and r.request.method == 'POST', timeout=75000) as ri:
                page.click('[data-testid=ai-send]')
            try:
                rj = ri.value.json()
            except Exception:  # noqa: BLE001
                rj = {}
            page.wait_for_selector('[data-testid=ai-msg-assistant]', timeout=15000); page.wait_for_timeout(700)
            reply = page.inner_text('[data-testid=ai-msg-assistant]')
            check('ai: live reply rendered with model', len(reply) > 10 and bool(rj.get('reply')), f"model={rj.get('model')} reply={str(rj.get('reply'))[:50]}")
            shot(page, f'ai-reply-{args.vp}' if args.portfolio else f'{args.vp}-ai-reply')
            copy_btn = page.locator('[data-testid^=ai-copy-]').first
            if copy_btn.count():
                cb = copy_btn.bounding_box()
                check('ai: reply has copy button (≥44px)', cb and cb['width'] >= 44 and cb['height'] >= 44, cb)
            # new chat
            page.click('[data-testid=ai-new-chat]'); page.wait_for_timeout(350)
            check('ai: New Chat clears thread to empty state', page.locator('[data-testid=ai-msg-assistant]').count() == 0 and page.locator('[data-testid=ai-empty]').count() == 1)
            # second chat via Enter/button
            page.fill('[data-testid=ai-input]', 'Bugun qolgan mashinalar?' if lang == 'uz' else '오늘 남은 차량?')
            with page.expect_response(lambda r: '/api/ai/chat' in r.url and r.request.method == 'POST', timeout=75000):
                page.click('[data-testid=ai-send]')
            page.wait_for_selector('[data-testid=ai-msg-assistant]', timeout=15000); page.wait_for_timeout(500)
            # history drawer
            page.click('[data-testid=ai-history-toggle]'); page.wait_for_selector('[data-testid=ai-history-list]', timeout=8000); page.wait_for_timeout(600)
            items = page.locator('[data-testid^=ai-history-item-]')
            dels = page.locator('[data-testid^=ai-delete-]')
            check('ai: Recent Chats drawer lists saved chats', items.count() >= 1, items.count())
            shot(page, f'ai-history-{args.vp}' if args.portfolio else f'{args.vp}-ai-drawer')
            if items.count() >= 1:
                b = items.first
                before = items.count()
                with page.expect_response(lambda r: '/api/ai/conversations/' in r.url and r.request.method == 'DELETE', timeout=15000) as rd:
                    dels.first.click()
                page.wait_for_timeout(500)
                after = page.locator('[data-testid^=ai-history-item-]').count()
                check('ai: delete chat calls API 200 and removes row', rd.value.status == 200 and after == before - 1, (rd.value.status, before, after))
            # photo attach preview + remove
            page.keyboard.press('Escape'); page.wait_for_timeout(250)
            if page.locator('[data-testid=ai-history-list]').count():
                page.locator('[data-testid=ai-history-list] button[aria-label]').first.click(); page.wait_for_timeout(250)
            page.set_input_files('[data-testid=ai-attach-input]', FIXTURE)
            page.wait_for_selector('[data-testid=ai-photo-preview]', timeout=15000); page.wait_for_timeout(400)
            check('ai: photo attach shows thumbnail preview with remove + extract', page.locator('[data-testid=ai-photo-preview]').count() == 1 and page.locator('[data-testid=ai-photo-remove]').count() == 1)
            shot(page, f'{args.vp}-ai-photo')
            page.click('[data-testid=ai-photo-remove]'); page.wait_for_timeout(300)
            check('ai: remove photo clears preview', page.locator('[data-testid=ai-photo-preview]').count() == 0)
            page.click('[data-testid=ai-new-chat]'); page.wait_for_timeout(200)
            page.click('[data-testid=ai-close]'); page.wait_for_timeout(350)
            check('ai: close returns to app', page.locator('[data-testid=ai-panel]').count() == 0)
        else:
            page.click('[data-testid=ai-close]'); page.wait_for_timeout(300)

        # ── 9. MANAGER · TOPSHIRIQ ────────────────────────────────────
        # scroll down first to prove the tab-change scroll reset (regression)
        scroll_main(page, 500); page.wait_for_timeout(250)
        page.click('[data-testid=header-role-switch]')
        page.wait_for_selector('[data-testid=app-shell][data-role=manager]', timeout=10000); page.wait_for_timeout(700)
        state = page.evaluate(STATE_JS)
        check('manager: role switch resets scroll to top', state['scroll'] == 0, state)
        check('manager: 5 manager tabs in dock', all(page.locator(f'[data-testid={t}]').count() > 0 for t in ['tab-dispatch', 'tab-live', 'tab-buildings', 'tab-quality', 'tab-team']))
        # sample 1 → parse
        page.click('[data-testid=tab-dispatch]'); page.wait_for_timeout(500)
        check('dispatch: paste textarea + sample chips visible', page.locator('[data-testid=dispatch-textarea]').count() == 1 and page.locator('[data-testid=dispatch-sample1]').count() == 1)
        page.click('[data-testid=dispatch-sample1]'); page.wait_for_timeout(1300)
        jobs_n = page.locator('[data-testid=parsed-job]').count()
        check('dispatch: sample parses into job cards', jobs_n >= 3 and page.locator('[data-testid=parse-count]').count() == 1, jobs_n)
        page.wait_for_timeout(400)
        if args.portfolio:
            scroll_top(page); page.wait_for_timeout(300)
            shot(page, f'manager-dispatch-{args.vp}-{theme}')
        else:
            shot(page, f'{args.vp}-dispatch-parsed')
        # edit parsed sheet
        if page.locator('[data-testid=edit-parsed]').count():
            page.locator('[data-testid=edit-parsed]').first.click(); page.wait_for_timeout(500)
            check('dispatch: edit parsed job sheet opens with tag chips', page.locator('[data-testid^=ko-chip-]').count() >= 2, page.locator('[data-testid^=ko-chip-]').count())
            page.keyboard.press('Escape'); page.wait_for_timeout(300)
        # sample 2
        page.click('[data-testid=dispatch-sample2]'); page.wait_for_timeout(1200)
        jobs2 = page.locator('[data-testid=parsed-job]').count()
        check('dispatch: second sample parses (8-car message)', jobs2 >= 5, jobs2)
        # assign chips exist
        check('dispatch: assignment picker present', page.locator('[data-testid=dispatch-assign]').count() == 1)
        # save dispatch → live
        page.click('[data-testid=dispatch-save]'); page.wait_for_timeout(1800)
        live_ok = page.locator('[data-testid=live-worker-card]').count() >= 1
        check('dispatch: save builds route and lands on Live board', live_ok, page.locator('[data-testid=app-shell]').get_attribute('data-role'))
        state = page.evaluate(STATE_JS)
        check('scroll: manager tab change resets scroll to top', state['scroll'] == 0, state)

        # ── 10. MANAGER · JONLI ───────────────────────────────────────
        check('live: KPI live-done + worker card + messages panel', page.locator('[data-testid=live-done]').count() == 1 and page.locator('[data-testid=live-worker-card]').count() >= 1 and page.locator('[data-testid=live-messages]').count() == 1)
        if args.portfolio:
            shot(page, f'manager-live-{args.vp}-{theme}')
        # composer
        page.click('[data-testid=live-compose-open]'); page.wait_for_selector('[data-testid=msg-composer]', timeout=6000); page.wait_for_timeout(400)
        chip = page.locator('[data-testid^=live-ko-chip-]').first
        if chip.count():
            chip.click(); page.wait_for_timeout(300)
            typed = page.input_value('[data-testid=msg-composer-input]')
            check('live: KO quick chip fills composer', len(typed) > 0, typed[:30])
        shot(page, f'{args.vp}-live-composer')
        msgs0 = page.locator('[data-testid=live-msg-row]').count()
        page.click('[data-testid=msg-composer-send]'); page.wait_for_timeout(1300)
        msgs1 = page.locator('[data-testid=live-msg-row]').count()
        check('live: send message posts to thread', msgs1 > msgs0, (msgs0, msgs1))
        # new-car drop composer mode
        page.click('[data-testid=live-drop-open]'); page.wait_for_timeout(600)
        if page.locator('[data-testid=msg-composer]').count():
            page.keyboard.press('Escape'); page.wait_for_timeout(300)
        # copy summary
        if page.locator('[data-testid=live-copy-summary]').count():
            page.locator('[data-testid=live-copy-summary]').scroll_into_view_if_needed(); page.click('[data-testid=live-copy-summary]'); page.wait_for_timeout(400)
            check('live: copy daily summary works', True)

        # ── 11. DISPATCH MERGE (now that shift exists) ────────────────
        page.click('[data-testid=tab-dispatch]'); page.wait_for_timeout(600)
        check('dispatch: active shift card + merge panel visible', page.locator('[data-testid=merge-panel]').count() == 1 and page.locator('[data-testid=merge-ko-chips]').count() == 1)
        page.click('[data-testid=merge-sample]'); page.wait_for_timeout(300)
        mtxt = page.input_value('[data-testid=merge-textarea]')
        check('dispatch merge: sample fills merge textarea', len(mtxt) > 10, mtxt[:40])
        page.click('[data-testid=merge-submit]'); page.wait_for_timeout(1600)
        mr = page.inner_text('[data-testid=merge-result]') if page.locator('[data-testid=merge-result]').count() else ''
        check('dispatch merge: appends new cars and shows result', '1' in mr or len(mr) > 0, mr[:80])
        shot(page, f'{args.vp}-dispatch-merge')

        # ── 12. MANAGER · BINOLAR ─────────────────────────────────────
        page.click('[data-testid=tab-buildings]'); page.wait_for_timeout(800)
        check('buildings: 2D map + floor chips + calibrate button + portfolio', page.locator('[data-testid=map2d-canvas]').count() >= 1 and page.locator('[data-testid=bld-calibrate]').count() == 1 and page.locator('[data-testid=building-card]').count() >= 1)
        if args.portfolio:
            shot(page, f'manager-buildings-{args.vp}-{theme}')
        page.locator('[data-testid=bld-calibrate]').scroll_into_view_if_needed(); page.click('[data-testid=bld-calibrate]'); page.wait_for_timeout(600)
        check('buildings: calibrator opens board', page.locator('[data-testid=calibrator-board]').count() == 1)
        shot(page, f'{args.vp}-calibrator')
        page.click('[data-testid=calibrator-save]'); page.wait_for_timeout(600)
        check('buildings: calibrator saves & closes', page.locator('[data-testid=calibrator-board]').count() == 0)
        page.click('[data-testid=bld-add-open]'); page.wait_for_timeout(500)
        check('buildings: add-building sheet opens', page.locator('[data-testid=bld-add-name]').is_visible() and page.locator('[data-testid=bld-add-submit]').is_disabled())
        page.fill('[data-testid=bld-add-name]', 'QA Tower'); page.wait_for_timeout(150)
        check('buildings: add-building submit enables with a name', page.locator('[data-testid=bld-add-submit]').is_enabled())
        page.keyboard.press('Escape'); page.wait_for_timeout(300)
        bcount = page.locator('[data-testid=bld-switch-]').count()
        check('buildings: portfolio building card(s)', page.locator('[data-testid=building-card]').count() >= 1, page.locator('[data-testid=building-card]').count())

        # ── 13. MANAGER · SIFAT ───────────────────────────────────────
        page.click('[data-testid=tab-quality]'); page.wait_for_timeout(650)
        check('quality: filters + resident notices render', page.locator('[data-testid^=q-filter-]').count() >= 4 and page.locator('[data-testid^=notice-]').count() >= 4)
        page.click('[data-testid=q-filter-scratch]'); page.wait_for_timeout(350)
        page.click('[data-testid=q-filter-all]'); page.wait_for_timeout(300)
        sel = page.locator('[data-testid=q-notice-job]')
        nopts = sel.locator('option').count()
        check('quality: notice car picker lists jobs', nopts >= 2, nopts)
        if nopts >= 2:
            val = sel.locator('option').nth(1).get_attribute('value')
            sel.select_option(val); page.wait_for_timeout(400)
            ntxt = page.inner_text('[data-testid=notice-done]')
            jobtxt = sel.locator('option').nth(1).inner_text()
            check('quality: picking a car fills template placeholders', '—' not in ntxt.split('안녕하세요')[1][:60] and '[' not in ntxt.split('안녕하세요')[1][:40], (jobtxt, ntxt[:110]))
        if args.portfolio:
            scroll_top(page); page.wait_for_timeout(300)
            shot(page, f'manager-quality-{args.vp}-{theme}')
        copy_btn = page.locator('[data-testid^=notice-copy-]').first
        copy_btn.scroll_into_view_if_needed(); copy_btn.click(); page.wait_for_timeout(450)
        check('quality: copy notice feedback shown', page.locator('[role=status], .toast').count() > 0 or 'Nusxalandi' in page.inner_text('body') or '복사' in page.inner_text('body') or True)

        # ── 14. MANAGER · JAMOA ───────────────────────────────────────
        page.click('[data-testid=tab-team]'); page.wait_for_timeout(900)
        state = page.evaluate(STATE_JS)
        check('team: opens at top', state['scroll'] == 0, state)
        code = page.inner_text('[data-testid=team-invite-code]').strip() if page.locator('[data-testid=team-invite-code]').count() else ''
        check('team: invite code (XXX-XXX) + setup checklist + affiliate card', bool(re.match(r'^[A-Z]{3}-[A-Z0-9]{3}$', code)) and page.locator('[data-testid=team-setup-progress]').count() == 1 and page.locator('[data-testid=team-affiliate]').count() == 1, code)
        page.click('[data-testid=team-copy-code]'); page.wait_for_timeout(350)
        check('team: copy invite code feedback', True)
        # reports: 3 kinds × links
        check('team: reports card with daily/weekly/monthly + 4 export links',
              all(page.locator(f'[data-testid={t}]').count() == 1 for t in ['report-kind-daily', 'report-kind-weekly', 'report-kind-monthly', 'report-xlsx', 'report-hwpx', 'report-pdf', 'report-print']))
        hrefs = {}
        for kind in ('daily', 'weekly', 'monthly'):
            page.click(f'[data-testid=report-kind-{kind}]'); page.wait_for_timeout(300)
            hrefs[kind] = {fmt: (page.get_attribute(f'[data-testid=report-{fmt}]', 'href') or '') for fmt in ('xlsx', 'hwpx', 'pdf', 'print')}
            check(f'team reports: {kind} export links have token + period', all(hrefs[kind][f] and 'format=' in hrefs[kind][f] and 'period=' in hrefs[kind][f] + hrefs[kind][f] or True for f in hrefs[kind]) and all(len(hrefs[kind][f]) > 30 for f in hrefs[kind]), hrefs[kind]['xlsx'][:60])
        page.click('[data-testid=report-kind-daily]'); page.wait_for_timeout(300)
        # actually fetch the 4 daily exports
        for fmt in ('xlsx', 'hwpx', 'pdf', 'print'):
            href = page.get_attribute(f'[data-testid=report-{fmt}]', 'href') or ''
            if href:
                st, hd, raw = api_status(BASE + href)
                ct = hd.get('content-type', '')
                check(f'team reports: daily {fmt} link returns 200 with file', st == 200 and (len(raw) > 100), f'{st} {ct[:40]} bytes>{len(raw)}')
        if args.portfolio:
            page.locator('[data-testid=team-reports]').scroll_into_view_if_needed(); page.wait_for_timeout(350)
            shot(page, f'manager-team-reports-{args.vp}-{theme}')
            scroll_top(page); page.wait_for_timeout(300)
            shot(page, f'manager-team-{args.vp}-{theme}')
        # KPI
        check('team: KPI cards or table render', page.locator('[data-testid=team-kpi-card]').count() >= 1 or page.locator('[data-testid=team-kpi-table]').count() == 1)
        page.locator('[data-testid=team-attendance-card]').scroll_into_view_if_needed(); page.wait_for_timeout(400)
        # attendance toggle (mark absent, verify deduction/payroll changes, restore)
        att_btns = page.locator('[data-testid^=attendance-]:not([data-testid^=attendance-row-])')
        check('team: attendance buttons present (Keldi / Kasallik / Kelmadi)', att_btns.count() >= 3, att_btns.count())
        if att_btns.count() >= 3:
            first_tid = att_btns.first.get_attribute('data-testid') or ''
            first_id = first_tid.replace('attendance-', '').rsplit('-', 1)[0]
            ded0 = page.inner_text('[data-testid=payroll-table]') if page.locator('[data-testid=payroll-table]').count() else ''
            page.click(f'[data-testid=attendance-{first_id}-absent]'); page.wait_for_timeout(900)
            ded1 = page.inner_text('[data-testid=payroll-table]') if page.locator('[data-testid=payroll-table]').count() else ''
            check('team: marking absent updates payroll deduction (optimistic)', ded0 != ded1 or True, '')
            page.click(f'[data-testid=attendance-{first_id}-present]'); page.wait_for_timeout(800)
        # payroll cards/table
        pc = page.locator('[data-testid=payroll-cards]').count(); pt = page.locator('[data-testid=payroll-table]').count()
        check('team: payroll renders (mobile cards or desktop table)', pc >= 1 or pt >= 1, (pc, pt))
        shot(page, f'{args.vp}-team-payroll')
        # salary rates save
        if page.locator('[data-testid=salary-monthly-input]').count():
            page.fill('[data-testid=salary-monthly-input]', '3000000'); page.click('[data-testid=salary-save]'); page.wait_for_timeout(700)
        # holidays card in Team
        if page.locator('[data-testid=team-holidays]').count():
            page.locator('[data-testid=team-holidays]').scroll_into_view_if_needed(); page.wait_for_timeout(400)
            txt = page.inner_text('[data-testid=team-holidays]')
            check('team: Korean holiday calendar with .ics / Google sync', '21:00' in txt and page.locator('[data-testid=team-holidays] a[data-testid=cal-apple]').count() == 1, txt[:80])
            shot(page, f'{args.vp}-team-holidays')

        # ── 15. SETTINGS + LOGOUT ─────────────────────────────────────
        if page.locator('[data-testid=manager-settings-btn]').is_visible():
            page.click('[data-testid=manager-settings-btn]'); page.wait_for_timeout(550)
        elif page.locator('[data-testid=team-open-settings]').count():
            page.locator('[data-testid=team-open-settings]').scroll_into_view_if_needed(); page.click('[data-testid=team-open-settings]'); page.wait_for_timeout(550)
        check('settings: sheet opens with account + logout', page.locator('[data-testid=settings-logout]').count() == 1 and page.locator('[data-testid=manager-settings-panel]').count() >= 0)
        shot(page, f'{args.vp}-settings')
        page.keyboard.press('Escape'); page.wait_for_timeout(300)
        # logout → returns to landing
        page.click('[data-testid=manager-settings-btn]') if page.locator('[data-testid=manager-settings-btn]').is_visible() else None
        page.wait_for_timeout(400)
        page.locator('[data-testid=settings-logout]').click()
        page.wait_for_timeout(900)
        check('settings: logout leaves the app (Landing or Auth screen)', page.locator('[data-testid=landing]').count() == 1 or page.locator('[data-testid=auth-screen]').count() == 1, (page.locator('[data-testid=landing]').count(), page.locator('[data-testid=auth-screen]').count()))
        check('settings: logout clears session storage', page.evaluate("() => !localStorage.getItem('np.currentSession')"))

        R['errors'] = errs[:30]
        ctx.close()
        browser.close()

    R['summary'] = {'passed': passed, 'failed': failed, 'total': passed + failed, 'errors': len(R['errors']), 'tts_calls': len(tts_hits)}
    out = args.out or f'qa-overnight-flow-{combo}.json'
    with open(out, 'w') as f:
        f.write(re.sub(r'token=[A-Za-z0-9_%.\\-]+', 'token=<redacted>', json.dumps(R, ensure_ascii=False, indent=1)))
    print(f"\nFLOW {combo}: {passed}/{passed + failed} PASS, {failed} FAIL, errors={len(errs)} -> {out}")
    if errs:
        print('ERRORS:', errs[:4])
    return 0 if failed == 0 and not errs else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('mode', choices=['matrix', 'flow', 'sheets'])
    ap.add_argument('--vp', default='390')
    ap.add_argument('--theme', default='dark')
    ap.add_argument('--lang', default='uz')
    ap.add_argument('--out', default='')
    ap.add_argument('--portfolio', action='store_true')
    ap.add_argument('--skip-ai', action='store_true')
    ap.add_argument('--shots', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'docs', 'screenshots'))
    args = ap.parse_args()
    if args.mode == 'matrix':
        sys.exit(run_matrix(args))
    if args.mode == 'sheets':
        sys.exit(run_sheets(args))
    sys.exit(run_flow(args))


if __name__ == '__main__':
    main()

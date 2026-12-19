#!/usr/bin/env python3
"""Capture a curated, clean set of portfolio screenshots into docs/screenshots/.

Each shot is taken from a fresh demo session with waits long enough for toasts to clear.
Desktop shots are captured at 2x (2880px) and then downscaled to 1440px with LANCZOS.
"""
import os
import sys
import time
from playwright.sync_api import sync_playwright

CHROME = os.environ.get('CHROME_BIN', '/workspace/tools/bin/chrome-headless-shell')
ARGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage']
BASE = 'https://nightops.useclasspilot.com'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'docs', 'screenshots')
RAW = '/workspace/downloads/portfolio-raw'
os.makedirs(OUT, exist_ok=True)
os.makedirs(RAW, exist_ok=True)

def init(theme, lang):
    return f"try {{ localStorage.setItem('nightops.theme.v2', '{theme}'); localStorage.setItem('np.lang', '{lang}'); }} catch(e) {{}}"

def capture(page, name, dpr_is_2=True):
    raw = os.path.join(RAW, name + '.png')
    page.screenshot(path=raw)
    return raw

def scroll_main(page, y):
    page.evaluate("(y) => { const m = document.querySelector('[data-testid=main-content]'); if (m) m.scrollTop = y; }", y)

def main():
    raws = []
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True, executable_path=CHROME, args=ARGS)

        # 1) 1440 dark UZ — landing hero + features
        ctx = b.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=2, reduced_motion='reduce')
        ctx.add_init_script(init('dark', 'uz'))
        p = ctx.new_page()
        p.goto(BASE, wait_until='domcontentloaded'); p.wait_for_selector('[data-testid=landing]', timeout=30000); p.wait_for_timeout(1400)
        raws.append((capture(p, 'landing-hero-dark-1440'), 'landing-hero-dark-1440.png', 1440))
        p.evaluate("() => document.querySelector('#features').scrollIntoView()"); p.wait_for_timeout(700)
        raws.append((capture(p, 'landing-features-dark-1440'), 'landing-features-dark-1440.png', 1440))
        # footer
        p.evaluate("() => document.querySelector('footer').scrollIntoView({block:'center'})"); p.wait_for_timeout(700)
        raws.append((capture(p, 'landing-footer-dark-1440'), 'landing-footer-dark-1440.png', 1440))
        ctx.close()

        # 2) 1440 light KO — landing hero
        ctx = b.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=2, reduced_motion='reduce')
        ctx.add_init_script(init('light', 'ko'))
        p = ctx.new_page()
        p.goto(BASE, wait_until='domcontentloaded'); p.wait_for_selector('[data-testid=landing]', timeout=30000); p.wait_for_timeout(1400)
        raws.append((capture(p, 'landing-hero-light-1440'), 'landing-hero-light-1440.png', 1440))
        ctx.close()

        # 3) 390 dark UZ — landing, auth, worker tabs, AI
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True, reduced_motion='reduce')
        ctx.add_init_script(init('dark', 'uz'))
        p = ctx.new_page()
        p.goto(BASE, wait_until='domcontentloaded'); p.wait_for_selector('[data-testid=landing]', timeout=30000); p.wait_for_timeout(1400)
        raws.append((capture(p, 'landing-mobile-390'), 'landing-mobile-390.png', 780))
        p.evaluate("() => window.scrollTo(0, 0)"); p.wait_for_timeout(200)
        p.click('[data-testid=landing-signin]'); p.wait_for_selector('[data-testid=auth-screen]', timeout=10000); p.wait_for_timeout(450)
        p.click('[data-testid=auth-tab-signup]'); p.wait_for_selector('[data-testid=auth-signup-role-card]', timeout=5000); p.wait_for_timeout(400)
        p.fill('[data-testid=auth-signup-invite-code]', 'ZEN-4K7'); p.wait_for_timeout(300)
        raws.append((capture(p, 'auth-signup-390'), 'auth-signup-390.png', 780))
        p.click('[data-testid=auth-tab-signin]'); p.wait_for_timeout(300)
        p.click('[data-testid=auth-demo-worker]')
        p.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=30000); p.wait_for_selector('[data-testid=today-hud]', timeout=15000); p.wait_for_timeout(1100)
        raws.append((capture(p, 'worker-today-390'), 'worker-today-390.png', 780))
        p.click('[data-testid=tab-route]'); p.wait_for_timeout(1100)
        raws.append((capture(p, 'worker-route-390'), 'worker-route-390.png', 780))
        p.click('[data-testid=tab-learn]'); p.wait_for_timeout(700)
        raws.append((capture(p, 'worker-learn-390'), 'worker-learn-390.png', 780))
        # AI with live reply
        p.click('[data-testid=ai-fab]'); p.wait_for_selector('[data-testid=ai-panel]', timeout=8000); p.wait_for_timeout(450)
        p.fill('[data-testid=ai-input]', 'Keyingi mashina qaysi?')
        with p.expect_response(lambda r: '/api/ai/chat' in r.url and r.request.method == 'POST', timeout=75000):
            p.click('[data-testid=ai-send]')
        p.wait_for_selector('[data-testid=ai-msg-assistant]', timeout=15000); p.wait_for_timeout(1200)
        raws.append((capture(p, 'worker-ai-390'), 'worker-ai-390.png', 780))
        p.click('[data-testid=ai-close]'); p.wait_for_timeout(350)
        # manager mobile payroll card
        p.click('[data-testid=tab-me]'); p.wait_for_timeout(600)
        p.click('[data-testid=me-role-switch]'); p.wait_for_selector('[data-testid=app-shell][data-role=manager]', timeout=10000); p.wait_for_timeout(600)
        p.click('[data-testid=tab-team]'); p.wait_for_timeout(900)
        p.locator('[data-testid=payroll-cards]').scroll_into_view_if_needed(); p.wait_for_timeout(400)
        p.evaluate("() => { const el = document.querySelector('[data-testid=team-attendance-card]'); el && el.scrollIntoView({block:'start'}); }")
        p.wait_for_timeout(3600)
        raws.append((capture(p, 'manager-team-390'), 'manager-team-390.png', 780))
        ctx.close()

        # 4) 1440 dark UZ — manager tabs with a worker crew
        ctx = b.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=2, reduced_motion='reduce')
        ctx.add_init_script(init('dark', 'uz'))
        p = ctx.new_page()
        p.goto(BASE, wait_until='domcontentloaded'); p.wait_for_selector('[data-testid=landing]', timeout=30000); p.wait_for_timeout(1200)
        p.click('[data-testid=landing-demo]')
        p.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=30000); p.wait_for_selector('[data-testid=today-hud]', timeout=15000); p.wait_for_timeout(800)
        p.click('[data-testid=header-role-switch]'); p.wait_for_selector('[data-testid=app-shell][data-role=manager]', timeout=10000); p.wait_for_timeout(600)
        p.click('[data-testid=tab-dispatch]'); p.wait_for_timeout(500)
        p.click('[data-testid=dispatch-sample2]'); p.wait_for_timeout(1300)
        # scroll to parse preview (textarea + parsed cards)
        p.evaluate("() => { const el = document.querySelector('[data-testid=dispatch-textarea]'); if (el) el.scrollIntoView({block:'start'}); }")
        p.evaluate("() => { const m = document.querySelector('[data-testid=main-content]'); if (m) m.scrollTop -= 24; }")
        p.wait_for_timeout(3300)
        raws.append((capture(p, 'manager-dispatch-1440'), 'manager-dispatch-1440.png', 1440))
        # save → live
        p.locator('[data-testid=dispatch-save]').scroll_into_view_if_needed(); p.wait_for_timeout(300)
        p.click('[data-testid=dispatch-save]'); p.wait_for_timeout(1800)
        p.wait_for_timeout(3300)
        raws.append((capture(p, 'manager-live-1440'), 'manager-live-1440.png', 1440))
        # buildings
        p.click('[data-testid=tab-buildings]'); p.wait_for_timeout(1000)
        p.wait_for_timeout(3300)
        raws.append((capture(p, 'manager-buildings-1440'), 'manager-buildings-1440.png', 1440))
        # quality — pick a job notice
        p.click('[data-testid=tab-quality]'); p.wait_for_timeout(700)
        sel = p.locator('[data-testid=q-notice-job]')
        if sel.count() and sel.locator('option').count() > 1:
            sel.select_option(sel.locator('option').nth(1).get_attribute('value')); p.wait_for_timeout(500)
        p.evaluate("() => { const el = document.querySelector('[data-testid=q-notice-job]'); if (el) el.scrollIntoView({block:'start'}); }")
        p.evaluate("() => { const m = document.querySelector('[data-testid=main-content]'); if (m) m.scrollTop -= 90; }")
        p.wait_for_timeout(3300)
        raws.append((capture(p, 'manager-quality-1440'), 'manager-quality-1440.png', 1440))
        # team — reports + KPI
        p.click('[data-testid=tab-team]'); p.wait_for_timeout(1000)
        p.evaluate("() => { const el = document.querySelector('[data-testid=team-reports]'); if (el) el.scrollIntoView({block:'center'}); }")
        p.wait_for_timeout(3300)
        raws.append((capture(p, 'manager-team-reports-1440'), 'manager-team-reports-1440.png', 1440))
        ctx.close()

        b.close()

    # downscale with PIL for crisp, light files
    try:
        from PIL import Image
        for raw, name, target_w in raws:
            im = Image.open(raw).convert('RGB')
            if im.width > target_w:
                h = round(im.height * target_w / im.width)
                im = im.resize((target_w, h), Image.LANCZOS)
            im.save(os.path.join(OUT, name), optimize=True)
            print('saved', name, os.path.getsize(os.path.join(OUT, name)) // 1024, 'KB', im.size)
    except Exception as e:  # noqa: BLE001
        print('PIL resize failed, copying raw:', e)
        import shutil
        for raw, name, _ in raws:
            shutil.copy(raw, os.path.join(OUT, name))
    print('DONE')

if __name__ == '__main__':
    main()

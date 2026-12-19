#!/usr/bin/env python3
"""NightOps marquee + spring-motion QA.

Verifies the landing feature marquee strip (infinite horizontal ticker, hover pause, offscreen
pause, reduced-motion → horizontally scrollable, zero horizontal overflow at 320/390/768/1440/1920)
and the spring interactions (hero CTA press transform, sliding dock pill, tab entrance).

Usage: python3 scripts/qa_marquee_strip.py [--url URL] [--shots DIR] [--out FILE]
"""
import argparse
import json
import os
import time
from playwright.sync_api import sync_playwright

CHROME = os.environ.get('CHROME_BIN', '/workspace/tools/bin/chrome-headless-shell')
ARGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage']
CALM = "try { localStorage.setItem('nightops.theme.v2', 'dark'); } catch(e) {}"


def scan_overflow(browser, base, width, height):
    ctx = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=1)
    ctx.add_init_script(CALM)
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)[:240]))
    page.on('console', lambda m: errs.append(m.text[:240]) if m.type == 'error' else None)
    page.goto(base, wait_until='domcontentloaded')
    page.wait_for_selector('[data-testid=landing-marquee-strip]', timeout=30000)
    page.wait_for_timeout(400)
    res = page.evaluate("""() => {
      const strip = document.querySelector('[data-testid=landing-marquee-strip]');
      const wrap = strip.querySelector('.np-marquee');
      const track = strip.querySelector('[data-testid=landing-marquee-track]');
      const cs = getComputedStyle(track);
      const ws = getComputedStyle(wrap);
      const rect = strip.getBoundingClientRect();
      return {
        sw: document.documentElement.scrollWidth, iw: window.innerWidth,
        stripW: Math.round(rect.width), stripH: Math.round(rect.height),
        wrapClientW: wrap.clientWidth, wrapScrollW: wrap.scrollWidth,
        trackW: Math.round(track.getBoundingClientRect().width),
        copies: track.querySelectorAll('ul').length,
        dupHidden: [...track.querySelectorAll('ul')].filter(u => getComputedStyle(u).display === 'none').length,
        animName: cs.animationName, animDur: cs.animationDuration, animState: cs.animationPlayState,
        mask: cs.maskImage || cs.webkitMaskImage,
        maskOnWrap: ws.maskImage || ws.webkitMaskImage,
        overflowWrap: ws.overflowX,
      };
    }""")
    ctx.close()
    return res, errs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', default='https://nightops.useclasspilot.com')
    ap.add_argument('--shots', default='/workspace/downloads')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'qa-marquee-results.json'))
    args = ap.parse_args()
    base = args.url
    R = {'url': base, 'timestamp': time.strftime('%Y-%m-%d %H:%M:%S'), 'checks': {}, 'errors': [], 'shots': []}

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=CHROME, args=ARGS)

        # 1) overflow + marquee geometry at the five required widths
        R['checks']['overflow'] = {}
        for w, h in ((320, 720), (390, 844), (768, 900), (1440, 900), (1920, 1080)):
            res, errs = scan_overflow(browser, base, w, h)
            R['checks']['overflow'][str(w)] = res
            R['errors'] += [{'ctx': f'overflow-{w}', 'text': e} for e in errs]

        # 2) marquee behaviour at 390 (hover pause, motion moves, reduced motion, offscreen pause) + mobile screenshot
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        ctx.add_init_script(CALM)
        page = ctx.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)[:240]))
        page.on('console', lambda m: errs.append(m.text[:240]) if m.type == 'error' else None)
        page.goto(base, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=landing-marquee-strip]', timeout=30000)
        page.wait_for_timeout(500)
        page.evaluate("() => document.querySelector('[data-testid=landing-marquee-strip]').scrollIntoView({ block: 'center' })")
        page.wait_for_timeout(300)
        js_state = """() => {
          const track = document.querySelector('[data-testid=landing-marquee-track]');
          const cs = getComputedStyle(track);
          return { play: cs.animationPlayState, name: cs.animationName, transform: cs.transform, pausedClass: track.classList.contains('np-marquee-paused') };
        }"""
        s1 = page.evaluate(js_state)
        page.wait_for_timeout(700)
        s2 = page.evaluate(js_state)
        R['checks']['marquee390'] = {
            'before': s1, 'after': s2,
            'moved': s1['transform'] != s2['transform'],
            'hoverVariant': 'hover pause requires a hover-capable pointer (checked on 1440 below)',
        }
        shot_mobile = os.path.join(args.shots, 'nightops-marquee-390.png')
        page.screenshot(path=shot_mobile)
        R['shots'].append(shot_mobile)

        # offscreen pause: scroll back to top hero, marquee should pause
        page.evaluate("() => window.scrollTo(0, 0)")
        page.wait_for_timeout(500)
        s_off = page.evaluate(js_state)
        R['checks']['marqueeOffscreenPaused'] = {'play': s_off['play'], 'paused': s_off['play'] == 'paused' or s_off['pausedClass']}
        R['errors'] += [{'ctx': 'marquee-390', 'text': e} for e in errs]
        ctx.close()

        # 3) reduced motion at 390: no animation, strip scrollable
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=1, reduced_motion='reduce')
        ctx.add_init_script(CALM)
        page = ctx.new_page()
        page.goto(base, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=landing-marquee-strip]', timeout=30000)
        page.wait_for_timeout(400)
        rm = page.evaluate("""() => {
          const track = document.querySelector('[data-testid=landing-marquee-track]');
          const wrap = track.parentElement;
          const cs = getComputedStyle(track);
          const ws = getComputedStyle(wrap);
          const before = wrap.scrollLeft;
          wrap.scrollLeft = 120;
          const after = wrap.scrollLeft;
          return { animName: cs.animationName, animDur: cs.animationDuration, overflowX: ws.overflowX,
                   wrapClientW: wrap.clientWidth, wrapScrollW: wrap.scrollWidth,
                   visibleCopies: [...track.querySelectorAll('ul')].filter(u => getComputedStyle(u).display !== 'none').length,
                   scrollable: after > before, scrolledTo: after, sw: document.documentElement.scrollWidth, iw: window.innerWidth };
        }""")
        R['checks']['reducedMotion390'] = rm
        ctx.close()

        # 4) desktop 1440 screenshot + marquee running
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
        ctx.add_init_script(CALM)
        page = ctx.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)[:240]))
        page.on('console', lambda m: errs.append(m.text[:240]) if m.type == 'error' else None)
        page.goto(base, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=landing-marquee-strip]', timeout=30000)
        page.wait_for_timeout(600)
        page.evaluate("() => document.querySelector('[data-testid=landing-marquee-strip]').scrollIntoView({ block: 'center' })")
        page.wait_for_timeout(400)
        shot_desktop = os.path.join(args.shots, 'nightops-marquee-1440.png')
        page.screenshot(path=shot_desktop)
        R['shots'].append(shot_desktop)
        R['checks']['marquee1440'] = page.evaluate("""() => {
          const track = document.querySelector('[data-testid=landing-marquee-track]');
          const cs = getComputedStyle(track);
          const rect = track.parentElement.getBoundingClientRect();
          return { play: cs.animationPlayState, name: cs.animationName, trackW: Math.round(track.getBoundingClientRect().width),
                   wrapW: Math.round(rect.width), wrapTop: Math.round(rect.top), sw: document.documentElement.scrollWidth, iw: window.innerWidth };
        }""")
        hb = page.locator('[data-testid=landing-marquee-track]').bounding_box()
        page.mouse.move(hb['x'] + 300, hb['y'] + hb['height'] / 2)
        page.wait_for_timeout(150)
        hover_play = page.evaluate("() => getComputedStyle(document.querySelector('[data-testid=landing-marquee-track]')).animationPlayState")
        page.mouse.move(1440 - 20, 12)
        page.wait_for_timeout(150)
        leave_play = page.evaluate("() => getComputedStyle(document.querySelector('[data-testid=landing-marquee-track]')).animationPlayState")
        R['checks']['marquee1440Hover'] = {'hover': hover_play, 'leave': leave_play, 'pausedOnHover': hover_play == 'paused', 'resumed': leave_play == 'running'}
        R['errors'] += [{'ctx': 'marquee-1440', 'text': e} for e in errs]
        ctx.close()

        # 5) spring interactions in the worker demo (390): CTA transform, dock pill slide, tab switch
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        ctx.add_init_script(CALM)
        page = ctx.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)[:240]))
        page.on('console', lambda m: errs.append(m.text[:240]) if m.type == 'error' else None)
        try:
            page.goto(base, wait_until='domcontentloaded')
            page.wait_for_selector('[data-testid=landing-demo]', timeout=30000)
            page.wait_for_timeout(500)
            cta = page.evaluate("""() => {
              const b = document.querySelector('[data-testid=landing-demo]');
              const cs = getComputedStyle(b);
              return { tag: b.tagName, transition: cs.transitionProperty, easing: cs.transitionTimingFunction, dur: cs.transitionDuration };
            }""")
            R['checks']['springCta'] = cta
            page.click('[data-testid=landing-demo]')
            page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=30000)
            page.wait_for_selector('[data-testid=today-hud]', timeout=20000)
            page.wait_for_timeout(900)
            before = page.evaluate("() => { const p = document.querySelector('.tab-pill'); const r = document.querySelector('[data-testid=tab-today]').getBoundingClientRect(); return { x: p ? Math.round(p.getBoundingClientRect().x) : null, tabX: Math.round(r.x), cls: p ? p.className : null, radius: p ? getComputedStyle(p).borderTopLeftRadius : null, bg: p ? getComputedStyle(p).backgroundColor : null }; }")
            page.click('[data-testid=tab-route]')
            page.wait_for_timeout(90)
            mid = page.evaluate("() => { const p = document.querySelector('.tab-pill'); return p ? { x: Math.round(p.getBoundingClientRect().x), transform: getComputedStyle(p).transform } : null; }")
            page.wait_for_timeout(800)
            after = page.evaluate("() => { const p = document.querySelector('.tab-pill'); const r = document.querySelector('[data-testid=tab-route]').getBoundingClientRect(); return { x: p ? Math.round(p.getBoundingClientRect().x) : null, tabX: Math.round(r.x), w: p ? Math.round(p.getBoundingClientRect().width) : null, tabW: Math.round(r.width), activeAria: document.querySelector('[data-testid=tab-route]').getAttribute('aria-current'), sw: document.documentElement.scrollWidth, iw: window.innerWidth }; }")
            R['checks']['dockPill'] = {'before': before, 'mid': mid, 'after': after}
            shot_dock = os.path.join(args.shots, 'nightops-dock-spring-390.png')
            page.screenshot(path=shot_dock)
            R['shots'].append(shot_dock)
        except Exception as e:  # demo needs the worker API; local static previews skip this section
            R['checks']['dockPill'] = {'skipped': str(e)[:200]}
        R['errors'] += [{'ctx': 'spring-390', 'text': e} for e in errs]
        ctx.close()

        browser.close()

    with open(args.out, 'w') as f:
        json.dump(R, f, indent=1)
    print(json.dumps({'out': args.out, 'errors': R['errors'], 'shots': R['shots']}, indent=1))
    print(json.dumps(R['checks'], indent=1))


if __name__ == '__main__':
    main()

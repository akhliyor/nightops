#!/usr/bin/env python3
"""Live footer alignment check + screenshots on https://nightops.useclasspilot.com."""
import json
import os
import time
from playwright.sync_api import sync_playwright

CHROME = os.environ.get('CHROME_BIN', '/workspace/tools/bin/chrome-headless-shell')
ARGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage']
BASE = 'https://nightops.useclasspilot.com/'
DL = '/workspace/downloads'

MEASURE = r"""
() => {
  const footer = document.querySelector('footer');
  if (!footer) return null;
  const cols = footer.querySelector('.grid.grid-cols-2');
  const colInfo = [...cols.children].map((el) => {
    const r = el.getBoundingClientRect();
    const h = el.querySelector('p');
    return { header: h ? h.textContent.trim() : '', left: Math.round(r.left * 10) / 10, right: Math.round(r.right * 10) / 10, width: Math.round(r.width * 10) / 10, top: Math.round(r.top * 10) / 10 };
  });
  const rows = [...cols.querySelectorAll('a, button')].map((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return { text: (el.textContent || '').trim().slice(0, 30), tag: el.tagName, left: Math.round(r.left * 10) / 10, top: Math.round(r.top * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, justify: cs.justifyContent, align: cs.textAlign };
  });
  const spans = [...cols.querySelectorAll('span')].map((el) => {
    const r = el.getBoundingClientRect();
    return { text: el.textContent.trim().slice(0, 30), left: Math.round(r.left * 10) / 10, top: Math.round(r.top * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
  });
  const bar = [...footer.querySelectorAll('.border-t button')].map((el) => {
    const r = el.getBoundingClientRect();
    return { text: (el.textContent || '').trim().slice(0, 30), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
  });
  return { sw: document.documentElement.scrollWidth, iw: window.innerWidth, cols: colInfo, rows, spans, bar };
}
"""


def main():
    R = {'url': BASE, 'timestamp': time.strftime('%Y-%m-%d %H:%M:%S'), 'checks': {}, 'shots': [], 'errors': []}
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True, executable_path=CHROME, args=ARGS)
        for width, height, mobile in ((390, 844, True), (1440, 900, False)):
            for theme, suffix in (('dark', ''), ('light', '-day')):
                ctx = b.new_context(viewport={'width': width, 'height': height}, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile)
                ctx.add_init_script(f"try {{ localStorage.setItem('nightops.theme.v2', '{theme}'); localStorage.setItem('np.lang', 'uz'); }} catch(e) {{}}")
                page = ctx.new_page()
                errs = []
                page.on('pageerror', lambda e: errs.append(str(e)[:200]))
                page.on('console', lambda m: errs.append(m.text[:200]) if m.type == 'error' else None)
                page.goto(BASE, wait_until='domcontentloaded')
                page.wait_for_selector('footer', timeout=30000)
                page.wait_for_timeout(700)
                page.evaluate("() => document.querySelector('footer').scrollIntoView({block: 'end'})")
                page.wait_for_timeout(400)
                m = page.evaluate(MEASURE)
                key = f'{width}-{theme}'
                R['checks'][key] = m
                R['errors'] += [{'ctx': key, 'text': e} for e in errs]
                shot = os.path.join(DL, f'nightops-footer-{width}{suffix}.png')
                page.locator('footer').screenshot(path=shot)
                R['shots'].append(shot)
                # also a viewport shot of the footer at rest (not committed) for review
                page.screenshot(path=f'/workspace/tmp/live-footer-{key}.png')
                ctx.close()
        b.close()
    json.dump(R, open('/workspace/work/nightops/qa-footer-results.json', 'w'), ensure_ascii=False, indent=1)
    ok = True
    for key, m in R['checks'].items():
        rows = m['rows']
        cols = m['cols']
        bad_h = [r for r in rows if r['h'] < 44 or r['w'] < 44]
        flush_bad = []
        # group rows by column left edge
        by_left = {}
        for r in rows:
            by_left.setdefault(r['left'], []).append(r)
        # each row's left must equal its column's left (legal links may be offset by gap-x-4 in a row)
        legal_lefts = [r['left'] for r in rows if 'siyosati' in r['text'] or 'shartlari' in r['text']]
        for r in rows:
            if r['left'] in [c['left'] for c in cols]:
                continue
            # side-by-side legal link: left = first legal left + first width + 16 (approx)
            if r['left'] in legal_lefts:
                continue
            flush_bad.append(r)
        print(f"{key}: sw/iw {m['sw']}/{m['iw']} rows {len(rows)} bad<44 {len(bad_h)} flush_bad {len(flush_bad)} cols {[(c['header'], c['left'], c['width']) for c in cols]}")
        for r in rows:
            print('   ', r['tag'], repr(r['text']), 'L', r['left'], 'T', r['top'], 'w', r['w'], 'h', r['h'], r['justify'], r['align'])
        if m['sw'] != m['iw'] or bad_h or flush_bad:
            ok = False
    print('ERRORS', len(R['errors']), R['errors'][:5])
    print('SHOTS', R['shots'])
    print('VERDICT', 'PASS' if ok and not R['errors'] else 'FAIL')


if __name__ == '__main__':
    main()
